import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_ACCOUNTS,
  DEFAULT_AUTOPAY_RULES,
  DEFAULT_CATEGORIES,
  DEFAULT_GOALS,
  DEFAULT_INVESTMENTS,
  INITIAL_APP_DATA,
  hasLegacyFinancialPresets,
  removeLegacyFinancialPresets,
} from "../data/defaults.js";
import {
  computeFinancialState,
  compareTransactionsByDateTimeDesc,
  evaluateMathExpression,
  getCreditCardBalanceAfterTransactionChange,
  getMonthlyExpenseAfterTransactionChange,
  getNextAutopayDateISO,
  getNextRecurrenceDateISO,
  smartParseMagicInput,
} from "./financeEngine.js";

test("ledger transaction sorting uses entered times including seconds", () => {
  const transactions = [
    { id: "earlier", date: "2026-12-30", time: "09:45:12 pm", createdAt: 300 },
    { id: "later", date: "2026-12-30", time: "09:45:13 pm", createdAt: 100 },
    { id: "next-day", date: "2026-12-31", time: "00:01:00", createdAt: 50 },
  ];

  assert.deepEqual(
    transactions
      .sort(compareTransactionsByDateTimeDesc)
      .map((transaction) => transaction.id),
    ["next-day", "later", "earlier"],
  );
});

test("new user defaults keep Cash Wallet and categories without seeded assets", () => {
  assert.deepEqual(DEFAULT_ACCOUNTS.map((account) => account.id), ["acc_cash"]);
  assert.equal(INITIAL_APP_DATA.settings.primaryAccountId, "acc_cash");
  assert.ok(DEFAULT_CATEGORIES.length > 0);
  assert.deepEqual(DEFAULT_INVESTMENTS, []);
  assert.deepEqual(DEFAULT_AUTOPAY_RULES, []);
  assert.deepEqual(DEFAULT_GOALS, []);
});

test("legacy seed cleanup preserves custom accounts and transaction history", () => {
  const transaction = { id: "tx_1", accountId: "acc_sbi", amount: 25 };
  const cleaned = removeLegacyFinancialPresets({
    accounts: [
      { id: "acc_sbi", type: "bank" },
      { id: "acc_custom", type: "bank" },
    ],
    investments: [{ id: "inv_ppfas" }, { id: "inv_custom" }],
    autopayRules: [{ id: "auto_ppfas" }, { id: "auto_custom" }],
    goals: [{ id: "goal_emergency" }, { id: "goal_custom" }],
    transactions: [transaction],
  });

  assert.equal(hasLegacyFinancialPresets(cleaned), false);
  assert.deepEqual(
    cleaned.accounts.map((account) => account.id).sort(),
    ["acc_cash", "acc_custom"],
  );
  assert.deepEqual(cleaned.investments.map((item) => item.id), ["inv_custom"]);
  assert.deepEqual(cleaned.autopayRules.map((item) => item.id), ["auto_custom"]);
  assert.deepEqual(cleaned.goals.map((goal) => goal.id), ["goal_custom"]);
  assert.deepEqual(cleaned.transactions, [transaction]);
});

test("bank reserve locks available funds without adding them twice to net worth", () => {
  const state = computeFinancialState({
    accounts: [
      {
        id: "bank_main",
        type: "bank",
        openingBalance: 5000,
        includeInTotalBank: true,
      },
    ],
    transactions: [
      {
        id: "expense_1",
        type: "expense",
        amount: 1000,
        accountId: "bank_main",
        date: "2026-01-02",
      },
    ],
    emergencyReserve: {
      name: "Rainy Day",
      sourceAccountId: "bank_main",
      amount: 1200,
    },
  });

  assert.equal(state.computedAccounts[0].grossBalance, 4000);
  assert.equal(state.computedAccounts[0].currentBalance, 2800);
  assert.equal(state.computedAccounts[0].lockedReserveBalance, 1200);
  assert.equal(state.emergencyReserveBalance, 1200);
  assert.equal(state.totalAssets, 4000);
});

test("multiple bank reserves share their source balance and expose any shortfall", () => {
  const state = computeFinancialState({
    accounts: [{ id: "bank_main", type: "bank", openingBalance: 1000 }],
    emergencyReserves: [
      { id: "reserve_a", name: "Emergency", sourceAccountId: "bank_main", amount: 600 },
      { id: "reserve_b", name: "Travel", sourceAccountId: "bank_main", amount: 500 },
    ],
  });

  assert.deepEqual(
    state.emergencyReserves.map(({ balance, lockedAmount, shortfall }) => ({
      balance,
      lockedAmount,
      shortfall,
    })),
    [
      { balance: 600, lockedAmount: 600, shortfall: 0 },
      { balance: 500, lockedAmount: 400, shortfall: 100 },
    ],
  );
  assert.equal(state.computedAccounts[0].currentBalance, 0);
  assert.equal(state.emergencyReserveBalance, 1100);
  assert.equal(state.emergencyReserveShortfall, 100);
  assert.equal(state.totalAssets, 1000);
});

test("custom-location reserves count as separate assets without requiring a bank source", () => {
  const state = computeFinancialState({
    accounts: [{ id: "bank_main", type: "bank", openingBalance: 1000 }],
    emergencyReserves: [{
      id: "reserve_cash_box",
      name: "Cash reserve",
      sourceAccountId: "custom_reserve",
      customSourceName: "Home safe",
      amount: 250,
    }],
  });

  assert.equal(state.emergencyReserves[0].balance, 250);
  assert.equal(state.emergencyReserves[0].shortfall, 0);
  assert.equal(state.computedAccounts[0].currentBalance, 1000);
  assert.equal(state.totalAssets, 1250);
});

test("liquid-fund reserves are locked inside the fund balance instead of added twice", () => {
  const state = computeFinancialState({
    liquidMfOpeningBalance: 2000,
    emergencyReserves: [{
      id: "reserve_liquid",
      name: "Liquid reserve",
      sourceAccountId: "liquid_mf",
      amount: 500,
    }],
  });

  assert.equal(state.liquidMfGrossBalance, 2000);
  assert.equal(state.liquidMfBalance, 1500);
  assert.equal(state.emergencyReserves[0].lockedAmount, 500);
  assert.equal(state.totalAssets, 2000);
});

test("archived accounts and holdings retain source data but are excluded from current totals", () => {
  const data = {
    accounts: [
      { id: "bank_active", type: "bank", openingBalance: 1000 },
      { id: "bank_archived", type: "bank", openingBalance: 5000, isArchived: true },
    ],
    transactions: [
      { id: "old_tx", type: "expense", amount: 5000, accountId: "bank_archived", date: "2026-01-01" },
    ],
    investments: [
      { id: "inv_active", investedAmount: 100, currentValue: 200 },
      { id: "inv_archived", investedAmount: 400, currentValue: 900, isArchived: true },
    ],
    goals: [
      { id: "goal_active", savedAmount: 100 },
      { id: "goal_archived", savedAmount: 700, isArchived: true },
    ],
  };
  const state = computeFinancialState(data, "2026-01");

  assert.deepEqual(state.computedAccounts.map((account) => account.id), ["bank_active"]);
  assert.equal(state.totalInvestmentValue, 200);
  assert.equal(state.totalGoalsSaved, 100);
  assert.equal(state.totalAssets, 1300);
  assert.equal(data.transactions.length, 1);
});

test("unmanually updated investment values follow invested amounts", () => {
  const state = computeFinancialState({
    accounts: [],
    transactions: [],
    investments: [{
      id: "inv_index",
      investedAmount: 500,
      currentValue: 0,
      currentValueManuallyUpdated: false,
    }],
    goals: [],
  }, "2026-01");

  assert.equal(state.totalInvestmentValue, 500);
});

test("reserve contributions credit and lock the tracked destination without double counting", () => {
  const state = computeFinancialState({
    accounts: [
      { id: "cash", type: "cash", openingBalance: 1000 },
      { id: "bank_main", type: "bank", openingBalance: 1000 },
    ],
    transactions: [{
      id: "reserve_contribution",
      type: "transfer",
      amount: 200,
      isEmergencyReserveContribution: true,
      emergencyReserveId: "reserve_default",
      accountId: "cash",
      toAccountId: "emergency_reserve:reserve_default",
      date: "2026-01-02",
    }],
    emergencyReserve: {
      name: "Rainy Day",
      sourceAccountId: "bank_main",
      amount: 200,
    },
  });

  assert.equal(state.computedAccounts.find((account) => account.id === "cash").currentBalance, 800);
  assert.equal(state.computedAccounts.find((account) => account.id === "bank_main").grossBalance, 1200);
  assert.equal(state.computedAccounts.find((account) => account.id === "bank_main").currentBalance, 1000);
  assert.equal(state.emergencyReserveBalance, 200);
  assert.equal(state.totalAssets, 2000);
});

test("reserve contributions keep their recorded backing account if its saved location changes", () => {
  const state = computeFinancialState({
    accounts: [
      { id: "cash", type: "cash", openingBalance: 1000 },
      { id: "bank_a", type: "bank", openingBalance: 1000 },
      { id: "bank_b", type: "bank", openingBalance: 2000 },
    ],
    transactions: [{
      id: "reserve_contribution",
      type: "transfer",
      amount: 200,
      isEmergencyReserveContribution: true,
      emergencyReserveId: "reserve_default",
      emergencyReserveBackingAccountId: "bank_a",
      accountId: "cash",
      toAccountId: "emergency_reserve:reserve_default",
      date: "2026-01-02",
    }],
    emergencyReserve: {
      name: "Rainy Day",
      sourceAccountId: "bank_b",
      amount: 200,
    },
  });

  assert.equal(state.computedAccounts.find((account) => account.id === "bank_a").grossBalance, 1200);
  assert.equal(state.computedAccounts.find((account) => account.id === "bank_b").grossBalance, 2000);
  assert.equal(state.totalAssets, 4000);
});

test("custom reserve contributions preserve net worth when moved from a tracked account", () => {
  const state = computeFinancialState({
    accounts: [{ id: "cash", type: "cash", openingBalance: 1000 }],
    transactions: [{
      id: "custom_reserve_contribution",
      type: "transfer",
      amount: 200,
      isEmergencyReserveContribution: true,
      emergencyReserveId: "reserve_custom",
      accountId: "cash",
      toAccountId: "emergency_reserve:reserve_custom",
      date: "2026-01-02",
    }],
    emergencyReserves: [{
      id: "reserve_custom",
      name: "Home cash",
      sourceAccountId: "custom_reserve",
      customSourceName: "Home",
      amount: 200,
    }],
  });

  assert.equal(state.computedAccounts[0].currentBalance, 800);
  assert.equal(state.totalAssets, 1000);
});

test("reserve withdrawal transfers the reserve value to a bank without changing net worth", () => {
  const state = computeFinancialState({
    accounts: [
      {
        id: "bank_main",
        type: "bank",
        openingBalance: 1000,
        includeInTotalBank: true,
      },
    ],
    liquidMfOpeningBalance: 2000,
    emergencyReserve: {
      name: "Rainy Day",
      sourceAccountId: "liquid_mf",
      amount: 500,
    },
    transactions: [
      {
        id: "withdrawal_1",
        type: "transfer",
        amount: 500,
        isEmergencyReserveWithdrawal: true,
        emergencyReserveId: "reserve_default",
        accountId: "emergency_reserve:reserve_default",
        toAccountId: "bank_main",
        date: "2026-01-02",
      },
    ],
  });

  assert.equal(state.emergencyReserveBalance, 500);
  assert.equal(state.liquidMfGrossBalance, 1500);
  assert.equal(state.liquidMfBalance, 1000);
  assert.equal(state.computedAccounts[0].currentBalance, 1500);
  assert.equal(state.totalAssets, 3000);
});

test("credit cards do not receive hidden default limits, alerts, or due dates", () => {
  const state = computeFinancialState({
    accounts: [
      {
        id: "card_1",
        type: "credit",
        openingBalance: 100,
      },
    ],
  });
  const [card] = state.ccAlerts;

  assert.equal(card.limit, 0);
  assert.equal(card.thresholdPct, 0);
  assert.equal(card.utilizationPct, 0);
  assert.equal(card.nextDueLabel, "Not set");
  assert.equal(card.isExceeded, false);
});

test("magic parsing extracts a currency amount, category, subcategory, account, and time", () => {
  const parsed = smartParseMagicInput(
    "₹180 cravings from Cash Wallet at 8:30 pm",
    DEFAULT_CATEGORIES,
    DEFAULT_ACCOUNTS,
  );

  assert.equal(parsed.amount, 180);
  assert.equal(parsed.type, "expense");
  assert.equal(parsed.categoryId, "cat_food");
  assert.equal(parsed.subcategory, "Cravings");
  assert.equal(parsed.accountId, "acc_cash");
  assert.equal(parsed.time, "8:30 pm");
});

test("magic parsing uses the selected primary account when no account is named", () => {
  const accounts = [
    { id: "cash", name: "Cash Wallet", type: "cash" },
    { id: "bank", name: "Union Bank", nickname: "Union", type: "bank" },
  ];
  const parsed = smartParseMagicInput(
    "I paid Rs 1,250 rupees at Zomato yesterday",
    DEFAULT_CATEGORIES,
    accounts,
    "bank",
  );

  assert.equal(parsed.amount, 1250);
  assert.equal(parsed.accountId, "bank");
  assert.equal(parsed.accountExplicit, false);
  assert.equal(parsed.categoryId, "cat_food");
  assert.equal(parsed.subcategory, "Swiggy / Zomato");
  assert.equal(parsed.description, "Zomato");
});

test("custom autopay frequency advances by its configured number of days", () => {
  assert.equal(getNextRecurrenceDateISO("2026-01-30", "Every N days", 28), "2026-02-27");
  assert.throws(
    () => getNextRecurrenceDateISO("2026-01-30", "Every N days", 0),
    /positive number of days/,
  );
});

test("monthly recurrence returns to its original day after a short month", () => {
  const februaryDate = getNextRecurrenceDateISO("2026-01-31", "Monthly", 0, 31);

  assert.equal(februaryDate, "2026-02-28");
  assert.equal(getNextRecurrenceDateISO(februaryDate, "Monthly", 0, 31), "2026-03-31");
});

test("autopay recording advances to the next date on its schedule", () => {
  const rule = {
    deductDate: "2027-01-01",
    deductDay: 1,
    frequency: "Monthly",
  };

  assert.equal(getNextAutopayDateISO(rule, "2027-01-01"), "2027-02-01");
  assert.equal(getNextAutopayDateISO(rule, "2027-01-05"), "2027-02-01");
  assert.equal(getNextAutopayDateISO(rule, "2026-12-30"), "2027-02-01");
});

test("monthly savings and chart values use each month's income minus expenses", () => {
  const state = computeFinancialState(
    {
      accounts: [],
      transactions: [
        { id: "jan_income", type: "income", amount: 3000, date: "2026-01-02" },
        { id: "jan_expense", type: "expense", amount: 1000, date: "2026-01-03" },
        { id: "feb_income", type: "income", amount: 4000, date: "2026-02-02" },
        { id: "feb_expense", type: "expense", amount: 3500, date: "2026-02-03" },
      ],
    },
    "2026-02",
  );

  assert.equal(state.monthlySavings, 500);
  assert.equal(state.savingsRate, 12.5);
  assert.equal(state.cashFlowSeries.find((month) => month.key === "2026-01").saved, 2000);
  assert.equal(state.cashFlowSeries.find((month) => month.key === "2026-02").saved, 500);
});

test("editing a transaction recalculates budget and card totals without double counting", () => {
  const previous = {
    type: "expense",
    amount: 80,
    accountId: "card_1",
    date: "2026-02-10",
  };
  const updated = { ...previous, amount: 120 };

  assert.equal(
    getMonthlyExpenseAfterTransactionChange(500, previous, updated, "2026-02"),
    540,
  );
  assert.equal(
    getMonthlyExpenseAfterTransactionChange(500, previous, updated, "2026-01"),
    500,
  );
  assert.equal(
    getCreditCardBalanceAfterTransactionChange(300, previous, updated, "card_1"),
    340,
  );
});

test("magic parsing prefers an explicit currency amount over item quantities", () => {
  const currencyAmount = smartParseMagicInput(
    "Bought 2 coffees for ₹300 using Cash Wallet",
    DEFAULT_CATEGORIES,
    DEFAULT_ACCOUNTS,
  );
  const contextualAmount = smartParseMagicInput(
    "Bought 2 coffees for 300 using Cash Wallet",
    DEFAULT_CATEGORIES,
    DEFAULT_ACCOUNTS,
  );

  assert.equal(currencyAmount.amount, 300);
  assert.equal(contextualAmount.amount, 300);
  assert.equal(currencyAmount.accountId, "acc_cash");
  assert.equal(currencyAmount.categoryId, "cat_food");
  assert.equal(currencyAmount.subcategory, "Chai & Coffee");
});

test("magic category matching prefers a specific category over a generic subcategory", () => {
  const parsed = smartParseMagicInput(
    "₹250 groceries for family",
    DEFAULT_CATEGORIES,
    DEFAULT_ACCOUNTS,
  );

  assert.equal(parsed.categoryId, "cat_housing");
  assert.equal(parsed.subcategory, "Groceries");
});

test("magic transfer parsing identifies source and destination instead of guessing", () => {
  const accounts = [
    { id: "cash", name: "Cash Wallet", type: "cash" },
    { id: "bank", name: "Savings Account", type: "bank" },
    { id: "card", name: "Travel Card", type: "credit" },
  ];
  const parsed = smartParseMagicInput(
    "transfer ₹500 from Cash Wallet to Savings Account",
    DEFAULT_CATEGORIES,
    accounts,
  );

  assert.equal(parsed.amount, 500);
  assert.equal(parsed.type, "transfer");
  assert.equal(parsed.accountId, "cash");
  assert.equal(parsed.toAccountId, "bank");

  const reversed = smartParseMagicInput(
    "transfer ₹500 to Savings Account from Cash Wallet",
    DEFAULT_CATEGORIES,
    accounts,
  );
  assert.equal(reversed.accountId, "cash");
  assert.equal(reversed.toAccountId, "bank");

  const reserve = smartParseMagicInput(
    "transfer ₹500 from Cash Wallet to emergency reserve",
    DEFAULT_CATEGORIES,
    accounts,
  );
  assert.equal(reserve.toAccountId, "emergency_reserve");
});

test("magic parsing resolves a distinctive account name and does not confuse transfer destination for source", () => {
  const accounts = [
    { id: "cash", name: "Cash Wallet", type: "cash" },
    { id: "union", name: "Union Bank of India", type: "bank" },
  ];
  const expense = smartParseMagicInput(
    "₹250 groceries from Union",
    DEFAULT_CATEGORIES,
    accounts,
  );
  const transfer = smartParseMagicInput(
    "transfer ₹500 to Union from Cash Wallet",
    DEFAULT_CATEGORIES,
    accounts,
  );
  const sent = smartParseMagicInput(
    "send ₹100 to Union from Cash Wallet",
    DEFAULT_CATEGORIES,
    accounts,
  );

  assert.equal(expense.accountId, "union");
  assert.equal(expense.accountExplicit, true);
  assert.equal(transfer.accountId, "cash");
  assert.equal(transfer.toAccountId, "union");
  assert.equal(sent.type, "transfer");
  assert.equal(sent.accountId, "cash");
  assert.equal(sent.toAccountId, "union");
});

test("magic parsing recognizes bank nicknames and acronyms while preserving note wording", () => {
  const accounts = [
    { id: "cash", name: "Cash Wallet", type: "cash" },
    {
      id: "union",
      name: "Union Bank of India",
      nickname: "Union",
      brand: "Union Bank of India",
      type: "bank",
    },
  ];
  const acronym = smartParseMagicInput(
    "₹230 lunch with friends from UBI",
    DEFAULT_CATEGORIES,
    accounts,
  );
  const nickname = smartParseMagicInput(
    "₹150 chai from Union",
    DEFAULT_CATEGORIES,
    accounts,
  );

  assert.equal(acronym.accountId, "union");
  assert.equal(acronym.description, "Lunch with friends");
  assert.equal(nickname.accountId, "union");
  assert.equal(nickname.description, "Chai");
});

test("magic parsing retains the merchant and explicit note instead of dropping context", () => {
  const accounts = [
    { id: "union", name: "Union Bank of India", type: "bank" },
  ];
  const merchant = smartParseMagicInput(
    "₹450 paid at Cafe Coffee Day for client meeting from Union Bank of India at 12:00 pm",
    DEFAULT_CATEGORIES,
    accounts,
  );
  const explicitNote = smartParseMagicInput(
    "₹900 note: Dinner with family",
    DEFAULT_CATEGORIES,
    accounts,
  );

  assert.equal(merchant.description, "Cafe Coffee Day for client meeting");
  assert.equal(merchant.accountId, "union");
  assert.equal(explicitNote.description, "Dinner with family");
});

test("magic parsing flags an ambiguous account mention instead of guessing", () => {
  const accounts = [
    { id: "union_savings", name: "Union Bank Savings", type: "bank" },
    { id: "union_current", name: "Union Bank Current", type: "bank" },
  ];
  const parsed = smartParseMagicInput(
    "₹250 groceries from Union",
    DEFAULT_CATEGORIES,
    accounts,
  );

  assert.equal(parsed.accountAmbiguous, true);
  assert.equal(parsed.accountExplicit, false);
});

test("amount evaluation accepts arithmetic and rejects malformed expressions", () => {
  assert.equal(evaluateMathExpression("2 × (3 + 1)"), 8);
  assert.equal(evaluateMathExpression("1,250 / 2"), 625);
  assert.equal(evaluateMathExpression("12 +"), 0);
  assert.equal(evaluateMathExpression("100 rupees"), 0);
});

test("magic parsing maps a specific category keyword to a useful subcategory", () => {
  const parsed = smartParseMagicInput("60 chai", DEFAULT_CATEGORIES, DEFAULT_ACCOUNTS);
  const shorthand = smartParseMagicInput("salary 50k", DEFAULT_CATEGORIES, DEFAULT_ACCOUNTS);

  assert.equal(parsed.categoryId, "cat_food");
  assert.equal(parsed.subcategory, "Chai & Coffee");
  assert.equal(shorthand.amount, 50000);
  assert.equal(shorthand.type, "income");
});
