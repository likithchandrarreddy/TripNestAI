import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Check, Moon, Plus, Sun, Trash2, Users, X } from 'lucide-react';
import type {
  DestinationSummary,
  GroupTrip,
  LeaveBalance,
  LeavePolicy,
  LeaveRequest,
  SavingsGoal,
  TripRecord,
  UserProfile,
} from '../types.ts';
import { BUDGET_CATEGORIES, CURRENCY_LIST, formatMoney, toMinorUnits } from '../lib/currency.ts';
import { calculateWorkingDays, getHolidaysForCalendar } from '../lib/leave.ts';
import { authFetch } from '../lib/firebase.ts';

interface WorkspaceViewProps {
  user: UserProfile | null;
  currency: string;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onCurrencyChange: (code: string) => void;
  favorites: DestinationSummary[];
  trips: TripRecord[];
  goals: SavingsGoal[];
  leavePolicy: LeavePolicy | null;
  leaveBalances: LeaveBalance[];
  leaveRequests: LeaveRequest[];
  teamLeaveRequests: LeaveRequest[];
  groups: GroupTrip[];
  isSignedIn: boolean;
  onRequireSignIn: () => void;
  onSignOut: () => void;
  onRefreshAll: () => Promise<void>;
  onSelectDestination: (slug: string) => void;
}

const PIE_COLORS = ['#0B4F6C', '#0E9AA7', '#EA6A32', '#334155', '#64748b', '#0284c7'];

export function WorkspaceView({
  user,
  currency,
  darkMode,
  onToggleDarkMode,
  onCurrencyChange,
  favorites,
  trips,
  goals,
  leavePolicy,
  leaveBalances,
  leaveRequests,
  teamLeaveRequests,
  groups,
  isSignedIn,
  onRequireSignIn,
  onSignOut,
  onRefreshAll,
  onSelectDestination,
}: WorkspaceViewProps) {
  const [subTab, setSubTab] = useState<'overview' | 'leave' | 'groups' | 'settings'>('overview');
  const [feedback, setFeedback] = useState('');
  const [errMsg, setErrMsg] = useState('');

  // Leave request state
  const [leaveType, setLeaveType] = useState<'Annual' | 'Casual' | 'Sick'>('Annual');
  const [leaveStart, setLeaveStart] = useState('2027-03-19');
  const [leaveEnd, setLeaveEnd] = useState('2027-03-26');
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveTripId, setLeaveTripId] = useState('');

  // Group trip state
  const [groupName, setGroupName] = useState('');
  const [groupDesc, setGroupDesc] = useState('');
  const [activeGroupId, setActiveGroupId] = useState<number | null>(null);
  const [memberName, setMemberName] = useState('');
  const [memberEmail, setMemberEmail] = useState('');
  const [memberResp, setMemberResp] = useState('Booking & logistics');
  const [voteDest, setVoteDest] = useState('');
  const [voteCost, setVoteCost] = useState(0);
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState(0);
  const [expPaidBy, setExpPaidBy] = useState('');
  const [expSplit, setExpSplit] = useState(2);

  // Preferences state
  const [prefHome, setPrefHome] = useState(user?.homeCity ?? 'Bengaluru');
  const [prefDiet, setPrefDiet] = useState(user?.dietaryPreference ?? 'Vegetarian');
  const [prefAllergies, setPrefAllergies] = useState(user?.foodAllergies ?? '');

  const activeGroup = useMemo(() => {
    if (activeGroupId) return groups.find((g) => g.id === activeGroupId) ?? groups[0] ?? null;
    return groups[0] ?? null;
  }, [groups, activeGroupId]);

  const leavePreview = useMemo(
    () =>
      calculateWorkingDays(
        leaveStart,
        leaveEnd,
        leavePolicy?.workingDays ?? [1, 2, 3, 4, 5],
        leavePolicy?.holidayCalendar ?? 'India (Standard)',
      ),
    [leaveStart, leaveEnd, leavePolicy],
  );

  const upcomingTrip = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return [...trips]
      .filter((t) => t.startDate >= today)
      .sort((a, b) => a.startDate.localeCompare(b.startDate))[0] ?? trips[0] ?? null;
  }, [trips]);

  const countdownDays = useMemo(() => {
    if (!upcomingTrip) return null;
    const diff = new Date(`${upcomingTrip.startDate}T00:00:00Z`).getTime() - Date.now();
    return Math.ceil(diff / 86400000);
  }, [upcomingTrip]);

  const categorySpendData = useMemo(() => {
    const totals = new Map<string, number>();
    for (const t of trips) {
      for (const line of t.budgetLines ?? []) {
        const val = Number(line.estimatedAmount) || 0;
        if (val > 0) {
          const label = BUDGET_CATEGORIES.find((c) => c.key === line.category)?.label ?? line.category;
          totals.set(label, (totals.get(label) ?? 0) + val);
        }
      }
    }
    return Array.from(totals.entries())
      .map(([name, value]) => ({ name, value }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 6);
  }, [trips]);

  const plannedVsActualData = useMemo(
    () =>
      trips.slice(0, 5).map((t) => ({
        name: t.destinationName.length > 12 ? `${t.destinationName.slice(0, 11)}…` : t.destinationName,
        Planned:
          (t.budgetLines ?? []).reduce((a, l) => a + toMinorUnits(l.estimatedAmount), 0) / 100 ||
          Number(t.targetBudget),
        Actual: (t.budgetLines ?? []).reduce((a, l) => a + toMinorUnits(l.actualAmount), 0) / 100,
      })),
    [trips],
  );

  const monthlySavingsData = useMemo(() => {
    const buckets = new Map<string, number>();
    for (const g of goals) {
      for (const tx of g.transactions) {
        if (tx.entryType === 'correction_subtract') continue;
        const ym = tx.createdAt.slice(0, 7);
        buckets.set(ym, (buckets.get(ym) ?? 0) + Number(tx.amount));
      }
    }
    return Array.from(buckets.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, amount]) => ({ month, amount }));
  }, [goals]);

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    setFeedback('');
    try {
      const resp = await authFetch('/api/leave/requests', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          leaveType,
          startDate: leaveStart,
          endDate: leaveEnd,
          reason: leaveReason.trim(),
          tripId: leaveTripId ? Number(leaveTripId) : null,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not submit leave request.');
      setLeaveReason('');
      await onRefreshAll();
      setFeedback(`Submitted ${data.calculation.workingDays} working-day ${leaveType} leave request.`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to submit leave request.');
    }
  };

  const handleReviewLeave = async (requestId: number, decision: 'approved' | 'rejected') => {
    setErrMsg('');
    setFeedback('');
    try {
      const resp = await authFetch(`/api/leave/requests/${requestId}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, reviewerNote: `Reviewed as ${decision}` }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Review failed.');
      await onRefreshAll();
      setFeedback(`Leave request marked ${decision}.`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Review failed.');
    }
  };

  const handleCreateGroup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    setErrMsg('');
    setFeedback('');
    try {
      const resp = await authFetch('/api/groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: groupName.trim(), description: groupDesc.trim(), currency }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not create group.');
      setGroupName('');
      setGroupDesc('');
      setActiveGroupId(data.group.id);
      await onRefreshAll();
      setFeedback(`Group "${data.group.name}" created with invite code ${data.group.inviteCode}.`);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Group creation failed.');
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !memberName.trim() || !memberEmail.trim()) return;
    setErrMsg('');
    try {
      const resp = await authFetch(`/api/groups/${activeGroup.id}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          memberName: memberName.trim(),
          memberEmail: memberEmail.trim(),
          responsibility: memberResp.trim() || 'General Planning',
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not add member.');
      setMemberName('');
      setMemberEmail('');
      await onRefreshAll();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to add member.');
    }
  };

  const handleProposeVote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !voteDest.trim()) return;
    setErrMsg('');
    try {
      const resp = await authFetch(`/api/groups/${activeGroup.id}/votes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ destinationName: voteDest.trim(), estimatedPerPerson: Number(voteCost) || 0 }),
      });
      if (!resp.ok) throw new Error('Could not propose destination.');
      setVoteDest('');
      setVoteCost(0);
      await onRefreshAll();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to propose destination.');
    }
  };

  const handleCastVote = async (voteId: number) => {
    if (!activeGroup) return;
    const resp = await authFetch(`/api/groups/${activeGroup.id}/votes/${voteId}/cast`, { method: 'POST' });
    if (resp.ok) await onRefreshAll();
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup || !expDesc.trim() || expAmount <= 0) return;
    setErrMsg('');
    try {
      const resp = await authFetch(`/api/groups/${activeGroup.id}/expenses`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          description: expDesc.trim(),
          amount: Number(expAmount),
          paidBy: expPaidBy.trim() || user?.displayName || 'Member',
          splitCount: Number(expSplit) || 2,
        }),
      });
      if (!resp.ok) throw new Error('Could not record group expense.');
      setExpDesc('');
      setExpAmount(0);
      await onRefreshAll();
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to add expense.');
    }
  };

  const handleDeleteExpense = async (expId: number) => {
    if (!activeGroup) return;
    await authFetch(`/api/groups/${activeGroup.id}/expenses/${expId}`, { method: 'DELETE' });
    await onRefreshAll();
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrMsg('');
    setFeedback('');
    try {
      const resp = await authFetch('/api/me/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          homeCity: prefHome,
          preferredCurrency: currency,
          dietaryPreference: prefDiet,
          foodAllergies: prefAllergies,
        }),
      });
      if (!resp.ok) throw new Error('Could not save preferences.');
      await onRefreshAll();
      setFeedback('Travel preferences saved to PostgreSQL.');
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save preferences.');
    }
  };

  if (!isSignedIn) {
    return (
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-12 sm:px-6">
        <div className="rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-[#111B2E]">
          <p className="text-xs font-medium text-[#0E9AA7]">Workspace & Coordination</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Dashboard, Employee Leave & Group Trips
          </h1>
          <p className="mt-3 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
            Sign in with Google to view your travel analytics dashboard, submit leave requests with working-day calculation, manage group destination voting, and split trip expenses.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              onClick={onRequireSignIn}
              className="h-11 rounded-lg bg-[#EA6A32] px-6 text-sm font-semibold text-white hover:bg-[#D45922]"
            >
              Sign In with Google
            </button>
            <button
              onClick={onToggleDarkMode}
              className="inline-flex h-11 items-center gap-2 rounded-lg border border-slate-300 px-4 text-sm font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {darkMode ? 'Light Mode' : 'Dark Mode'}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const holidayList = getHolidaysForCalendar(leavePolicy?.holidayCalendar ?? 'India (Standard)');

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 dark:border-slate-800 md:flex-row md:items-end">
        <div>
          <p className="text-xs font-medium text-[#0E9AA7]">
            {user?.displayName} · {user?.email} · Role: {user?.role}
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Travel Workspace
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
          {(
            [
              ['overview', 'Overview'],
              ['leave', 'Employee Leave'],
              ['groups', 'Group Trips'],
              ['settings', 'Preferences'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => {
                setSubTab(id);
                setFeedback('');
                setErrMsg('');
              }}
              className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                subTab === id
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {errMsg && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {errMsg}
        </div>
      )}
      {feedback && (
        <div className="rounded-lg border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-[#0B4F6C] dark:border-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-200">
          {feedback}
        </div>
      )}

      {/* OVERVIEW DASHBOARD */}
      {subTab === 'overview' && (
        <div className="space-y-8">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
              <p className="text-xs text-slate-500 dark:text-slate-400">Trip Countdown</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {countdownDays !== null ? (countdownDays >= 0 ? `${countdownDays} days` : 'Past') : '—'}
              </p>
              <p className="mt-1 truncate text-xs text-slate-500">
                {upcomingTrip ? upcomingTrip.destinationName : 'Plan your first trip'}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
              <p className="text-xs text-slate-500 dark:text-slate-400">Saved Trips</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {trips.length}
              </p>
              <p className="mt-1 text-xs text-slate-500">{favorites.length} favorite destinations</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
              <p className="text-xs text-slate-500 dark:text-slate-400">Savings Recorded</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#0E9AA7]">
                {formatMoney(
                  goals.reduce((a, g) => a + toMinorUnits(g.savedAmount), 0) / 100,
                  goals[0]?.currency ?? currency,
                )}
              </p>
              <p className="mt-1 text-xs text-slate-500">{goals.length} active goals</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
              <p className="text-xs text-slate-500 dark:text-slate-400">Annual Leave Remaining</p>
              <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                {(() => {
                  const ann = leaveBalances.find((b) => b.leaveType === 'Annual');
                  if (!ann) return '—';
                  return `${(Number(ann.allocated) - Number(ann.used)).toFixed(1)} d`;
                })()}
              </p>
              <p className="mt-1 text-xs text-slate-500">{leaveRequests.length} requests logged</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Planned vs. Actual Trip Expenses
              </h3>
              {plannedVsActualData.length === 0 ? (
                <p className="py-16 text-center text-xs text-slate-500">Save a trip in the Planner to see budget comparisons.</p>
              ) : (
                <div className="mt-4 h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={plannedVsActualData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="name" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="Planned" fill="#0B4F6C" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Actual" fill="#EA6A32" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Estimated Expenses by Category
              </h3>
              {categorySpendData.length === 0 ? (
                <p className="py-16 text-center text-xs text-slate-500">No expense categories recorded yet.</p>
              ) : (
                <div className="mt-4 h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={categorySpendData}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={48}
                        outerRadius={80}
                        paddingAngle={3}
                      >
                        {categorySpendData.map((_, i) => (
                          <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: unknown) => formatMoney(Number(val), currency)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Monthly Savings Contributions
              </h3>
              {monthlySavingsData.length === 0 ? (
                <p className="py-16 text-center text-xs text-slate-500">Record contributions in Wallet to view monthly trends.</p>
              ) : (
                <div className="mt-4 h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={monthlySavingsData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip />
                      <Bar dataKey="amount" fill="#0E9AA7" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Saved Destinations ({favorites.length})
              </h3>
              {favorites.length === 0 ? (
                <p className="py-16 text-center text-xs text-slate-500">
                  Save destinations from the Discover tab to compare them here.
                </p>
              ) : (
                <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80">
                  {favorites.map((d) => (
                    <button
                      key={d.id}
                      onClick={() => onSelectDestination(d.slug)}
                      className="flex w-full items-center justify-between py-3 text-left hover:text-[#0B4F6C] dark:hover:text-cyan-300"
                    >
                      <div>
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {d.city}, {d.country}
                        </p>
                        <p className="text-xs text-slate-500">{d.region} · {d.categories.slice(0, 2).join(', ')}</p>
                      </div>
                      <span className="text-xs font-medium text-[#0E9AA7]">View →</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* EMPLOYEE LEAVE MANAGEMENT */}
      {subTab === 'leave' && (
        <div className="space-y-8">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {leaveBalances.map((b) => {
              const remaining = Math.max(0, Number(b.allocated) - Number(b.used));
              return (
                <div key={b.id} className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111B2E]">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {b.leaveType} Leave ({b.year})
                  </p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {remaining.toFixed(1)} days left
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Used {b.used} of {b.allocated} allocated
                  </p>
                </div>
              );
            })}
          </div>

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
            <form
              onSubmit={handleSubmitLeave}
              className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E] lg:col-span-5"
            >
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Request Time Off
              </h2>
              <p className="text-xs text-slate-500">
                Calendar: {leavePolicy?.holidayCalendar ?? 'India (Standard)'} · Weekdays counted automatically
              </p>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Leave Type</label>
                <select
                  value={leaveType}
                  onChange={(e) => setLeaveType(e.target.value as typeof leaveType)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="Annual">Annual Leave</option>
                  <option value="Casual">Casual Leave</option>
                  <option value="Sick">Sick Leave</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Start Date</label>
                  <input
                    type="date"
                    required
                    value={leaveStart}
                    onChange={(e) => setLeaveStart(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">End Date</label>
                  <input
                    type="date"
                    required
                    value={leaveEnd}
                    onChange={(e) => setLeaveEnd(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                  />
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-700 dark:bg-slate-900/70 dark:text-slate-300">
                <p>
                  Calculated working days:{' '}
                  <span className="font-mono font-bold text-[#0B4F6C] dark:text-cyan-300">
                    {leavePreview.workingDays}
                  </span>{' '}
                  ({leavePreview.weekendDays} weekend days · {leavePreview.holidaysHit.length} holidays excluded)
                </p>
                {leavePreview.holidaysHit.length > 0 && (
                  <p className="mt-1 text-slate-500">
                    Holidays in range: {leavePreview.holidaysHit.map((h) => `${h.name} (${h.date})`).join(', ')}
                  </p>
                )}
              </div>

              {trips.length > 0 && (
                <div>
                  <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Link to Trip (optional)</label>
                  <select
                    value={leaveTripId}
                    onChange={(e) => setLeaveTripId(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                  >
                    <option value="">None</option>
                    {trips.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} ({t.startDate})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Reason / Handover Note</label>
                <textarea
                  rows={2}
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  placeholder="Optional note for your manager"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                />
              </div>

              <button
                type="submit"
                className="h-10 w-full rounded-lg bg-[#0B4F6C] text-sm font-semibold text-white hover:bg-[#07384D]"
              >
                Submit Leave Request
              </button>
            </form>

            <div className="space-y-6 lg:col-span-7">
              <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E]">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  My Leave Requests
                </h3>
                {leaveRequests.length === 0 ? (
                  <p className="mt-4 text-sm text-slate-500">No leave requests submitted yet.</p>
                ) : (
                  <div className="mt-4 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Dates</th>
                          <th className="py-2 pr-3 font-medium">Type</th>
                          <th className="py-2 pr-3 text-right font-medium">Days</th>
                          <th className="py-2 font-medium">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {leaveRequests.map((r) => (
                          <tr key={r.id}>
                            <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-700 dark:text-slate-200">
                              {r.startDate} → {r.endDate}
                            </td>
                            <td className="py-2.5 pr-3">{r.leaveType}</td>
                            <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{r.workingDays}</td>
                            <td className="py-2.5 capitalize font-semibold">
                              <span
                                className={
                                  r.status === 'approved'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : r.status === 'rejected'
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : 'text-amber-700 dark:text-amber-400'
                                }
                              >
                                {r.status}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Manager RBAC Panel */}
              <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E]">
                <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  Manager Review Queue
                </h3>
                {user?.role !== 'manager' && user?.role !== 'admin' ? (
                  <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    Your account role is <span className="font-semibold text-slate-700 dark:text-slate-200">{user?.role}</span>. Leave approvals are strictly protected by server-side role checks — only authorized managers or administrators can approve or reject requests.
                  </p>
                ) : teamLeaveRequests.length === 0 ? (
                  <p className="mt-2 text-xs text-slate-500">No team requests waiting for review.</p>
                ) : (
                  <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80">
                    {teamLeaveRequests.map((tr) => (
                      <div key={tr.id} className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center">
                        <div>
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                            {tr.employeeName} · {tr.leaveType} ({tr.workingDays}d)
                          </p>
                          <p className="font-mono text-xs text-slate-500">
                            {tr.startDate} → {tr.endDate} · {tr.status}
                          </p>
                        </div>
                        {tr.status === 'pending' && (
                          <div className="flex gap-2">
                            <button
                              onClick={() => handleReviewLeave(tr.id, 'approved')}
                              className="inline-flex h-8 items-center gap-1 rounded-md bg-emerald-700 px-3 text-xs font-semibold text-white hover:bg-emerald-800"
                            >
                              <Check className="h-3.5 w-3.5" />
                              Approve
                            </button>
                            <button
                              onClick={() => handleReviewLeave(tr.id, 'rejected')}
                              className="inline-flex h-8 items-center gap-1 rounded-md bg-rose-600 px-3 text-xs font-semibold text-white hover:bg-rose-700"
                            >
                              <X className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E]">
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Upcoming Public Holidays ({leavePolicy?.holidayCalendar ?? 'India (Standard)'})
                </h3>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {holidayList.map((h) => (
                    <div key={`${h.date}-${h.name}`} className="flex items-center justify-between text-xs">
                      <span className="text-slate-700 dark:text-slate-200">{h.name}</span>
                      <span className="font-mono tabular-nums text-slate-500">{h.date}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* GROUP TRIP PLANNING */}
      {subTab === 'groups' && (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <form
            onSubmit={handleCreateGroup}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E] lg:col-span-4"
          >
            <h2 className="flex items-center gap-2 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              <Users className="h-5 w-5 text-[#0E9AA7]" />
              Create Group Trip
            </h2>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Group Name</label>
              <input
                type="text"
                required
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder="e.g., College Reunion Goa"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Notes</label>
              <input
                type="text"
                value={groupDesc}
                onChange={(e) => setGroupDesc(e.target.value)}
                placeholder="Long weekend coastal escape"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <button
              type="submit"
              className="flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-[#0B4F6C] text-sm font-semibold text-white hover:bg-[#07384D]"
            >
              <Plus className="h-4 w-4" />
              Create Group
            </button>

            {groups.length > 0 && (
              <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-500">Your Groups</p>
                <div className="mt-2 space-y-1.5">
                  {groups.map((g) => (
                    <button
                      type="button"
                      key={g.id}
                      onClick={() => setActiveGroupId(g.id)}
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${
                        activeGroup?.id === g.id
                          ? 'border-[#0B4F6C] bg-cyan-50/70 font-semibold text-[#0B4F6C] dark:border-cyan-400 dark:bg-cyan-950/30 dark:text-cyan-200'
                          : 'border-slate-200 text-slate-700 dark:border-slate-800 dark:text-slate-300'
                      }`}
                    >
                      <span className="truncate">{g.name}</span>
                      <span className="ml-2 font-mono text-[11px] text-slate-500">{g.inviteCode}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </form>

          <div className="space-y-6 lg:col-span-8">
            {!activeGroup ? (
              <div className="rounded-xl border border-dashed border-slate-300 p-12 text-center dark:border-slate-700">
                <p className="font-display text-lg font-semibold text-slate-800 dark:text-slate-200">
                  No group trips yet
                </p>
                <p className="mt-1 text-sm text-slate-500">
                  Create a shared group to vote on destinations, assign planning tasks, and split expenses.
                </p>
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E]">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-[#0E9AA7]">
                        Invite Code: <span className="font-mono font-semibold">{activeGroup.inviteCode}</span> · {activeGroup.currency}
                      </p>
                      <h3 className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                        {activeGroup.name}
                      </h3>
                      {activeGroup.description && (
                        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{activeGroup.description}</p>
                      )}
                    </div>
                  </div>

                  {/* Members */}
                  <div className="mt-6 border-t border-slate-200 pt-5 dark:border-slate-800">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Members & Responsibilities ({activeGroup.members.length})
                    </h4>
                    <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800/80">
                      {activeGroup.members.map((m) => (
                        <div key={m.id} className="flex items-center justify-between py-2.5 text-xs">
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-slate-100">
                              {m.memberName} ({m.role})
                            </p>
                            <p className="text-slate-500">{m.memberEmail} · {m.responsibility}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                    <form onSubmit={handleAddMember} className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-4">
                      <input
                        type="text"
                        required
                        value={memberName}
                        onChange={(e) => setMemberName(e.target.value)}
                        placeholder="Member name"
                        className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                      <input
                        type="email"
                        required
                        value={memberEmail}
                        onChange={(e) => setMemberEmail(e.target.value)}
                        placeholder="Email"
                        className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                      <input
                        type="text"
                        value={memberResp}
                        onChange={(e) => setMemberResp(e.target.value)}
                        placeholder="Responsibility"
                        className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                      />
                      <button type="submit" className="h-9 rounded-lg bg-[#0B4F6C] text-xs font-semibold text-white">
                        Add Member
                      </button>
                    </form>
                  </div>
                </div>

                {/* Destination Voting */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E]">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Vote on Destinations
                  </h4>
                  <form onSubmit={handleProposeVote} className="mt-3 flex flex-wrap gap-2">
                    <input
                      type="text"
                      required
                      value={voteDest}
                      onChange={(e) => setVoteDest(e.target.value)}
                      placeholder="Propose a destination (e.g., Ubud, Bali)"
                      className="h-9 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                    <input
                      type="number"
                      min={0}
                      value={voteCost}
                      onChange={(e) => setVoteCost(Number(e.target.value))}
                      placeholder="Est./person"
                      className="h-9 w-28 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900"
                    />
                    <button type="submit" className="h-9 rounded-lg bg-[#0E9AA7] px-4 text-xs font-semibold text-white">
                      Propose
                    </button>
                  </form>
                  <div className="mt-4 space-y-2">
                    {activeGroup.votes.map((v) => {
                      const voted = user ? v.voterEmails.includes(user.email) : false;
                      return (
                        <div key={v.id} className="flex items-center justify-between rounded-lg border border-slate-200 px-4 py-2.5 dark:border-slate-800">
                          <div>
                            <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{v.destinationName}</p>
                            <p className="text-xs text-slate-500">
                              Proposed by {v.proposedBy} · Est. {formatMoney(v.estimatedPerPerson, activeGroup.currency)} / person
                            </p>
                          </div>
                          <button
                            onClick={() => handleCastVote(v.id)}
                            className={`h-8 rounded-md border px-3 text-xs font-semibold transition-colors whitespace-nowrap ${
                              voted
                                ? 'border-[#EA6A32] bg-[#EA6A32] text-white'
                                : 'border-slate-300 text-slate-700 dark:border-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {voted ? 'Voted' : 'Vote'} ({v.votes})
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Split Expenses */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E]">
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Split Group Expenses
                  </h4>
                  <form onSubmit={handleAddExpense} className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-12">
                    <input
                      type="text"
                      required
                      value={expDesc}
                      onChange={(e) => setExpDesc(e.target.value)}
                      placeholder="Expense (e.g., Airport cab)"
                      className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900 sm:col-span-4"
                    />
                    <input
                      type="number"
                      min={1}
                      step="0.01"
                      required
                      value={expAmount}
                      onChange={(e) => setExpAmount(Number(e.target.value))}
                      placeholder="Amount"
                      className="h-9 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900 sm:col-span-2"
                    />
                    <input
                      type="text"
                      value={expPaidBy}
                      onChange={(e) => setExpPaidBy(e.target.value)}
                      placeholder="Paid by"
                      className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-xs dark:border-slate-700 dark:bg-slate-900 sm:col-span-3"
                    />
                    <input
                      type="number"
                      min={1}
                      value={expSplit}
                      onChange={(e) => setExpSplit(Number(e.target.value))}
                      aria-label="Split ways"
                      className="h-9 rounded-lg border border-slate-300 bg-white px-2 font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-900 sm:col-span-1"
                    />
                    <button type="submit" className="h-9 rounded-lg bg-[#0B4F6C] text-xs font-semibold text-white sm:col-span-2">
                      Add
                    </button>
                  </form>
                  {activeGroup.expenses.length > 0 && (
                    <div className="mt-4 divide-y divide-slate-100 dark:divide-slate-800/80">
                      {activeGroup.expenses.map((ex) => {
                        const share = toMinorUnits(ex.amount) / Math.max(1, ex.splitCount) / 100;
                        return (
                          <div key={ex.id} className="flex items-center justify-between py-2.5 text-xs">
                            <div>
                              <p className="font-semibold text-slate-900 dark:text-slate-100">{ex.description}</p>
                              <p className="text-slate-500">
                                Paid by {ex.paidBy} · Split {ex.splitCount} ways ({formatMoney(share, ex.currency)} each)
                              </p>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                {formatMoney(ex.amount, ex.currency)}
                              </span>
                              <button
                                onClick={() => handleDeleteExpense(ex.id)}
                                aria-label="Delete expense"
                                className="text-slate-400 hover:text-rose-600"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* PREFERENCES & SETTINGS */}
      {subTab === 'settings' && (
        <div className="max-w-2xl space-y-6 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
            <div>
              <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Appearance & Travel Defaults
              </h2>
              <p className="text-xs text-slate-500">Switch theme or update defaults synced to your PostgreSQL profile.</p>
            </div>
            <button
              onClick={onToggleDarkMode}
              className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 px-3.5 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:text-slate-200"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              {darkMode ? 'Light Mode' : 'Dark Mode'}
            </button>
          </div>

          <form onSubmit={handleSavePreferences} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Home City</label>
                <input
                  type="text"
                  value={prefHome}
                  onChange={(e) => setPrefHome(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Preferred Currency</label>
                <select
                  value={currency}
                  onChange={(e) => onCurrencyChange(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                >
                  {CURRENCY_LIST.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Default Dietary Preference</label>
                <select
                  value={prefDiet}
                  onChange={(e) => setPrefDiet(e.target.value)}
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                >
                  <option>Vegetarian</option>
                  <option>Non-vegetarian</option>
                  <option>Vegan</option>
                  <option>Jain</option>
                  <option>Eggetarian</option>
                  <option>Halal</option>
                  <option>Gluten-free</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Food Allergies</label>
                <input
                  type="text"
                  value={prefAllergies}
                  onChange={(e) => setPrefAllergies(e.target.value)}
                  placeholder="Optional"
                  className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
                />
              </div>
            </div>
            <div className="flex items-center justify-between pt-2">
              <button
                type="submit"
                className="h-10 rounded-lg bg-[#0B4F6C] px-5 text-sm font-semibold text-white hover:bg-[#07384D]"
              >
                Save Preferences
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="text-xs font-semibold text-rose-600 hover:underline dark:text-rose-400"
              >
                Sign Out
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
