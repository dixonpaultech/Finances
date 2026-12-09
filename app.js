// ============================================================================
// PART 1 OF 3: CONFIG, STATE, AUTH GUARD & DATA LOADING
// ============================================================================
const { createClient } = supabase;
// Replace with your finance Supabase project URL and anon key
const supabaseUrl = "https://srcqykeuykbvdglnjryf.supabase.co";
const supabaseAnonKey = "sb_publishable_zF7fn-kTgyEUCwGgZ1ERGg_vRUYWA-P";
const supabaseClient = createClient(supabaseUrl, supabaseAnonKey);

const state = {
  user: null,
  activeTab: "track", // 'track' | 'edit' | 'notes'
  activePeriod: "total", // 'period1' | 'period2' | 'total'
  notesPeriod: "period1", // 'period1' | 'period2'
  currentDate: new Date(),
  accountState: { in_savings: 0, unallocated_cash: 0 },
  categories: [],
  entries: {}, // Map of category_id -> monthly_entries row
  modalContext: null,
};

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

// ----------------------------------------------------------------------------
// 1. INITIALIZATION & SESSION CHECK
// ----------------------------------------------------------------------------
document.addEventListener("DOMContentLoaded", async () => {
  const { data: { session } } = await supabaseClient.auth.getSession();

  if (!session) {
    window.location.href = "login.html";
    return;
  }

  state.user = session.user;
  document.getElementById("appShell").classList.remove("hidden");

  // Default to Period 1 during days 1-15 of the current month, Total from the 16th onward
  state.activePeriod = new Date().getDate() <= 15 ? "period1" : "total";

  bindGlobalEvents();
  await loadMonthData();
});

// ----------------------------------------------------------------------------
// 2. DATE & FORMATTING HELPERS
// ----------------------------------------------------------------------------
function getYearMonthString(dateObj) {
  const year = dateObj.getFullYear();
  const month = String(dateObj.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function isFirstHalfLogicActive() {
  const now = new Date();
  const isCurrentMonth =
    state.currentDate.getFullYear() === now.getFullYear() &&
    state.currentDate.getMonth() === now.getMonth();
  return isCurrentMonth && now.getDate() <= 15;
}

function formatMoney(num) {
  const val = Number(num) || 0;
  const sign = val < 0 ? "-" : "";
  return `${sign}$${Math.abs(val).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function escapeHTML(str) {
  return String(str || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

// ----------------------------------------------------------------------------
// 3. SUPABASE DATA FETCHING
// ----------------------------------------------------------------------------
async function loadMonthData() {
  const ym = getYearMonthString(state.currentDate);

  const [accRes, catRes, entRes] = await Promise.all([
    supabaseClient.from("account_state").select("*").eq("id", 1).single(),
    supabaseClient.from("categories").select("*").order("name", { ascending: true }),
    supabaseClient.from("monthly_entries").select("*").eq("year_month", ym),
  ]);

  if (accRes.error) console.error("Error loading account_state:", accRes.error);
  if (catRes.error) console.error("Error loading categories:", catRes.error);
  if (entRes.error) console.error("Error loading monthly_entries:", entRes.error);

  if (accRes.data) state.accountState = accRes.data;
  if (catRes.data) state.categories = catRes.data;

  state.entries = {};
  if (entRes.data) {
    entRes.data.forEach((row) => {
      state.entries[row.category_id] = row;
    });
  }

  renderAll();
}

// ============================================================================
// PART 2 OF 3: CALCULATIONS & UI RENDERING
// ============================================================================
function getDisplayAmount(entry, fieldPrefix = "", periodOverride = null) {
  if (!entry) return 0;
  const period = periodOverride || state.activePeriod;
  const period1 = Number(entry[`${fieldPrefix}period1_amount`]) || 0;
  const total = Number(entry[`${fieldPrefix}total_amount`]) || 0;

  if (period === "period1") return period1;
  if (period === "period2") return Math.max(0, total - period1);
  return total;
}

function sortCategories(list, fieldPrefix = "") {
  return [...list].sort((a, b) => {
    const amtA = getDisplayAmount(state.entries[a.id], fieldPrefix);
    const amtB = getDisplayAmount(state.entries[b.id], fieldPrefix);
    if (amtB !== amtA) return amtB - amtA;
    return a.name.localeCompare(b.name);
  });
}

function renderAll() {
  renderHeader();
  if (state.activeTab === "track") renderTrackTab();
  if (state.activeTab === "edit") renderEditTab();
  if (state.activeTab === "notes") renderNotesTab();
}

function renderHeader() {
  const monthLabel = document.getElementById("currentMonthLabel");
  monthLabel.textContent = MONTH_NAMES[state.currentDate.getMonth()];

  // Restrict future navigation to Current Month + 1
  const now = new Date();
  const maxAllowed = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const currentView = new Date(state.currentDate.getFullYear(), state.currentDate.getMonth(), 1);
  document.getElementById("nextMonthBtn").disabled = currentView >= maxAllowed;

  // Period Selector Pills: 3 pills on Track, 2 pills on Notes, hidden on Edit
  const periodSelector = document.getElementById("periodSelector");
  const totalBtn = document.getElementById("totalPeriodBtn");

  if (state.activeTab === "edit") {
    periodSelector.classList.add("hidden");
  } else if (state.activeTab === "notes") {
    periodSelector.classList.remove("hidden");
    periodSelector.classList.add("two-col");
    totalBtn.classList.add("hidden");
    periodSelector.querySelectorAll(".pill-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.period === state.notesPeriod);
    });
  } else {
    periodSelector.classList.remove("hidden", "two-col");
    totalBtn.classList.remove("hidden");
    periodSelector.querySelectorAll(".pill-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.period === state.activePeriod);
    });
  }

  // Navigation Bar Active State
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === state.activeTab);
  });
}

function renderTrackTab() {
  // Show active categories + any inactive categories that still have historical data this month
  const visibleCats = state.categories.filter(
    (c) => c.is_active || state.entries[c.id]
  );

  const incomeCats = sortCategories(visibleCats.filter((c) => c.group_type === "income"));
  const spendingCats = sortCategories(visibleCats.filter((c) => c.group_type === "spending"));
  const savingsCats = visibleCats.filter((c) => c.group_type === "savings");

  const savingsInCats = sortCategories(savingsCats, "");
  const savingsOutCats = sortCategories(savingsCats, "out_");

  // Compute totals for selected period
  const totalIncome = incomeCats.reduce((sum, c) => sum + getDisplayAmount(state.entries[c.id]), 0);
  const variableSpending = spendingCats.reduce((sum, c) => sum + getDisplayAmount(state.entries[c.id]), 0);
  const totalSavingsIn = savingsInCats.reduce((sum, c) => sum + getDisplayAmount(state.entries[c.id], ""), 0);
  const totalSavingsOut = savingsOutCats.reduce((sum, c) => sum + getDisplayAmount(state.entries[c.id], "out_"), 0);

  // Total Spending includes Into Savings
  const totalSpending = variableSpending + totalSavingsIn;
  const leftInPaycheck = totalIncome - totalSpending;

  // Free to Spend: Left in Paycheck minus remaining expected essentials
  const essentialHoldback = spendingCats
    .filter((c) => c.is_essential)
    .reduce((sum, c) => {
      const expected = state.activePeriod === "total"
        ? Number(c.expected_per_paycheck) * 2
        : Number(c.expected_per_paycheck);
      const spent = getDisplayAmount(state.entries[c.id]);
      return sum + Math.max(0, expected - spent);
    }, 0);

  const freeToSpend = Math.max(0, leftInPaycheck - essentialHoldback);

  // Global Live Balances (Elevated Summary Card)
  const inSavingsLive = Number(state.accountState.in_savings) || 0;
  const currentTotalLive = inSavingsLive + (Number(state.accountState.unallocated_cash) || 0);

  document.getElementById("summaryCurrentTotal").textContent = formatMoney(currentTotalLive);
  document.getElementById("summaryInSavings").textContent = formatMoney(inSavingsLive);

  const leftEl = document.getElementById("summaryLeftInPaycheck");
  leftEl.textContent = formatMoney(leftInPaycheck);
  leftEl.classList.toggle("amount-negative", leftInPaycheck < 0);

  document.getElementById("summaryFreeToSpend").textContent = formatMoney(freeToSpend);

  // Income Card
  document.getElementById("totalIncomeAmount").textContent = formatMoney(totalIncome);
  document.getElementById("incomeList").innerHTML = incomeCats.map((c) => `
    <div class="cat-row" data-cat-id="${c.id}" data-mode="income">
      <span>${escapeHTML(c.name)}:</span>
      <span>${formatMoney(getDisplayAmount(state.entries[c.id]))}</span>
    </div>
  `).join("");

  // Spending Card
  document.getElementById("totalSpendingAmount").textContent = formatMoney(totalSpending);
  document.getElementById("spendingList").innerHTML = spendingCats.map((c) => `
    <div class="cat-row" data-cat-id="${c.id}" data-mode="spending">
      <span>${escapeHTML(c.name)}:</span>
      <span>${formatMoney(getDisplayAmount(state.entries[c.id]))}</span>
    </div>
  `).join("");

  document.getElementById("intoSavingsInline").textContent = formatMoney(totalSavingsIn);
  document.getElementById("outOfSavingsInline").textContent = formatMoney(totalSavingsOut);

  // Savings In Card
  document.getElementById("totalSavingsInAmount").textContent = formatMoney(totalSavingsIn);
  document.getElementById("savingsInList").innerHTML = savingsInCats.map((c) => `
    <div class="cat-row" data-cat-id="${c.id}" data-mode="savings_in">
      <span>${escapeHTML(c.name)}:</span>
      <span>${formatMoney(getDisplayAmount(state.entries[c.id], ""))}</span>
    </div>
  `).join("");

  // Savings Out Card
  document.getElementById("totalSavingsOutAmount").textContent = formatMoney(totalSavingsOut);
  document.getElementById("savingsOutList").innerHTML = savingsOutCats.map((c) => `
    <div class="cat-row" data-cat-id="${c.id}" data-mode="savings_out">
      <span>${escapeHTML(c.name)}:</span>
      <span>${formatMoney(getDisplayAmount(state.entries[c.id], "out_"))}</span>
    </div>
  `).join("");
}

function renderEditTab() {
  const activeCats = state.categories.filter((c) => c.is_active);
  const spendingCats = activeCats.filter((c) => c.group_type === "spending");
  const savingsCats = activeCats.filter((c) => c.group_type === "savings");

  const trashSVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`;

  document.getElementById("editSpendingList").innerHTML = spendingCats.map((c) => `
    <div class="edit-row">
      <span class="edit-name" data-edit-cat-id="${c.id}">${escapeHTML(c.name)}:</span>
      ${c.is_protected ? "" : `<button class="trash-btn" data-delete-cat-id="${c.id}" aria-label="Delete ${escapeHTML(c.name)}">${trashSVG}</button>`}
    </div>
  `).join("");

  document.getElementById("editSavingsList").innerHTML = savingsCats.map((c) => `
    <div class="edit-row">
      <span class="edit-name" data-edit-cat-id="${c.id}">${escapeHTML(c.name)}:</span>
      <button class="trash-btn" data-delete-cat-id="${c.id}" aria-label="Delete ${escapeHTML(c.name)}">${trashSVG}</button>
    </div>
  `).join("");
}

function renderNotesTab() {
  const savingsCats = state.categories.filter((c) => c.is_active && c.group_type === "savings");
  const isPeriod1 = state.notesPeriod === "period1";

  document.getElementById("notesSavingsInList").innerHTML = savingsCats.map((c) => {
    const amt = isPeriod1 ? c.suggested_in_period1 : c.suggested_in_period2;
    return `
      <div class="note-item">
        <div class="note-header">
          <span>${escapeHTML(c.name)}:</span>
          <span class="note-amount" data-note-amt-id="${c.id}" data-note-dir="in">${formatMoney(amt)}</span>
        </div>
        <textarea class="note-box" data-note-text-id="${c.id}" data-note-dir="in" placeholder="Add calculation notes...">${escapeHTML(c.notes_in_text)}</textarea>
      </div>
    `;
  }).join("");

  document.getElementById("notesSavingsOutList").innerHTML = savingsCats.map((c) => {
    const amt = isPeriod1 ? c.suggested_out_period1 : c.suggested_out_period2;
    return `
      <div class="note-item">
        <div class="note-header">
          <span>${escapeHTML(c.name)}:</span>
          <span class="note-amount" data-note-amt-id="${c.id}" data-note-dir="out">${formatMoney(amt)}</span>
        </div>
        <textarea class="note-box" data-note-text-id="${c.id}" data-note-dir="out" placeholder="Add calculation notes...">${escapeHTML(c.notes_out_text)}</textarea>
      </div>
    `;
  }).join("");
}

// ============================================================================
// PART 3 OF 3: MODALS, SUPABASE MUTATIONS & EVENT BINDINGS
// ============================================================================
function getCurrentLeftInPaycheck() {
  const visibleCats = state.categories.filter((c) => c.is_active || state.entries[c.id]);
  const totalIncome = visibleCats
    .filter((c) => c.group_type === "income")
    .reduce((sum, c) => sum + getDisplayAmount(state.entries[c.id]), 0);
  const variableSpending = visibleCats
    .filter((c) => c.group_type === "spending")
    .reduce((sum, c) => sum + getDisplayAmount(state.entries[c.id]), 0);
  const totalSavingsIn = visibleCats
    .filter((c) => c.group_type === "savings")
    .reduce((sum, c) => sum + getDisplayAmount(state.entries[c.id], ""), 0);

  return totalIncome - (variableSpending + totalSavingsIn);
}

// ----------------------------------------------------------------------------
// 1. AMOUNT MODAL (Replace, Add, Autofill/Sweep, Transfer to Secondary Income)
// ----------------------------------------------------------------------------
function openAmountModal(catId, mode) {
  const cat = state.categories.find((c) => c.id === catId);
  if (!cat) return;

  const prefix = mode === "savings_out" ? "out_" : "";
  const currentDisplayed = getDisplayAmount(state.entries[catId], prefix);
  state.modalContext = { type: "amount", cat, mode, prefix, currentDisplayed };

  const modal = document.getElementById("amountModal");
  const box = document.getElementById("amountModalBox");
  box.className = "modal-box";
  if (mode === "income") box.classList.add("theme-green");
  if (mode === "spending") box.classList.add("theme-red");
  if (mode === "savings_in") box.classList.add("theme-teal");
  if (mode === "savings_out") box.classList.add("theme-orange");

  document.getElementById("amountModalTitle").textContent = cat.name;
  document.getElementById("amountModalCurrent").textContent = formatMoney(currentDisplayed);

  const input = document.getElementById("amountModalInput");
  input.value = "";

  // Autofill Suggestion OR Sweep Leftover Paycheck pill
  const autofillBtn = document.getElementById("autofillSuggestionBtn");
  let suggested = 0;

  if (mode === "savings_in") {
    suggested = state.activePeriod === "period1"
      ? Number(cat.suggested_in_period1)
      : state.activePeriod === "period2"
        ? Number(cat.suggested_in_period2)
        : Number(cat.suggested_in_period1) + Number(cat.suggested_in_period2);
  } else if (mode === "savings_out") {
    suggested = state.activePeriod === "period1"
      ? Number(cat.suggested_out_period1)
      : state.activePeriod === "period2"
        ? Number(cat.suggested_out_period2)
        : Number(cat.suggested_out_period1) + Number(cat.suggested_out_period2);
  }

  const leftover = getCurrentLeftInPaycheck();

  if (suggested > 0) {
    autofillBtn.textContent = `Suggested: ${formatMoney(suggested)}`;
    autofillBtn.dataset.fillVal = suggested.toFixed(2);
    autofillBtn.classList.remove("hidden");
  } else if (mode === "savings_in" && leftover > 0) {
    autofillBtn.textContent = `Sweep Leftover: ${formatMoney(leftover)}`;
    autofillBtn.dataset.fillVal = leftover.toFixed(2);
    autofillBtn.classList.remove("hidden");
  } else {
    autofillBtn.classList.add("hidden");
  }

  // Show Transfer to Secondary Income for non-income categories with balance > 0
  const transferBtn = document.getElementById("transferToIncomeBtn");
  transferBtn.classList.toggle("hidden", state.activePeriod === "period1" || state.activePeriod === "period2" || mode === "spending" || mode === "savings_out" || mode === "income" || currentDisplayed <= 0 );

  modal.classList.remove("hidden");
  input.focus();
}

async function commitAmountChange(action, overrideVal = null) {
  if (!state.modalContext || state.modalContext.type !== "amount") return;

  const rawVal = overrideVal !== null
    ? overrideVal
    : parseFloat(document.getElementById("amountModalInput").value);

  if (isNaN(rawVal) || rawVal < 0) return;

  const { cat, prefix, currentDisplayed } = state.modalContext;
  const newDisplayedValue = action === "add" ? currentDisplayed + rawVal : rawVal;

  const ym = getYearMonthString(state.currentDate);
  const existing = state.entries[cat.id] || {
    year_month: ym,
    category_id: cat.id,
    period1_amount: 0,
    total_amount: 0,
    out_period1_amount: 0,
    out_total_amount: 0,
  };

  let period1 = Number(existing[`${prefix}period1_amount`]) || 0;
  let total = Number(existing[`${prefix}total_amount`]) || 0;

  // Apply Period1 / Period 2 / Total date logic
  if (state.activePeriod === "period1") {
    period1 = newDisplayedValue;
    if (isFirstHalfLogicActive()) {
      total = period1;
    } else if (total < period1) {
      total = period1;
    }
  } else if (state.activePeriod === "period2") {
    total = period1 + newDisplayedValue;
  } else {
    total = newDisplayedValue;
    if (isFirstHalfLogicActive()) {
      period1 = total;
    }
  }

  const payload = {
    year_month: ym,
    category_id: cat.id,
    period1_amount: prefix === "" ? period1 : Number(existing.period1_amount) || 0,
    total_amount: prefix === "" ? total : Number(existing.total_amount) || 0,
    out_period1_amount: prefix === "out_" ? period1 : Number(existing.out_period1_amount) || 0,
    out_total_amount: prefix === "out_" ? total : Number(existing.out_total_amount) || 0,
    updated_at: new Date().toISOString(),
  };

  const { error } = await supabaseClient
    .from("monthly_entries")
    .upsert(payload, { onConflict: "year_month,category_id" });

  if (error) {
    console.error("Error saving entry:", error);
    return;
  }

  document.getElementById("amountModal").classList.add("hidden");
  await loadMonthData();
}

async function transferBalanceToIncome() {
  if (!state.modalContext || state.modalContext.type !== "amount") return;
  const { currentDisplayed } = state.modalContext;
  if (currentDisplayed <= 0) return;

  const secondaryIncome = state.categories.find(
    (c) => c.name === "Secondary Income" && c.group_type === "income"
  );
  if (!secondaryIncome) return;

  // 1. Zero out the source category in the active period
  await commitAmountChange("replace", 0);

  // 2. Add that exact amount to Secondary Income in the same period
  const ym = getYearMonthString(state.currentDate);
  const incEntry = state.entries[secondaryIncome.id] || {
    year_month: ym,
    category_id: secondaryIncome.id,
    period1_amount: 0,
    total_amount: 0,
    out_period1_amount: 0,
    out_total_amount: 0,
  };

  let incPeriod1 = Number(incEntry.period1_amount) || 0;
  let incTotal = Number(incEntry.total_amount) || 0;

  if (state.activePeriod === "period1") {
    incPeriod1 += currentDisplayed;
    incTotal = isFirstHalfLogicActive() ? incPeriod1 : Math.max(incTotal + currentDisplayed, incPeriod1);
  } else {
    incTotal += currentDisplayed;
    if (isFirstHalfLogicActive()) incPeriod1 = incTotal;
  }

  await supabaseClient.from("monthly_entries").upsert(
    {
      ...incEntry,
      period1_amount: incPeriod1,
      total_amount: incTotal,
      updated_at: new Date().toISOString(),
    },
    { onConflict: "year_month,category_id" }
  );

  await loadMonthData();
}

// ----------------------------------------------------------------------------
// 2. CATEGORY MODAL (Add / Rename / Essential Free-to-Spend Settings)
// ----------------------------------------------------------------------------
function openCategoryModal(groupType, existingCat = null) {
  state.modalContext = { type: "category", groupType, existingCat };

  const modal = document.getElementById("categoryModal");
  const box = document.getElementById("categoryModalBox");
  box.className = `modal-box ${groupType === "spending" ? "theme-red" : "theme-teal"}`;

  document.getElementById("categoryModalTitle").textContent = existingCat
    ? `Edit ${existingCat.name}`
    : `New ${groupType === "spending" ? "Spending" : "Savings"} Category`;

  const nameInput = document.getElementById("categoryNameInput");
  nameInput.value = existingCat ? existingCat.name : "";
  nameInput.disabled = Boolean(existingCat?.is_protected);

  const essentialGroup = document.getElementById("essentialOptionsGroup");
  const essentialCheck = document.getElementById("categoryEssentialCheckbox");
  const expectedWrapper = document.getElementById("expectedAmountWrapper");
  const expectedInput = document.getElementById("categoryExpectedInput");

  if (groupType === "spending") {
    essentialGroup.classList.remove("hidden");
    essentialCheck.checked = Boolean(existingCat?.is_essential);
    expectedWrapper.classList.toggle("hidden", !essentialCheck.checked);
    expectedInput.value = existingCat?.expected_per_paycheck || "";
  } else {
    essentialGroup.classList.add("hidden");
  }

  modal.classList.remove("hidden");
  if (!nameInput.disabled) nameInput.focus();
}

async function saveCategoryFromModal() {
  if (!state.modalContext || state.modalContext.type !== "category") return;

  const { groupType, existingCat } = state.modalContext;
  const name = document.getElementById("categoryNameInput").value.trim();
  if (!name) return;

  const isEssential = groupType === "spending"
    ? document.getElementById("categoryEssentialCheckbox").checked
    : false;
  const expectedPerPaycheck = isEssential
    ? parseFloat(document.getElementById("categoryExpectedInput").value) || 0
    : 0;

  if (existingCat) {
    const updatePayload = {
      is_essential: isEssential,
      expected_per_paycheck: expectedPerPaycheck,
    };
    if (!existingCat.is_protected) updatePayload.name = name;

    await supabaseClient.from("categories").update(updatePayload).eq("id", existingCat.id);
  } else {
    await supabaseClient.from("categories").insert({
      name,
      group_type: groupType,
      is_essential: isEssential,
      expected_per_paycheck: expectedPerPaycheck,
    });
  }

  document.getElementById("categoryModal").classList.add("hidden");
  await loadMonthData();
}

// ----------------------------------------------------------------------------
// 3. DELETE MODAL
// ----------------------------------------------------------------------------
function openDeleteModal(catId) {
  const cat = state.categories.find((c) => c.id === catId);
  if (!cat || cat.is_protected) return;

  const ym = getYearMonthString(state.currentDate);
  const entry = state.entries[cat.id];
  const amt = entry ? Number(entry.total_amount) || 0 : 0;
  const destination = cat.group_type === "spending" ? "Misc" : "Secondary Income";

  state.modalContext = { type: "delete", catId: cat.id, ym };
  
  const deleteBox = document.querySelector("#deleteModal .modal-box");
  deleteBox.className = `modal-box ${cat.group_type === "spending" ? "theme-red" : "theme-teal"}`;

  document.getElementById("deleteModalTitle").textContent = cat.name;
  document.getElementById("deleteModalName").textContent = cat.name;
  document.getElementById("deleteModalTransferText").textContent =
    `${formatMoney(amt)} will be transferred to ${destination}.`;

  document.getElementById("deleteModal").classList.remove("hidden");
}

async function confirmDeleteCategory() {
  if (!state.modalContext || state.modalContext.type !== "delete") return;

  const { catId, ym } = state.modalContext;
  const { error } = await supabaseClient.rpc("delete_category_and_transfer", {
    p_category_id: catId,
    p_current_year_month: ym,
  });

  if (error) console.error("Error deleting category:", error);

  document.getElementById("deleteModal").classList.add("hidden");
  await loadMonthData();
}

// ----------------------------------------------------------------------------
// 4. EVENT BINDINGS
// ----------------------------------------------------------------------------
function bindGlobalEvents() {
  // Month Navigation (< / >)
  document.getElementById("prevMonthBtn").addEventListener("click", async () => {
    state.currentDate = new Date(state.currentDate.getFullYear(), state.currentDate.getMonth() - 1, 1);
    await loadMonthData();
  });

  document.getElementById("nextMonthBtn").addEventListener("click", async () => {
    state.currentDate = new Date(state.currentDate.getFullYear(), state.currentDate.getMonth() + 1, 1);
    await loadMonthData();
  });

  // Period Selector Pills (Period 1 / Period 2 / Total)
  document.getElementById("periodSelector").addEventListener("click", (e) => {
    const btn = e.target.closest(".pill-btn");
    if (!btn) return;
    if (state.activeTab === "notes") {
      state.notesPeriod = btn.dataset.period;
    } else {
      state.activePeriod = btn.dataset.period;
    }
    renderAll();
  });

  // Navigation Tabs (Track / Edit / Notes)
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.dataset.tab;
      document.getElementById("viewTrack").classList.toggle("hidden", state.activeTab !== "track");
      document.getElementById("viewEdit").classList.toggle("hidden", state.activeTab !== "edit");
      document.getElementById("viewNotes").classList.toggle("hidden", state.activeTab !== "notes");
      renderAll();
    });
  });

  // Track Tab Interactions (Row clicks & Jump-to-Savings links)
  document.getElementById("viewTrack").addEventListener("click", (e) => {
    if (e.target.closest("#jumpSavingsIn")) {
      document.getElementById("cardSavingsIn").scrollIntoView({ behavior: "smooth" });
      return;
    }
    if (e.target.closest("#jumpSavingsOut")) {
      document.getElementById("cardSavingsOut").scrollIntoView({ behavior: "smooth" });
      return;
    }
    const row = e.target.closest(".cat-row[data-cat-id]");
    if (row) openAmountModal(row.dataset.catId, row.dataset.mode);
  });

  // Amount Modal Controls
  document.getElementById("closeAmountModal").addEventListener("click", () => {
    document.getElementById("amountModal").classList.add("hidden");
  });
  document.getElementById("autofillSuggestionBtn").addEventListener("click", (e) => {
    document.getElementById("amountModalInput").value = e.target.dataset.fillVal;
  });
  document.getElementById("replaceAmountBtn").addEventListener("click", () => commitAmountChange("replace"));
  document.getElementById("addAmountBtn").addEventListener("click", () => commitAmountChange("add"));
  document.getElementById("transferToIncomeBtn").addEventListener("click", transferBalanceToIncome);

  // Edit Tab Controls
  document.getElementById("addSpendingCatBtn").addEventListener("click", () => openCategoryModal("spending"));
  document.getElementById("addSavingsCatBtn").addEventListener("click", () => openCategoryModal("savings"));

  document.getElementById("viewEdit").addEventListener("click", (e) => {
    const delBtn = e.target.closest("[data-delete-cat-id]");
    if (delBtn) {
      openDeleteModal(delBtn.dataset.deleteCatId);
      return;
    }
    const editName = e.target.closest("[data-edit-cat-id]");
    if (editName) {
      const cat = state.categories.find((c) => c.id === editName.dataset.editCatId);
      if (cat) openCategoryModal(cat.group_type, cat);
    }
  });

  // Category Modal Controls
  document.getElementById("closeCategoryModal").addEventListener("click", () => {
    document.getElementById("categoryModal").classList.add("hidden");
  });
  document.getElementById("categoryEssentialCheckbox").addEventListener("change", (e) => {
    document.getElementById("expectedAmountWrapper").classList.toggle("hidden", !e.target.checked);
  });
  document.getElementById("saveCategoryBtn").addEventListener("click", saveCategoryFromModal);

  // Delete Modal Controls
  document.getElementById("closeDeleteModal").addEventListener("click", () => {
    document.getElementById("deleteModal").classList.add("hidden");
  });
  document.getElementById("confirmDeleteBtn").addEventListener("click", confirmDeleteCategory);

  // Notes Tab Controls (Suggested amounts & auto-saving calculation notes)
  document.getElementById("viewNotes").addEventListener("click", async (e) => {
    const amtEl = e.target.closest("[data-note-amt-id]");
    if (!amtEl) return;

    const cat = state.categories.find((c) => c.id === amtEl.dataset.noteAmtId);
    const dir = amtEl.dataset.noteDir;
    const col = `suggested_${dir}_${state.notesPeriod}`;
    const input = prompt(`Expected ${state.notesPeriod.toUpperCase()} amount for ${cat.name} ($):`, cat[col] || 0);

    if (input !== null && !isNaN(parseFloat(input))) {
      await supabaseClient.from("categories").update({ [col]: parseFloat(input) }).eq("id", cat.id);
      await loadMonthData();
    }
  });

  document.getElementById("viewNotes").addEventListener("change", async (e) => {
    const box = e.target.closest(".note-box");
    if (!box) return;

    const col = `notes_${box.dataset.noteDir}_text`;
    const catId = box.dataset.noteTextId;
    await supabaseClient.from("categories").update({ [col]: box.value }).eq("id", catId);

    const cat = state.categories.find((c) => c.id === catId);
    if (cat) cat[col] = box.value;
  });

  // Close any open modal when clicking the dimmed backdrop
  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) backdrop.classList.add("hidden");
    });
  });
}