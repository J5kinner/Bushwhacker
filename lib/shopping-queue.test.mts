import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_ATTEMPTS,
  SENT_TTL_MS,
  appendOp,
  applyOps,
  hasPendingOps,
  isConfirmed,
  isNetworkError,
  isUuid,
  markSent,
  markStalled,
  parseQueue,
  pendingCount,
  pruneConfirmed,
  purgeStale,
  queueKey,
  recordFailure,
  removeOp,
  updateStoredQueue,
  type ShoppingOp,
} from "./shopping-queue.ts";

const item = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  householdId: "h",
  name: id,
  category: null,
  url: null,
  quantity: 1,
  checked: false,
  addedById: null,
  createdAt: new Date(0),
  ...over,
});

const add = (id: string, opId = `op-${id}`): Extract<ShoppingOp, { type: "add" }> => ({
  opId,
  type: "add",
  raw: id,
  item: { id, name: id, url: null, category: null, addedById: "u1", createdAt: "2026-01-01T00:00:00.000Z" },
});

const memoryStorage = (initial: Record<string, string> = {}) => {
  const data = { ...initial };
  return {
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => void (data[k] = v),
  };
};

test("applyOps shows a queued add with its adder and a real date", () => {
  const [row] = applyOps([], [add("milk")]);
  assert.equal(row.name, "milk");
  assert.equal(row.addedById, "u1");
  assert.equal(row.checked, false);
  assert.ok(row.createdAt instanceof Date);
});

test("applyOps does not duplicate an add the server already has", () => {
  assert.equal(applyOps([item("milk")], [add("milk")]).length, 1);
});

test("applyOps applies ops in order: add, tick, then delete", () => {
  const ops: ShoppingOp[] = [add("milk"), { opId: "2", type: "check", id: "milk", checked: true }];
  assert.equal(applyOps([], ops)[0].checked, true);
  assert.equal(applyOps([], [...ops, { opId: "3", type: "delete", id: "milk" }]).length, 0);
});

test("clear removes only the listed ids that are still bought", () => {
  const items = [
    item("a", { checked: true }),
    item("b", { checked: true }),
    item("c", { checked: false }),
  ];
  const out = applyOps(items, [{ opId: "1", type: "clear", ids: ["a", "c"] }]);
  assert.deepEqual(out.map((i) => i.id), ["b", "c"]);
});

test("applyOps leaves the input untouched", () => {
  const items = [item("a")];
  applyOps(items, [{ opId: "1", type: "check", id: "a", checked: true }]);
  assert.equal(items[0].checked, false);
});

test("appendOp ignores an op it already has", () => {
  const ops = appendOp([], add("a"));
  assert.equal(appendOp(ops, add("a")), ops);
});

test("markSent, markStalled, recordFailure and removeOp", () => {
  let ops: ShoppingOp[] = [add("a"), add("b")];
  ops = markStalled(ops, "op-a");
  assert.equal(ops[0].stalled, true);
  ops = recordFailure(recordFailure(ops, "op-a"), "op-a");
  assert.equal(ops[0].attempts, 2);
  assert.ok(MAX_ATTEMPTS > 2);
  ops = markSent(ops, "op-a", 100);
  assert.equal(ops[0].sent, 100);
  assert.equal(ops[0].stalled, undefined);
  assert.equal(ops[0].attempts, undefined);
  assert.equal(pendingCount(ops), 1);
  assert.deepEqual(removeOp(ops, "op-b").map((o) => o.opId), ["op-a"]);
  assert.equal(markSent(ops, "missing", 1), ops);
});

test("isConfirmed checks each op against the server's items", () => {
  const items = [item("a", { checked: true })];
  assert.equal(isConfirmed(add("a"), items), true);
  assert.equal(isConfirmed(add("z"), items), false);
  assert.equal(isConfirmed({ opId: "1", type: "check", id: "a", checked: true }, items), true);
  assert.equal(isConfirmed({ opId: "1", type: "check", id: "a", checked: false }, items), false);
  assert.equal(isConfirmed({ opId: "1", type: "delete", id: "a" }, items), false);
  assert.equal(isConfirmed({ opId: "1", type: "delete", id: "z" }, items), true);
  assert.equal(isConfirmed({ opId: "1", type: "clear", ids: ["a"] }, items), false);
  assert.equal(isConfirmed({ opId: "1", type: "clear", ids: ["z"] }, items), true);
});

test("pruneConfirmed only drops acknowledged ops the data confirms", () => {
  const ops: ShoppingOp[] = [
    { ...add("a"), sent: 1 },
    { ...add("b"), sent: 1 },
    add("c"),
  ];
  const out = pruneConfirmed(ops, [item("a"), item("c")]);
  assert.deepEqual(out.map((o) => o.opId), ["op-b", "op-c"]);
  assert.equal(pruneConfirmed(out, []), out);
});

test("purgeStale drops acknowledged ops past their window and nothing else", () => {
  const ops: ShoppingOp[] = [{ ...add("a"), sent: 0 }, { ...add("b"), sent: 50_000 }, add("c")];
  assert.deepEqual(purgeStale(ops, SENT_TTL_MS + 1).map((o) => o.opId), ["op-b", "op-c"]);
  assert.equal(purgeStale(ops, 10), ops);
});

test("parseQueue survives junk and keeps well-formed ops", () => {
  assert.deepEqual(parseQueue(null), []);
  assert.deepEqual(parseQueue("not json"), []);
  assert.deepEqual(parseQueue('{"a":1}'), []);
  const ops = parseQueue(JSON.stringify([add("a"), { type: "bogus", opId: "x" }, null, "str"]));
  assert.deepEqual(ops.map((o) => o.opId), ["op-a"]);
});

test("updateStoredQueue builds on what is in storage, so two writers merge", () => {
  const key = queueKey("u1");
  const storage = memoryStorage();
  updateStoredQueue(storage, key, (ops) => appendOp(ops, add("a")));
  // Another tab writes between this tab's read and write: each change starts from storage.
  updateStoredQueue(storage, key, (ops) => appendOp(ops, add("b")));
  assert.deepEqual(parseQueue(storage.getItem(key)).map((o) => o.opId), ["op-a", "op-b"]);
  assert.equal(updateStoredQueue(storage, key, (ops) => ops), null);
});

test("queues are kept per user", () => {
  assert.notEqual(queueKey("u1"), queueKey("u2"));
});

test("hasPendingOps ignores acknowledged ops", () => {
  const key = queueKey("u1");
  const store = (ops: ShoppingOp[]) => memoryStorage({ [key]: JSON.stringify(ops) });
  assert.equal(hasPendingOps(store([add("a")]), key), true);
  assert.equal(hasPendingOps(store([{ ...add("a"), sent: 1 }]), key), false);
  assert.equal(hasPendingOps(store([]), key), false);
  assert.equal(hasPendingOps(memoryStorage(), key), false);
});

test("isNetworkError tells a dropped connection from a server error", () => {
  assert.equal(isNetworkError(new TypeError("Failed to fetch"), true), true);
  assert.equal(isNetworkError(new Error("Load failed"), true), true);
  assert.equal(isNetworkError(new Error("boom"), true), false);
  assert.equal(isNetworkError(new Error("boom"), false), true);
});

test("isUuid", () => {
  assert.equal(isUuid("3f2b8c1e-5a4d-4b6e-9c1a-0d2e3f4a5b6c"), true);
  assert.equal(isUuid("nope"), false);
  assert.equal(isUuid(undefined), false);
});
