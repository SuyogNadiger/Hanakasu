import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowLeftRight, ArrowUpRight, Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { formatINR } from '../engine/financeEngine';

const EMPTY_TRANSACTIONS = [];

function sumTransactions(transactions, type) {
  return transactions
    .filter(transaction => transaction.type === type)
    .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
}

function summarizeCategories(transactions, type, categories) {
  const knownCategories = new Map(categories.map(category => [category.id, category]));
  const grouped = new Map();
  transactions
    .filter(transaction => transaction.type === type)
    .forEach(transaction => {
      const category = knownCategories.get(transaction.categoryId);
      const key = category?.id || 'uncategorized';
      if (!grouped.has(key)) {
        grouped.set(key, {
          id: key,
          name: category?.name || 'Uncategorized',
          color: category?.color || '#64748B',
          icon: category?.icon || '•',
          total: 0,
          subcategories: new Map(),
        });
      }
      const group = grouped.get(key);
      const amount = Number(transaction.amount) || 0;
      const subcategory = transaction.subcategory || 'No subcategory';
      group.total += amount;
      group.subcategories.set(
        subcategory,
        (group.subcategories.get(subcategory) || 0) + amount,
      );
    });

  return [...grouped.values()]
    .map(group => ({
      ...group,
      subcategories: [...group.subcategories.entries()]
        .map(([name, amount]) => ({ name, amount }))
        .sort((a, b) => b.amount - a.amount),
    }))
    .sort((a, b) => b.total - a.total);
}

function DonutChart({ title, groups, total, hideBalances }) {
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <div className="relative h-36 w-36 shrink-0" role="img" aria-label={`${title} category breakdown`}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle
          cx="50"
          cy="50"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="12"
          className="hm-text-muted opacity-15"
        />
        {total > 0 && groups.map((group) => {
          const length = (group.total / total) * circumference;
          const segment = (
            <circle
              key={group.id}
              cx="50"
              cy="50"
              r={radius}
              fill="none"
              stroke={group.color}
              strokeWidth="12"
              strokeDasharray={`${length} ${circumference - length}`}
              strokeDashoffset={-offset}
            />
          );
          offset += length;
          return segment;
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
        <span className="text-[9px] font-bold uppercase tracking-wider hm-text-muted">Total</span>
        <strong className="max-w-full truncate font-mono-num text-xs font-extrabold">
          {formatINR(total, hideBalances)}
        </strong>
      </div>
    </div>
  );
}

function BreakdownSection({ title, icon, color, groups, total, hideBalances }) {
  const Icon = icon;

  return (
    <section className="space-y-4 rounded-2xl border hm-surface hm-border p-5">
      <div className="flex items-start justify-between gap-3 border-b hm-border pb-3">
        <div className="flex items-center gap-2.5">
          <Icon size={18} className={color} />
          <div>
            <h2 className="text-sm font-extrabold uppercase tracking-wider">{title}</h2>
            <p className="text-[11px] hm-text-muted">{groups.length} categories</p>
          </div>
        </div>
        <span className={`font-mono-num text-lg font-extrabold ${color}`}>
          {formatINR(total, hideBalances, true)}
        </span>
      </div>

      <div className="grid grid-cols-1 items-center gap-5 sm:grid-cols-[9rem_minmax(0,1fr)]">
        <DonutChart title={title} groups={groups} total={total} hideBalances={hideBalances} />
        {groups.length === 0 ? (
          <p className="py-5 text-xs hm-text-muted">No {title.toLowerCase()} recorded for this month.</p>
        ) : (
          <div className="space-y-4">
            {groups.map(group => {
              const sharePct = total > 0 ? (group.total / total) * 100 : 0;
              return (
                <details key={group.id} className="group">
                  <summary className="list-none cursor-pointer">
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <span className="flex min-w-0 items-center gap-2 font-bold">
                        <span
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-sm"
                          style={{ backgroundColor: `${group.color}25`, color: group.color }}
                        >
                          {group.icon}
                        </span>
                        <span className="truncate">{group.name}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block font-mono-num font-bold">
                          {formatINR(group.total, hideBalances)}
                        </span>
                        <span className="text-[10px] hm-text-muted">{sharePct.toFixed(1)}%</span>
                      </span>
                    </div>
                    <div className="ml-9 mt-2 h-1.5 overflow-hidden rounded-full hm-elevated">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${Math.min(100, sharePct)}%`, backgroundColor: group.color }}
                      />
                    </div>
                  </summary>
                  <div className="ml-9 mt-2 space-y-1 border-l hm-border pl-3">
                    {group.subcategories.map(subcategory => (
                      <div key={subcategory.name} className="flex items-center justify-between gap-3 py-1 text-[11px] hm-text-muted">
                        <span className="truncate">{subcategory.name}</span>
                        <span className="font-mono-num">{formatINR(subcategory.amount, hideBalances)}</span>
                      </div>
                    ))}
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

const EMPTY_CATEGORY_DRAFT = {
  name: '',
  type: 'expense',
  icon: '•',
  color: '#64748B',
  subcategories: [],
};

export default function CategoriesView({
  data,
  selectedMonth,
  hideBalances,
  onChangeMonth,
  onAddCategory,
  onUpdateCategory,
}) {
  const transactions = data.transactions || EMPTY_TRANSACTIONS;
  const categories = data.categories || [];
  const [categoryFormOpen, setCategoryFormOpen] = useState(false);
  const [editingCategoryId, setEditingCategoryId] = useState(null);
  const [categoryDraft, setCategoryDraft] = useState(EMPTY_CATEGORY_DRAFT);
  const [subcategoryOrigins, setSubcategoryOrigins] = useState([]);
  const [newSubcategory, setNewSubcategory] = useState('');
  const monthTransactions = useMemo(
    () => transactions.filter(transaction => transaction.date?.slice(0, 7) === selectedMonth),
    [transactions, selectedMonth],
  );
  const expenseGroups = useMemo(
    () => summarizeCategories(monthTransactions, 'expense', data.categories || []),
    [monthTransactions, data.categories],
  );
  const incomeGroups = useMemo(
    () => summarizeCategories(monthTransactions, 'income', data.categories || []),
    [monthTransactions, data.categories],
  );
  const monthlyIncome = sumTransactions(monthTransactions, 'income');
  const monthlyExpenses = sumTransactions(monthTransactions, 'expense');
  const otherActivity = monthTransactions.filter(
    transaction => !['income', 'expense'].includes(transaction.type),
  );
  const transferTotal = otherActivity
    .filter(transaction => transaction.type === 'transfer')
    .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
  const cardPaymentsTotal = otherActivity
    .filter(transaction => transaction.type === 'cc_bill_payment')
    .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);
  const savingsTotal = otherActivity
    .filter(transaction => ['goal_contrib', 'investment_contrib'].includes(transaction.type))
    .reduce((sum, transaction) => sum + (Number(transaction.amount) || 0), 0);

  const monthLabel = new Date(`${selectedMonth}-01T12:00:00`).toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  const startNewCategory = () => {
    setEditingCategoryId(null);
    setCategoryDraft({ ...EMPTY_CATEGORY_DRAFT, subcategories: [] });
    setSubcategoryOrigins([]);
    setNewSubcategory('');
    setCategoryFormOpen(true);
  };

  const startEditingCategory = (category) => {
    setEditingCategoryId(category.id);
    setCategoryDraft({
      ...category,
      subcategories: [...(category.subcategories || [])],
    });
    setSubcategoryOrigins([...(category.subcategories || [])]);
    setNewSubcategory('');
    setCategoryFormOpen(true);
  };

  const addDraftSubcategory = () => {
    const name = newSubcategory.trim();
    if (!name) return;
    if (categoryDraft.subcategories.some((item) => item.toLowerCase() === name.toLowerCase())) {
      alert('That subcategory already exists.');
      return;
    }
    setCategoryDraft((draft) => ({
      ...draft,
      subcategories: [...draft.subcategories, name],
    }));
    setSubcategoryOrigins((origins) => [...origins, null]);
    setNewSubcategory('');
  };

  const saveCategory = (event) => {
    event.preventDefault();
    const name = categoryDraft.name.trim();
    const subcategories = categoryDraft.subcategories.map((item) => item.trim());
    if (!name || !categoryDraft.icon.trim()) {
      alert('Enter a category name and icon.');
      return;
    }
    if (subcategories.some((item) => !item) ||
      new Set(subcategories.map((item) => item.toLowerCase())).size !== subcategories.length) {
      alert('Subcategories must be filled in and unique.');
      return;
    }
    const saved = editingCategoryId
      ? onUpdateCategory(
          editingCategoryId,
          {
            name,
            icon: categoryDraft.icon.trim(),
            color: categoryDraft.color,
            subcategories,
          },
          Object.fromEntries(
            subcategoryOrigins
              .map((oldName, index) => [oldName, subcategories[index]])
              .filter(([oldName, newName]) => oldName && newName && oldName !== newName),
          ),
        )
      : onAddCategory({
          id: `custom_cat_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          ...categoryDraft,
          name,
          icon: categoryDraft.icon.trim(),
          subcategories,
        });
    if (saved) {
      setCategoryFormOpen(false);
      setEditingCategoryId(null);
    }
  };

  return (
    <div className="space-y-7">
      <section className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">Categories</h1>
          <p className="mt-1 text-xs hm-text-muted">Spending, income, and category details for {monthLabel}.</p>
        </div>
        <label className="text-[10px] font-bold uppercase tracking-wider hm-text-muted">
          View month
          <input
            type="month"
            aria-label="Choose categories month"
            value={selectedMonth}
            onChange={(event) => {
              if (/^\d{4}-\d{2}$/.test(event.target.value)) onChangeMonth(event.target.value);
            }}
            className="hm-input mt-1 min-h-11 w-full rounded-xl px-3 py-2 text-xs sm:w-auto"
          />
        </label>
      </section>

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border hm-surface hm-border p-4">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider hm-text-muted">
            <ArrowDownRight size={13} className="text-rose-500" /> Expenses
          </span>
          <strong className="mt-2 block font-mono-num text-xl text-rose-500">
            {formatINR(monthlyExpenses, hideBalances, true)}
          </strong>
        </div>
        <div className="rounded-2xl border hm-surface hm-border p-4">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider hm-text-muted">
            <ArrowUpRight size={13} className="text-emerald-500" /> Income
          </span>
          <strong className="mt-2 block font-mono-num text-xl text-emerald-500">
            {formatINR(monthlyIncome, hideBalances, true)}
          </strong>
        </div>
        <div className="rounded-2xl border hm-surface hm-border p-4">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider hm-text-muted">
            <ArrowLeftRight size={13} className="hm-text-muted" /> Net flow
          </span>
          <strong className={`mt-2 block font-mono-num text-xl ${monthlyIncome - monthlyExpenses >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
            {formatINR(monthlyIncome - monthlyExpenses, hideBalances, true)}
          </strong>
        </div>
      </section>

      <section className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <BreakdownSection
          title="Spending"
          icon={ArrowDownRight}
          color="text-rose-500"
          groups={expenseGroups}
          total={monthlyExpenses}
          hideBalances={hideBalances}
        />
        <BreakdownSection
          title="Income"
          icon={ArrowUpRight}
          color="text-emerald-500"
          groups={incomeGroups}
          total={monthlyIncome}
          hideBalances={hideBalances}
        />
      </section>

      <section className="rounded-2xl border hm-surface hm-border p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-extrabold uppercase tracking-wider">Other money movements</h2>
            <p className="mt-1 text-[11px] hm-text-muted">Transfers and savings contributions, shown separately from income and expenses.</p>
          </div>
          <div className="flex gap-5 text-xs">
            <span>Transfers <strong className="ml-1 font-mono-num">{formatINR(transferTotal, hideBalances)}</strong></span>
            <span>Savings <strong className="ml-1 font-mono-num">{formatINR(savingsTotal, hideBalances)}</strong></span>
            <span>Card payments <strong className="ml-1 font-mono-num">{formatINR(cardPaymentsTotal, hideBalances)}</strong></span>
          </div>
        </div>
        {otherActivity.length > 0 && (
          <p className="mt-3 text-[11px] hm-text-muted">{otherActivity.length} other transaction{otherActivity.length === 1 ? '' : 's'} this month. Transfers are not treated as spending.</p>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border hm-surface hm-border p-5">
        <div className="flex flex-col gap-3 border-b hm-border pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-extrabold uppercase tracking-wider">Manage categories</h2>
            <p className="mt-1 text-[11px] hm-text-muted">Add categories or edit their names, icons, colors, and subcategories.</p>
          </div>
          <button
            type="button"
            onClick={categoryFormOpen && !editingCategoryId ? () => setCategoryFormOpen(false) : startNewCategory}
            className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl hm-btn-primary px-4 py-2 text-xs font-bold"
          >
            {categoryFormOpen && !editingCategoryId ? <X size={14} /> : <Plus size={14} />}
            {categoryFormOpen && !editingCategoryId ? 'Close form' : 'Add category'}
          </button>
        </div>

        {categoryFormOpen && (
          <form onSubmit={saveCategory} className="grid grid-cols-1 gap-3 rounded-xl border hm-border hm-elevated p-4 sm:grid-cols-2">
            <label className="text-[10px] font-bold uppercase hm-text-muted">
              Category name
              <input
                required
                maxLength={50}
                value={categoryDraft.name}
                onChange={(event) => setCategoryDraft({ ...categoryDraft, name: event.target.value })}
                className="hm-input mt-1 min-h-11 w-full rounded-xl px-3 py-2 text-xs normal-case"
              />
            </label>
            <label className="text-[10px] font-bold uppercase hm-text-muted">
              Type
              <select
                value={categoryDraft.type}
                disabled={Boolean(editingCategoryId)}
                onChange={(event) => setCategoryDraft({ ...categoryDraft, type: event.target.value })}
                className="hm-input mt-1 min-h-11 w-full rounded-xl px-3 py-2 text-xs normal-case disabled:opacity-70"
              >
                <option value="expense">Expense</option>
                <option value="income">Income</option>
              </select>
              {editingCategoryId && <span className="mt-1 block normal-case">Type stays fixed to preserve ledger classification.</span>}
            </label>
            <label className="text-[10px] font-bold uppercase hm-text-muted">
              Icon
              <input
                required
                maxLength={6}
                value={categoryDraft.icon}
                onChange={(event) => setCategoryDraft({ ...categoryDraft, icon: event.target.value })}
                className="hm-input mt-1 min-h-11 w-full rounded-xl px-3 py-2 text-sm normal-case"
              />
            </label>
            <label className="text-[10px] font-bold uppercase hm-text-muted">
              Color
              <input
                type="color"
                value={categoryDraft.color}
                onChange={(event) => setCategoryDraft({ ...categoryDraft, color: event.target.value })}
                className="hm-input mt-1 h-11 w-full cursor-pointer rounded-xl p-1"
              />
            </label>
            <div className="space-y-2 sm:col-span-2">
              <p className="text-[10px] font-bold uppercase hm-text-muted">Subcategories</p>
              {categoryDraft.subcategories.map((subcategory, index) => (
                <div key={`${editingCategoryId || 'new'}-${index}`} className="flex gap-2">
                  <input
                    aria-label={`Subcategory ${index + 1}`}
                    maxLength={50}
                    value={subcategory}
                    onChange={(event) => setCategoryDraft({
                      ...categoryDraft,
                      subcategories: categoryDraft.subcategories.map((item, itemIndex) =>
                        itemIndex === index ? event.target.value : item,
                      ),
                    })}
                    className="hm-input min-h-11 min-w-0 flex-1 rounded-xl px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryDraft({
                        ...categoryDraft,
                        subcategories: categoryDraft.subcategories.filter((_, itemIndex) => itemIndex !== index),
                      });
                      setSubcategoryOrigins((origins) => origins.filter((_, itemIndex) => itemIndex !== index));
                    }}
                    aria-label={`Remove ${subcategory || `subcategory ${index + 1}`}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-rose-500/40 text-rose-500"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
              <div className="flex gap-2">
                <input
                  value={newSubcategory}
                  onChange={(event) => setNewSubcategory(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.preventDefault();
                      addDraftSubcategory();
                    }
                  }}
                  placeholder="Add a subcategory"
                  className="hm-input min-h-11 min-w-0 flex-1 rounded-xl px-3 py-2 text-xs"
                />
                <button type="button" onClick={addDraftSubcategory} className="inline-flex min-h-11 items-center gap-1 rounded-xl border hm-border px-3 py-2 text-xs font-bold">
                  <Plus size={13} /> Add
                </button>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t hm-border pt-3 sm:col-span-2">
              <button type="button" onClick={() => setCategoryFormOpen(false)} className="min-h-11 rounded-xl border hm-border px-4 py-2 text-xs font-bold">Cancel</button>
              <button type="submit" className="inline-flex min-h-11 items-center gap-1.5 rounded-xl hm-btn-primary px-4 py-2 text-xs font-extrabold">
                <Check size={14} /> {editingCategoryId ? 'Save category' : 'Create category'}
              </button>
            </div>
          </form>
        )}

        {['expense', 'income'].map((type) => {
          const typeCategories = categories.filter((category) => category.type === type);
          return (
            <div key={type} className="space-y-2">
              <h3 className="text-[10px] font-bold uppercase tracking-wider hm-text-muted">
                {type} categories
              </h3>
              {typeCategories.map((category) => (
                <div key={category.id} className="flex items-start justify-between gap-3 rounded-xl border hm-border p-3">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-base" style={{ backgroundColor: `${category.color || '#64748B'}25`, color: category.color || '#64748B' }}>
                      {category.icon || '•'}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-extrabold">{category.name}</p>
                      <p className="mt-0.5 text-[10px] hm-text-muted">
                        {(category.subcategories || []).length
                          ? category.subcategories.join(' · ')
                          : 'No subcategories'}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => startEditingCategory(category)}
                    aria-label={`Edit ${category.name} category`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border hm-border hm-text-muted"
                  >
                    <Pencil size={14} />
                  </button>
                </div>
              ))}
              {typeCategories.length === 0 && <p className="text-xs hm-text-muted">No {type} categories yet.</p>}
            </div>
          );
        })}
      </section>

    </div>
  );
}
