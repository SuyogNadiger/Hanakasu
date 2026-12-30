import React, { useState } from "react";
import {
  BellRing,
  CalendarClock,
  Trash2,
  Mail,
  Pencil,
  Check,
  X,
  AlertTriangle,
  Plus,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { AUTOPAY_FREQUENCIES } from "../data/defaults";
import {
  formatDateDisplay,
  formatINR,
  getTodayISO,
} from "../engine/financeEngine";
import CalendarDatePicker from "../components/CalendarDatePicker";

const createAutopayRuleId = () =>
  `auto_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

const getAlertLogDisplayMessage = (message) => {
  if (
    typeof message !== "string" ||
    !message.startsWith("Standing Instruction Executed:")
  ) {
    return message;
  }

  return `${message
    .replace("Standing Instruction Executed:", "Legacy scheduled ledger entry:")
    .replace(" deducted for ", " recorded for ")
    .replace("Next scheduled deduction:", "Next reminder date:")} The app did not move money.`;
};

export default function AutopayAlertsView({
  data,
  finState,
  hideBalances,
  onAddAutopay,
  onUpdateAutopay,
  onDeleteAutopay,
  onExecuteAutopayNow,
  onUpdateSpendLimit,
  onAddManualAlert,
  onDeleteManualAlert,
  onDispatchAlert,
  onClearEmailRequestLogs,
}) {
  // Point 1: Create New Fixed Auto-Deducting Rule State
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("SIP");
  const [amount, setAmount] = useState("");
  const [formError, setFormError] = useState("");
  const [frequency, setFrequency] = useState("Monthly");
  const [intervalDays, setIntervalDays] = useState("");
  const [deductDate, setDeductDate] = useState(getTodayISO());
  const [linkedInvestmentId, setLinkedInvestmentId] = useState("");
  const [ruleFormOpen, setRuleFormOpen] = useState(
    () => !window.matchMedia("(max-width: 639px)").matches,
  );
  const [accountId, setAccountId] = useState("");
  const [manualRemindersOpen, setManualRemindersOpen] = useState(false);

  // Point 2: Full Edit State for Any Existing Rule via Pencil Icon
  const [editingRuleId, setEditingRuleId] = useState(null);
  const [ruleDraft, setRuleDraft] = useState({});
  const [ruleError, setRuleError] = useState("");

  // Point 5: Monthly Spend Limit (Budget Alert) Editor
  const [editingLimit, setEditingLimit] = useState(false);
  const [limitDraft, setLimitDraft] = useState("");

  // Manual Reminder Form
  const [mTitle, setMTitle] = useState("");
  const [mAmount, setMAmount] = useState("");
  const [mDate, setMDate] = useState(getTodayISO());

  const spendableBanks = (data.accounts || []).filter(
    (a) => a.type !== "credit" && !a.isArchived,
  );
  const preferredFundingAccount =
    finState.computedAccounts.find(
      (account) =>
        spendableBanks.some((candidate) => candidate.id === account.id) &&
        Number(account.currentBalance) > 0,
    ) || spendableBanks[0];
  const selectedAccountId = spendableBanks.some(
    (account) => account.id === accountId,
  )
    ? accountId
    : preferredFundingAccount?.id || "";
  const selectedFundingAccount = finState.computedAccounts.find(
    (account) => account.id === selectedAccountId,
  );
  const availableFundingBalance = Number(
    selectedFundingAccount?.currentBalance || 0,
  );
  const amountExceedsAvailable =
    Number(amount) > 0 && Number(amount) > availableFundingBalance;
  const activeInvestments = (data.investments || []).filter(
    (investment) => !investment.isArchived,
  );
  const scheduledRules = data.autopayRules || [];
  const manualAlerts = data.manualAlerts || [];
  const alertLogs = data.alertLogs || [];

  return (
    <div className="space-y-8 sm:space-y-10">
      <div className="border-b hm-border pb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-widest hm-text-muted">
            Scheduled Ledger Entries, Budget Guard & Email Reminders
          </span>
          <h1 className="text-2xl font-extrabold tracking-tight mt-0.5">
            Scheduled Entries & Email Alerts
          </h1>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="px-3 py-1.5 rounded-xl border hm-surface hm-border font-semibold">
            ✉️{" "}
            {data.profile?.email
              ? `${data.profile.email} ${data.profile.emailVerified ? "✓" : ""}`
              : "Add Email in Profile"}
          </span>
        </div>
      </div>

      {/* POINT 5: MONTHLY SPENDING LIMIT (BUDGET ALERT GUARD) */}
      <section className="p-5 rounded-2xl border hm-surface hm-border flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <AlertTriangle
              size={15}
              className={
                finState.isOverBudgetLimit ? "text-rose-500" : "hm-text-muted"
              }
            />
            <h2 className="text-sm font-extrabold uppercase tracking-wider">
              Monthly Spending Limit (Over-Budget Alert)
            </h2>
          </div>
          <p className="hm-text-muted">
            Current Month Expenses:{" "}
            <strong className="font-mono-num">
              {formatINR(finState.monthlyExpense, hideBalances)}
            </strong>
            . If your monthly spending crosses this limit, Hanakasu Mantri
            automatically emails you an alert.
          </p>
        </div>

        {editingLimit ? (
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="number"
              autoFocus
              placeholder="Monthly Limit ₹"
              value={limitDraft}
              onChange={(e) => setLimitDraft(e.target.value)}
              className="hm-input font-mono-num w-36 rounded-xl px-3 py-2 font-extrabold outline-none"
            />
            <button
              type="button"
              onClick={() => {
                onUpdateSpendLimit(parseFloat(limitDraft) || 0);
                setEditingLimit(false);
              }}
              className="p-2 rounded-xl hm-btn-primary cursor-pointer"
            >
              <Check size={14} />
            </button>
            <button
              type="button"
              onClick={() => setEditingLimit(false)}
              className="p-2 rounded-xl border hm-border cursor-pointer"
            >
              <X size={14} />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="font-mono-num text-xl font-extrabold">
              {finState.monthlySpendLimit > 0
                ? formatINR(finState.monthlySpendLimit, hideBalances)
                : "No Limit Set"}
            </span>
            <button
              type="button"
              onClick={() => {
                setEditingLimit(true);
                setLimitDraft(String(finState.monthlySpendLimit || ""));
              }}
              title="Edit Monthly Spending Limit"
              className="p-2 rounded-xl border hm-elevated hm-border hm-text-muted hover:opacity-100 cursor-pointer"
            >
              <Pencil size={13} />
            </button>
          </div>
        )}
      </section>

      <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs leading-relaxed">
        These rules record scheduled entries in this ledger; they do not contact
        your bank or move money. Check with your bank or investment provider to
        confirm an actual payment.
      </p>

      {/* 1. SCHEDULED LEDGER ENTRIES */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <CalendarClock size={17} />
          <h2 className="text-sm font-extrabold uppercase tracking-wider">
            Scheduled Ledger Entries ({scheduledRules.length})
          </h2>
          <button
            type="button"
            onClick={() => setRuleFormOpen((open) => !open)}
            aria-expanded={ruleFormOpen}
            aria-label={ruleFormOpen ? "Hide scheduled-entry form" : "Add a scheduled entry"}
            className="ml-auto flex min-h-11 items-center gap-1 rounded-lg border hm-border px-3 py-1.5 text-[11px] font-bold sm:hidden"
          >
            {ruleFormOpen ? "Hide form" : "Add rule"}
            {ruleFormOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
        </div>

        {/* Point 1: Creation Form with Monthly/Quarterly/Half Yearly/Yearly + Particular Deduction Date */}
        <div className={ruleFormOpen ? "space-y-4" : "hidden space-y-4 sm:block"}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!spendableBanks.some((account) => account.id === selectedAccountId)) {
              setFormError("Add or choose an active cash or bank account first.");
              return;
            }
            if (
              !title.trim() ||
              !Number.isFinite(Number(amount)) ||
              Number(amount) <= 0 ||
              !deductDate ||
              (frequency === "Every N days" &&
                (!Number.isInteger(Number(intervalDays)) || Number(intervalDays) < 1)) ||
              (category === "SIP" &&
                !(data.investments || []).some(
                  (investment) =>
                    investment.id === linkedInvestmentId &&
                    !investment.isArchived,
                ) &&
                linkedInvestmentId !== "__create__")
            ) {
              setFormError("Complete the rule details with valid amounts and links.");
              return;
            }
            setFormError("");
            const dayNum = Number(deductDate.split("-")[2]) || 1;
            onAddAutopay({
              id: createAutopayRuleId(),
              title: title.trim(),
              category,
              amount: Number(amount),
              frequency,
              ...(frequency === "Every N days"
                ? { intervalDays: Number(intervalDays) }
                : {}),
              deductDate,
              deductDay: dayNum,
              accountId: selectedAccountId,
              ...(category === "SIP" ? { linkedInvestmentId } : {}),
            });
            setTitle("");
            setAmount("");
            setLinkedInvestmentId("");
          }}
          className="space-y-3"
        >
          <div className="p-4 rounded-2xl border hm-surface hm-border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            <input
              type="text"
              required
              placeholder="Instruction Name (e.g. LIC, SIP)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="hm-input rounded-xl px-3 py-2.5 outline-none"
            />

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="hm-input rounded-xl px-2.5 py-2.5 outline-none"
            >
              <option value="SIP">SIP</option>
              <option value="EMI">EMI</option>
              <option value="Insurance">Insurance</option>
              <option value="Subscription">Subscription</option>
              <option value="Bill">Fixed Bill</option>
            </select>

            <input
              type="number"
              required
              min="0.01"
              step="0.01"
              placeholder="₹ Amount"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="hm-input font-mono-num rounded-xl px-3 py-2.5 outline-none"
            />

            <select
              value={frequency}
              onChange={(e) => setFrequency(e.target.value)}
              className="hm-input rounded-xl px-2.5 py-2.5 outline-none"
            >
              {AUTOPAY_FREQUENCIES.map((freq) => (
                <option key={freq} value={freq}>
                  {freq}
                </option>
              ))}
            </select>

            {frequency === "Every N days" && (
              <label className="hm-text-muted">
                Repeat every
                <span className="mt-1 flex items-center gap-2">
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    value={intervalDays}
                    onChange={(e) => setIntervalDays(e.target.value)}
                    className="hm-input font-mono-num w-full rounded-xl px-3 py-2.5 text-xs"
                    aria-label="Custom interval in days"
                  />
                  <span>days</span>
                </span>
              </label>
            )}

            <CalendarDatePicker
              required
              value={deductDate}
              onChange={setDeductDate}
              ariaLabel="Scheduled ledger date"
              className="min-w-0"
            />

            <select
              required
              value={selectedAccountId}
              onChange={(e) => setAccountId(e.target.value)}
              aria-label="Funding account for scheduled ledger entry"
              className="hm-input rounded-xl px-2.5 py-2.5 outline-none"
            >
              {!spendableBanks.some((account) => account.id === selectedAccountId) && (
                <option value="" disabled>Select an active account</option>
              )}
              {spendableBanks.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {!hideBalances &&
                    ` - ${formatINR(
                      finState.computedAccounts.find(
                        (account) => account.id === a.id,
                      )?.currentBalance || 0,
                    )} available`}
                </option>
              ))}
            </select>

            {category === "SIP" && (
              <label className="hm-text-muted">
                Link to investment
                <select
                  required
                  value={linkedInvestmentId}
                  onChange={(e) => setLinkedInvestmentId(e.target.value)}
                  className="hm-input mt-1 w-full rounded-xl px-2.5 py-2.5 text-xs"
                >
                  <option value="">Select a SIP / investment</option>
                  {activeInvestments.map((investment) => (
                    <option key={investment.id} value={investment.id}>
                      {investment.name}
                    </option>
                  ))}
                  <option value="__create__">Create new SIP from this rule</option>
                </select>
              </label>
            )}
          </div>

          {amountExceedsAvailable && (
            <p
              role="status"
              className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs leading-relaxed"
            >
              The selected account currently has{" "}
              <strong>{formatINR(availableFundingBalance, hideBalances)}</strong>{" "}
              available, less than this recurring amount. Recording a due entry
              may put its ledger balance below zero. This app does not check your
              bank's live balance or move money.
            </p>
          )}

          {formError && (
            <p role="alert" className="text-xs font-semibold text-rose-500">
              {formError}
            </p>
          )}

          <button
            type="submit"
            className="w-full sm:w-auto px-5 py-2.5 rounded-xl hm-btn-primary font-extrabold uppercase tracking-wider cursor-pointer flex items-center justify-center gap-1.5 text-xs"
          >
            <Plus size={14} /> Add Rule
          </button>
        </form>
          </div>

        {/* Point 2: Created Rules List with Full Pencil Edit for ALL Data */}
          <div
            aria-label="All scheduled ledger entries"
            className="divide-y hm-border border-y text-xs overflow-x-auto"
          >
            {scheduledRules.length === 0 ? (
              <p className="py-6 text-center hm-text-muted">
                No scheduled entries yet. Add a rule above to keep every SIP, bill, and subscription listed here.
              </p>
            ) : scheduledRules.map((rule) => {
            const isEditing = editingRuleId === rule.id;
            const missingSipHolding =
              rule.category === "SIP" &&
              !activeInvestments.some(
                (investment) => investment.id === rule.linkedInvestmentId,
              );
            const ruleAccount = spendableBanks.find(
              (account) => account.id === rule.accountId,
            );
            const ruleAccountBalance = Number(
              finState.computedAccounts.find(
                (account) => account.id === rule.accountId,
              )?.currentBalance || 0,
            );
            const missingRuleAccount = !ruleAccount;
            const ruleExceedsAvailable =
              Number(rule.amount) > 0 &&
              Number(rule.amount) > ruleAccountBalance;
            const ruleAccountId = spendableBanks.some(
              (account) => account.id === ruleDraft.accountId,
            )
              ? ruleDraft.accountId
              : "";
            const bankName = ruleAccount?.name || "Account unavailable";

            return (
              <div key={rule.id} className="py-4">
                {isEditing ? (
                  <div className="p-4 rounded-2xl border hm-surface hm-border grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
                    <div>
                      <label className="text-[10px] hm-text-muted block mb-1">
                        Rule Title
                      </label>
                      <input
                        type="text"
                        value={ruleDraft.title || ""}
                        onChange={(e) =>
                          setRuleDraft({ ...ruleDraft, title: e.target.value })
                        }
                        className="hm-input w-full rounded-xl px-3 py-2"
                      />
                    </div>

                    <div>
                      <label className="text-[10px] hm-text-muted block mb-1">
                        Category
                      </label>
                      <select
                        value={ruleDraft.category || "SIP"}
                        onChange={(e) =>
                          setRuleDraft({
                            ...ruleDraft,
                            category: e.target.value,
                          })
                        }
                        className="hm-input w-full rounded-xl px-2.5 py-2"
                      >
                        <option value="SIP">SIP</option>
                        <option value="EMI">EMI</option>
                        <option value="Insurance">Insurance</option>
                        <option value="Subscription">Subscription</option>
                        <option value="Bill">Fixed Bill</option>
                      </select>
                    </div>

                    {(ruleDraft.category || "SIP") === "SIP" && (
                      <div>
                        <label className="text-[10px] hm-text-muted block mb-1">
                          Linked holding
                        </label>
                        <select
                          required
                          value={ruleDraft.linkedInvestmentId || ""}
                          onChange={(e) =>
                            setRuleDraft({
                              ...ruleDraft,
                              linkedInvestmentId: e.target.value,
                            })
                          }
                          className="hm-input w-full rounded-xl px-2.5 py-2"
                        >
                          <option value="" disabled>Select a holding</option>
                          {activeInvestments.map((investment) => (
                            <option key={investment.id} value={investment.id}>
                              {investment.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div>
                      <label className="text-[10px] hm-text-muted block mb-1">
                        Amount (₹)
                      </label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        value={ruleDraft.amount ?? 0}
                        onChange={(e) =>
                          setRuleDraft({
                            ...ruleDraft,
                            amount: Number(e.target.value),
                          })
                        }
                        className="hm-input font-mono-num w-full rounded-xl px-3 py-2 font-bold"
                      />
                    </div>

                    <div>
                      <label className="text-[10px] hm-text-muted block mb-1">
                        Frequency
                      </label>
                      <select
                        value={ruleDraft.frequency || "Monthly"}
                        onChange={(e) =>
                          setRuleDraft({
                            ...ruleDraft,
                            frequency: e.target.value,
                          })
                        }
                        className="hm-input w-full rounded-xl px-2.5 py-2"
                      >
                        {AUTOPAY_FREQUENCIES.map((freq) => (
                          <option key={freq} value={freq}>
                            {freq}
                          </option>
                        ))}
                      </select>
                      {ruleDraft.frequency === "Every N days" && (
                        <input
                          type="number"
                          min="1"
                          step="1"
                          required
                          aria-label="Custom interval in days"
                          value={ruleDraft.intervalDays || ""}
                          onChange={(e) =>
                            setRuleDraft({
                              ...ruleDraft,
                              intervalDays: Number(e.target.value),
                            })
                          }
                          className="hm-input mt-1 w-full rounded-xl px-2.5 py-2"
                        />
                      )}
                    </div>

                    <div>
                      <label className="text-[10px] hm-text-muted block mb-1">
                        Scheduled date
                      </label>
                      <CalendarDatePicker
                        value={ruleDraft.deductDate || getTodayISO()}
                        onChange={(dVal) => {
                          if (!dVal) return;
                          const dNum = Number(dVal.split("-")[2]) || 1;
                          setRuleDraft({
                            ...ruleDraft,
                            deductDate: dVal,
                            deductDay: dNum,
                          });
                        }}
                        ariaLabel="Scheduled ledger date"
                        className="w-full"
                      />
                    </div>

                    <div className="flex items-center gap-1.5">
                      <div className="flex-1">
                        <label className="text-[10px] hm-text-muted block mb-1">
                          Bank
                        </label>
                        <select
                          required
                          value={ruleAccountId}
                          onChange={(e) =>
                            setRuleDraft({
                              ...ruleDraft,
                              accountId: e.target.value,
                            })
                          }
                          className="hm-input w-full rounded-xl px-2 py-2"
                        >
                          {!ruleAccountId && (
                            <option value="" disabled>
                              {spendableBanks.length
                                ? "Select an active account"
                                : "Add an active account first"}
                            </option>
                          )}
                          {spendableBanks.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                        </select>
                        {!ruleAccountId && (
                          <p role="alert" className="mt-1 text-[10px] leading-relaxed text-rose-500">
                            The saved funding account is unavailable. Select the
                            intended active account before saving.
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!spendableBanks.length}
                        onClick={() => {
                          if (
                            ruleDraft.frequency === "Every N days" &&
                            (!Number.isInteger(Number(ruleDraft.intervalDays)) ||
                              Number(ruleDraft.intervalDays) < 1)
                          ) {
                            setRuleError("Enter a repeat interval of at least 1 day.");
                            return;
                          }
                          const selectedAccountId = ruleAccountId;
                          if (
                            !spendableBanks.some(
                              (account) => account.id === selectedAccountId,
                            ) ||
                            !String(ruleDraft.title || "").trim() ||
                            !Number.isFinite(Number(ruleDraft.amount)) ||
                            Number(ruleDraft.amount) <= 0 ||
                            ((ruleDraft.category || "SIP") === "SIP" &&
                              !activeInvestments.some(
                                (investment) =>
                                  investment.id === ruleDraft.linkedInvestmentId,
                              ))
                          ) {
                            setRuleError("Choose an active account and, for SIPs, a linked holding; enter an amount above ₹0.");
                            return;
                          }
                          setRuleError("");
                          onUpdateAutopay(rule.id, {
                            ...ruleDraft,
                            title: String(ruleDraft.title || "").trim(),
                            amount: Number(ruleDraft.amount),
                            accountId: selectedAccountId,
                            ...(ruleDraft.category === "SIP"
                              ? {}
                              : { linkedInvestmentId: undefined }),
                          });
                          setEditingRuleId(null);
                        }}
                        title="Save Rule Changes"
                        className="min-h-11 min-w-11 rounded-xl hm-btn-primary mt-4 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Check size={14} />
                      </button>
                      <button
                        type="button"
                        className="min-h-11 min-w-11 rounded-xl border hm-border mt-4 cursor-pointer"
                        onClick={() => {
                          setEditingRuleId(null);
                          setRuleError("");
                        }}
                        title="Cancel"
                      >
                        <X size={14} />
                      </button>
                    </div>
                    {ruleError && (
                      <p role="alert" className="text-xs font-semibold text-rose-500 sm:col-span-2 lg:col-span-6">
                        {ruleError}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0">
                    <div className="min-w-0 flex-1">
                      <span className="px-2 py-0.5 rounded border hm-elevated hm-border text-[10px] font-bold mr-2 inline-block whitespace-nowrap">
                        {rule.category} • {rule.frequency === "Every N days"
                          ? `Every ${rule.intervalDays || "?"} days`
                          : rule.frequency}
                      </span>
                      <strong className="text-sm font-extrabold">
                        {rule.title}
                      </strong>
                      <span className="hm-text-muted ml-2 block sm:inline">
                        (Next ledger date:{" "}
                        <strong>
                          {rule.deductDate
                            ? formatDateDisplay(rule.deductDate)
                            : `Day ${rule.deductDay}`}
                        </strong>{" "}
                        • {bankName})
                      </span>
                    </div>

                    {missingSipHolding && (
                      <p role="alert" className="mt-2 text-[11px] font-semibold text-rose-500">
                        This SIP is not linked to an active Wealth holding. Edit the rule to relink it; no ledger entry will be recorded until fixed.
                      </p>
                    )}
                    {missingRuleAccount && (
                      <p role="alert" className="mt-2 text-[11px] font-semibold text-rose-500">
                        This rule's funding account is unavailable. Edit the rule and
                        choose an active account before recording it.
                      </p>
                    )}
                    {ruleAccount && ruleExceedsAvailable && (
                      <p role="status" className="mt-2 text-[11px] leading-relaxed text-amber-600 dark:text-amber-400">
                        The rule amount exceeds the current available ledger balance
                        of {formatINR(ruleAccountBalance, hideBalances)} in {bankName}.
                        Recording it may put that ledger balance below zero.
                      </p>
                    )}

                    <div className="flex items-center gap-2 shrink-0 flex-wrap">
                      <span className="font-mono-num font-extrabold text-sm">
                        {formatINR(rule.amount, hideBalances)}
                      </span>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingRuleId(rule.id);
                          setRuleError("");
                          setRuleDraft({
                            ...rule,
                            deductDate: rule.deductDate || getTodayISO(),
                          });
                        }}
                        title="Edit All Rule Details"
                        className="p-1.5 rounded-lg border hm-elevated hm-border hm-text-muted hover:opacity-100 cursor-pointer"
                      >
                        <Pencil size={13} />
                      </button>

                      <button
                        type="button"
                        onClick={() => onExecuteAutopayNow(rule)}
                        disabled={missingSipHolding || missingRuleAccount}
                        title="Record this occurrence in the ledger; no money will be moved"
                        className="min-h-11 rounded-lg hm-btn-primary px-3 py-1.5 font-bold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        Record now
                      </button>

                      <button
                        type="button"
                        aria-label={`Delete ${rule.title} rule`}
                        onClick={() => onDeleteAutopay(rule.id)}
                        className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg hm-text-muted hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. MANUAL TRANSACTION REMINDERS & EMAIL LOG */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-6 space-y-4 text-xs">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wider flex items-center gap-2">
              <BellRing size={15} /> Manual Transaction Reminders ({manualAlerts.length})
            </h2>
            <button
              type="button"
              onClick={() => setManualRemindersOpen((open) => !open)}
              aria-expanded={manualRemindersOpen}
              className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border hm-border px-3 py-1.5 text-[11px] font-bold"
            >
              {manualRemindersOpen ? "Hide" : "Show"}
              {manualRemindersOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          </div>

          {manualRemindersOpen && (
            <div className="space-y-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!mTitle.trim()) return;
              onAddManualAlert({
                id: "malert_" + Date.now(),
                title: mTitle.trim(),
                amount: Number(mAmount) || 0,
                alertDate: mDate,
              });
              setMTitle("");
              setMAmount("");
            }}
            className="grid grid-cols-1 sm:grid-cols-3 gap-2.5"
          >
            <input
              type="text"
              required
              placeholder="Reminder note..."
              value={mTitle}
              onChange={(e) => setMTitle(e.target.value)}
              className="hm-input sm:col-span-3 rounded-xl px-3.5 py-2.5 outline-none"
            />
            <input
              type="number"
              placeholder="₹ Amount"
              value={mAmount}
              onChange={(e) => setMAmount(e.target.value)}
              className="hm-input font-mono-num rounded-xl px-3.5 py-2 outline-none"
            />
            <CalendarDatePicker
              value={mDate}
              onChange={setMDate}
              ariaLabel="Reminder date"
              className="w-full"
            />
            <button
              type="submit"
              className="rounded-xl hm-btn-primary font-extrabold uppercase py-2 cursor-pointer"
            >
              + Set Alert
            </button>
          </form>

          <div className="divide-y hm-border border-t">
            {manualAlerts.length === 0 ? (
              <p className="py-6 text-center hm-text-muted">
                No manual reminders yet.
              </p>
            ) : manualAlerts.map((ma) => (
              <div
                key={ma.id}
                className="py-3 flex items-center justify-between gap-2"
              >
                <div>
                  <p className="font-bold">{ma.title}</p>
                  <p className="text-[11px] hm-text-muted">
                    Date: {formatDateDisplay(ma.alertDate)}{" "}
                    {ma.amount > 0 ? `• ${formatINR(ma.amount)}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() =>
                      onDispatchAlert(
                        `Reminder: ${ma.title} (${formatINR(ma.amount)}) scheduled for ${formatDateDisplay(ma.alertDate)}.`,
                        "PAYMENT REMINDER",
                      )
                    }
                    className="px-3 py-1.5 rounded-lg border hm-elevated hm-border font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Mail size={12} /> Email Reminder
                  </button>
                  <button
                    onClick={() => onDeleteManualAlert(ma.id)}
                    className="p-1 hm-text-muted hover:text-rose-500 cursor-pointer"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            ))}
          </div>
            </div>
          )}
        </div>

        <div className="lg:col-span-6 space-y-4 text-xs">
          <div className="flex flex-col gap-2 border-b hm-border pb-3 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-extrabold uppercase tracking-wider flex items-center gap-2">
              <Mail size={15} /> Email Request Log ({alertLogs.length})
            </h2>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() =>
                  onDispatchAlert(
                    `Executive Portfolio Summary: Selected Banks ${formatINR(finState.selectedBankBalance)}, Net Worth ${formatINR(finState.netWorth)}.`,
                    "PORTFOLIO STATEMENT",
                  )
                }
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border hm-elevated hm-border px-3.5 py-1.5 font-bold cursor-pointer"
              >
                <Mail size={12} /> Email Portfolio Summary
              </button>
              <button
                type="button"
                disabled={!alertLogs.length}
                aria-label="Delete all email request logs"
                onClick={() => {
                  if (!window.confirm(`Delete all ${alertLogs.length} email request logs? This cannot be undone.`)) return;
                  onClearEmailRequestLogs();
                }}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-rose-500/40 px-3.5 py-1.5 font-bold text-rose-500 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Trash2 size={12} /> Clear all logs
              </button>
            </div>
          </div>

          <div className="divide-y hm-border border-y max-h-64 overflow-y-auto">
            {alertLogs.length === 0 ? (
              <p className="py-8 text-center hm-text-muted">
                No email requests recorded yet.
              </p>
            ) : (
              alertLogs.map((log) => (
                <div key={log.id} className="py-2.5 space-y-0.5">
                  <div className="flex justify-between text-[10px] font-bold hm-text-muted">
                    <span>
                      {log.channel?.startsWith("Email Dispatch →")
                        ? log.channel.replace(
                            "Email Dispatch →",
                            "Prior request (delivery unconfirmed) →",
                          )
                        : log.channel}
                    </span>
                    <span>{log.time}</span>
                  </div>
                  <p className="font-semibold">
                    {getAlertLogDisplayMessage(log.message)}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
