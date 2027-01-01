/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { Menu, Moon, Sun, X } from 'lucide-react';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase.ts';
import { CURRENCY_LIST } from './lib/currency.ts';
import type {
  CatalogItem,
  DestinationSummary,
  GroupTrip,
  LeaveBalance,
  LeavePolicy,
  LeaveRequest,
  SavingsGoal,
  TripRecord,
  UserProfile,
} from './types.ts';
import { HomeView } from './components/HomeView.tsx';
import { PlannerView } from './components/PlannerView.tsx';
import { ExploreView } from './components/ExploreView.tsx';
import { WalletView } from './components/WalletView.tsx';
import { WorkspaceView } from './components/WorkspaceView.tsx';
import { DestinationModal } from './components/DestinationModal.tsx';

type NavTab = 'discover' | 'planner' | 'explore' | 'wallet' | 'workspace';

export default function App() {
  const [tab, setTab] = useState<NavTab>('discover');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('tripnest_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [currency, setCurrency] = useState<string>(() => {
    try {
      return localStorage.getItem('tripnest_currency') || 'INR';
    } catch {
      return 'INR';
    }
  });

  const [authReady, setAuthReady] = useState(false);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [authError, setAuthError] = useState('');

  const [destinations, setDestinations] = useState<DestinationSummary[]>([]);
  const [destLoading, setDestLoading] = useState(true);
  const [favorites, setFavorites] = useState<DestinationSummary[]>([]);
  const [trips, setTrips] = useState<TripRecord[]>([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [leavePolicy, setLeavePolicy] = useState<LeavePolicy | null>(null);
  const [leaveBalances, setLeaveBalances] = useState<LeaveBalance[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [teamLeaveRequests, setTeamLeaveRequests] = useState<LeaveRequest[]>([]);
  const [groups, setGroups] = useState<GroupTrip[]>([]);

  const [modalSlug, setModalSlug] = useState<string | null>(null);
  const [plannerDestPrefill, setPlannerDestPrefill] = useState<string | undefined>(undefined);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('tripnest_theme', darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage failures
    }
  }, [darkMode]);

  useEffect(() => {
    try {
      localStorage.setItem('tripnest_currency', currency);
    } catch {
      // Ignore storage failures
    }
  }, [currency]);

  // Public destination catalog
  useEffect(() => {
    let active = true;
    setDestLoading(true);
    fetch('/api/destinations')
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        setDestinations(data.destinations ?? []);
      })
      .catch((err) => console.error('Failed to fetch destinations:', err))
      .finally(() => {
        if (active) setDestLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const loadAuthenticatedData = useCallback(async () => {
    try {
      const [meRes, favRes, tripRes, walRes, leaveRes, grpRes] = await Promise.all([
        authFetch('/api/me'),
        authFetch('/api/favorites'),
        authFetch('/api/trips'),
        authFetch('/api/wallet/goals'),
        authFetch('/api/leave'),
        authFetch('/api/groups'),
      ]);

      if (meRes.ok) {
        const me = await meRes.json();
        setUserProfile(me.user);
        if (me.user?.preferredCurrency) {
          setCurrency(me.user.preferredCurrency);
        }
      }
      if (favRes.ok) {
        const fav = await favRes.json();
        setFavorites(fav.favorites ?? []);
      }
      if (tripRes.ok) {
        const tr = await tripRes.json();
        setTrips(tr.trips ?? []);
      }
      if (walRes.ok) {
        const wl = await walRes.json();
        setGoals(wl.goals ?? []);
      }
      if (leaveRes.ok) {
        const lv = await leaveRes.json();
        setLeavePolicy(lv.policy ?? null);
        setLeaveBalances(lv.balances ?? []);
        setLeaveRequests(lv.requests ?? []);
        setTeamLeaveRequests(lv.teamRequests ?? []);
      }
      if (grpRes.ok) {
        const gp = await grpRes.json();
        setGroups(gp.groups ?? []);
      }
    } catch (err) {
      console.error('Error loading user workspace:', err);
    }
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setIsSignedIn(Boolean(fbUser));
      setAuthReady(true);
      if (fbUser) {
        await loadAuthenticatedData();
      } else {
        setUserProfile(null);
        setFavorites([]);
        setTrips([]);
        setGoals([]);
        setLeaveBalances([]);
        setLeaveRequests([]);
        setTeamLeaveRequests([]);
        setGroups([]);
      }
    });
    return () => unsub();
  }, [loadAuthenticatedData]);

  const handleSignIn = async () => {
    setAuthError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sign-in was cancelled or blocked.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setTab('discover');
  };

  const favoriteIds = useMemo(() => new Set(favorites.map((f) => f.id)), [favorites]);

  const handleToggleFavorite = async (destId: number) => {
    if (!isSignedIn) {
      await handleSignIn();
      return;
    }
    const resp = await authFetch('/api/favorites/toggle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ destinationId: destId }),
    });
    if (resp.ok) {
      const favRes = await authFetch('/api/favorites');
      if (favRes.ok) {
        const fav = await favRes.json();
        setFavorites(fav.favorites ?? []);
      }
    }
  };

  const handleAddCatalogToTrip = async (tripId: number, item: CatalogItem) => {
    const trip = trips.find((t) => t.id === tripId);
    const rate = trip?.currency === 'INR' ? 84 : trip?.currency === 'EUR' ? 0.925 : 1;
    const estCost = Math.round(Number(item.estimatedPriceUsd) * rate);
    const resp = await authFetch(`/api/trips/${tripId}/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dayNumber: 1,
        startTime: item.kind === 'hotel' ? '15:00' : item.kind === 'event' ? '19:00' : '11:00',
        category: item.kind,
        title: item.name,
        location: `${item.area}, ${item.destinationCity ?? ''}`,
        notes: `${item.subtitle} (Demo catalog estimate)`,
        estimatedCost: estCost,
        sourceLabel: 'Demo Catalog',
      }),
    });
    if (!resp.ok) {
      const data = await resp.json();
      throw new Error(data.error || 'Could not add item.');
    }
    const tr = await authFetch('/api/trips');
    if (tr.ok) {
      const d = await tr.json();
      setTrips(d.trips ?? []);
    }
  };

  const refreshTrips = async () => {
    if (!isSignedIn) return;
    const r = await authFetch('/api/trips');
    if (r.ok) {
      const d = await r.json();
      setTrips(d.trips ?? []);
    }
  };

  const refreshGoals = async () => {
    if (!isSignedIn) return;
    const r = await authFetch('/api/wallet/goals');
    if (r.ok) {
      const d = await r.json();
      setGoals(d.goals ?? []);
    }
  };

  const navItems: Array<{ id: NavTab; label: string }> = [
    { id: 'discover', label: 'Discover' },
    { id: 'planner', label: 'Planner' },
    { id: 'explore', label: 'Explore' },
    { id: 'wallet', label: 'Wallet' },
    { id: 'workspace', label: 'Workspace' },
  ];

  return (
    <div className="flex min-h-screen flex-col bg-[#F8FAFC] text-slate-900 dark:bg-[#0B1220] dark:text-slate-100">
      {/* Top Bar Contract: [Brand title] — [5 single-line nav links] — [1 primary action] */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-[#0B1220]/95">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
          <button
            onClick={() => setTab('discover')}
            className="font-display text-lg font-bold tracking-tight text-[#0B4F6C] dark:text-white whitespace-nowrap shrink-0"
          >
            TripNest AI
          </button>

          <nav aria-label="Primary navigation" className="hidden items-center gap-6 md:flex">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`border-b-2 py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  tab === item.id
                    ? 'border-[#EA6A32] text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => {
                if (isSignedIn) setTab('workspace');
                else handleSignIn();
              }}
              className="hidden h-9 items-center rounded-lg bg-[#0B4F6C] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#07384D] dark:bg-[#0E9AA7] dark:hover:bg-cyan-600 md:inline-flex whitespace-nowrap shrink-0"
            >
              {!authReady ? 'Loading...' : isSignedIn ? 'My Dashboard' : 'Sign In'}
            </button>
            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800 md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Menu */}
        {mobileMenuOpen && (
          <div className="border-t border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-[#0B1220] md:hidden">
            <div className="flex flex-col gap-1">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  onClick={() => {
                    setTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`rounded-lg px-3 py-2.5 text-left text-sm font-medium ${
                    tab === item.id
                      ? 'bg-slate-100 text-[#0B4F6C] dark:bg-slate-800 dark:text-cyan-300'
                      : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              ))}
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  if (isSignedIn) setTab('workspace');
                  else handleSignIn();
                }}
                className="mt-2 rounded-lg bg-[#0B4F6C] px-3 py-2.5 text-left text-sm font-semibold text-white"
              >
                {isSignedIn ? 'My Dashboard' : 'Sign In with Google'}
              </button>
            </div>
          </div>
        )}
      </header>

      {authError && (
        <div className="mx-auto mt-4 w-full max-w-6xl px-4 sm:px-6">
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
            {authError}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {tab === 'discover' && (
          <HomeView
            destinations={destinations}
            loading={destLoading}
            currency={currency}
            favoriteIds={favoriteIds}
            onToggleFavorite={handleToggleFavorite}
            onSelectDestination={(slug) => setModalSlug(slug)}
            onQuickPlan={({ destination }) => {
              setPlannerDestPrefill(destination);
              setTab('planner');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onNavigate={(next) => {
              setTab(next);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}

        {tab === 'planner' && (
          <PlannerView
            currency={currency}
            homeCity={userProfile?.homeCity ?? 'Bengaluru'}
            dietaryPref={userProfile?.dietaryPreference ?? 'Vegetarian'}
            foodAllergies={userProfile?.foodAllergies ?? ''}
            initialDestination={plannerDestPrefill}
            trips={trips}
            isSignedIn={isSignedIn}
            onRequireSignIn={handleSignIn}
            onTripsChanged={refreshTrips}
          />
        )}

        {tab === 'explore' && (
          <ExploreView
            currency={currency}
            destinations={destinations}
            trips={trips}
            isSignedIn={isSignedIn}
            onRequireSignIn={handleSignIn}
            onAddToTrip={handleAddCatalogToTrip}
          />
        )}

        {tab === 'wallet' && (
          <WalletView
            currency={currency}
            goals={goals}
            trips={trips}
            isSignedIn={isSignedIn}
            onRequireSignIn={handleSignIn}
            onGoalsChanged={refreshGoals}
          />
        )}

        {tab === 'workspace' && (
          <WorkspaceView
            user={userProfile}
            currency={currency}
            darkMode={darkMode}
            onToggleDarkMode={() => setDarkMode((d) => !d)}
            onCurrencyChange={(code) => setCurrency(code)}
            favorites={favorites}
            trips={trips}
            goals={goals}
            leavePolicy={leavePolicy}
            leaveBalances={leaveBalances}
            leaveRequests={leaveRequests}
            teamLeaveRequests={teamLeaveRequests}
            groups={groups}
            isSignedIn={isSignedIn}
            onRequireSignIn={handleSignIn}
            onSignOut={handleSignOut}
            onRefreshAll={loadAuthenticatedData}
            onSelectDestination={(slug) => setModalSlug(slug)}
          />
        )}
      </main>

      {/* Destination Details Modal */}
      {modalSlug && (
        <DestinationModal
          slug={modalSlug}
          currency={currency}
          isFavorite={destinations.some((d) => d.slug === modalSlug && favoriteIds.has(d.id))}
          onToggleFavorite={handleToggleFavorite}
          onPlanTrip={(dest) => {
            setModalSlug(null);
            setPlannerDestPrefill(`${dest.city}, ${dest.country}`);
            setTab('planner');
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onClose={() => setModalSlug(null)}
        />
      )}

      {/* Footer with Currency & Theme Switchers */}
      <footer className="border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B1220]">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-4 px-4 py-8 sm:flex-row sm:items-center sm:px-6">
          <div>
            <p className="font-display text-sm font-bold text-[#0B4F6C] dark:text-white">TripNest AI</p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Your Journey. Your Budget. Your Experiences. Demo catalog items are synthetic illustrations; verify bookings directly.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              aria-label="Display currency"
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {CURRENCY_LIST.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol.trim()})
                </option>
              ))}
            </select>
            <button
              onClick={() => setDarkMode((d) => !d)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {darkMode ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
              {darkMode ? 'Light' : 'Dark'}
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
