import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_ATTEMPTS,
  SENT_TTL_MS,
  appendOp,
  applyOps,
  clampQuantity,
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

test("an add that merges sets the existing item's quantity instead of adding a line", () => {
  const merge = { ...add("milk-2"), mergeInto: { id: "milk", quantity: 2 } };
  const out = applyOps([item("milk")], [merge]);
  assert.equal(out.length, 1);
  assert.equal(out[0].quantity, 2);
  // Idempotent: applying it again over the same data gives the same answer.
  assert.equal(applyOps(out, [merge])[0].quantity, 2);
});

test("an add that merges into an item that has gone is added as a new line", () => {
  const merge = { ...add("milk-2"), mergeInto: { id: "gone", quantity: 2 } };
  assert.equal(applyOps([], [merge]).length, 1);
});

test("quantity ops set an absolute, clamped value", () => {
  const set = (quantity: number): ShoppingOp => ({ opId: "q", type: "quantity", id: "a", quantity });
  assert.equal(applyOps([item("a")], [set(5)])[0].quantity, 5);
  assert.equal(applyOps([item("a")], [set(500)])[0].quantity, 99);
  assert.equal(applyOps([item("a")], [set(0)])[0].quantity, 1);
});

test("a merge or quantity op is confirmed once the item has that quantity", () => {
  const merge = { ...add("milk-2"), mergeInto: { id: "milk", quantity: 2 } };
  assert.equal(isConfirmed(merge, [item("milk", { quantity: 2 })]), true);
  assert.equal(isConfirmed(merge, [item("milk", { quantity: 1 })]), false);
  const set: ShoppingOp = { opId: "q", type: "quantity", id: "milk", quantity: 3 };
  assert.equal(isConfirmed(set, [item("milk", { quantity: 3 })]), true);
  assert.equal(isConfirmed(set, [item("milk", { quantity: 2 })]), false);
});

test("clampQuantity rounds and bounds", () => {
  assert.equal(clampQuantity(2.6), 3);
  assert.equal(clampQuantity(-4), 1);
  assert.equal(clampQuantity(Number.NaN), 1);
  assert.equal(clampQuantity(99.4), 99);
});

const move = (id: string, category: string | null): ShoppingOp => ({
  opId: `cat-${id}`,
  type: "category",
  id,
  category,
});

test("a category op moves the item, and null puts it back in Other", () => {
  assert.equal(applyOps([item("a")], [move("a", "Dairy")])[0].category, "Dairy");
  assert.equal(applyOps([item("a", { category: "Dairy" })], [move("a", null)])[0].category, null);
});

test("a category op applies to an offline add that is still queued", () => {
  assert.equal(applyOps([], [add("milk"), move("milk", "Dairy")])[0].category, "Dairy");
});

test("a category op is confirmed once the item has that category", () => {
  assert.equal(isConfirmed(move("a", "Dairy"), [item("a", { category: "Dairy" })]), true);
  assert.equal(isConfirmed(move("a", "Dairy"), [item("a")]), false);
  assert.equal(isConfirmed(move("a", null), [item("a")]), true);
  assert.equal(isConfirmed(move("a", null), [item("a", { category: "Dairy" })]), false);
});

test("parseQueue keeps a category op", () => {
  assert.deepEqual(parseQueue(JSON.stringify([move("a", null)])), [move("a", null)]);
});

test("an add followed by a quantity op shows and confirms the quantity", () => {
  const set: ShoppingOp = { opId: "q", type: "quantity", id: "milk", quantity: 2 };
  const ops: ShoppingOp[] = [{ ...add("milk"), sent: 1 }, { ...set, sent: 1 }];
  assert.equal(applyOps([], ops)[0].quantity, 2);
  // The server has the add but not yet the quantity: only the add is forgotten.
  const added = [item("milk")];
  assert.deepEqual(pruneConfirmed(ops, added), [ops[1]]);
  assert.equal(applyOps(added, pruneConfirmed(ops, added))[0].quantity, 2);
  assert.deepEqual(pruneConfirmed(ops, [item("milk", { quantity: 2 })]), []);
});
