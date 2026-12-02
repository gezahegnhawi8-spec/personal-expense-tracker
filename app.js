// Use relative /api when served by Express, or localhost fallback for file://
const API_BASE =
  window.location.protocol === "file:" ? "http://localhost:3000/api" : "/api";
const TOKEN_STORAGE_KEY = "expense_tracker_lock_token";

// Inkberry and Peach colors for each category in the offline chart
const CATEGORY_LIST = ["Food", "Bills", "Transport", "Study", "Other"];
const CATEGORY_COLORS = {
  Food: "#FF9E80",
  Bills: "#5D3A5D",
  Transport: "#FFCBA4",
  Study: "#8E5B8E",
  Other: "#E5A998"
};

// Main layout and lock screen elements
const appContainer = document.getElementById("app-container");
const lockScreen = document.getElementById("lock-screen");
const unlockForm = document.getElementById("unlock-form");
const unlockPasswordInput = document.getElementById("unlock-password");
const unlockError = document.getElementById("unlock-error");

// Header lock controls and lock settings modal elements
const openLockSettingsBtn = document.getElementById("open-lock-settings-btn");
const lockNowBtn = document.getElementById("lock-now-btn");
const lockSettingsModal = document.getElementById("lock-settings-modal");
const closeLockModalBtn = document.getElementById("close-lock-modal");
const cancelLockBtn = document.getElementById("cancel-lock-btn");
const lockSettingsForm = document.getElementById("lock-settings-form");
const lockSettingsNote = document.getElementById("lock-settings-note");
const newLockPasswordInput = document.getElementById("new-lock-password");
const lockSettingsFeedback = document.getElementById("lock-settings-feedback");
const disableLockBtn = document.getElementById("disable-lock-btn");
const saveLockBtn = document.getElementById("save-lock-btn");

// Budget and add-expense form elements
const budgetForm = document.getElementById("budget-form");
const budgetAmountInput = document.getElementById("budget-amount");
const currencySelect = document.getElementById("currency-select");
const budgetFeedback = document.getElementById("budget-feedback");

const expenseForm = document.getElementById("expense-form");
const expenseDateInput = document.getElementById("expense-date");
const expenseTitleInput = document.getElementById("expense-title");
const expenseCategoryInput = document.getElementById("expense-category");
const expenseAmountInput = document.getElementById("expense-amount");

// Top summary and progress bar elements
const totalBudgetDisplay = document.getElementById("total-budget-display");
const totalSpentDisplay = document.getElementById("total-spent-display");
const moneyLeftDisplay = document.getElementById("money-left-display");
const moneyLeftCard = document.getElementById("money-left-card");

const progressTrack = document.getElementById("progress-track");
const progressFill = document.getElementById("progress-fill");
const progressStatus = document.getElementById("progress-status");
const progressNote = document.getElementById("progress-note");

// Monthly summary & offline chart elements
const summaryMonthFilter = document.getElementById("summary-month-filter");
const monthTotalDisplay = document.getElementById("month-total-display");
const monthCountDisplay = document.getElementById("month-count-display");
const monthTopCategory = document.getElementById("month-top-category");
const spendingDonut = document.getElementById("spending-donut");
const donutCenterValue = document.getElementById("donut-center-value");
const categoryBreakdownList = document.getElementById("category-breakdown-list");

// Expense table elements
const categoryFilter = document.getElementById("category-filter");
const expenseTable = document.getElementById("expense-table");
const expenseList = document.getElementById("expense-list");
const emptyState = document.getElementById("empty-state");

// Edit expense modal elements
const editModal = document.getElementById("edit-modal");
const closeEditModalBtn = document.getElementById("close-edit-modal");
const cancelEditBtn = document.getElementById("cancel-edit-btn");
const editExpenseForm = document.getElementById("edit-expense-form");
const editExpenseIdInput = document.getElementById("edit-expense-id");
const editExpenseDateInput = document.getElementById("edit-expense-date");
const editExpenseCategoryInput = document.getElementById("edit-expense-category");
const editExpenseTitleInput = document.getElementById("edit-expense-title");
const editExpenseAmountInput = document.getElementById("edit-expense-amount");

// Application state synced with the backend SQLite database
let state = {
  budget: 0,
  currency: "ETB",
  expenses: []
};

let lockInfo = {
  lockEnabled: false,
  envManaged: false
};

// Read or save the unlock token for the current browser tab session
function getLockToken() {
  return sessionStorage.getItem(TOKEN_STORAGE_KEY) || "";
}

function setLockToken(token) {
  if (token) {
    sessionStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

// Helper for calling backend JSON endpoints with the unlock token header
async function apiRequest(path, options = {}) {
  const headers = {
    "Content-Type": "application/json",
    ...(options.headers || {})
  };

  const token = getLockToken();
  if (token) {
    headers["x-lock-token"] = token;
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && data.locked) {
      setLockToken("");
      showLockScreen();
    }
    throw new Error(data.error || "Request failed.");
  }
  return data;
}

// Show a brief status or error message in the budget form
function showFeedback(message, isError = false, target = budgetFeedback) {
  target.textContent = message;
  target.style.color = isError ? "var(--danger)" : "";

  if (!isError && message) {
    setTimeout(() => {
      if (target.textContent === message) {
        target.textContent = "";
      }
    }, 2500);
  }
}

// Show the lock screen and hide the tracker content
function showLockScreen() {
  appContainer.classList.add("hidden");
  lockScreen.classList.remove("hidden");
  unlockError.textContent = "";
  unlockPasswordInput.value = "";
  unlockPasswordInput.focus();
}

// Hide the lock screen and display the tracker
function showAppScreen() {
  lockScreen.classList.add("hidden");
  appContainer.classList.remove("hidden");
  lockNowBtn.classList.toggle("hidden", !lockInfo.lockEnabled);
}

// Format a number with the currently selected currency
function formatMoney(amount) {
  const formatted = Math.abs(amount).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  const sign = amount < 0 ? "-" : "";
  return `${sign}${state.currency} ${formatted}`;
}

// Format a YYYY-MM string into a readable month label (e.g. "Dec 2026")
function formatMonthLabel(monthKey) {
  if (monthKey === "ALL") return "All Months";
  const [year, month] = monthKey.split("-").map(Number);
  const dateObj = new Date(year, month - 1, 1);
  return dateObj.toLocaleDateString(undefined, { month: "short", year: "numeric" });
}

// Populate the month selector for the spending breakdown card
function populateMonthOptions() {
  const currentMonth = new Date().toISOString().slice(0, 7);
  const previousValue = summaryMonthFilter.value || currentMonth;

  const monthSet = new Set([currentMonth]);
  for (const item of state.expenses) {
    if (typeof item.date === "string" && item.date.length >= 7) {
      monthSet.add(item.date.slice(0, 7));
    }
  }

  const sortedMonths = Array.from(monthSet).sort((a, b) => b.localeCompare(a));
  summaryMonthFilter.innerHTML = "";

  for (const monthKey of sortedMonths) {
    const option = document.createElement("option");
    option.value = monthKey;
    option.textContent = formatMonthLabel(monthKey);
    summaryMonthFilter.appendChild(option);
  }

  const allOption = document.createElement("option");
  allOption.value = "ALL";
  allOption.textContent = "All Months";
  summaryMonthFilter.appendChild(allOption);

  if (previousValue === "ALL" || monthSet.has(previousValue)) {
    summaryMonthFilter.value = previousValue;
  } else {
    summaryMonthFilter.value = currentMonth;
  }
}

// Render summary cards and overall budget progress bar
function renderSummary() {
  const totalBudget = state.budget;
  const totalSpent = state.expenses.reduce((sum, item) => sum + item.amount, 0);
  const moneyLeft = totalBudget - totalSpent;

  totalBudgetDisplay.textContent = formatMoney(totalBudget);
  totalSpentDisplay.textContent = formatMoney(totalSpent);
  moneyLeftDisplay.textContent = formatMoney(moneyLeft);

  const isOverBudget = totalSpent > totalBudget && (totalBudget > 0 || totalSpent > 0);
  moneyLeftCard.classList.toggle("is-over", moneyLeft < 0);

  // Calculate percentage used
  let percentUsed = 0;
  if (totalBudget > 0) {
    percentUsed = (totalSpent / totalBudget) * 100;
  } else if (totalSpent > 0) {
    percentUsed = 100;
  }

  const barWidth = Math.min(percentUsed, 100);
  progressFill.style.width = `${barWidth}%`;
  progressTrack.setAttribute("aria-valuenow", Math.round(barWidth));

  // Update progress bar color and status text
  progressFill.classList.remove("is-warning", "is-over");
  progressStatus.classList.remove("is-over");

  if (isOverBudget) {
    progressFill.classList.add("is-over");
    progressStatus.classList.add("is-over");
    progressStatus.textContent =
      totalBudget > 0 ? `${percentUsed.toFixed(1)}% used (Over budget!)` : "Over budget!";
    progressNote.textContent = `You have exceeded your budget by ${formatMoney(totalSpent - totalBudget)}.`;
  } else if (totalBudget === 0) {
    progressStatus.textContent = "0% used";
    progressNote.textContent = "Set a monthly budget below to begin tracking.";
  } else {
    if (percentUsed >= 80) {
      progressFill.classList.add("is-warning");
    }
    progressStatus.textContent = `${percentUsed.toFixed(1)}% used`;
    progressNote.textContent = `${formatMoney(moneyLeft)} remaining in your monthly budget.`;
  }
}

// Draw the offline SVG donut chart and horizontal category bars
function renderBreakdown() {
  populateMonthOptions();
  const selectedMonth = summaryMonthFilter.value;

  const monthlyExpenses =
    selectedMonth === "ALL"
      ? state.expenses
      : state.expenses.filter((item) => item.date.startsWith(selectedMonth));

  const totalsByCategory = {};
  for (const cat of CATEGORY_LIST) {
    totalsByCategory[cat] = 0;
  }

  let monthTotal = 0;
  for (const item of monthlyExpenses) {
    const key = CATEGORY_LIST.includes(item.category) ? item.category : "Other";
    totalsByCategory[key] += item.amount;
    monthTotal += item.amount;
  }

  // Find the top spending category
  let topCategory = "—";
  let topAmount = 0;
  for (const cat of CATEGORY_LIST) {
    if (totalsByCategory[cat] > topAmount) {
      topAmount = totalsByCategory[cat];
      topCategory = cat;
    }
  }

  monthTotalDisplay.textContent = formatMoney(monthTotal);
  monthCountDisplay.textContent = String(monthlyExpenses.length);
  monthTopCategory.textContent = topAmount > 0 ? topCategory : "—";
  donutCenterValue.textContent = `${state.currency} ${monthTotal.toLocaleString(undefined, {
    maximumFractionDigits: 0
  })}`;

  // Draw pure inline SVG donut segments
  const svgNs = "http://www.w3.org/2000/svg";
  const radius = 58;
  const circumference = 2 * Math.PI * radius;
  spendingDonut.innerHTML = "";

  const baseRing = document.createElementNS(svgNs, "circle");
  baseRing.setAttribute("cx", "80");
  baseRing.setAttribute("cy", "80");
  baseRing.setAttribute("r", String(radius));
  baseRing.setAttribute("fill", "none");
  baseRing.setAttribute("stroke", "#FFE8DC");
  baseRing.setAttribute("stroke-width", "22");
  spendingDonut.appendChild(baseRing);

  if (monthTotal > 0) {
    let offset = 0;
    for (const cat of CATEGORY_LIST) {
      const value = totalsByCategory[cat];
      if (value <= 0) continue;

      const segmentLength = (value / monthTotal) * circumference;
      const slice = document.createElementNS(svgNs, "circle");
      slice.setAttribute("cx", "80");
      slice.setAttribute("cy", "80");
      slice.setAttribute("r", String(radius));
      slice.setAttribute("fill", "none");
      slice.setAttribute("stroke", CATEGORY_COLORS[cat]);
      slice.setAttribute("stroke-width", "22");
      slice.setAttribute("stroke-dasharray", `${segmentLength} ${circumference}`);
      slice.setAttribute("stroke-dashoffset", String(-offset));
      spendingDonut.appendChild(slice);

      offset += segmentLength;
    }
  }

  // Render horizontal category bars
  categoryBreakdownList.innerHTML = "";
  for (const cat of CATEGORY_LIST) {
    const amount = totalsByCategory[cat];
    const percent = monthTotal > 0 ? (amount / monthTotal) * 100 : 0;

    const row = document.createElement("div");
    row.className = "breakdown-row";

    const header = document.createElement("div");
    header.className = "breakdown-row-header";

    const catLabel = document.createElement("span");
    catLabel.className = "breakdown-cat-label";
    const dot = document.createElement("span");
    dot.className = "color-dot";
    dot.style.backgroundColor = CATEGORY_COLORS[cat];
    catLabel.append(dot, document.createTextNode(cat));

    const amountText = document.createElement("span");
    amountText.className = "breakdown-amounts";
    const strongAmount = document.createElement("strong");
    strongAmount.textContent = formatMoney(amount);
    amountText.append(strongAmount, document.createTextNode(` (${percent.toFixed(0)}%)`));

    header.append(catLabel, amountText);

    const track = document.createElement("div");
    track.className = "breakdown-track";
    const fill = document.createElement("div");
    fill.className = "breakdown-fill";
    fill.style.width = `${percent}%`;
    fill.style.backgroundColor = CATEGORY_COLORS[cat];
    track.appendChild(fill);

    row.append(header, track);
    categoryBreakdownList.appendChild(row);
  }
}

// Render the filtered list of expenses with Edit and Delete buttons
function renderExpenses() {
  const selectedCategory = categoryFilter.value;
  const filteredExpenses =
    selectedCategory === "All"
      ? state.expenses
      : state.expenses.filter((item) => item.category === selectedCategory);

  expenseList.innerHTML = "";

  if (filteredExpenses.length === 0) {
    expenseTable.classList.add("hidden");
    emptyState.classList.remove("hidden");
    emptyState.textContent =
      selectedCategory === "All"
        ? "No expenses recorded yet."
        : `No expenses found in "${selectedCategory}".`;
    return;
  }

  expenseTable.classList.remove("hidden");
  emptyState.classList.add("hidden");

  // Show newest expenses first
  const sorted = [...filteredExpenses].sort(
    (a, b) => b.date.localeCompare(a.date) || b.id - a.id
  );

  for (const expense of sorted) {
    const row = document.createElement("tr");

    const dateCell = document.createElement("td");
    dateCell.textContent = expense.date;

    const titleCell = document.createElement("td");
    titleCell.textContent = expense.title;

    const categoryCell = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = `category-badge category-${expense.category}`;
    badge.textContent = expense.category;
    categoryCell.appendChild(badge);

    const amountCell = document.createElement("td");
    amountCell.className = "align-right";
    amountCell.textContent = formatMoney(expense.amount);

    const actionCell = document.createElement("td");
    actionCell.className = "align-center";

    const actionWrap = document.createElement("div");
    actionWrap.className = "action-buttons";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-edit";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => openEditModal(expense));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-delete";
    deleteBtn.textContent = "Delete";
    deleteBtn.addEventListener("click", () => deleteExpense(expense.id));

    actionWrap.append(editBtn, deleteBtn);
    actionCell.appendChild(actionWrap);

    row.append(dateCell, titleCell, categoryCell, amountCell, actionCell);
    expenseList.appendChild(row);
  }
}

// Render summary cards, breakdown chart, and expense table
function renderAll() {
  renderSummary();
  renderBreakdown();
  renderExpenses();
}

// Open the Edit Expense modal pre-filled with the selected row
function openEditModal(expense) {
  editExpenseIdInput.value = String(expense.id);
  editExpenseDateInput.value = expense.date;
  editExpenseCategoryInput.value = expense.category;
  editExpenseTitleInput.value = expense.title;
  editExpenseAmountInput.value = String(expense.amount);
  editModal.classList.remove("hidden");
  editExpenseTitleInput.focus();
}

function closeEditModal() {
  editModal.classList.add("hidden");
}

// Open or close the Local Lock settings modal
function openLockSettingsModal() {
  lockSettingsFeedback.textContent = "";
  newLockPasswordInput.value = "";

  if (lockInfo.envManaged) {
    lockSettingsNote.textContent =
      "Local lock is currently managed by the LOCK_PASSWORD environment variable on the server.";
    newLockPasswordInput.disabled = true;
    saveLockBtn.classList.add("hidden");
    disableLockBtn.classList.add("hidden");
  } else {
    lockSettingsNote.textContent =
      "Protect this tracker on your computer with a local PIN or password (stored hashed in SQLite).";
    newLockPasswordInput.disabled = false;
    saveLockBtn.classList.remove("hidden");
    disableLockBtn.classList.toggle("hidden", !lockInfo.lockEnabled);
  }

  lockSettingsModal.classList.remove("hidden");
}

function closeLockSettingsModal() {
  lockSettingsModal.classList.add("hidden");
}

// Load saved budget and expenses from the backend API
async function loadStateFromBackend() {
  const data = await apiRequest("/state");
  state = {
    budget: typeof data.budget === "number" ? data.budget : 0,
    currency: data.currency || "ETB",
    expenses: Array.isArray(data.expenses) ? data.expenses : []
  };

  budgetAmountInput.value = state.budget > 0 ? state.budget : "";
  currencySelect.value = state.currency;
  renderAll();
}

// Delete an expense via the backend API
async function deleteExpense(id) {
  try {
    await apiRequest(`/expenses/${id}`, { method: "DELETE" });
    state.expenses = state.expenses.filter((item) => item.id !== id);
    renderAll();
  } catch (err) {
    showFeedback(err.message, true);
  }
}

// Save monthly budget and currency via the backend API
budgetForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const amount = parseFloat(budgetAmountInput.value);
  const currency = currencySelect.value || "ETB";
  if (Number.isNaN(amount) || amount < 0) return;

  try {
    const updated = await apiRequest("/budget", {
      method: "PUT",
      body: JSON.stringify({ budget: amount, currency })
    });

    state.budget = updated.budget;
    state.currency = updated.currency;
    renderAll();
    showFeedback("Budget saved.");
  } catch (err) {
    showFeedback(err.message, true);
  }
});

// Add a new expense via the backend API
expenseForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const date = expenseDateInput.value;
  const title = expenseTitleInput.value.trim();
  const category = expenseCategoryInput.value;
  const amount = parseFloat(expenseAmountInput.value);

  if (!date || !title || Number.isNaN(amount) || amount <= 0) return;

  try {
    const created = await apiRequest("/expenses", {
      method: "POST",
      body: JSON.stringify({ date, title, category, amount })
    });

    state.expenses.push(created);
    renderAll();

    // Clear title and amount while keeping the date handy
    expenseTitleInput.value = "";
    expenseAmountInput.value = "";
    expenseTitleInput.focus();
  } catch (err) {
    showFeedback(err.message, true);
  }
});

// Save edited expense via PUT /api/expenses/:id
editExpenseForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  const id = Number(editExpenseIdInput.value);
  const date = editExpenseDateInput.value;
  const category = editExpenseCategoryInput.value;
  const title = editExpenseTitleInput.value.trim();
  const amount = parseFloat(editExpenseAmountInput.value);

  if (!id || !date || !title || Number.isNaN(amount) || amount <= 0) return;

  try {
    const updated = await apiRequest(`/expenses/${id}`, {
      method: "PUT",
      body: JSON.stringify({ date, title, category, amount })
    });

    state.expenses = state.expenses.map((item) => (item.id === id ? updated : item));
    closeEditModal();
    renderAll();
  } catch (err) {
    showFeedback(err.message, true);
  }
});

// Handle unlocking from the Local Lock Screen
unlockForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  unlockError.textContent = "";

  try {
    const result = await apiRequest("/lock/unlock", {
      method: "POST",
      body: JSON.stringify({ password: unlockPasswordInput.value })
    });

    if (result.token) {
      setLockToken(result.token);
    }
    showAppScreen();
    await loadStateFromBackend();
  } catch (err) {
    unlockError.textContent = err.message;
  }
});

// Lock the tracker immediately when clicking "Lock Now"
lockNowBtn.addEventListener("click", async () => {
  try {
    await apiRequest("/lock/lock", { method: "POST" });
  } catch {
    // Ignore errors when locking locally
  }
  setLockToken("");
  showLockScreen();
});

// Save a new local PIN/password in SQLite
lockSettingsForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const password = newLockPasswordInput.value.trim();
  if (password.length < 4) {
    showFeedback("PIN/password must be at least 4 characters.", true, lockSettingsFeedback);
    return;
  }

  try {
    const result = await apiRequest("/lock", {
      method: "PUT",
      body: JSON.stringify({ password })
    });

    lockInfo.lockEnabled = Boolean(result.lockEnabled);
    setLockToken(result.token || "");
    lockNowBtn.classList.toggle("hidden", !lockInfo.lockEnabled);
    disableLockBtn.classList.toggle("hidden", !lockInfo.lockEnabled);
    newLockPasswordInput.value = "";
    showFeedback("Local lock PIN saved.", false, lockSettingsFeedback);
  } catch (err) {
    showFeedback(err.message, true, lockSettingsFeedback);
  }
});

// Disable the local PIN/password stored in SQLite
disableLockBtn.addEventListener("click", async () => {
  try {
    await apiRequest("/lock", {
      method: "PUT",
      body: JSON.stringify({ password: "" })
    });

    lockInfo.lockEnabled = false;
    setLockToken("");
    lockNowBtn.classList.add("hidden");
    disableLockBtn.classList.add("hidden");
    showFeedback("Local lock disabled.", false, lockSettingsFeedback);
  } catch (err) {
    showFeedback(err.message, true, lockSettingsFeedback);
  }
});

// Modal and filter event listeners
closeEditModalBtn.addEventListener("click", closeEditModal);
cancelEditBtn.addEventListener("click", closeEditModal);
editModal.addEventListener("click", (event) => {
  if (event.target === editModal) closeEditModal();
});

openLockSettingsBtn.addEventListener("click", openLockSettingsModal);
closeLockModalBtn.addEventListener("click", closeLockSettingsModal);
cancelLockBtn.addEventListener("click", closeLockSettingsModal);
lockSettingsModal.addEventListener("click", (event) => {
  if (event.target === lockSettingsModal) closeLockSettingsModal();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeEditModal();
    closeLockSettingsModal();
  }
});

categoryFilter.addEventListener("change", renderExpenses);
summaryMonthFilter.addEventListener("change", renderBreakdown);

// Check lock status first, then load initial data on page load
async function init() {
  expenseDateInput.value = new Date().toISOString().split("T")[0];

  try {
    const status = await apiRequest("/lock/status");
    lockInfo = {
      lockEnabled: Boolean(status.lockEnabled),
      envManaged: Boolean(status.envManaged)
    };

    if (lockInfo.lockEnabled && !status.unlocked) {
      showLockScreen();
      return;
    }

    showAppScreen();
    await loadStateFromBackend();
  } catch (err) {
    showAppScreen();
    renderAll();
    showFeedback("Could not connect to backend server.", true);
  }
}

// Register service worker for offline PWA support when served over HTTP/HTTPS
if ("serviceWorker" in navigator && window.location.protocol !== "file:") {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch((err) => {
      console.error("Service worker registration failed:", err);
    });
  });
}

init();
