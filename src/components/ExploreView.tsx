import { useEffect, useMemo, useState } from 'react';
import { ArrowUpRight, Plus, Search } from 'lucide-react';
import type { CatalogItem, DestinationSummary, TripRecord } from '../types.ts';
import { convertUsdToCurrency, formatMoney } from '../lib/currency.ts';

interface ExploreViewProps {
  currency: string;
  destinations: DestinationSummary[];
  trips: TripRecord[];
  isSignedIn: boolean;
  onRequireSignIn: () => void;
  onAddToTrip: (tripId: number, item: CatalogItem) => Promise<void>;
}

type KindTab = 'hotel' | 'restaurant' | 'adventure' | 'event';

const DIETARY_OPTIONS = ['All', 'Vegetarian', 'Vegan', 'Jain', 'Eggetarian', 'Halal', 'Gluten-free', 'Non-vegetarian'];

export function ExploreView({
  currency,
  destinations,
  trips,
  isSignedIn,
  onRequireSignIn,
  onAddToTrip,
}: ExploreViewProps) {
  const [kind, setKind] = useState<KindTab>('hotel');
  const [query, setQuery] = useState('');
  const [destFilter, setDestFilter] = useState('all');
  const [dietary, setDietary] = useState('All');
  const [tagFilter, setTagFilter] = useState('All');
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedTripId, setSelectedTripId] = useState<number | ''>('');
  const [addingId, setAddingId] = useState<number | null>(null);
  const [addedMsg, setAddedMsg] = useState('');

  useEffect(() => {
    if (!selectedTripId && trips.length > 0) {
      setSelectedTripId(trips[0].id);
    }
  }, [trips, selectedTripId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    const params = new URLSearchParams({ kind });
    if (query.trim()) params.set('q', query.trim());
    if (destFilter !== 'all') params.set('destination', destFilter);
    if (kind === 'restaurant' && dietary !== 'All') params.set('dietary', dietary);
    if (tagFilter !== 'All') params.set('tag', tagFilter);

    fetch(`/api/catalog?${params.toString()}`)
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Could not load catalog.');
        return data;
      })
      .then((data) => {
        if (!active) return;
        setItems(data.items ?? []);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load catalog.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [kind, query, destFilter, dietary, tagFilter]);

  const tagChoices = useMemo(() => {
    switch (kind) {
      case 'hotel':
        return ['All', 'Family-friendly', 'Pet-friendly', 'Budget', 'Near transit', 'Sea view'];
      case 'restaurant':
        return ['All', 'Local food', 'Street food', 'Fine-dining', 'Budget'];
      case 'adventure':
        return ['All', 'Paragliding', 'Scuba diving', 'Snorkeling', 'Trekking', 'River rafting', 'Kayaking', 'Ziplining', 'Jungle safaris'];
      case 'event':
        return ['All', 'Concerts', 'Festivals', 'Cultural', 'Comedy', 'Food festivals', 'Exhibitions', 'Theatre'];
    }
  }, [kind]);

  const handleAdd = async (item: CatalogItem) => {
    if (!isSignedIn) {
      onRequireSignIn();
      return;
    }
    if (!selectedTripId) {
      setAddedMsg('Create a trip in the Planner tab first so you can attach items to it.');
      return;
    }
    setAddingId(item.id);
    setAddedMsg('');
    try {
      await onAddToTrip(Number(selectedTripId), item);
      const targetTrip = trips.find((t) => t.id === Number(selectedTripId));
      setAddedMsg(`Added "${item.name}" to ${targetTrip?.title ?? 'your trip'}.`);
    } catch (err) {
      setAddedMsg(err instanceof Error ? err.message : 'Could not add item to trip.');
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-8 sm:px-6">
      <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 dark:border-slate-800 md:flex-row md:items-end">
        <div>
          <p className="text-xs font-medium text-[#0E9AA7]">Demo Discovery Catalog</p>
          <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Stays, Food, Adventures & Events
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-slate-600 dark:text-slate-300">
            Entries below are clearly labelled synthetic demo records. Use the direct external search links for live Booking.com stays, OpenStreetMap locations, and Ticketmaster event listings.
          </p>
        </div>
        {isSignedIn && trips.length > 0 && (
          <div className="flex items-center gap-2">
            <label htmlFor="target-trip-select" className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Add to trip:
            </label>
            <select
              id="target-trip-select"
              value={selectedTripId}
              onChange={(e) => setSelectedTripId(Number(e.target.value))}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {trips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Category Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
          {(
            [
              ['hotel', 'Hotels & Stays'],
              ['restaurant', 'Restaurants & Food'],
              ['adventure', 'Adventures'],
              ['event', 'Concerts & Events'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => {
                setKind(id);
                setTagFilter('All');
              }}
              className={`rounded-md px-4 py-2 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                kind === id
                  ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name or city"
              className="h-10 w-52 rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          <select
            value={destFilter}
            onChange={(e) => setDestFilter(e.target.value)}
            aria-label="Filter by destination"
            className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          >
            <option value="all">All destinations</option>
            {destinations.map((d) => (
              <option key={d.slug} value={d.slug}>
                {d.city}, {d.country}
              </option>
            ))}
          </select>
          {kind === 'restaurant' && (
            <select
              value={dietary}
              onChange={(e) => setDietary(e.target.value)}
              aria-label="Filter by dietary preference"
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {DIETARY_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt === 'All' ? 'All diets' : opt}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Interactive Tag Filter Row */}
      <div className="flex flex-wrap gap-2">
        {tagChoices.map((tag) => (
          <button
            key={tag}
            onClick={() => setTagFilter(tag)}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              tagFilter === tag
                ? 'border-[#0B4F6C] bg-[#0B4F6C] text-white dark:border-cyan-500 dark:bg-cyan-600'
                : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-[#111B2E] dark:text-slate-300'
            }`}
          >
            {tag}
          </button>
        ))}
      </div>

      {addedMsg && (
        <div className="rounded-lg border border-cyan-200 bg-cyan-50 px-4 py-3 text-sm text-[#0B4F6C] dark:border-cyan-900 dark:bg-cyan-950/40 dark:text-cyan-200">
          {addedMsg}
        </div>
      )}

      {error && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-44 animate-pulse rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-800/50" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 p-12 text-center dark:border-slate-700">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            No catalog entries match those filters.
          </p>
          <button
            onClick={() => {
              setQuery('');
              setDestFilter('all');
              setDietary('All');
              setTagFilter('All');
            }}
            className="mt-4 rounded-lg bg-[#0B4F6C] px-4 py-2 text-sm font-medium text-white hover:bg-[#07384D]"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {items.map((item) => {
            const destLabel = `${item.destinationCity ?? ''}, ${item.destinationCountry ?? ''}`;
            const searchLink =
              kind === 'hotel'
                ? `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(destLabel)}`
                : kind === 'event'
                ? `https://www.ticketmaster.com/search?q=${encodeURIComponent(item.destinationCity ?? item.name)}`
                : `https://www.openstreetmap.org/search?query=${encodeURIComponent(`${item.area} ${destLabel}`)}`;
            const searchLabel =
              kind === 'hotel'
                ? 'Search Booking.com'
                : kind === 'event'
                ? 'Search Ticketmaster'
                : 'View Area on Map';

            return (
              <article
                key={item.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-[#111B2E] dark:hover:border-slate-700"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {item.destinationCity}, {item.destinationCountry} · {item.area} · Demo Data
                      </p>
                      <h3 className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                        {item.name}
                      </h3>
                      <p className="text-xs font-medium text-[#0E9AA7]">{item.subtitle}</p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        {formatMoney(convertUsdToCurrency(item.estimatedPriceUsd, currency), currency)}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{item.priceUnit}</p>
                    </div>
                  </div>

                  <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                    {item.description}
                  </p>

                  <div className="mt-3 space-y-1 text-xs text-slate-500 dark:text-slate-400">
                    {item.rating && (
                      <p>
                        Illustrative rating: {item.rating}/5
                        {item.starRating ? ` · ${item.starRating}-star tier` : ''}
                        {item.durationHours ? ` · Duration ~${item.durationHours} hrs` : ''}
                        {item.difficulty ? ` · Difficulty: ${item.difficulty}` : ''}
                      </p>
                    )}
                    {item.dietaryOptions?.length > 0 && (
                      <p>
                        Dietary tags ({item.dietaryVerified ? 'Verified' : 'Unverified demo label'}):{' '}
                        {item.dietaryOptions.join(', ')}
                      </p>
                    )}
                    {item.openingHours && <p>Hours: {item.openingHours}</p>}
                    {item.eventDate && <p>Schedule: {item.eventDate}</p>}
                    {item.accessibilityFeatures?.length > 0 && (
                      <p>Accessibility: {item.accessibilityFeatures.join(', ')}</p>
                    )}
                    {item.ageRequirement && <p>Age note: {item.ageRequirement}</p>}
                    {item.safetyNote && <p>Safety: {item.safetyNote}</p>}
                    {item.weatherSuitability && <p>Weather: {item.weatherSuitability}</p>}
                  </div>
                </div>

                <div className="mt-5 flex items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-slate-800/80">
                  <a
                    href={searchLink}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0B4F6C] hover:underline dark:text-cyan-300 whitespace-nowrap"
                  >
                    {searchLabel}
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </a>
                  <button
                    onClick={() => handleAdd(item)}
                    disabled={addingId === item.id}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#0B4F6C] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#07384D] disabled:opacity-60 whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    {addingId === item.id ? 'Adding...' : 'Add to Trip'}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
