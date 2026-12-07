import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

export function createTaskRepository(databasePath = "data/tasks.db") {
  const absolutePath = resolve(databasePath);
  mkdirSync(dirname(absolutePath), { recursive: true });

  const database = new DatabaseSync(absolutePath);

  database.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
      completed INTEGER NOT NULL DEFAULT 0 CHECK (completed IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
    );
  `);

  const listStatement = database.prepare(`
    SELECT id, title, completed, created_at AS createdAt
    FROM tasks
    ORDER BY completed ASC, created_at DESC, id DESC
  `);
  const createStatement = database.prepare(
    "INSERT INTO tasks (title) VALUES (?)",
  );
  const toggleStatement = database.prepare(`
    UPDATE tasks
    SET completed = CASE completed WHEN 0 THEN 1 ELSE 0 END
    WHERE id = ?
  `);
  const updateStatement = database.prepare(
    "UPDATE tasks SET title = ? WHERE id = ?",
  );
  const deleteStatement = database.prepare("DELETE FROM tasks WHERE id = ?");
  const pingStatement = database.prepare("SELECT 1 AS ok");

  return {
    path: absolutePath,

    list() {
      return listStatement.all().map((task) => ({
        ...task,
        completed: task.completed === 1,
      }));
    },

    create(title) {
      const result = createStatement.run(title);
      return Number(result.lastInsertRowid);
    },

    toggle(id) {
      return Number(toggleStatement.run(id).changes);
    },

    update(id, title) {
      return Number(updateStatement.run(title, id).changes);
    },

    remove(id) {
      return Number(deleteStatement.run(id).changes);
    },

    ping() {
      return pingStatement.get().ok === 1;
    },

    close() {
      database.close();
    },
  };
}
