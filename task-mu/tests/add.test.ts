// Person A's tests.  Run with:  npm run test:a
import { test } from "node:test";
import assert from "node:assert/strict";
import { TodoManager } from "../src/todo";

test("add() creates a todo with id 1, done=false, priority medium", () => {
  const m = new TodoManager();
  const t = m.add("Buy milk");
  assert.equal(t.id, 1);
  assert.equal(t.title, "Buy milk");
  assert.equal(t.done, false);
  assert.equal(t.priority, "medium");
});

test("add() accepts a priority", () => {
  const m = new TodoManager();
  assert.equal(m.add("Pay rent", "high").priority, "high");
});

test("add() gives every todo a new id", () => {
  const m = new TodoManager();
  const a = m.add("one");
  const b = m.add("two");
  assert.equal(b.id, a.id + 1);
});

test("add() trims spaces around the title", () => {
  const m = new TodoManager();
  assert.equal(m.add("  walk dog  ").title, "walk dog");
});

test("add() throws when the title is empty or only spaces", () => {
  const m = new TodoManager();
  assert.throws(() => m.add(""), /empty/i);
  assert.throws(() => m.add("   "), /empty/i);
});

test("add() really stores the todo", () => {
  const m = new TodoManager();
  m.add("stored");
  assert.equal(m.dump().length, 1);
});

test("addMany() adds every title and returns the new todos", () => {
  const m = new TodoManager();
  const created = m.addMany(["a", "b", "c"]);
  assert.equal(created.length, 3);
  assert.deepEqual(created.map((t) => t.id), [1, 2, 3]);
  assert.equal(m.dump().length, 3);
});

test("addMany() skips blank titles instead of crashing", () => {
  const m = new TodoManager();
  const created = m.addMany(["a", "   ", "b", ""]);
  assert.equal(created.length, 2);
});

test("addMany() with an empty list returns an empty list", () => {
  const m = new TodoManager();
  assert.deepEqual(m.addMany([]), []);
});
