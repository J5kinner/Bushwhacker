/**
 * A small reader for OpenStreetMap's .osm.pbf files: just points, ways and
 * relations, with their tags.
 * Format: https://wiki.openstreetmap.org/wiki/PBF_Format
 */
import { closeSync, openSync, readSync, fstatSync } from "node:fs";
import { inflateSync } from "node:zlib";

/** Walks the fields of one protocol buffer message. */
class Message {
  constructor(bytes, at = 0, end = bytes.length) {
    this.bytes = bytes;
    this.at = at;
    this.end = end;
  }
  varint() {
    let value = 0;
    let scale = 1;
    let byte;
    do {
      byte = this.bytes[this.at++];
      value += (byte & 127) * scale;
      scale *= 128;
    } while (byte >= 128);
    return value;
  }
  signed() {
    const value = this.varint();
    return value % 2 ? -(value + 1) / 2 : value / 2;
  }
  /** Calls `visit(field, message)` for nested fields and `visit(field, number)` for numbers. */
  fields(visit) {
    while (this.at < this.end) {
      const tag = this.varint();
      const type = tag & 7;
      if (type === 0) visit(tag >> 3, this.varint());
      else if (type === 2) {
        const length = this.varint();
        visit(tag >> 3, new Message(this.bytes, this.at, this.at + length));
        this.at += length;
      } else if (type === 1) this.at += 8;
      else if (type === 5) this.at += 4;
      else throw new Error(`Unexpected field type ${type}`);
    }
  }
  list(signed = false) {
    const values = [];
    while (this.at < this.end) values.push(signed ? this.signed() : this.varint());
    return values;
  }
  running() {
    let total = 0;
    return this.list(true).map((step) => (total += step));
  }
  text() {
    return Buffer.from(this.bytes.buffer, this.bytes.byteOffset + this.at, this.end - this.at).toString();
  }
}

/**
 * Read the file once, start to finish.
 * `on` may have `point(id, lat, lon, tags)`, `way(id, tags, refs)` and
 * `relation(id, tags, members)`; anything not asked for is skipped quickly.
 */
export function readPbf(path, on) {
  const file = openSync(path, "r");
  const size = fstatSync(file).size;
  const read = (at, length) => {
    const bytes = Buffer.allocUnsafe(length);
    if (readSync(file, bytes, 0, length, at) !== length) throw new Error("File ends early");
    return bytes;
  };

  try {
    for (let at = 0; at < size; ) {
      const headLength = read(at, 4).readUInt32BE();
      let type = "";
      let length = 0;
      new Message(read(at + 4, headLength)).fields((field, value) => {
        if (field === 1) type = value.text();
        if (field === 3) length = value;
      });
      at += 4 + headLength;
      if (type === "OSMData") block(read(at, length), on);
      at += length;
    }
  } finally {
    closeSync(file);
  }
}

function block(blob, on) {
  let data;
  new Message(blob).fields((field, value) => {
    if (field === 1) data = blob.subarray(value.at, value.end);
    if (field === 3) data = inflateSync(blob.subarray(value.at, value.end));
  });
  if (!data) throw new Error("Unsupported compression in the .osm.pbf file");

  const strings = [];
  const groups = [];
  let granularity = 100;
  let latOffset = 0;
  let lonOffset = 0;
  new Message(data).fields((field, value) => {
    if (field === 1) value.fields((_, text) => strings.push(text.text()));
    if (field === 2) groups.push(value);
    if (field === 17) granularity = value;
    if (field === 19) latOffset = value;
    if (field === 20) lonOffset = value;
  });
  const degrees = (offset, value) => (offset + granularity * value) / 1e9;
  const tagsFrom = (keys, values) =>
    Object.fromEntries(keys.map((key, i) => [strings[key], strings[values[i]]]));

  for (const group of groups) {
    group.fields((field, item) => {
      if (field === 1 && on.point) throw new Error("Plain nodes are not supported");
      if (field === 2 && on.point) dense(item);
      if (field === 3 && on.way) wayOrRelation(item, "way");
      if (field === 4 && on.relation) wayOrRelation(item, "relation");
    });
  }

  function dense(message) {
    let ids = [];
    let lats = [];
    let lons = [];
    let tags = [];
    message.fields((field, value) => {
      if (field === 1) ids = value.running();
      if (field === 8) lats = value.running();
      if (field === 9) lons = value.running();
      if (field === 10) tags = value.list();
    });
    let t = 0;
    for (let i = 0; i < ids.length; i++) {
      let own = null;
      while (t < tags.length && tags[t] !== 0) {
        (own ??= {})[strings[tags[t]]] = strings[tags[t + 1]];
        t += 2;
      }
      t++;
      on.point(ids[i], degrees(latOffset, lats[i]), degrees(lonOffset, lons[i]), own);
    }
  }

  function wayOrRelation(message, kind) {
    let id = 0;
    let keys = [];
    let values = [];
    let eight;
    let nine;
    let ten;
    message.fields((field, value) => {
      if (field === 1) id = value;
      if (field === 2) keys = value.list();
      if (field === 3) values = value.list();
      if (field === 8) eight = value;
      if (field === 9) nine = value;
      if (field === 10) ten = value;
    });
    const tags = tagsFrom(keys, values);
    if (kind === "way") return on.way(id, tags, () => (eight ? eight.running() : []));
    const members = () => {
      if (!eight) return [];
      const roles = eight.list();
      const refs = nine.running();
      const types = ten.list();
      return refs.map((ref, i) => ({ ref, role: strings[roles[i]], type: ["node", "way", "relation"][types[i]] }));
    };
    on.relation(id, tags, members);
  }
}
