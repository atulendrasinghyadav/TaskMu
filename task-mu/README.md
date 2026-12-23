# Todo Git Lab

A team exercise: build a small **Todo manager in TypeScript** while practising
**Git branches, pull requests and merge conflicts**.

| Person | Branch | Feature | Test command |
|---|---|---|---|
| A | `feature/add-items` | `add`, `addMany` | `npm run test:a` |
| B | `feature/get-filter` | `getAll`, `getById`, `filter` | `npm run test:b` |
| C | `feature/update-delete` | `update`, `toggle`, `remove`, `removeCompleted`, `markAllDone`, `clearAll` | `npm run test:c` |
| D | `main` | Merges the pull requests and **resolves the conflicts** | `npm test` |

## Quick start
```bash
git clone <your-repo-url>
cd todo-git-lab
npm install
npm test          # everything is red at the start. That is expected.
npm start         # runs src/index.ts
```
Requires Node.js 20 or newer.

## Where to write code
Everything happens in **`src/todo.ts`** (and a demo line in `src/index.ts`).
Look for the lines that say `>>> ADD YOUR ... BELOW THIS LINE <<<`.

Read the full step-by-step guide (PDF) before you start.

## Useful commands
| Command | What it does |
|---|---|
| `npm run check` | TypeScript type-check (finds mistakes without running) |
| `npm test` | Runs all tests |
| `npm run test:a` / `test:b` / `test:c` | Runs only your tests |
| `npm start` | Runs the demo program |
