// Person B's tests.  Run with:  npm run test:b
import { test } from "node:test";
import assert from "node:assert/strict";
import { TodoManager, type Todo } from "../src/todo";

const sample: Todo[] = [
  { id: 1, title: "Buy milk", done: false, priority: "low" },
  { id: 2, title: "Pay rent", done: true, priority: "high" },
  { id: 3, title: "Call mom", done: false, priority: "high" },
  { id: 4, title: "Buy MILK again", done: true, priority: "medium" },
];

function managerWithSample(): TodoManager {
  const m = new TodoManager();
  m.seed(sample);
  return m;
}

test("getAll() returns every todo", () => {
  assert.equal(managerWithSample().getAll().length, 4);
});

test("getAll() returns a COPY, so changing it does not change the manager", () => {
  const m = managerWithSample();
  const list = m.getAll();
  list.pop();
  assert.equal(m.getAll().length, 4);
});

test("getById() finds a todo", () => {
  assert.equal(managerWithSample().getById(2)?.title, "Pay rent");
});

test("getById() returns undefined when nothing matches", () => {
  assert.equal(managerWithSample().getById(99), undefined);
});

test("filter() with no options returns everything", () => {
  assert.equal(managerWithSample().filter().length, 4);
  assert.equal(managerWithSample().filter({}).length, 4);
});

test("filter({ done: true }) returns only finished todos", () => {
  const ids = managerWithSample().filter({ done: true }).map((t) => t.id);
  assert.deepEqual(ids, [2, 4]);
});

test("filter({ done: false }) returns only unfinished todos", () => {
  const ids = managerWithSample().filter({ done: false }).map((t) => t.id);
  assert.deepEqual(ids, [1, 3]);
});

test("filter({ priority }) matches the priority", () => {
  const ids = managerWithSample().filter({ priority: "high" }).map((t) => t.id);
  assert.deepEqual(ids, [2, 3]);
});

test("filter({ search }) ignores upper/lower case", () => {
  const ids = managerWithSample().filter({ search: "milk" }).map((t) => t.id);
  assert.deepEqual(ids, [1, 4]);
});

test("filter() can combine several options", () => {
  const result = managerWithSample().filter({ done: false, priority: "high" });
  assert.deepEqual(result.map((t) => t.id), [3]);
});
