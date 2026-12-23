// Person C's tests.  Run with:  npm run test:c
import { test } from "node:test";
import assert from "node:assert/strict";
import { TodoManager, type Todo } from "../src/todo";

function sample(): Todo[] {
  return [
    { id: 1, title: "Buy milk", done: false, priority: "low" },
    { id: 2, title: "Pay rent", done: true, priority: "high" },
    { id: 3, title: "Call mom", done: false, priority: "medium" },
  ];
}

function managerWithSample(): TodoManager {
  const m = new TodoManager();
  m.seed(sample());
  return m;
}

test("update() changes only the fields you pass", () => {
  const m = managerWithSample();
  const updated = m.update(1, { title: "Buy oat milk", priority: "high" });
  assert.equal(updated.title, "Buy oat milk");
  assert.equal(updated.priority, "high");
  assert.equal(updated.done, false); // untouched
  assert.equal(m.dump()[0]?.title, "Buy oat milk");
});

test("update() throws when the id does not exist", () => {
  assert.throws(() => managerWithSample().update(99, { done: true }), /not found/i);
});

test("toggle() flips done in both directions", () => {
  const m = managerWithSample();
  assert.equal(m.toggle(1).done, true);
  assert.equal(m.toggle(1).done, false);
});

test("toggle() throws when the id does not exist", () => {
  assert.throws(() => managerWithSample().toggle(99), /not found/i);
});

test("remove() deletes one todo and returns true", () => {
  const m = managerWithSample();
  assert.equal(m.remove(2), true);
  assert.deepEqual(m.dump().map((t) => t.id), [1, 3]);
});

test("remove() returns false when nothing was deleted", () => {
  const m = managerWithSample();
  assert.equal(m.remove(99), false);
  assert.equal(m.dump().length, 3);
});

test("removeCompleted() deletes finished todos and returns how many", () => {
  const m = managerWithSample();
  assert.equal(m.removeCompleted(), 1);
  assert.deepEqual(m.dump().map((t) => t.id), [1, 3]);
});

test("markAllDone() finishes everything and returns how many CHANGED", () => {
  const m = managerWithSample();
  assert.equal(m.markAllDone(), 2); // todo 2 was already done
  assert.ok(m.dump().every((t) => t.done));
});

test("clearAll() empties the list", () => {
  const m = managerWithSample();
  m.clearAll();
  assert.equal(m.dump().length, 0);
});
