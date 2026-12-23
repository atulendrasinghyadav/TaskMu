import { useRef, useState } from "react";
import { TodoManager, type Priority, type Todo, type TodoFilter } from "./todo";

function App() {
  // Keep a single TodoManager instance across renders
  const managerRef = useRef<TodoManager>(new TodoManager());
  const manager = managerRef.current;

  // UI state
  const [todos, setTodos] = useState<Todo[]>(() => manager.getAll());
  const [title, setTitle] = useState("");
  const [bulkTitles, setBulkTitles] = useState("");
  const [priority, setPriority] = useState<Priority>("medium");
  const [search, setSearch] = useState("");
  const [filterPriority, setFilterPriority] = useState<Priority | "all">("all");
  const [filterDone, setFilterDone] = useState<"all" | "active" | "done">(
    "all",
  );
  const [error, setError] = useState("");

  // Refresh the visible list using Person B's filter()
  const refresh = (
    nextSearch = search,
    nextPriority = filterPriority,
    nextDone = filterDone,
  ) => {
    const options: TodoFilter = {};
    if (nextSearch.trim()) options.search = nextSearch;
    if (nextPriority !== "all") options.priority = nextPriority;
    if (nextDone === "active") options.done = false;
    if (nextDone === "done") options.done = true;
    setTodos(manager.filter(options));
  };

  // --- Person A: add & addMany ---
  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      manager.add(title, priority);
      setTitle("");
      setError("");
      refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add todo");
    }
  };

  const handleAddMany = () => {
    const list = bulkTitles.split(",");
    manager.addMany(list, priority);
    setBulkTitles("");
    refresh();
  };

  // --- Person C: toggle, update, remove, bulk actions ---
  const handleToggle = (id: number) => {
    manager.toggle(id);
    refresh();
  };

  const handleRename = (id: number, currentTitle: string) => {
    const next = window.prompt("Edit todo title:", currentTitle);
    if (next !== null && next.trim()) {
      manager.update(id, { title: next.trim() });
      refresh();
    }
  };

  const handleRemove = (id: number) => {
    manager.remove(id);
    refresh();
  };

  const handleMarkAllDone = () => {
    manager.markAllDone();
    refresh();
  };

  const handleRemoveCompleted = () => {
    manager.removeCompleted();
    refresh();
  };

  const handleClearAll = () => {
    manager.clearAll();
    refresh();
  };

  return (
    <div
      style={{ maxWidth: 640, margin: "2rem auto", fontFamily: "sans-serif" }}
    >
      <h1>TaskMu Todo Manager</h1>

      {/* Person A: Add single todo */}
      <form
        onSubmit={handleAdd}
        style={{ display: "flex", gap: 8, marginBottom: 8 }}
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="New todo title..."
          style={{ flex: 1 }}
        />
        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value as Priority)}
        >
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
        <button type="submit">Add</button>
      </form>
      {error && <p style={{ color: "red", marginTop: 0 }}>{error}</p>}

      {/* Person A: Add multiple todos */}
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <input
          value={bulkTitles}
          onChange={(e) => setBulkTitles(e.target.value)}
          placeholder="Add many (comma-separated, e.g. Milk, Eggs, Bread)"
          style={{ flex: 1 }}
        />
        <button type="button" onClick={handleAddMany}>
          Add Many
        </button>
      </div>

      {/* Person B: Filter controls */}
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <input
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            refresh(e.target.value, filterPriority, filterDone);
          }}
          placeholder="Search..."
          style={{ flex: 1 }}
        />

    <select
          value={filterPriority}
          onChange={(e) => {
            const val = e.target.value as Priority | "all";
            setFilterPriority(val);
            refresh(search, val, filterDone);
          }}
        >
          <option value="all">All priorities</option>
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
        <select
          value={filterDone}
          onChange={(e) => {
            const val = e.target.value as "all" | "active" | "done";
            setFilterDone(val);
            refresh(search, filterPriority, val);
          }}
        >
          <option value="all">All</option>
          <option value="active">Active</option>
          <option value="done">Done</option>
        </select>
      </div>

      {/* Person C: Bulk actions */}
      <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
        <button type="button" onClick={handleMarkAllDone}>
          Mark All Done
        </button>
        <button type="button" onClick={handleRemoveCompleted}>
          Remove Completed
        </button>
        <button type="button" onClick={handleClearAll}>
          Clear All
        </button>
      </div>

      {/* Todo List */}
      <ul style={{ listStyle: "none", padding: 0 }}>
        {todos.length === 0 ? (
          <li>No todos found.</li>
        ) : (
          todos.map((todo) => (
            <li
              key={todo.id}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                padding: "6px 0",
                borderBottom: "1px solid #eee",
              }}
            >
              <input
                type="checkbox"
                checked={todo.done}
                onChange={() => handleToggle(todo.id)}
              />
              <span
                style={{
                  flex: 1,
                  textDecoration: todo.done ? "line-through" : "none",
                }}
              >
                {todo.title} <strong>[{todo.priority}]</strong>
              </span>
              <button
                type="button"
                onClick={() => handleRename(todo.id, todo.title)}
              >
                Edit
              </button>
              <button type="button" onClick={() => handleRemove(todo.id)}>
                Delete
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}

export default App;
