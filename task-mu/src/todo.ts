// ======================================================================
//  src/todo.ts  --  THE ONE SHARED FILE
//
//  Person A, B and C ALL edit this same file on different branches.
//  That is on purpose: it is how you will meet merge conflicts.
//
//  RULES
//   1. Only write code at the ">>> ADD YOUR ... BELOW THIS LINE <<<" markers.
//   2. Do NOT delete or move the marker lines. Do not reformat the file.
//   3. Do NOT copy code from your teammates. Build your own part.
// ======================================================================

// ---------- 1. SHARED TYPES ------------------------------------------

// A "union type": a Priority can only be one of these three strings.
export type Priority = "low" | "medium" | "high";

// An "interface": describes the shape of one todo item.
export interface Todo {
  id: number;
  title: string;
  done: boolean;
  priority: Priority;
}

// >>> ADD YOUR NEW TYPES BELOW THIS LINE <<<
//   B: TodoFilter  (see your task card)
//   C: TodoUpdate  (see your task card)
export interface TodoFilter {
  done?: boolean;
  priority?: Priority;
  search?: string;
}

export interface TodoUpdate {
  title?: string;
  done?: boolean;
  priority?: Priority;
}


// ---------- 2. PROGRESS TRACKER --------------------------------------
// When your feature is finished, edit THIS line and add your feature name.
//   A -> "add"     B -> "filter"     C -> "update-delete"
// (Yes, all three of you edit the same line. Expect a conflict!)
export const FEATURES_DONE: string[] = ["starter", "add", "filter", "update-delete"];


// ---------- 3. THE TODO MANAGER --------------------------------------
export class TodoManager {
  // "private" means only code inside this class can touch these.
  private todos: Todo[] = [];
  private nextId = 1;

  // ---- Helpers provided for you (do not edit) ----
  // Put ready-made todos into the manager. Used by the tests so that
  // B and C can test their code without waiting for A's add().
  seed(items: Todo[]): void {
    this.todos = items.map((t) => ({ ...t }));
    const biggest = this.todos.reduce((max, t) => Math.max(max, t.id), 0);
    this.nextId = biggest + 1;
  }

  // Returns a copy of the list so tests can look inside.
  dump(): Todo[] {
    return this.todos.map((t) => ({ ...t }));
  }

  // >>> ADD YOUR METHODS BELOW THIS LINE <<<
  //   A: add(), addMany()
  //   B: getAll(), getById(), filter()
  //   C: update(), toggle(), remove(), removeCompleted(), markAllDone(), clearAll()
  //
  //   Start your block with   // ----- Person X: what you built -----
  //   End your block with     // ----- end of Person X -----
  //   (the end line keeps your code in one piece when Git merges it)

  // ----- Person A: add and addMany -----
  add(title: string, priority: Priority = "medium"): Todo {
    const trimmed = title.trim();
    if (!trimmed) {
      throw new Error("Title cannot be empty");
    }
    const todo: Todo = {
      id: this.nextId++,
      title: trimmed,
      done: false,
      priority,
    };
    this.todos.push(todo);
    return { ...todo };
  }

  addMany(titles: string[], priority: Priority = "medium"): Todo[] {
    const created: Todo[] = [];
    for (const title of titles) {
      if (title.trim()) {
        created.push(this.add(title, priority));
      }
    }
    return created;
  }
  // ----- end of Person A -----

  // ----- Person B: getAll, getById, and filter -----

  // ----- end of Person B -----

  // ----- Person C: update, toggle, remove, removeCompleted, markAllDone, clearAll -----
 
  // ----- end of Person C -----
}
