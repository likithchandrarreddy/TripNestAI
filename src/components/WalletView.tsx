import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Plus, ShieldAlert, Trash2 } from 'lucide-react';
import type { SavingsGoal, TripRecord } from '../types.ts';
import { CURRENCY_LIST, formatMoney, toMinorUnits } from '../lib/currency.ts';
import { authFetch } from '../lib/firebase.ts';

interface WalletViewProps {
  currency: string;
  goals: SavingsGoal[];
  trips: TripRecord[];
  isSignedIn: boolean;
  onRequireSignIn: () => void;
  onGoalsChanged: () => Promise<void>;
}

export function WalletView({
  currency,
  goals,
  trips,
  isSignedIn,
  onRequireSignIn,
  onGoalsChanged,
}: WalletViewProps) {
  const [name, setName] = useState('');
  const [destinationName, setDestinationName] = useState('');
  const [goalCurrency, setGoalCurrency] = useState(currency);
  const [targetAmount, setTargetAmount] = useState(50000);
  const [targetDate, setTargetDate] = useState('');
  const [linkedTripId, setLinkedTripId] = useState<string>('');

  const [selectedGoalId, setSelectedGoalId] = useState<number | null>(null);
  const [entryType, setEntryType] = useState<'contribution' | 'correction_add' | 'correction_subtract'>('contribution');
  const [txAmount, setTxAmount] = useState(5000);
  const [txNote, setTxNote] = useState('');
  const [pendingKey, setPendingKey] = useState<string>(() => crypto.randomUUID());

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const activeGoal = useMemo(() => {
    if (selectedGoalId) return goals.find((g) => g.id === selectedGoalId) ?? goals[0] ?? null;
    return goals[0] ?? null;
  }, [goals, selectedGoalId]);

  const totals = useMemo(() => {
    const targetMinor = goals.reduce((acc, g) => acc + toMinorUnits(g.targetAmount), 0);
    const savedMinor = goals.reduce((acc, g) => acc + toMinorUnits(g.savedAmount), 0);
    const remainMinor = Math.max(0, targetMinor - savedMinor);
    return {
      target: targetMinor / 100,
      saved: savedMinor / 100,
      remaining: remainMinor / 100,
    };
  }, [goals]);

  const chartData = useMemo(
    () =>
      goals.map((g) => ({
        name: g.destinationName.length > 14 ? `${g.destinationName.slice(0, 12)}…` : g.destinationName,
        Saved: Number(g.savedAmount),
        Remaining: Math.max(0, (toMinorUnits(g.targetAmount) - toMinorUnits(g.savedAmount)) / 100),
      })),
    [goals],
  );

  const handleCreateGoal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    if (!name.trim() || !destinationName.trim()) {
      setError('Enter both a goal name and destination.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const resp = await authFetch('/api/wallet/goals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          destinationName: destinationName.trim(),
          currency: goalCurrency,
          targetAmount: Number(targetAmount),
          targetDate: targetDate || null,
          tripId: linkedTripId ? Number(linkedTripId) : null,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not create savings goal.');
      setName('');
      setDestinationName('');
      setSelectedGoalId(data.goal.id);
      await onGoalsChanged();
      setNotice('Savings goal created.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create savings goal.');
    } finally {
      setBusy(false);
    }
  };

  const handleRecordTx = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGoal) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const resp = await authFetch(`/api/wallet/goals/${activeGoal.id}/transactions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entryType,
          amount: Number(txAmount),
          note: txNote.trim(),
          idempotencyKey: pendingKey,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Transaction failed.');
      setTxNote('');
      setPendingKey(crypto.randomUUID());
      await onGoalsChanged();
      setNotice(
        data.duplicate
          ? 'Duplicate submission safely ignored (idempotency protection).'
          : 'Ledger entry recorded atomically.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Transaction failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteGoal = async (goalId: number) => {
    setError('');
    try {
      const resp = await authFetch(`/api/wallet/goals/${goalId}`, { method: 'DELETE' });
      if (!resp.ok) throw new Error('Could not remove savings goal.');
      if (selectedGoalId === goalId) setSelectedGoalId(null);
      await onGoalsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete goal.');
    }
  };

  if (!isSignedIn) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-12 sm:px-6">
        <div className="rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-[#111B2E]">
          <p className="text-xs font-medium text-[#0E9AA7]">Virtual Savings Wallet</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Track Your Travel Savings Goals
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            Plan trip funds with an immutable, idempotency-protected transaction ledger. This is a virtual planning tracker — TripNest AI never collects real deposits or processes withdrawals.
          </p>
          <div className="mt-6 grid grid-cols-1 gap-4 border-y border-slate-200 py-5 dark:border-slate-800 sm:grid-cols-3">
            <div>
              <p className="text-xs text-slate-500">Example Target</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {formatMoney(50000, 'INR')}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Recorded Contributions</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#0E9AA7]">
                {formatMoney(25000, 'INR')}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Remaining Target</p>
              <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-[#EA6A32]">
                {formatMoney(25000, 'INR')}
              </p>
            </div>
          </div>
          <button
            onClick={onRequireSignIn}
            className="mt-6 h-11 rounded-lg bg-[#EA6A32] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#D45922]"
          >
            Sign In to Open Your Savings Ledger
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 dark:border-slate-800 md:flex-row md:items-end">
        <div>
          <p className="text-xs font-medium text-[#0E9AA7]">Immutable Ledger · Idempotency Protected</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Virtual Travel Savings Wallet
          </h1>
          <p className="mt-2 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <ShieldAlert className="h-4 w-4 shrink-0 text-[#EA6A32]" />
            Virtual savings tracker only. No real money deposits, custody, or withdrawals are processed.
          </p>
        </div>
      </div>

      {/* Summary Metrics */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Combined Savings Targets</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
            {formatMoney(totals.target, activeGoal?.currency ?? currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Total Recorded Savings</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0E9AA7]">
            {formatMoney(totals.saved, activeGoal?.currency ?? currency)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
          <p className="text-xs text-slate-500 dark:text-slate-400">Remaining To Target</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#EA6A32]">
            {formatMoney(totals.remaining, activeGoal?.currency ?? currency)}
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="rounded-lg border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-[#0B4F6C] dark:border-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-200">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Create Goal Form */}
        <form
          onSubmit={handleCreateGoal}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E] lg:col-span-4"
        >
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
            New Savings Goal
          </h2>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Goal Name</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Autumn Kyoto Fund"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Destination</label>
            <input
              type="text"
              required
              value={destinationName}
              onChange={(e) => setDestinationName(e.target.value)}
              placeholder="e.g., Kyoto, Japan"
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Currency</label>
              <select
                value={goalCurrency}
                onChange={(e) => setGoalCurrency(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                {CURRENCY_LIST.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.code}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Target Amount</label>
              <input
                type="number"
                min={1}
                required
                value={targetAmount}
                onChange={(e) => setTargetAmount(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>
          <div>
            <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Target Date (optional)</label>
            <input
              type="date"
              value={targetDate}
              onChange={(e) => setTargetDate(e.target.value)}
              className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          {trips.length > 0 && (
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Link to Trip (optional)</label>
              <select
                value={linkedTripId}
                onChange={(e) => setLinkedTripId(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <option value="">None</option>
                {trips.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>
          )}
          <button
            type="submit"
            disabled={busy}
            className="flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0B4F6C] text-sm font-semibold text-white hover:bg-[#07384D] disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            Create Goal
          </button>
        </form>

        {/* Goals & Ledger */}
        <div className="space-y-6 lg:col-span-8">
          {goals.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-300 p-12 text-center dark:border-slate-700">
              <p className="font-display text-lg font-semibold text-slate-800 dark:text-slate-200">
                No savings goals yet
              </p>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Create your first trip savings goal on the left to start recording contributions.
              </p>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {goals.map((g) => {
                  const target = toMinorUnits(g.targetAmount);
                  const saved = toMinorUnits(g.savedAmount);
                  const remaining = Math.max(0, target - saved);
                  const pct = target > 0 ? Math.min(100, Math.round((saved / target) * 100)) : 0;
                  const selected = activeGoal?.id === g.id;
                  return (
                    <div
                      key={g.id}
                      onClick={() => setSelectedGoalId(g.id)}
                      className={`cursor-pointer rounded-xl border p-5 transition-colors ${
                        selected
                          ? 'border-[#0B4F6C] bg-white dark:border-cyan-400 dark:bg-[#111B2E]'
                          : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-[#111B2E]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs text-[#0E9AA7]">{g.destinationName}</p>
                          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                            {g.name}
                          </h3>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteGoal(g.id);
                          }}
                          aria-label={`Delete ${g.name}`}
                          className="rounded p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                      <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-[#0E9AA7] transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="mt-3 flex items-center justify-between text-xs">
                        <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatMoney(g.savedAmount, g.currency)} saved ({pct}%)
                        </span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {formatMoney(remaining / 100, g.currency)} left
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {chartData.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Savings Progress by Goal
                  </h3>
                  <div className="mt-4 h-48 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={chartData} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <Tooltip />
                        <Bar dataKey="Saved" stackId="a" fill="#0E9AA7" />
                        <Bar dataKey="Remaining" stackId="a" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}

              {activeGoal && (
                <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E]">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                      Record Entry — {activeGoal.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Immutable ledger: past entries cannot be altered or deleted. Use corrections for adjustments.
                    </p>
                  </div>

                  <form onSubmit={handleRecordTx} className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <select
                      value={entryType}
                      onChange={(e) => setEntryType(e.target.value as typeof entryType)}
                      aria-label="Entry type"
                      className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-xs dark:border-slate-700 dark:bg-slate-900 sm:col-span-3"
                    >
                      <option value="contribution">Contribution (+)</option>
                      <option value="correction_add">Correction Add (+)</option>
                      <option value="correction_subtract">Correction Subtract (−)</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      step="0.01"
                      required
                      value={txAmount}
                      onChange={(e) => setTxAmount(Number(e.target.value))}
                      placeholder="Amount"
                      className="h-10 rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900 sm:col-span-3"
                    />
                    <input
                      type="text"
                      value={txNote}
                      onChange={(e) => setTxNote(e.target.value)}
                      placeholder="Note (e.g., Monthly transfer)"
                      className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 sm:col-span-4"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-10 rounded-lg bg-[#EA6A32] px-4 text-xs font-semibold text-white hover:bg-[#D45922] disabled:opacity-60 sm:col-span-2"
                    >
                      Record
                    </button>
                  </form>

                  <div className="overflow-x-auto border-t border-slate-200 pt-4 dark:border-slate-800">
                    <h4 className="mb-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Transaction History ({activeGoal.transactions.length})
                    </h4>
                    {activeGoal.transactions.length === 0 ? (
                      <p className="text-xs text-slate-500">No entries recorded for this goal yet.</p>
                    ) : (
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                          <tr>
                            <th className="py-2 pr-3 font-medium">Date</th>
                            <th className="py-2 pr-3 font-medium">Type</th>
                            <th className="py-2 pr-3 font-medium">Note</th>
                            <th className="py-2 pr-3 text-right font-medium">Amount</th>
                            <th className="py-2 text-right font-medium">Balance After</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                          {activeGoal.transactions.map((tx) => (
                            <tr key={tx.id}>
                              <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-500">
                                {tx.createdAt.slice(0, 10)}
                              </td>
                              <td className="py-2.5 pr-3 font-medium text-slate-700 dark:text-slate-200">
                                {tx.entryType === 'contribution'
                                  ? 'Contribution'
                                  : tx.entryType === 'correction_add'
                                  ? 'Correction (+)'
                                  : 'Correction (−)'}
                              </td>
                              <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                                {tx.note || '—'}
                              </td>
                              <td
                                className={`py-2.5 pr-3 text-right font-mono font-semibold tabular-nums ${
                                  tx.entryType === 'correction_subtract'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {tx.entryType === 'correction_subtract' ? '−' : '+'}
                                {formatMoney(tx.amount, tx.currency)}
                              </td>
                              <td className="py-2.5 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                                {formatMoney(tx.balanceAfter, tx.currency)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
