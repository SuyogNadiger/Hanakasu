import React, { useState, useMemo, useCallback } from 'react';
import {
  SlidersHorizontal, Download, Plus, Settings, Star,
  RotateCcw, Users, Trash2, Edit2, BellPlus, X, AlertTriangle
} from 'lucide-react';
import {
  compareTransactionsByDateTimeDesc,
  formatINR,
  parseLocalDateISO,
} from '../engine/financeEngine';
import { BrandLogo } from '../components/Sidebar';

function toISODate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function getExportRange(preset, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (preset === 'this-month') {
    return { start: toISODate(new Date(today.getFullYear(), today.getMonth(), 1)), end: toISODate(today) };
  }
  if (preset === 'last-month') {
    return {
      start: toISODate(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
      end: toISODate(new Date(today.getFullYear(), today.getMonth(), 0)),
    };
  }
  if (preset === 'last-3-months') {
    const start = new Date(today);
    start.setDate(1);
    start.setMonth(start.getMonth() - 3);
    start.setDate(Math.min(today.getDate(), new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate()));
    return { start: toISODate(start), end: toISODate(today) };
  }
  if (preset === 'last-year') {
    const year = today.getFullYear() - 1;
    return { start: `${year}-01-01`, end: `${year}-12-31` };
  }
  const yearAgo = new Date(today);
  yearAgo.setFullYear(yearAgo.getFullYear() - 1);
  return { start: toISODate(yearAgo), end: toISODate(today) };
}

export default function TransactionsView({
  data,
  hideBalances,
  onOpenQuickAdd,
  onEditTx,
  onUpdateTxDirect,
  onDeleteTx,
  onCreateManualAlert,
  lastDeletedTx,
  onUndoDelete
}) {
  const { transactions = [], accounts = [], categories = [] } = data;

  const [filtersOpen, setFiltersOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [accountFilter, setAccountFilter] = useState('all');
  const [starredOnly, setStarredOnly] = useState(false);
  const [unresolvedOnly, setUnresolvedOnly] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportRange, setExportRange] = useState(() => getExportRange('this-month'));

  // Gear Menu Dropdown State
  const [openGearId, setOpenGearId] = useState(null);

  // AlertDialog State before Deleting (Point 10)
  const [confirmDeleteTx, setConfirmDeleteTx] = useState(null);

  // Split Transaction Modal State (Point 10)
  const [splitModalTx, setSplitModalTx] = useState(null);
  const [numPeople, setNumPeople] = useState(2);
  const [friendShares, setFriendShares] = useState([{ name: 'Person 1', amount: '' }]);

  const getAccount = (id, reserveId, customSourceName) => {
    if (id === 'liquid_mf') return { name: 'Liquid MF (Savings)', brand: 'liquid' };
    if (id?.startsWith('emergency_reserve:')) {
      const reserve = data.emergencyReserves?.find(
        (item) => item.id === (reserveId || id.slice('emergency_reserve:'.length)),
      );
      return { name: reserve?.name || customSourceName || 'Emergency reserve', brand: 'liquid' };
    }
    if (id === 'custom_reserve') {
      const reserve = data.emergencyReserves?.find((item) => item.id === reserveId);
      return {
        name: customSourceName || reserve?.customSourceName || 'Custom location',
        brand: 'bank',
      };
    }
    if (id === 'emergency_reserve') {
      return {
        name: data.emergencyReserve?.name || 'Emergency Reserve',
        brand: 'liquid',
      };
    }
    const account = accounts.find((item) => item.id === id);
    if (!account) return { name: 'Unknown account', brand: 'bank' };
    return {
      ...account,
      name: account.isArchived ? `${account.name} (archived)` : account.name,
    };
  };
  const getCategory = useCallback((id) => categories.find(c => c.id === id), [categories]);

  const unresolvedTransactions = useMemo(() => {
    const knownAccountIds = new Set(accounts.map((account) => account.id));
    const hasAccount = (id) =>
      id === 'liquid_mf' ||
      id === 'emergency_reserve' ||
      id === 'custom_reserve' ||
      id?.startsWith('emergency_reserve:') ||
      knownAccountIds.has(id);

    return new Set(
      transactions.filter((tx) => {
        if (!hasAccount(tx.accountId)) return true;
        if (tx.type === 'transfer') {
          return !tx.toAccountId || !hasAccount(tx.toAccountId);
        }
        return (
          tx.type === 'cc_bill_payment' &&
          (!tx.toAccountId || !hasAccount(tx.toAccountId))
        );
      }),
    );
  }, [transactions, accounts]);

  const filtered = useMemo(() => {
    return transactions
      .filter(tx => {
        if (unresolvedOnly && !unresolvedTransactions.has(tx)) return false;
        const q = search.toLowerCase();
        const cat = getCategory(tx.categoryId);
        const matchSearch =
          !q ||
          tx.description?.toLowerCase().includes(q) ||
          tx.subcategory?.toLowerCase().includes(q) ||
          cat?.name?.toLowerCase().includes(q) ||
          String(tx.amount).includes(q);
        const matchType = typeFilter === 'all' || tx.type === typeFilter;
        const matchAcc = accountFilter === 'all' || tx.accountId === accountFilter || tx.toAccountId === accountFilter;
        const matchStar = !starredOnly || Boolean(tx.starred);
        return matchSearch && matchType && matchAcc && matchStar;
      })
      .sort(compareTransactionsByDateTimeDesc);
  }, [
    transactions,
    search,
    typeFilter,
    accountFilter,
    starredOnly,
    unresolvedOnly,
    unresolvedTransactions,
    getCategory,
  ]);

  // Summary Totals for Filtered View
  const summaryTotals = useMemo(() => {
    const inc = filtered.filter(t => t.type === 'income').reduce((s, t) => s + Number(t.amount), 0);
    const exp = filtered.filter(t => t.type === 'expense').reduce((s, t) => s + Number(t.amount), 0);
    return { inc, exp, net: inc - exp };
  }, [filtered]);

  // Group by Date for Clean Timeline Presentation
  const groupedByDate = useMemo(() => {
    const groups = {};
    filtered.forEach(tx => {
      if (!groups[tx.date]) groups[tx.date] = [];
      groups[tx.date].push(tx);
    });
    return Object.entries(groups).sort((a, b) => b[0].localeCompare(a[0]));
  }, [filtered]);

  // Open Split Calculator Modal
  const handleOpenSplitModal = (tx) => {
    setOpenGearId(null);
    const baseAmt = Number(tx.originalAmount || tx.amount) || 0;
    setSplitModalTx({ ...tx, baseAmt });
    setNumPeople(2);
    setFriendShares([{ name: 'Friend 1', amount: '' }]);
  };

  const handlePeopleCountChange = (count) => {
    const n = Math.max(2, Math.min(20, Number(count) || 2));
    setNumPeople(n);
    const othersCount = n - 1;
    const updated = Array.from({ length: othersCount }, (_, i) => ({
      name: friendShares[i]?.name || `Person ${i + 1}`,
      amount: friendShares[i]?.amount || ''
    }));
    setFriendShares(updated);
  };

  // "Split Equally" Button Handler
  const handleSplitEqually = () => {
    if (!splitModalTx) return;
    const eachShare = Number((splitModalTx.baseAmt / numPeople).toFixed(2));
    setFriendShares(prev => prev.map(p => ({ ...p, amount: String(eachShare) })));
  };

  const totalFriendsShare = friendShares.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0);
  const myRemainingSpend = splitModalTx
    ? Math.max(0, Number((splitModalTx.baseAmt - totalFriendsShare).toFixed(2)))
    : 0;

  const handleCommitSplit = () => {
    if (!splitModalTx) return;
    const splitSummary = friendShares
      .filter(p => parseFloat(p.amount) > 0)
      .map(p => `${p.name}: ₹${p.amount}`)
      .join(', ');

    onUpdateTxDirect({
      ...splitModalTx,
      originalAmount: splitModalTx.baseAmt,
      amount: myRemainingSpend,
      description: splitModalTx.description
        ? `${splitModalTx.description} (Split ${numPeople} ways • ${splitSummary})`
        : `Split bill (${splitSummary})`
    });
    setSplitModalTx(null);
  };

  const exportPDF = async () => {
    if (!exportRange.start || !exportRange.end || exportRange.start > exportRange.end) {
      alert('Choose a valid date range.');
      return;
    }
    const exportTransactions = [...transactions]
      .filter((tx) => tx.date >= exportRange.start && tx.date <= exportRange.end)
      .sort(compareTransactionsByDateTimeDesc);
    const rows = exportTransactions.map((tx) => {
      const category = getCategory(tx.categoryId)?.name || tx.type;
      return [
        tx.date,
        tx.time || '',
        tx.type,
        category,
        tx.subcategory || '',
        tx.description || '',
        getAccount(tx.accountId, tx.emergencyReserveId, tx.emergencyReserveSourceName).name,
        tx.toAccountId
          ? getAccount(tx.toAccountId, tx.emergencyReserveId, tx.emergencyReserveSourceName).name
          : '',
        `INR ${Number(tx.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        tx.paymentMethod || '',
        tx.starred ? 'Yes' : 'No',
      ];
    });
    const [{ jsPDF }, { default: autoTable }] = await Promise.all([
      import('jspdf'),
      import('jspdf-autotable'),
    ]);
    const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
    pdf.setFontSize(16);
    pdf.setFont('helvetica', 'bold');
    pdf.text('Hanakasu Mantri - Ledger', 14, 16);
    pdf.setFontSize(9);
    pdf.setFont('helvetica', 'normal');
    pdf.text(
      `Transactions: ${exportRange.start} to ${exportRange.end}  |  ${exportTransactions.length} entries`,
      14,
      22,
    );
    autoTable(pdf, {
      startY: 27,
      head: [['Date', 'Time', 'Type', 'Category', 'Subcategory', 'Description', 'From', 'To', 'Amount', 'Payment method', 'Starred']],
      body: rows.length ? rows : [['', '', '', '', '', 'No transactions in this date range.', '', '', '', '', '']],
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: 7, cellPadding: 2, overflow: 'linebreak', valign: 'middle' },
      headStyles: { fillColor: [55, 39, 69], textColor: [255, 255, 255], fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [245, 242, 248] },
      columnStyles: {
        0: { cellWidth: 19 },
        1: { cellWidth: 17 },
        2: { cellWidth: 17 },
        3: { cellWidth: 25 },
        4: { cellWidth: 25 },
        5: { cellWidth: 45 },
        6: { cellWidth: 25 },
        7: { cellWidth: 25 },
        8: { cellWidth: 25, halign: 'right' },
        9: { cellWidth: 24 },
        10: { cellWidth: 13 },
      },
      didDrawPage: () => {
        pdf.setFontSize(8);
        pdf.text(
          `Page ${pdf.getNumberOfPages()}`,
          pdf.internal.pageSize.getWidth() - 14,
          pdf.internal.pageSize.getHeight() - 7,
          { align: 'right' },
        );
      },
    });
    pdf.save(`hanakasu-mantri-ledger-${exportRange.start}-to-${exportRange.end}.pdf`);
    setExportOpen(false);
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      {unresolvedTransactions.size > 0 && (
        <div
          role="region"
          aria-label="Transactions with missing account links"
          className="flex flex-col gap-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs sm:flex-row sm:items-center sm:justify-between"
        >
          <div>
            <p className="font-extrabold">
              {unresolvedTransactions.size} transaction{unresolvedTransactions.size === 1 ? '' : 's'} need account review
            </p>
            <p className="mt-1 leading-relaxed">
              Missing account links can make calculated balances incomplete. Review each row and choose the correct account; the app will not assign one automatically.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              const next = !unresolvedOnly;
              setUnresolvedOnly(next);
              if (next) {
                setSearch('');
                setTypeFilter('all');
                setAccountFilter('all');
                setStarredOnly(false);
              }
            }}
            className="shrink-0 rounded-xl border border-amber-500/40 px-3 py-2 font-bold cursor-pointer"
          >
            {unresolvedOnly ? 'Show all transactions' : 'Review missing accounts'}
          </button>
        </div>
      )}

      {/* 1. TOP SEARCH, FILTER TOGGLE & SUMMARY BAR */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-1 min-w-[220px]">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search category, note or ₹..."
              className="hm-input flex-1 rounded-2xl px-4 py-2.5 text-xs font-semibold outline-none"
            />
            <button
              onClick={() => setFiltersOpen(!filtersOpen)}
              className={`px-3.5 py-2.5 rounded-2xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                filtersOpen ? 'hm-btn-primary' : 'hm-surface hm-border'
              }`}
              title="Filter Criteria"
            >
              <SlidersHorizontal size={14} />
              <span className="hidden sm:inline">Filters</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setExportOpen(true)}
              className="p-2.5 rounded-2xl border hm-surface hm-border text-xs font-bold cursor-pointer"
              title="Download PDF ledger"
              aria-label="Download PDF ledger"
            >
              <Download size={15} />
            </button>
            <button
              onClick={onOpenQuickAdd}
              className="px-4 py-2.5 rounded-2xl hm-btn-primary font-extrabold text-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Plus size={15} /> Add
            </button>
          </div>
        </div>

        {/* Collapsible Filter Criteria */}
        {filtersOpen && (
          <div className="p-4 rounded-2xl border hm-surface hm-border grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="hm-input rounded-xl px-3 py-2 outline-none"
            >
              <option value="all">All Types</option>
              <option value="expense">Expenses</option>
              <option value="income">Income</option>
              <option value="transfer">Transfers</option>
            </select>

            <select
              value={accountFilter}
              onChange={(e) => setAccountFilter(e.target.value)}
              className="hm-input rounded-xl px-3 py-2 outline-none"
            >
              <option value="all">All Accounts</option>
              {accounts.map(a => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
              <option value="liquid_mf">Liquid MF (Savings)</option>
            </select>

            <button
              type="button"
              onClick={() => setStarredOnly(!starredOnly)}
              className={`rounded-xl px-3 py-2 border font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                starredOnly ? 'hm-btn-primary' : 'hm-input'
              }`}
            >
              <Star size={13} className={starredOnly ? 'fill-current' : ''} />
              <span>{starredOnly ? 'Showing Starred Only' : 'Filter Starred'}</span>
            </button>
          </div>
        )}

        {/* Top Summary Totals Strip (Inflow | Outflow | Net Σ) */}
        <div className="px-4 py-2.5 rounded-2xl border hm-surface hm-border flex items-center justify-between text-xs font-mono-num">
          <span className="text-emerald-500 font-bold">
            +{formatINR(summaryTotals.inc, hideBalances, true)}
          </span>
          <span className="text-rose-400 font-bold">
            −{formatINR(summaryTotals.exp, hideBalances, true)}
          </span>
          <span className="font-extrabold">
            Σ {summaryTotals.net >= 0 ? '+' : ''}
            {formatINR(summaryTotals.net, hideBalances, true)}
          </span>
        </div>
      </div>

      {/* 5-SECOND AUTO-DISMISSING UNDO BANNER (Point 10) */}
      {lastDeletedTx && (
        <div className="p-3.5 rounded-2xl border hm-elevated hm-border flex items-center justify-between text-xs shadow-lg">
          <span>
            Deleted <strong>{lastDeletedTx.subcategory || lastDeletedTx.description || 'Transaction'}</strong> (Disappears in 5s)
          </span>
          <button
            onClick={onUndoDelete}
            className="px-3.5 py-1.5 rounded-xl hm-btn-primary font-extrabold flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw size={13} /> Undo
          </button>
        </div>
      )}

      {/* 2. DATE-GROUPED TIMELINE LEDGER */}
      {groupedByDate.length === 0 ? (
        <div className="py-16 text-center text-xs hm-text-muted">
          No transactions match your view.
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByDate.map(([dateStr, dayTxs]) => {
            const dObj = parseLocalDateISO(dateStr);
            const dayNum = dObj ? String(dObj.getDate()).padStart(2, '0') : '--';
            const weekday = dObj ? dObj.toLocaleDateString('en-IN', { weekday: 'long' }) : 'Unknown date';
            const monthYear = dObj ? dObj.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : dateStr || 'Date not set';

            const dayNet = dayTxs.reduce((acc, t) => {
              if (t.type === 'income') return acc + Number(t.amount);
              if (t.type === 'expense') return acc - Number(t.amount);
              return acc;
            }, 0);

            return (
              <div key={dateStr} className="border-b hm-border pb-4 space-y-3">
                {/* Date Group Header */}
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-3">
                    <span className="font-mono-num text-2xl font-extrabold leading-none">
                      {dayNum}
                    </span>
                    <div>
                      <p className="text-xs font-bold leading-tight">{weekday}</p>
                      <p className="text-[11px] hm-text-muted">{monthYear}</p>
                    </div>
                  </div>

                  <span
                    className={`font-mono-num text-xs font-extrabold ${
                      dayNet > 0 ? 'text-emerald-500' : dayNet < 0 ? 'text-rose-400' : 'hm-text-muted'
                    }`}
                  >
                    Σ {dayNet > 0 ? '+' : ''}
                    {formatINR(dayNet, hideBalances, true)}
                  </span>
                </div>

                {/* Day's Transactions */}
                <div className="space-y-1.5">
                  {dayTxs.map(tx => {
                    const cat = getCategory(tx.categoryId);
                    const acc = getAccount(tx.accountId, tx.emergencyReserveId, tx.emergencyReserveSourceName);
                    const toAcc = tx.toAccountId
                      ? getAccount(tx.toAccountId, tx.emergencyReserveId, tx.emergencyReserveSourceName)
                      : null;
                    const isPos = tx.type === 'income';
                    const isTransfer = tx.type === 'transfer' || tx.type === 'cc_bill_payment';

                    // Compact Primary Title: Category • Subcategory (Point 10)
                    const isContribution = ['goal_contrib', 'investment_contrib'].includes(tx.type);
                    const hasArchivedAccount = Boolean(
                      acc.isArchived || toAcc?.isArchived,
                    );
                    const primaryTitle = isTransfer
                      ? `${acc.name} → ${toAcc?.name || 'Account'}`
                      : isContribution
                        ? `${tx.type === 'goal_contrib' ? 'Goal' : 'Investment'} contribution${tx.subcategory ? ` • ${tx.subcategory}` : ''}`
                        : `${cat?.name || 'Entry'}${tx.subcategory ? ` • ${tx.subcategory}` : ''}`;

                    return (
                      <div
                        key={tx.id}
                        className="relative p-3 rounded-2xl hover:bg-[#412D15]/15 hm-hover-surface transition flex items-center justify-between gap-3"
                      >
                        {/* Left: Category Circle + Compact Info */}
                        <div
                          role="button"
                          tabIndex={hasArchivedAccount ? -1 : 0}
                          aria-label={`Edit transaction: ${primaryTitle}`}
                          onClick={() => {
                            if (!hasArchivedAccount) onEditTx(tx);
                          }}
                          onKeyDown={(event) => {
                            if (
                              !hasArchivedAccount &&
                              (event.key === 'Enter' || event.key === ' ')
                            ) {
                              event.preventDefault();
                              onEditTx(tx);
                            }
                          }}
                          className={`flex min-w-0 flex-1 items-center gap-3.5 ${hasArchivedAccount ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
                        >
                          <div
                            className="w-10 h-10 rounded-full flex items-center justify-center text-base shrink-0 text-white font-bold shadow-xs"
                            style={{ backgroundColor: cat?.color || '#412D15' }}
                          >
                            {isTransfer ? '⇄' : cat?.icon || '•'}
                          </div>

                          <div className="min-w-0">
                            {/* Compact Title + Gold Star ONLY if Starred */}
                            <div className="flex items-center gap-1.5">
                              <p className="text-xs sm:text-sm font-bold truncate">
                                {primaryTitle}
                              </p>
                              {tx.starred && (
                                <Star
                                  size={13}
                                  className="fill-amber-400 text-amber-400 shrink-0"
                                  title="Starred Transaction"
                                />
                              )}
                            </div>

                            {/* Bank Logo + Bank Name */}
                            <div className="flex items-center gap-1.5 text-[11px] hm-text-muted mt-0.5">
                              <BrandLogo brand={acc.brand} name={acc.name} size={14} />
                              <span className="font-semibold text-sky-400">{acc.name}</span>
                            </div>

                            {/* Small Subtle Narrative Note (Only if entered) */}
                            {tx.description && (
                              <p className="text-[11px] hm-text-muted truncate mt-0.5 max-w-xs sm:max-w-md">
                                {tx.description}
                              </p>
                            )}
                          </div>
                        </div>

                        {/* Right: Amount, Time & Single Settings Gear Icon */}
                        <div className="flex items-center gap-2.5 shrink-0">
                          <div
                            role="button"
                            tabIndex={hasArchivedAccount ? -1 : 0}
                            aria-label={`Edit transaction amount ${formatINR(tx.amount)}`}
                            onClick={() => {
                              if (!hasArchivedAccount) onEditTx(tx);
                            }}
                            onKeyDown={(event) => {
                              if (
                                !hasArchivedAccount &&
                                (event.key === 'Enter' || event.key === ' ')
                              ) {
                                event.preventDefault();
                                onEditTx(tx);
                              }
                            }}
                            className={`text-right ${hasArchivedAccount ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
                          >
                            <span
                              className={`font-mono-num text-sm font-extrabold block ${
                                isPos
                                  ? 'text-emerald-500'
                                  : tx.type === 'expense'
                                  ? 'text-rose-400'
                                  : ''
                              }`}
                            >
                              {isPos ? '+' : tx.type === 'expense' ? '' : ''}
                              {formatINR(tx.amount, hideBalances, true)}
                            </span>
                            {tx.time && (
                              <span className="text-[10px] hm-text-muted block">
                                {tx.time}
                              </span>
                            )}
                          </div>

                          {/* Single Settings / Gear Icon (Point 10) */}
                          <div className="relative">
                            <button
                              type="button"
                              onClick={() =>
                                setOpenGearId(openGearId === tx.id ? null : tx.id)
                              }
                              className="p-2 rounded-xl border hm-border hm-elevated hm-text-muted hover:opacity-100 cursor-pointer"
                              title="Transaction Options"
                            >
                              <Settings size={14} />
                            </button>

                            {openGearId === tx.id && (
                              <div className="absolute right-0 top-full mt-1.5 w-48 z-40 rounded-2xl border hm-surface hm-border shadow-2xl p-1.5 space-y-1 text-xs">
                                <button
                                  type="button"
                                  onClick={() => {
                                    onUpdateTxDirect({ ...tx, starred: !tx.starred });
                                    setOpenGearId(null);
                                  }}
                                  className="w-full px-3 py-2 rounded-xl text-left font-semibold flex items-center gap-2 hover:bg-[#412D15]/25 hm-hover-surface cursor-pointer"
                                >
                                  <Star
                                    size={13}
                                    className={tx.starred ? 'fill-amber-400 text-amber-400' : ''}
                                  />
                                  <span>{tx.starred ? 'Remove Star' : 'Star Transaction'}</span>
                                </button>

                                <button
                                  type="button"
                                  disabled={hasArchivedAccount}
                                  onClick={() => {
                                    setOpenGearId(null);
                                    onEditTx(tx);
                                  }}
                                  title={hasArchivedAccount ? 'Restore the account before editing this transaction.' : undefined}
                                  className="min-h-11 w-full rounded-xl px-3 py-2 text-left font-semibold flex items-center gap-2 hover:bg-[#412D15]/25 hm-hover-surface disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  <Edit2 size={13} />
                                  <span>Edit Transaction</span>
                                </button>

                                {tx.type === 'expense' && !hasArchivedAccount && (
                                  <button
                                    type="button"
                                    onClick={() => handleOpenSplitModal(tx)}
                                    className="w-full px-3 py-2 rounded-xl text-left font-semibold flex items-center gap-2 hover:bg-[#412D15]/25 hm-hover-surface cursor-pointer"
                                  >
                                    <Users size={13} />
                                    <span>Split Transaction</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenGearId(null);
                                    onCreateManualAlert(tx);
                                  }}
                                  className="w-full px-3 py-2 rounded-xl text-left font-semibold flex items-center gap-2 hover:bg-[#412D15]/25 hm-hover-surface cursor-pointer"
                                >
                                  <BellPlus size={13} />
                                  <span>Set SMS/Mail Alert</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => {
                                    setOpenGearId(null);
                                    setConfirmDeleteTx(tx);
                                  }}
                                  className="w-full px-3 py-2 rounded-xl text-left font-semibold text-rose-400 flex items-center gap-2 hover:bg-rose-500/15 cursor-pointer"
                                >
                                  <Trash2 size={13} />
                                  <span>Delete Transaction</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {exportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs">
          <section role="dialog" aria-modal="true" aria-labelledby="ledger-export-title" className="w-full max-w-md space-y-4 rounded-2xl border hm-surface hm-border p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="ledger-export-title" className="text-base font-extrabold">Download ledger PDF</h2>
                <p className="mt-1 text-xs hm-text-muted">Choose a date range to download a styled PDF ledger.</p>
              </div>
              <button type="button" onClick={() => setExportOpen(false)} aria-label="Close PDF export" className="rounded-lg p-2 hm-text-muted">
                <X size={17} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {[
                ['this-month', 'This month'],
                ['last-month', 'Last month'],
                ['last-3-months', 'Last 3 months'],
                ['last-year-from-today', 'Last 1 year'],
                ['last-year', 'Last year'],
              ].map(([preset, label]) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setExportRange(getExportRange(preset))}
                  className="min-h-11 rounded-xl border hm-border px-2 py-2 text-[11px] font-bold hover:hm-elevated"
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="text-[10px] font-bold uppercase hm-text-muted">
                From
                <input type="date" value={exportRange.start} onChange={(event) => setExportRange({ ...exportRange, start: event.target.value })} className="hm-input mt-1 min-h-11 w-full rounded-xl px-3 py-2 text-xs" />
              </label>
              <label className="text-[10px] font-bold uppercase hm-text-muted">
                To
                <input type="date" value={exportRange.end} onChange={(event) => setExportRange({ ...exportRange, end: event.target.value })} className="hm-input mt-1 min-h-11 w-full rounded-xl px-3 py-2 text-xs" />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t hm-border pt-3">
              <button type="button" onClick={() => setExportOpen(false)} className="min-h-11 rounded-xl border hm-border px-4 py-2 text-xs font-bold">Cancel</button>
              <button type="button" onClick={exportPDF} className="inline-flex min-h-11 items-center gap-2 rounded-xl hm-btn-primary px-4 py-2 text-xs font-extrabold">
                <Download size={14} /> Create PDF
              </button>
            </div>
          </section>
        </div>
      )}

      {/* 3. DELETE CONFIRMATION ALERT DIALOG (Point 10) */}
      {confirmDeleteTx && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border hm-surface hm-border p-6 space-y-4 shadow-2xl text-xs">
            <div className="flex items-center gap-3 text-rose-400">
              <AlertTriangle size={22} />
              <h3 className="text-base font-extrabold">Delete Transaction?</h3>
            </div>
            <p className="hm-text-muted leading-relaxed">
              Are you sure you want to delete{' '}
              <strong>
                {confirmDeleteTx.subcategory || confirmDeleteTx.description || 'this entry'}
              </strong>{' '}
              of <strong>{formatINR(confirmDeleteTx.amount, false, true)}</strong>?
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteTx(null)}
                className="px-4 py-2 rounded-xl border hm-border font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteTx(confirmDeleteTx.id);
                  setConfirmDeleteTx(null);
                }}
                className="px-4 py-2 rounded-xl bg-rose-600 text-white font-extrabold cursor-pointer"
              >
                Yes, Delete
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. SPLIT TRANSACTION CALCULATOR MODAL (Point 10) */}
      {splitModalTx && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border hm-surface hm-border p-6 space-y-4 shadow-2xl text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b hm-border pb-3">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-widest hm-text-muted block">
                  Bill Split Calculator
                </span>
                <h3 className="text-base font-extrabold">
                  Total Bill: {formatINR(splitModalTx.baseAmt, false, true)}
                </h3>
              </div>
              <button onClick={() => setSplitModalTx(null)} className="p-1 hm-text-muted">
                <X size={18} />
              </button>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <label className="font-bold">Total People (Incl. You):</label>
                <input
                  type="number"
                  min="2"
                  max="20"
                  value={numPeople}
                  onChange={(e) => handlePeopleCountChange(e.target.value)}
                  className="hm-input font-mono-num w-16 rounded-xl px-2.5 py-1.5 text-center font-extrabold outline-none"
                />
              </div>

              <button
                type="button"
                onClick={handleSplitEqually}
                className="px-3.5 py-2 rounded-xl hm-btn-primary font-extrabold cursor-pointer"
              >
                Split Equally
              </button>
            </div>

            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              <span className="text-[10px] font-bold uppercase tracking-wider hm-text-muted block">
                Respective Shares of Other {numPeople - 1} People (Refunded to You):
              </span>
              {friendShares.map((person, idx) => (
                <div key={idx} className="grid grid-cols-5 gap-2">
                  <input
                    type="text"
                    value={person.name}
                    onChange={(e) => {
                      const next = [...friendShares];
                      next[idx].name = e.target.value;
                      setFriendShares(next);
                    }}
                    className="hm-input col-span-3 rounded-xl px-3 py-2 font-semibold outline-none"
                  />
                  <input
                    type="number"
                    step="any"
                    placeholder="₹ Share"
                    value={person.amount}
                    onChange={(e) => {
                      const next = [...friendShares];
                      next[idx].amount = e.target.value;
                      setFriendShares(next);
                    }}
                    className="hm-input font-mono-num col-span-2 rounded-xl px-3 py-2 font-bold outline-none"
                  />
                </div>
              ))}
            </div>

            <div className="p-3.5 rounded-xl border hm-elevated hm-border flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider hm-text-muted block">
                  Your Net Remaining Spending
                </span>
                <span className="text-[11px] hm-text-muted">
                  ({formatINR(splitModalTx.baseAmt)} − {formatINR(totalFriendsShare)} refunded)
                </span>
              </div>
              <span className="font-mono-num text-lg font-extrabold text-emerald-500">
                {formatINR(myRemainingSpend, false, true)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleCommitSplit}
              className="w-full py-3 rounded-xl hm-btn-primary font-extrabold uppercase tracking-wider cursor-pointer"
            >
              Set {formatINR(myRemainingSpend, false, true)} as My Spending
            </button>
          </div>
        </div>
      )}
    </div>
  );
}