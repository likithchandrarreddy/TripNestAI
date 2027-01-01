import { useEffect, useState } from 'react';
import { Calendar, Download, Plus, RefreshCw, Save, Trash2 } from 'lucide-react';
import type { ItineraryItem, TripBudgetLine, TripRecord } from '../types.ts';
import { BUDGET_CATEGORIES, CURRENCY_LIST, formatMoney, toMinorUnits } from '../lib/currency.ts';
import { authFetch } from '../lib/firebase.ts';
import { exportSavedTripPdf, exportTripToPdf } from '../lib/pdfExport.ts';

interface PlannerViewProps {
  currency: string;
  homeCity: string;
  dietaryPref: string;
  foodAllergies: string;
  initialDestination?: string;
  trips: TripRecord[];
  isSignedIn: boolean;
  onRequireSignIn: () => void;
  onTripsChanged: () => Promise<void>;
}

interface GeneratedPlan {
  title: string;
  overview: string;
  bestTimeNote: string;
  days: Array<{
    dayNumber: number;
    theme: string;
    items: Array<{
      startTime: string;
      category: string;
      title: string;
      location: string;
      notes: string;
      distanceKm: number;
      estimatedCost: number;
    }>;
  }>;
  budgetBreakdown: Array<{
    category: string;
    estimatedAmount: number;
    notes: string;
  }>;
}

const INTEREST_OPTIONS = [
  'Culture & Heritage',
  'Food & Street Markets',
  'Adventure & Trekking',
  'Beaches & Water',
  'Family Attractions',
  'Nature & Scenic',
  'Concerts & Nightlife',
  'Wellness & Slow Travel',
];

function defaultDates() {
  const start = new Date();
  start.setDate(start.getDate() + 30);
  const end = new Date(start);
  end.setDate(start.getDate() + 4);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

export function PlannerView({
  currency,
  homeCity,
  dietaryPref,
  foodAllergies,
  initialDestination,
  trips,
  isSignedIn,
  onRequireSignIn,
  onTripsChanged,
}: PlannerViewProps) {
  const dates = defaultDates();
  const [startingCity, setStartingCity] = useState(homeCity || 'Bengaluru');
  const [destination, setDestination] = useState(initialDestination || 'Kyoto, Japan');
  const [startDate, setStartDate] = useState(dates.startDate);
  const [endDate, setEndDate] = useState(dates.endDate);
  const [travelers, setTravelers] = useState(2);
  const [children, setChildren] = useState(0);
  const [tripCurrency, setTripCurrency] = useState(currency);
  const [totalBudget, setTotalBudget] = useState(currency === 'INR' ? 120000 : 1800);
  const [transportPref, setTransportPref] = useState('Flight');
  const [accommodationPref, setAccommodationPref] = useState('Boutique Hotel');
  const [foodPref, setFoodPref] = useState(dietaryPref || 'Vegetarian');
  const [allergies, setAllergies] = useState(foodAllergies || '');
  const [interests, setInterests] = useState<string[]>(['Culture & Heritage', 'Food & Street Markets']);

  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Viewing either a freshly generated guest plan or a persisted DB trip
  const [draftPlan, setDraftPlan] = useState<GeneratedPlan | null>(null);
  const [activeTripId, setActiveTripId] = useState<number | null>(null);

  // Add item form
  const [newItemDay, setNewItemDay] = useState(1);
  const [newItemTime, setNewItemTime] = useState('14:00');
  const [newItemCat, setNewItemCat] = useState('attraction');
  const [newItemTitle, setNewItemTitle] = useState('');
  const [newItemLoc, setNewItemLoc] = useState('');
  const [newItemCost, setNewItemCost] = useState(0);

  // Smart recommendations
  const [recs, setRecs] = useState<
    Array<{
      destination: string;
      country: string;
      category: string;
      estimatedDailyBudget: string;
      whyItFits: string;
      bestSeason: string;
    }>
  >([]);
  const [recsLoading, setRecsLoading] = useState(false);

  useEffect(() => {
    if (initialDestination) setDestination(initialDestination);
  }, [initialDestination]);

  useEffect(() => {
    if (activeTripId === null && trips.length > 0 && !draftPlan) {
      setActiveTripId(trips[0].id);
    }
  }, [trips, activeTripId, draftPlan]);

  const activeTrip = trips.find((t) => t.id === activeTripId) ?? null;

  const toggleInterest = (label: string) => {
    setInterests((prev) => (prev.includes(label) ? prev.filter((x) => x !== label) : [...prev, label]));
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!destination.trim() || !startingCity.trim()) {
      setError('Enter both a starting city and a destination.');
      return;
    }
    if (endDate < startDate) {
      setError('Return date must be on or after the departure date.');
      return;
    }
    setGenerating(true);
    setError('');
    setStatusMsg('');
    try {
      const resp = await authFetch('/api/ai/plan-trip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          startingCity,
          destination,
          startDate,
          endDate,
          travelers,
          children,
          currency: tripCurrency,
          totalBudget: Number(totalBudget),
          transportPref,
          accommodationPref,
          foodPref,
          foodAllergies: allergies,
          interests,
          saveToAccount: isSignedIn,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not generate itinerary.');

      if (data.savedTrip) {
        await onTripsChanged();
        setDraftPlan(null);
        setActiveTripId(data.savedTrip.id);
        setStatusMsg('Your personalized itinerary has been generated and saved to PostgreSQL.');
      } else {
        setDraftPlan(data.plan);
        setActiveTripId(null);
        setStatusMsg('Generated preview itinerary. Sign in to save, edit activities, and sync your budget.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach AI trip planner.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!draftPlan) return;
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    setError('');
    try {
      const flatItems = draftPlan.days.flatMap((d) =>
        d.items.map((it) => ({ ...it, dayNumber: d.dayNumber })),
      );
      const resp = await authFetch('/api/trips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: draftPlan.title,
          startingCity,
          destinationName: destination,
          startDate,
          endDate,
          travelers,
          children,
          currency: tripCurrency,
          targetBudget: Number(totalBudget),
          transportPref,
          accommodationPref,
          foodPref,
          overview: draftPlan.overview,
          bestTimeNote: draftPlan.bestTimeNote,
          items: flatItems,
          budgetBreakdown: draftPlan.budgetBreakdown,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not save draft.');
      await onTripsChanged();
      setDraftPlan(null);
      setActiveTripId(data.trip.id);
      setStatusMsg('Trip saved to your account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save trip.');
    }
  };

  const handleAddActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTrip || !newItemTitle.trim()) return;
    try {
      const resp = await authFetch(`/api/trips/${activeTrip.id}/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dayNumber: Number(newItemDay),
          startTime: newItemTime,
          category: newItemCat,
          title: newItemTitle.trim(),
          location: newItemLoc.trim(),
          estimatedCost: Number(newItemCost) || 0,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not add activity.');
      setNewItemTitle('');
      setNewItemLoc('');
      setNewItemCost(0);
      await onTripsChanged();
      setStatusMsg('Activity added and budget recalculated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add activity.');
    }
  };

  const handleRemoveItem = async (itemId: number) => {
    if (!activeTrip) return;
    try {
      const resp = await authFetch(`/api/trips/${activeTrip.id}/items/${itemId}`, { method: 'DELETE' });
      if (!resp.ok) throw new Error('Could not remove activity.');
      await onTripsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove activity.');
    }
  };

  const handleDeleteTrip = async (tripId: number) => {
    try {
      const resp = await authFetch(`/api/trips/${tripId}`, { method: 'DELETE' });
      if (!resp.ok) throw new Error('Could not delete trip.');
      if (activeTripId === tripId) setActiveTripId(null);
      await onTripsChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not delete trip.');
    }
  };

  const handleLoadRecommendations = async () => {
    setRecsLoading(true);
    setError('');
    try {
      const durationDays = Math.max(
        1,
        Math.round((new Date(`${endDate}T00:00:00Z`).getTime() - new Date(`${startDate}T00:00:00Z`).getTime()) / 86400000) + 1,
      );
      const resp = await fetch('/api/ai/recommendations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          homeCity: startingCity,
          currency: tripCurrency,
          budget: Number(totalBudget),
          durationDays,
          interests,
          foodPref,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'Could not load recommendations.');
      setRecs(data.recommendations ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load recommendations.');
    } finally {
      setRecsLoading(false);
    }
  };

  const renderSavedTripDetail = (trip: TripRecord) => {
    const items = trip.items ?? [];
    const budgetLines = trip.budgetLines ?? [];
    const byDay = new Map<number, ItineraryItem[]>();
    for (const it of items) {
      const arr = byDay.get(it.dayNumber) ?? [];
      arr.push(it);
      byDay.set(it.dayNumber, arr);
    }
    const dayKeys = Array.from(byDay.keys()).sort((a, b) => a - b);
    const totalEstMinor = budgetLines.reduce((acc, l) => acc + toMinorUnits(l.estimatedAmount), 0);
    const totalActMinor = budgetLines.reduce((acc, l) => acc + toMinorUnits(l.actualAmount), 0);

    return (
      <div className="space-y-8">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row sm:items-start">
          <div>
            <p className="text-xs font-medium text-[#0E9AA7]">
              {trip.startingCity} → {trip.destinationName} · {trip.startDate} to {trip.endDate} · {trip.dataSourceLabel}
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {trip.title}
            </h2>
            {trip.overview && (
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {trip.overview}
              </p>
            )}
            {trip.bestTimeNote && (
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                Season note: {trip.bestTimeNote}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={() => exportSavedTripPdf(trip)}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Download className="h-4 w-4" />
              Export PDF
            </button>
            <button
              onClick={() => handleDeleteTrip(trip.id)}
              aria-label="Delete trip"
              className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-300 text-rose-600 hover:bg-rose-50 dark:border-slate-700 dark:hover:bg-rose-950/30"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Budget Summary Strip */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111B2E]">
            <p className="text-xs text-slate-500 dark:text-slate-400">Target Budget</p>
            <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatMoney(trip.targetBudget, trip.currency)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111B2E]">
            <p className="text-xs text-slate-500 dark:text-slate-400">Estimated Total</p>
            <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#0B4F6C] dark:text-cyan-300">
              {formatMoney(totalEstMinor / 100, trip.currency)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111B2E]">
            <p className="text-xs text-slate-500 dark:text-slate-400">Recorded Actual</p>
            <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {formatMoney(totalActMinor / 100, trip.currency)}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111B2E]">
            <p className="text-xs text-slate-500 dark:text-slate-400">Group Size</p>
            <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {trip.travelers}A{trip.children ? ` + ${trip.children}C` : ''}
            </p>
          </div>
        </div>

        {/* Add Activity Form */}
        <form
          onSubmit={handleAddActivity}
          className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111B2E] sm:grid-cols-12"
        >
          <input
            type="number"
            min={1}
            max={30}
            value={newItemDay}
            onChange={(e) => setNewItemDay(Number(e.target.value))}
            aria-label="Day number"
            placeholder="Day"
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 sm:col-span-1"
          />
          <input
            type="text"
            value={newItemTime}
            onChange={(e) => setNewItemTime(e.target.value)}
            aria-label="Start time"
            placeholder="14:00"
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 sm:col-span-2"
          />
          <select
            value={newItemCat}
            onChange={(e) => setNewItemCat(e.target.value)}
            aria-label="Category"
            className="h-10 rounded-lg border border-slate-300 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-900 sm:col-span-2"
          >
            <option value="attraction">Attraction</option>
            <option value="restaurant">Restaurant</option>
            <option value="hotel">Hotel</option>
            <option value="adventure">Adventure</option>
            <option value="event">Event</option>
            <option value="transport">Transport</option>
            <option value="shopping">Shopping</option>
          </select>
          <input
            type="text"
            value={newItemTitle}
            onChange={(e) => setNewItemTitle(e.target.value)}
            placeholder="Add activity or stop"
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900 sm:col-span-3"
          />
          <input
            type="number"
            min={0}
            value={newItemCost}
            onChange={(e) => setNewItemCost(Number(e.target.value))}
            placeholder="Est. cost"
            aria-label="Estimated cost"
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900 sm:col-span-2"
          />
          <button
            type="submit"
            className="inline-flex h-10 items-center justify-center gap-1 rounded-lg bg-[#0B4F6C] px-3 text-xs font-semibold text-white hover:bg-[#07384D] sm:col-span-2"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </form>

        {/* Day-by-Day Schedule */}
        <div className="space-y-5">
          {dayKeys.map((dayNum) => (
            <div
              key={dayNum}
              className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111B2E]"
            >
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/60">
                <h3 className="flex items-center gap-2 font-display text-sm font-semibold text-[#0B4F6C] dark:text-cyan-300">
                  <Calendar className="h-4 w-4" />
                  Day {dayNum}
                  {byDay.get(dayNum)?.[0]?.itemDate ? ` · ${byDay.get(dayNum)?.[0]?.itemDate}` : ''}
                </h3>
                <span className="font-mono text-xs tabular-nums text-slate-500">
                  {formatMoney(
                    (byDay.get(dayNum) ?? []).reduce((a, x) => a + toMinorUnits(x.estimatedCost), 0) / 100,
                    trip.currency,
                  )}{' '}
                  est.
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {(byDay.get(dayNum) ?? []).map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-4 px-5 py-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                          {item.startTime}
                        </span>
                        <span>·</span>
                        <span className="capitalize">{item.category}</span>
                        {item.location && (
                          <>
                            <span>·</span>
                            <span>{item.location}</span>
                          </>
                        )}
                        {item.distanceKm && Number(item.distanceKm) > 0 && (
                          <>
                            <span>·</span>
                            <span className="font-mono">{item.distanceKm} km</span>
                          </>
                        )}
                      </div>
                      <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </p>
                      {item.notes && (
                        <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                          {item.notes}
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <div className="text-right">
                        <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatMoney(item.estimatedCost, item.currency)}
                        </p>
                        <p className="text-[11px] text-slate-500">{item.isEstimate ? 'Est.' : 'Actual'}</p>
                      </div>
                      <button
                        onClick={() => handleRemoveItem(item.id)}
                        aria-label={`Remove ${item.title}`}
                        className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {/* 12-Category Dynamic Cost Breakdown */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111B2E]">
          <div className="border-b border-slate-200 px-5 py-4 dark:border-slate-800">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              12-Category Dynamic Budget Breakdown
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Estimated planning amounts in {trip.currency} (FX snapshot: 1 {trip.currency} ≈ ${trip.fxRateToUsd} USD). Not confirmed booking quotes.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900/50">
                <tr>
                  <th className="px-5 py-3 font-medium">Category</th>
                  <th className="px-5 py-3 text-right font-medium">Estimated</th>
                  <th className="px-5 py-3 text-right font-medium">Actual</th>
                  <th className="px-5 py-3 font-medium">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {budgetLines.map((line) => {
                  const label = BUDGET_CATEGORIES.find((c) => c.key === line.category)?.label ?? line.category;
                  return (
                    <tr key={line.id}>
                      <td className="px-5 py-3 font-medium text-slate-800 dark:text-slate-200">{label}</td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {formatMoney(line.estimatedAmount, trip.currency)}
                      </td>
                      <td className="px-5 py-3 text-right font-mono tabular-nums text-slate-500">
                        {formatMoney(line.actualAmount, trip.currency)}
                      </td>
                      <td className="px-5 py-3 text-xs text-slate-500 dark:text-slate-400">
                        {line.notes || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      <div className="border-b border-slate-200 pb-6 dark:border-slate-800">
        <p className="text-xs font-medium text-[#0E9AA7]">AI Trip Architect</p>
        <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
          Plan My Dream Trip
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
          Enter your dates, group size, budget, and preferences to generate a realistic structured itinerary with category cost estimates and PDF export.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Form Column */}
        <form
          onSubmit={handleGenerate}
          className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E] lg:col-span-5"
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Starting City</label>
              <input
                type="text"
                required
                value={startingCity}
                onChange={(e) => setStartingCity(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Destination</label>
              <input
                type="text"
                required
                value={destination}
                onChange={(e) => setDestination(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Departure Date</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Return Date</label>
              <input
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Adults</label>
              <input
                type="number"
                min={1}
                max={30}
                value={travelers}
                onChange={(e) => setTravelers(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Children</label>
              <input
                type="number"
                min={0}
                max={20}
                value={children}
                onChange={(e) => setChildren(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Currency</label>
              <select
                value={tripCurrency}
                onChange={(e) => setTripCurrency(e.target.value)}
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
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Total Budget</label>
              <input
                type="number"
                min={1}
                required
                value={totalBudget}
                onChange={(e) => setTotalBudget(Number(e.target.value))}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Transportation</label>
              <select
                value={transportPref}
                onChange={(e) => setTransportPref(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <option>Flight</option>
                <option>Train</option>
                <option>Road Trip / Car</option>
                <option>Bus</option>
                <option>Mixed Public Transit</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Accommodation</label>
              <select
                value={accommodationPref}
                onChange={(e) => setAccommodationPref(e.target.value)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              >
                <option>Boutique Hotel</option>
                <option>Budget Hostel / Guesthouse</option>
                <option>Family Resort</option>
                <option>Luxury Stay</option>
                <option>Apartment / Villa</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-slate-600 dark:text-slate-300">Food Preference</label>
              <select
                value={foodPref}
                onChange={(e) => setFoodPref(e.target.value)}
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
                value={allergies}
                onChange={(e) => setAllergies(e.target.value)}
                placeholder="e.g., peanuts, dairy"
                className="mt-1 h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm dark:border-slate-700 dark:bg-slate-900"
              />
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-slate-600 dark:text-slate-300">Travel Interests</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {INTEREST_OPTIONS.map((opt) => (
                <button
                  type="button"
                  key={opt}
                  onClick={() => toggleInterest(opt)}
                  className={`rounded-md border px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    interests.includes(opt)
                      ? 'border-[#0B4F6C] bg-[#0B4F6C] text-white dark:border-cyan-500 dark:bg-cyan-600'
                      : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-2 pt-2">
            <button
              type="submit"
              disabled={generating}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-[#EA6A32] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#D45922] disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${generating ? 'animate-spin' : ''}`} />
              {generating ? 'Generating Itinerary...' : 'Plan My Dream Trip'}
            </button>
            <button
              type="button"
              onClick={handleLoadRecommendations}
              disabled={recsLoading}
              className="h-10 w-full rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
            >
              {recsLoading ? 'Finding Alternatives...' : 'Get AI Smart Recommendations'}
            </button>
          </div>

          {trips.length > 0 && (
            <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
              <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Saved Trips</p>
              <div className="mt-2 space-y-1.5">
                {trips.map((t) => (
                  <button
                    type="button"
                    key={t.id}
                    onClick={() => {
                      setDraftPlan(null);
                      setActiveTripId(t.id);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                      activeTripId === t.id && !draftPlan
                        ? 'border-[#0B4F6C] bg-cyan-50/70 font-semibold text-[#0B4F6C] dark:border-cyan-500 dark:bg-cyan-950/30 dark:text-cyan-200'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-900'
                    }`}
                  >
                    <span className="truncate">{t.title}</span>
                    <span className="ml-2 shrink-0 font-mono text-[11px] text-slate-500">{t.startDate}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </form>

        {/* Results Column */}
        <div className="space-y-6 lg:col-span-7">
          {error && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
              {error}
            </div>
          )}
          {statusMsg && (
            <div className="rounded-lg border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-[#0B4F6C] dark:border-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-200">
              {statusMsg}
            </div>
          )}

          {draftPlan ? (
            <div className="space-y-6 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E]">
              <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 sm:flex-row">
                <div>
                  <p className="text-xs font-medium text-[#0E9AA7]">Preview Itinerary · Unsaved Estimate</p>
                  <h2 className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                    {draftPlan.title}
                  </h2>
                  <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{draftPlan.overview}</p>
                </div>
                <div className="flex shrink-0 items-start gap-2">
                  <button
                    onClick={() => {
                      const flat: ItineraryItem[] = draftPlan.days.flatMap((d) =>
                        d.items.map((it, idx) => ({
                          id: idx,
                          tripId: 0,
                          dayNumber: d.dayNumber,
                          itemDate: startDate,
                          startTime: it.startTime,
                          category: it.category,
                          title: it.title,
                          location: it.location,
                          notes: it.notes,
                          distanceKm: String(it.distanceKm),
                          estimatedCost: String(it.estimatedCost),
                          actualCost: null,
                          currency: tripCurrency,
                          isEstimate: true,
                          sourceLabel: 'AI Estimate',
                          sortOrder: idx,
                        })),
                      );
                      const lines: TripBudgetLine[] = draftPlan.budgetBreakdown.map((b, idx) => ({
                        id: idx,
                        tripId: 0,
                        category: b.category,
                        estimatedAmount: String(b.estimatedAmount),
                        actualAmount: '0',
                        currency: tripCurrency,
                        notes: b.notes,
                      }));
                      exportTripToPdf(
                        {
                          title: draftPlan.title,
                          startingCity,
                          destinationName: destination,
                          startDate,
                          endDate,
                          travelers,
                          children,
                          currency: tripCurrency,
                          targetBudget: totalBudget,
                          overview: draftPlan.overview,
                          bestTimeNote: draftPlan.bestTimeNote,
                        },
                        flat,
                        lines,
                      );
                    }}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:text-slate-100"
                  >
                    <Download className="h-4 w-4" />
                    PDF
                  </button>
                  <button
                    onClick={handleSaveDraft}
                    className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#0B4F6C] px-3.5 text-xs font-semibold text-white hover:bg-[#07384D]"
                  >
                    <Save className="h-4 w-4" />
                    {isSignedIn ? 'Save to Account' : 'Sign In to Save'}
                  </button>
                </div>
              </div>

              {draftPlan.days.map((day) => (
                <div key={day.dayNumber} className="space-y-2 border-b border-slate-100 pb-4 last:border-b-0 dark:border-slate-800/80">
                  <h3 className="font-display text-sm font-semibold text-[#0B4F6C] dark:text-cyan-300">
                    Day {day.dayNumber}: {day.theme}
                  </h3>
                  <div className="space-y-3">
                    {day.items.map((it, idx) => (
                      <div key={idx} className="flex items-start justify-between gap-4">
                        <div>
                          <p className="text-xs text-slate-500">
                            <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{it.startTime}</span> · {it.category} · {it.location}
                          </p>
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{it.title}</p>
                          <p className="text-xs text-slate-600 dark:text-slate-300">{it.notes}</p>
                        </div>
                        <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatMoney(it.estimatedCost, tripCurrency)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ) : activeTrip ? (
            renderSavedTripDetail(activeTrip)
          ) : (
            <div className="flex min-h-[340px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
              <p className="font-display text-lg font-semibold text-slate-800 dark:text-slate-200">
                Your itinerary will appear here
              </p>
              <p className="mt-2 max-w-md text-sm text-slate-500 dark:text-slate-400">
                Fill in your trip preferences on the left and click Plan My Dream Trip to generate a structured schedule with estimated costs across 12 budget categories.
              </p>
            </div>
          )}

          {recs.length > 0 && (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E]">
              <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Smart AI Recommendations
              </h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {recs.map((rec, i) => (
                  <div key={i} className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-start">
                    <div>
                      <p className="text-xs text-[#0E9AA7]">
                        {rec.category} · Best season: {rec.bestSeason}
                      </p>
                      <p className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                        {rec.destination}, {rec.country}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {rec.whyItFits}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                        {rec.estimatedDailyBudget}
                      </p>
                      <button
                        onClick={() => setDestination(`${rec.destination}, ${rec.country}`)}
                        className="mt-1 text-xs font-semibold text-[#0B4F6C] hover:underline dark:text-cyan-300"
                      >
                        Use in planner
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
