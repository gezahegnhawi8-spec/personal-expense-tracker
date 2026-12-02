const path = require("path");
const { DatabaseSync } = require("node:sqlite");

// Open or create the SQLite database file inside the backend folder
const dbPath = path.join(__dirname, "budget.db");
const db = new DatabaseSync(dbPath);

// Create tables if they do not exist yet
db.exec(`
  CREATE TABLE IF NOT EXISTS settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    budget REAL NOT NULL DEFAULT 0,
    currency TEXT NOT NULL DEFAULT 'ETB',
    lock_hash TEXT
  );

  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    title TEXT NOT NULL,
    category TEXT NOT NULL,
    amount REAL NOT NULL
  );
`);

// Add lock_hash column if upgrading an existing budget.db
const settingsColumns = db.prepare("PRAGMA table_info(settings)").all();
if (!settingsColumns.some((col) => col.name === "lock_hash")) {
  db.exec("ALTER TABLE settings ADD COLUMN lock_hash TEXT;");
}

// Ensure the single settings row always exists with default values
db.exec(`
  INSERT OR IGNORE INTO settings (id, budget, currency)
  VALUES (1, 0, 'ETB');
`);

module.exports = db;

