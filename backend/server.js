const path = require("path");
const crypto = require("crypto");
const express = require("express");
const db = require("./db");

const app = express();
const PORT = process.env.PORT || 3000;
const ALLOWED_CATEGORIES = new Set(["Food", "Bills", "Transport", "Study", "Other"]);

// In-memory unlock session tokens (cleared when the server restarts or user locks)
const activeTokens = new Set();

// Parse incoming JSON request bodies
app.use(express.json());

// Allow cross-origin requests in case the frontend is opened directly from file://
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-lock-token");
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

// Prevent direct HTTP access to backend source or database files
app.use("/backend", (req, res) => {
  res.status(404).json({ error: "Not found" });
});

// Serve the frontend files (index.html, styles.css, app.js, manifest.json, sw.js, icons/)
app.use(express.static(path.join(__dirname, "..")));

// Hash a PIN/password with a random salt using Node's built-in scrypt
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 32).toString("hex");
  return `${salt}:${derived}`;
}

// Verify a plain PIN/password against a stored salt:hash value
function verifyStoredHash(password, storedHash) {
  const [salt, expectedHex] = String(storedHash).split(":");
  if (!salt || !expectedHex) return false;

  const actual = crypto.scryptSync(password, salt, 32);
  const expected = Buffer.from(expectedHex, "hex");
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

// Read whether local lock is configured via environment variable or SQLite
function getLockConfig() {
  const envPassword = process.env.LOCK_PASSWORD;
  if (typeof envPassword === "string" && envPassword.length > 0) {
    return { lockEnabled: true, envManaged: true, envPassword, storedHash: null };
  }

  const row = db.prepare("SELECT lock_hash FROM settings WHERE id = 1").get();
  const storedHash = row && row.lock_hash ? row.lock_hash : null;
  return {
    lockEnabled: Boolean(storedHash),
    envManaged: false,
    envPassword: null,
    storedHash
  };
}

// Check if the current request carries a valid unlock token
function isRequestUnlocked(req) {
  const token = req.get("x-lock-token");
  return Boolean(token && activeTokens.has(token));
}

// Middleware to protect budget and expense routes when local lock is enabled
function requireUnlocked(req, res, next) {
  const { lockEnabled } = getLockConfig();
  if (!lockEnabled || isRequestUnlocked(req)) {
    return next();
  }
  return res.status(401).json({ error: "Tracker is locked. Enter your PIN/password.", locked: true });
}

// Validate expense fields shared by POST and PUT routes
function parseExpenseInput(body) {
  const date = typeof body.date === "string" ? body.date.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const category = typeof body.category === "string" ? body.category.trim() : "";
  const amount = Number(body.amount);

  if (!date || !title || !ALLOWED_CATEGORIES.has(category) || !Number.isFinite(amount) || amount <= 0) {
    return null;
  }
  return { date, title, category, amount };
}

// GET /api/lock/status - check if lock is enabled and whether this session is unlocked
app.get("/api/lock/status", (req, res) => {
  try {
    const { lockEnabled, envManaged } = getLockConfig();
    res.json({
      lockEnabled,
      envManaged,
      unlocked: !lockEnabled || isRequestUnlocked(req)
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to check lock status." });
  }
});

// POST /api/lock/unlock - verify PIN/password and return an unlock token
app.post("/api/lock/unlock", (req, res) => {
  const password = typeof req.body.password === "string" ? req.body.password : "";
  const config = getLockConfig();

  if (!config.lockEnabled) {
    return res.json({ unlocked: true, token: null });
  }

  let matches = false;
  if (config.envManaged) {
    const a = Buffer.from(password);
    const b = Buffer.from(config.envPassword);
    matches = a.length === b.length && crypto.timingSafeEqual(a, b);
  } else {
    matches = verifyStoredHash(password, config.storedHash);
  }

  if (!matches) {
    return res.status(401).json({ error: "Incorrect PIN or password." });
  }

  const token = crypto.randomBytes(24).toString("hex");
  activeTokens.add(token);
  res.json({ unlocked: true, token });
});

// POST /api/lock/lock - lock the current session immediately
app.post("/api/lock/lock", (req, res) => {
  const token = req.get("x-lock-token");
  if (token) {
    activeTokens.delete(token);
  }
  res.json({ locked: true });
});

// PUT /api/lock - set, change, or remove the local PIN/password in SQLite
app.put("/api/lock", requireUnlocked, (req, res) => {
  const config = getLockConfig();
  if (config.envManaged) {
    return res.status(400).json({
      error: "Lock password is managed by the LOCK_PASSWORD environment variable."
    });
  }

  const password = typeof req.body.password === "string" ? req.body.password.trim() : "";

  try {
    if (!password) {
      db.prepare("UPDATE settings SET lock_hash = NULL WHERE id = 1").run();
      activeTokens.clear();
      return res.json({ lockEnabled: false, token: null });
    }

    if (password.length < 4) {
      return res.status(400).json({ error: "PIN/password must be at least 4 characters." });
    }

    const hash = hashPassword(password);
    db.prepare("UPDATE settings SET lock_hash = ? WHERE id = 1").run(hash);

    // Issue a fresh token so the user stays unlocked right after setting a PIN
    activeTokens.clear();
    const token = crypto.randomBytes(24).toString("hex");
    activeTokens.add(token);
    res.json({ lockEnabled: true, token });
  } catch (err) {
    res.status(500).json({ error: "Failed to update local lock." });
  }
});

// GET /api/state - load saved budget, currency, and all expenses
app.get("/api/state", requireUnlocked, (req, res) => {
  try {
    const settings = db
      .prepare("SELECT budget, currency FROM settings WHERE id = 1")
      .get();

    const expenses = db
      .prepare("SELECT id, date, title, category, amount FROM expenses ORDER BY date DESC, id DESC")
      .all();

    res.json({
      budget: settings ? settings.budget : 0,
      currency: settings ? settings.currency : "ETB",
      expenses
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to load state from database." });
  }
});

// PUT /api/budget - update monthly budget and currency
app.put("/api/budget", requireUnlocked, (req, res) => {
  const budget = Number(req.body.budget);
  const currency = typeof req.body.currency === "string" ? req.body.currency.trim() : "";

  if (!Number.isFinite(budget) || budget < 0) {
    return res.status(400).json({ error: "Budget must be a valid non-negative number." });
  }

  if (!currency) {
    return res.status(400).json({ error: "Currency is required." });
  }

  try {
    db.prepare("UPDATE settings SET budget = ?, currency = ? WHERE id = 1").run(budget, currency);
    res.json({ budget, currency });
  } catch (err) {
    res.status(500).json({ error: "Failed to update budget." });
  }
});

// POST /api/expenses - add a new expense row
app.post("/api/expenses", requireUnlocked, (req, res) => {
  const parsed = parseExpenseInput(req.body);
  if (!parsed) {
    return res.status(400).json({ error: "Please provide a valid date, title, category, and amount." });
  }

  try {
    const result = db
      .prepare("INSERT INTO expenses (date, title, category, amount) VALUES (?, ?, ?, ?)")
      .run(parsed.date, parsed.title, parsed.category, parsed.amount);

    res.status(201).json({
      id: Number(result.lastInsertRowid),
      ...parsed
    });
  } catch (err) {
    res.status(500).json({ error: "Failed to save expense." });
  }
});

// PUT /api/expenses/:id - update an existing expense row
app.put("/api/expenses/:id", requireUnlocked, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "Invalid expense ID." });
  }

  const parsed = parseExpenseInput(req.body);
  if (!parsed) {
    return res.status(400).json({ error: "Please provide a valid date, title, category, and amount." });
  }

  try {
    const result = db
      .prepare("UPDATE expenses SET date = ?, title = ?, category = ?, amount = ? WHERE id = ?")
      .run(parsed.date, parsed.title, parsed.category, parsed.amount, id);

    if (result.changes === 0) {
      return res.status(404).json({ error: "Expense not found." });
    }

    res.json({ id, ...parsed });
  } catch (err) {
    res.status(500).json({ error: "Failed to update expense." });
  }
});

// DELETE /api/expenses/:id - delete an expense row by id
app.delete("/api/expenses/:id", requireUnlocked, (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ error: "Invalid expense ID." });
  }

  try {
    const result = db.prepare("DELETE FROM expenses WHERE id = ?").run(id);
    if (result.changes === 0) {
      return res.status(404).json({ error: "Expense not found." });
    }
    res.json({ deletedId: id });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete expense." });
  }
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
