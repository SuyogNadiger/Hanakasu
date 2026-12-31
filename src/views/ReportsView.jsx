import React, { useState } from 'react';
import { Archive, Pencil, Check, Plus, RotateCcw, X, Trash2, Settings } from 'lucide-react';
import { formatINR, getTodayISO } from '../engine/financeEngine';
import { BrandLogo } from '../components/Sidebar';
import { hasManualCurrentValue } from '../engine/linkedContributions';

export default function ReportsView({
  finState,
  data,
  hideBalances,
  onAlterBalance,
  onUpdateEmergencyReserve,
  onWithdrawEmergencyReserve,
  onAddInvestment,
  onUpdateInvestment,
  onArchiveInvestment,
  onRestoreInvestment,
  onDeleteArchivedInvestment
}) {
  const [reserveSettingsOpen, setReserveSettingsOpen] = useState(false);
  const [reserveMode, setReserveMode] = useState('menu');
  const [selectedReserveId, setSelectedReserveId] = useState('');
  const [reserveDraft, setReserveDraft] = useState({
    id: '',
    name: '',
    sourceAccountId: 'liquid_mf',
    customSourceName: '',
    amount: '',
  });
  const [withdrawalAmount, setWithdrawalAmount] = useState('');
  const bankAccounts = finState.computedAccounts.filter((account) => account.type === 'bank');
  const activeInvestments = (data.investments || []).filter((investment) => !investment.isArchived);
  const archivedInvestments = (data.investments || []).filter((investment) => investment.isArchived);
  const [withdrawalAccountId, setWithdrawalAccountId] = useState(bankAccounts[0]?.id || '');
  const reserveList = data.emergencyReserves?.length
    ? data.emergencyReserves
    : [{ id: 'reserve_default', ...(data.emergencyReserve || {}) }];

  const [editingInvId, setEditingInvId] = useState(null);
  const [invDraft, setInvDraft] = useState({});

  const [editingBankId, setEditingBankId] = useState(null);
  const [bankInput, setBankInput] = useState('');

  const [newInvName, setNewInvName] = useState('');
  const [newInvType, setNewInvType] = useState('Mutual Fund (SIP)');
  const [newSipAmount, setNewSipAmount] = useState('');
  const [newSipDate, setNewSipDate] = useState(getTodayISO());
  const [newSipAccountId, setNewSipAccountId] = useState('');
  const [investmentFormOpen, setInvestmentFormOpen] = useState(false);

  const {
    netWorth,
    totalAssets,
    totalLiabilities,
    allSpendableLiquidBalance,
    liquidMfBalance,
    emergencyReserveBalance,
    totalInvestedCost,
    totalInvestmentValue,
    computedAccounts
  } = finState;
  const fundingAccounts = computedAccounts.filter((account) => account.type !== 'credit');
  const preferredSipAccount =
    fundingAccounts.find((account) => Number(account.currentBalance) > 0) ||
    fundingAccounts[0];
  const selectedSipAccountId = fundingAccounts.some((account) => account.id === newSipAccountId)
    ? newSipAccountId
    : preferredSipAccount?.id || '';
  const reserveDraftSourceIsAvailable =
    reserveDraft.sourceAccountId === 'liquid_mf' ||
    reserveDraft.sourceAccountId === 'custom_reserve' ||
    bankAccounts.some((account) => account.id === reserveDraft.sourceAccountId);
  const selectedReserveState = finState.emergencyReserves?.find(
    (reserve) => reserve.id === selectedReserveId,
  );
  const reserveDraftSourceAccount = computedAccounts.find(
    (account) => account.id === reserveDraft.sourceAccountId,
  );
  const reserveDraftSourceBalance = reserveDraft.sourceAccountId === 'liquid_mf'
    ? finState.liquidMfGrossBalance
    : reserveDraftSourceAccount?.grossBalance;
  const reserveDraftOtherLocked = (finState.emergencyReserves || [])
    .filter(
      (reserve) =>
        reserve.sourceAccountId === reserveDraft.sourceAccountId &&
        reserve.id !== reserveDraft.id,
    )
    .reduce((sum, reserve) => sum + (Number(reserve.balance) || 0), 0);
  const reserveDraftMaxAmount = Number.isFinite(reserveDraftSourceBalance)
    ? Math.max(
        0,
        Number((reserveDraftSourceBalance - reserveDraftOtherLocked - 0.01).toFixed(2)),
      )
    : undefined;
  const sourceNameFor = (reserve) => reserve.sourceAccountId === 'custom_reserve'
    ? reserve.customSourceName || 'Custom location'
    : reserve.sourceAccountId === 'liquid_mf'
    ? 'Liquid fund'
    : (data.accounts || []).find((account) => account.id === reserve.sourceAccountId)?.name || 'Unavailable source';

  const openReserveAction = (mode) => {
    const reserve = reserveList[0];
    setReserveMode(mode);
    setSelectedReserveId(reserve?.id || '');
    setReserveDraft(reserve ? { ...reserve } : {
      id: '',
      name: '',
      sourceAccountId: 'liquid_mf',
      amount: '',
    });
    setWithdrawalAmount('');
    setReserveSettingsOpen(true);
  };

  return (
    <div className="space-y-8 sm:space-y-10">
      {/* 1. CLEAN NET WORTH SUMMARY HEADER */}
      <section className="border-b hm-border pb-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
          <div className="lg:col-span-5">
            <span className="text-[10px] font-bold uppercase tracking-widest hm-text-muted block">
              Consolidated Net Worth
            </span>
            <div className="font-mono-num text-4xl sm:text-5xl font-extrabold tracking-tight mt-1">
              {formatINR(netWorth, hideBalances, true)}
            </div>
            <p className="text-xs hm-text-muted mt-1">
              Total Assets {formatINR(totalAssets, hideBalances)} − Liabilities {formatINR(totalLiabilities, hideBalances)}
            </p>
          </div>

          <div className="lg:col-span-7 grid grid-cols-2 gap-y-4 divide-x hm-border sm:grid-cols-4">
            <div className="pr-3 sm:pr-4">
              <span className="text-[10px] font-bold uppercase tracking-widest hm-text-muted block">
                Banks & Cash
              </span>
              <span className="font-mono-num text-xl font-extrabold mt-1 block">
                {formatINR(allSpendableLiquidBalance, hideBalances, true)}
              </span>
            </div>

            <div className="px-3 sm:px-4">
              <span className="text-[10px] font-bold uppercase tracking-widest hm-text-muted block">
                Liquid Fund Available
              </span>
              <span className="font-mono-num text-xl font-extrabold mt-1 block">
                {formatINR(liquidMfBalance, hideBalances, true)}
              </span>
            </div>

            <div className="px-3 sm:px-4">
              <span className="text-[10px] font-bold uppercase tracking-widest hm-text-muted block">
                Emergency Reserve
              </span>
              <span className="font-mono-num text-xl font-extrabold mt-1 block">
                {formatINR(emergencyReserveBalance, hideBalances, true)}
              </span>
              <span className="text-[10px] hm-text-muted">Across {reserveList.length} reserve{reserveList.length === 1 ? '' : 's'}</span>
            </div>

            <div className="pl-3 sm:pl-4">
              <span className="text-[10px] font-bold uppercase tracking-widest hm-text-muted block">
                MF & Gold Portfolio Value
              </span>
              <span className="font-mono-num text-xl font-extrabold mt-1 block">
                {formatINR(totalInvestmentValue, hideBalances, true)}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border hm-surface hm-border p-4">
        <div className="flex items-center justify-between gap-3 border-b hm-border pb-3">
          <div>
            <h2 className="text-sm font-extrabold uppercase tracking-wider">Emergency reserves</h2>
            <p className="text-[11px] hm-text-muted">Current balances you have recorded</p>
          </div>
          <button
            type="button"
            onClick={() => openReserveAction('menu')}
            aria-label="Reserve options"
            title="Reserve options"
            className="flex h-11 w-11 items-center justify-center rounded-xl border hm-elevated hm-border hm-text-muted"
          >
            <Settings size={17} />
          </button>
        </div>
        {reserveList.length === 0 ? (
          <p className="py-3 text-xs hm-text-muted">No reserves yet. Use the settings button to create one.</p>
        ) : reserveList.map((reserve) => {
          const reserveState = finState.emergencyReserves?.find((item) => item.id === reserve.id);
          return (
            <div key={reserve.id} className="flex items-center justify-between gap-3 py-2">
              <div className="flex min-w-0 items-center gap-3">
                <BrandLogo brand="liquid" size={32} />
                <div className="min-w-0">
                  <p className="truncate text-sm font-extrabold">{reserve.name || 'Emergency Reserve'}</p>
                  <p className="text-[11px] hm-text-muted">Saved in {sourceNameFor(reserve)}</p>
                  {reserveState?.shortfall > 0 && (
                    <p className="text-[10px] text-amber-600">
                      {formatINR(reserveState.shortfall, hideBalances)} is not backed by the current balance.
                    </p>
                  )}
                </div>
              </div>
              <span className="shrink-0 font-mono-num text-sm font-extrabold">
                {formatINR(reserveState?.balance || 0, hideBalances, true)}
              </span>
            </div>
          );
        })}
        <div className="flex justify-between border-t hm-border pt-3 text-xs font-bold">
          <span>Total reserve</span>
          <span className="font-mono-num">{formatINR(emergencyReserveBalance, hideBalances, true)}</span>
        </div>
      </section>

      {reserveSettingsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reserve settings"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setReserveSettingsOpen(false);
          }}
        >
          <div className="max-h-[90vh] w-full max-w-2xl space-y-5 overflow-y-auto rounded-2xl border hm-surface hm-border p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-extrabold uppercase tracking-wider">Emergency reserves</h2>
                <p className="mt-1 text-[11px] hm-text-muted">Manage named reserves and withdrawals.</p>
              </div>
              <button
                type="button"
                onClick={() => setReserveSettingsOpen(false)}
                aria-label="Close reserve settings"
                className="rounded-lg p-1.5 hm-text-muted cursor-pointer"
              >
                <X size={17} />
              </button>
            </div>

            {reserveMode === 'menu' && (
              <div className="grid gap-2 sm:grid-cols-3">
                <button type="button" onClick={() => openReserveAction('edit')} className="min-h-11 rounded-xl border hm-border px-3 py-2 text-xs font-bold">
                  <Pencil size={14} className="mr-1.5 inline" /> Edit reserve
                </button>
                <button type="button" onClick={() => openReserveAction('withdraw')} className="min-h-11 rounded-xl border hm-border px-3 py-2 text-xs font-bold">
                  Withdraw
                </button>
                <button type="button" onClick={() => {
                  setReserveMode('create');
                  setReserveDraft({ id: '', name: '', sourceAccountId: 'liquid_mf', customSourceName: '', amount: '' });
                }} className="min-h-11 rounded-xl hm-btn-primary px-3 py-2 text-xs font-bold">
                  <Plus size={14} className="mr-1.5 inline" /> Create reserve
                </button>
              </div>
            )}

            {['edit', 'withdraw'].includes(reserveMode) && reserveList.length > 1 && (
              <label className="block text-[10px] font-bold uppercase hm-text-muted">
                Select reserve
                <select
                  value={selectedReserveId}
                  onChange={(event) => {
                    const id = event.target.value;
                    setSelectedReserveId(id);
                    const reserve = reserveList.find((item) => item.id === id);
                    if (reserve) setReserveDraft({ ...reserve });
                  }}
                  className="hm-input mt-1 min-h-11 w-full rounded-lg px-2.5 py-2 text-xs normal-case"
                >
                  {reserveList.map((reserve) => (
                    <option key={reserve.id} value={reserve.id}>{reserve.name}</option>
                  ))}
                </select>
              </label>
            )}

            {['edit', 'create'].includes(reserveMode) && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  if (onUpdateEmergencyReserve({
                    ...reserveDraft,
                    amount: Number(reserveDraft.amount),
                  })) setReserveSettingsOpen(false);
                }}
                className="grid grid-cols-1 gap-3 border-t hm-border pt-4 sm:grid-cols-2"
              >
                <label className="text-[10px] font-bold uppercase hm-text-muted">
                  Reserve name
                  <input required value={reserveDraft.name} onChange={(event) => setReserveDraft({ ...reserveDraft, name: event.target.value })} className="hm-input mt-1 min-h-11 w-full rounded-lg px-2.5 py-2 text-xs normal-case" />
                </label>
                <label className="text-xs font-bold hm-text-muted">
                  Saved in
                  <select required value={reserveDraft.sourceAccountId} onChange={(event) => setReserveDraft({ ...reserveDraft, sourceAccountId: event.target.value })} className="hm-input mt-1 min-h-11 w-full rounded-lg px-2.5 py-2 text-xs normal-case">
                    {!reserveDraftSourceIsAvailable && <option value={reserveDraft.sourceAccountId} disabled>Saved source unavailable — choose a valid source</option>}
                    <option value="liquid_mf">Liquid fund</option>
                    {bankAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                    <option value="custom_reserve">Other / custom location</option>
                  </select>
                  <span className="mt-1 block text-[10px] normal-case">
                    Record a transfer separately whenever the money physically moves between accounts.
                  </span>
                </label>
                {reserveDraft.sourceAccountId === 'custom_reserve' && (
                  <label className="text-xs font-bold hm-text-muted">
                    Custom location name
                    <input
                      required
                      value={reserveDraft.customSourceName || ''}
                      onChange={(event) => setReserveDraft({ ...reserveDraft, customSourceName: event.target.value })}
                      placeholder="e.g. Cash at home, another wallet"
                      className="hm-input mt-1 min-h-11 w-full rounded-lg px-2.5 py-2 text-xs normal-case"
                    />
                  </label>
                )}
                <label className="text-xs font-bold hm-text-muted">
                  {reserveDraftMaxAmount !== undefined ? 'Locked amount' : 'Existing reserve amount'}
                  <input required type="number" min="0" max={reserveDraftMaxAmount} step="0.01" value={reserveDraft.amount ?? 0} onChange={(event) => setReserveDraft({ ...reserveDraft, amount: event.target.value })} className="hm-input mt-1 min-h-11 w-full rounded-lg px-2.5 py-2 text-xs normal-case" />
                </label>
                {reserveDraftMaxAmount !== undefined && (
                  <p className="text-[11px] hm-text-muted sm:col-span-2">
                    This is part of the selected account balance, so it is not added to net worth again. It will be excluded from the available balance. Maximum available to lock: {formatINR(reserveDraftMaxAmount, hideBalances)}.
                  </p>
                )}
                {reserveDraft.sourceAccountId === 'custom_reserve' && (
                  <p className="text-[11px] hm-text-muted sm:col-span-2">
                    Custom locations count as separate assets. Enter the amount you currently hold there.
                  </p>
                )}
                <button type="submit" className="min-h-11 self-end rounded-lg hm-btn-primary px-3 py-2 text-xs font-bold">
                  {reserveMode === 'create' ? 'Create reserve' : 'Save changes'}
                </button>
              </form>
            )}

            {reserveMode === 'withdraw' && (
              <form onSubmit={(event) => {
                event.preventDefault();
                if (onWithdrawEmergencyReserve(selectedReserveId, Number(withdrawalAmount), withdrawalAccountId)) {
                  setWithdrawalAmount('');
                  setReserveSettingsOpen(false);
                }
              }} className="grid grid-cols-1 gap-3 border-t hm-border pt-4 sm:grid-cols-2">
                <p className="text-xs hm-text-muted sm:col-span-2">
                  Available to withdraw: {formatINR(selectedReserveState?.balance || 0, hideBalances)}
                </p>
                <label className="text-[10px] font-bold uppercase hm-text-muted">
                  Withdraw to bank
                  <select required value={withdrawalAccountId} onChange={(event) => setWithdrawalAccountId(event.target.value)} className="hm-input mt-1 min-h-11 w-full rounded-lg px-2.5 py-2 text-xs normal-case">
                    {bankAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}
                  </select>
                </label>
                <label className="text-[10px] font-bold uppercase hm-text-muted">
                  Withdrawal amount
                  <input required type="number" min="0.01" max={selectedReserveState?.balance || 0} step="0.01" value={withdrawalAmount} onChange={(event) => setWithdrawalAmount(event.target.value)} className="hm-input mt-1 min-h-11 w-full rounded-lg px-2.5 py-2 text-xs normal-case" />
                </label>
                <button type="submit" disabled={!bankAccounts.length || !selectedReserveState?.balance} className="min-h-11 rounded-lg hm-btn-primary px-3 py-2 text-xs font-bold disabled:opacity-50">
                  Withdraw reserve
                </button>
                {!bankAccounts.length && <p className="text-xs hm-text-muted sm:col-span-2">Add a bank account before withdrawing a reserve.</p>}
              </form>
            )}
          </div>
        </div>
      )}

      {/* 3. SIMPLIFIED MUTUAL FUNDS & GOLD PORTFOLIO (Point 12: No Gain/Loss Clutter) */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:gap-10">
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-col gap-3 border-b hm-border pb-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-sm font-extrabold uppercase tracking-wider">
                Mutual Funds & Gold Holdings
              </h2>
              <p className="text-xs hm-text-muted">
                Current portfolio value {formatINR(totalInvestmentValue, hideBalances, true)} · Invested {formatINR(totalInvestedCost, hideBalances, true)}
              </p>
            </div>
          </div>

          <div className="divide-y hm-border border-b">
            {activeInvestments.map(inv => {
              const isEditing = editingInvId === inv.id;
              return (
                <div key={inv.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    <BrandLogo brand={inv.brand} name={inv.name} size={34} />
                    <div>
                      <p className="font-extrabold text-sm">{inv.name}</p>
                      <p className="text-[11px] hm-text-muted">
                        {inv.type}
                        {inv.investmentMode === 'One-time Lumpsum' ? ' • One-time Investment' : inv.sipAmount > 0 ? ` • Auto-SIP: ${formatINR(inv.sipAmount)} on Day ${inv.sipDay || 1}` : ''}
                      </p>
                    </div>
                  </div>

                  {isEditing ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <div>
                        <span className="text-[10px] hm-text-muted block">Invested (₹)</span>
                        <input
                          type="number"
                          value={invDraft.investedAmount}
                          onChange={(e) => {
                            const investedAmount = Number(e.target.value);
                            setInvDraft((previous) => {
                              const currentValueManuallyUpdated =
                                hasManualCurrentValue(previous);
                              return {
                                ...previous,
                                investedAmount,
                                currentValue: currentValueManuallyUpdated
                                  ? previous.currentValue
                                  : investedAmount,
                                currentValueManuallyUpdated,
                              };
                            });
                          }}
                          className="hm-input font-mono-num w-28 rounded-lg px-2.5 py-1 font-bold"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] hm-text-muted block">Current Value (₹)</span>
                        <input
                          type="number"
                          step="any"
                          value={
                            hasManualCurrentValue(invDraft)
                              ? invDraft.currentValue ?? 0
                              : invDraft.investedAmount ?? 0
                          }
                          onChange={(e) =>
                            setInvDraft({
                              ...invDraft,
                              currentValue: Number(e.target.value),
                              currentValueManuallyUpdated: true,
                            })
                          }
                          className="hm-input font-mono-num w-28 rounded-lg px-2.5 py-1 font-bold"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] hm-text-muted block">Monthly SIP (₹)</span>
                        <input
                          type="number"
                          value={invDraft.sipAmount || 0}
                          onChange={(e) =>
                            setInvDraft({ ...invDraft, sipAmount: Number(e.target.value) })
                          }
                          className="hm-input font-mono-num w-24 rounded-lg px-2.5 py-1 font-bold"
                        />
                      </div>
                      <div>
                        <span className="text-[10px] hm-text-muted block">SIP Day</span>
                        <input
                          type="number"
                          min="1"
                          max="31"
                          value={invDraft.sipDay || 1}
                          onChange={(e) =>
                            setInvDraft({ ...invDraft, sipDay: Number(e.target.value) })
                          }
                          className="hm-input font-mono-num w-14 rounded-lg px-2 py-1 text-center font-bold"
                        />
                      </div>
                      <button
                        onClick={() => {
                          const currentValueManuallyUpdated =
                            hasManualCurrentValue(invDraft);
                          onUpdateInvestment(inv.id, {
                            ...invDraft,
                            currentValueManuallyUpdated,
                            currentValue: currentValueManuallyUpdated
                              ? Number(invDraft.currentValue) || 0
                              : Number(invDraft.investedAmount) || 0,
                          });
                          setEditingInvId(null);
                        }}
                        className="p-2 rounded-lg hm-btn-primary mt-3.5 cursor-pointer"
                      >
                        <Check size={14} />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono-num text-base font-extrabold">
                        {formatINR(
                          hasManualCurrentValue(inv)
                            ? inv.currentValue
                            : inv.investedAmount,
                          hideBalances,
                          true,
                        )}
                      </span>
                      <button
                        onClick={() => {
                          setEditingInvId(inv.id);
                          setInvDraft({
                            ...inv,
                            currentValueManuallyUpdated:
                              hasManualCurrentValue(inv),
                          });
                        }}
                        title="Edit Holding"
                        className="p-1.5 rounded-lg border hm-elevated hm-border hm-text-muted hover:opacity-100 cursor-pointer"
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onArchiveInvestment(inv.id)}
                        aria-label={`Archive ${inv.name}`}
                        title="Archive holding; keep its linked history"
                        className="min-h-11 min-w-11 rounded-lg hm-text-muted hover:text-rose-500 cursor-pointer"
                      >
                        <Archive size={14} className="mx-auto" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {archivedInvestments.length > 0 && (
            <details className="rounded-2xl border hm-border hm-surface">
              <summary className="min-h-11 cursor-pointer px-4 py-3 text-xs font-bold">
                Archived holdings ({archivedInvestments.length}) · excluded from totals
              </summary>
              <div className="divide-y hm-border border-t px-4">
                {archivedInvestments.map((investment) => (
                  <div key={investment.id} className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="text-sm font-bold">{investment.name}</p>
                      <p className="text-[11px] hm-text-muted">
                        Ledger contributions remain if this holding is deleted.
                      </p>
                    </div>
                    <div className="flex w-full flex-wrap justify-end gap-2 sm:w-auto">
                      <button
                        type="button"
                        onClick={() => onRestoreInvestment(investment.id)}
                        className="inline-flex min-h-11 items-center justify-center rounded-xl border hm-border px-3 py-2 text-xs font-bold cursor-pointer"
                      >
                        <RotateCcw size={13} className="mr-1.5" /> Restore
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteArchivedInvestment(investment.id)}
                        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-rose-500/40 px-3 py-2 text-xs font-bold text-rose-500 cursor-pointer"
                      >
                        <Trash2 size={13} className="mr-1.5" /> Delete permanently
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setInvestmentFormOpen((open) => !open)}
              aria-expanded={investmentFormOpen}
              aria-controls="add-investment-form"
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-xl hm-btn-primary px-4 py-2 text-xs font-bold cursor-pointer"
            >
              {investmentFormOpen ? <X size={14} /> : <Plus size={14} />}
              {investmentFormOpen ? 'Close form' : 'Add fund / stock'}
            </button>
          </div>

          {/* Simple Add Holding Row */}
          <form
            id="add-investment-form"
            onSubmit={(e) => {
              e.preventDefault();
              const isSip = newInvType === 'Mutual Fund (SIP)';
              if (!newInvName.trim()) return;
              if (
                isSip &&
                (!Number.isFinite(Number(newSipAmount)) ||
                  Number(newSipAmount) <= 0 ||
                  !newSipDate ||
                  !selectedSipAccountId)
              ) return;
              onAddInvestment({
                id: 'inv_' + Date.now(),
                name: newInvName.trim(),
                brand: newInvName.toLowerCase(),
                type: newInvType,
                investedAmount: 0,
                currentValue: 0,
                currentValueManuallyUpdated: false,
                investmentMode: isSip ? 'SIP (Monthly)' : 'One-time Lumpsum',
                sipAmount: isSip ? Number(newSipAmount) : 0,
                sipDay: isSip ? Number(newSipDate.split('-')[2]) : 1,
                ...(isSip
                  ? {
                      accountId: selectedSipAccountId,
                      sipStartDate: newSipDate
                    }
                  : {})
              });
              setNewInvName('');
              setNewSipAmount('');
              setNewSipDate(getTodayISO());
              setInvestmentFormOpen(false);
            }}
            className={`${investmentFormOpen ? '' : 'hidden '}grid grid-cols-1 gap-2 pt-1 text-xs sm:grid-cols-2`}
          >
            <input
              type="text"
              required
              placeholder="Add Fund or Stock..."
              aria-label="Holding name"
              value={newInvName}
              onChange={(e) => setNewInvName(e.target.value)}
              className="hm-input min-h-11 w-full rounded-xl px-3.5 py-2 outline-none"
            />
            <select
              aria-label="Holding type"
              value={newInvType}
              onChange={(e) => setNewInvType(e.target.value)}
              className="hm-input min-h-11 w-full rounded-xl px-3 py-2 outline-none"
            >
              <option value="Mutual Fund (SIP)">Mutual Fund</option>
              <option value="Gold ETF / Equity">Stocks / Gold</option>
            </select>
            {newInvType === 'Mutual Fund (SIP)' && (
              <>
                <label className="hm-text-muted">
                  Monthly SIP amount
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={newSipAmount}
                    onChange={(event) => setNewSipAmount(event.target.value)}
                    className="hm-input mt-1 min-h-11 w-full rounded-xl px-3 py-2 font-mono-num"
                  />
                </label>
                <label className="hm-text-muted">
                  First SIP date
                  <input
                    type="date"
                    required
                    value={newSipDate}
                    onChange={(event) => setNewSipDate(event.target.value)}
                    className="hm-input mt-1 min-h-11 w-full rounded-xl px-3 py-2"
                  />
                </label>
                <label className="hm-text-muted">
                  Deduct from
                  <select
                    required
                    value={selectedSipAccountId}
                    onChange={(event) => setNewSipAccountId(event.target.value)}
                    className="hm-input mt-1 min-h-11 w-full rounded-xl px-3 py-2"
                  >
                    <option value="" disabled>Select a cash or bank account</option>
                    {fundingAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} · {formatINR(account.currentBalance)}
                      </option>
                    ))}
                  </select>
                  {!fundingAccounts.length && (
                    <span className="mt-1 block text-rose-500">
                      Add an active cash or bank account before setting up a SIP.
                    </span>
                  )}
                </label>
              </>
            )}
            <button
              type="submit"
              disabled={newInvType === 'Mutual Fund (SIP)' && !selectedSipAccountId}
              className="min-h-11 justify-center rounded-xl hm-btn-primary px-4 py-2 font-extrabold flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus size={14} /> Add
            </button>
          </form>
          {investmentFormOpen && newInvType === 'Mutual Fund (SIP)' && (
            <p className="text-[11px] hm-text-muted">
              Adding a SIP also creates its linked monthly Autopay rule.
            </p>
          )}
        </div>

        {/* Right 5 Cols: All Banks, Cash & Cards Directory */}
        <div className="lg:col-span-5 space-y-4">
          <div className="border-b hm-border pb-3">
            <h2 className="text-sm font-extrabold uppercase tracking-wider">
              All Bank & Cash Balances
            </h2>
            <p className="text-xs hm-text-muted">Complete liquidity overview in one place</p>
          </div>

          <div className="divide-y hm-border border-b text-xs">
            {computedAccounts.map(acc => (
              <div key={acc.id} className="py-3.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <BrandLogo brand={acc.brand} name={acc.name} size={28} />
                  <div>
                    <p className="font-extrabold text-sm">{acc.name}</p>
                    <p className="text-[11px] hm-text-muted">{acc.nickname}</p>
                  </div>
                </div>

                {editingBankId === acc.id ? (
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      step="any"
                      autoFocus
                      value={bankInput}
                      onChange={(e) => setBankInput(e.target.value)}
                      className="hm-input font-mono-num w-28 rounded-lg px-2 py-1 font-bold text-right"
                    />
                    <button
                      onClick={() => {
                        onAlterBalance(acc.id, parseFloat(bankInput) || 0, acc.grossBalance);
                        setEditingBankId(null);
                      }}
                      className="p-1.5 rounded-lg hm-btn-primary cursor-pointer"
                    >
                      <Check size={13} />
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    <div className="text-right">
                      <span className="font-mono-num text-sm font-extrabold">
                        {formatINR(acc.currentBalance, hideBalances, true)}
                      </span>
                      {acc.lockedReserveBalance > 0 && (
                        <p className="text-[10px] hm-text-muted">
                          Locked {formatINR(acc.lockedReserveBalance, hideBalances)} · Total {formatINR(acc.grossBalance, hideBalances)}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => {
                        setEditingBankId(acc.id);
                        setBankInput(String(acc.grossBalance));
                      }}
                      title="Edit Total Balance"
                      className="p-1.5 rounded-lg border hm-elevated hm-border hm-text-muted hover:opacity-100 cursor-pointer"
                    >
                      <Pencil size={12} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}