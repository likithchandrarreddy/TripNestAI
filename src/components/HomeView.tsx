import { useState } from 'react';
import { ArrowRight, Globe, Heart, MapPin, Search, ShieldCheck, Wallet } from 'lucide-react';
import type { DestinationSummary, WorldSearchResult } from '../types.ts';
import { convertUsdToCurrency, formatMoney } from '../lib/currency.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface HomeViewProps {
  destinations: DestinationSummary[];
  loading: boolean;
  currency: string;
  favoriteIds: Set<number>;
  onToggleFavorite: (destId: number) => void;
  onSelectDestination: (slug: string) => void;
  onQuickPlan: (prefill: { destination: string; budget?: number }) => void;
  onNavigate: (tab: 'discover' | 'planner' | 'explore' | 'wallet' | 'workspace') => void;
}

const REGIONS = ['All', 'Europe', 'East Asia', 'Southeast Asia', 'South Asia', 'Middle East', 'North America'];
const CATEGORIES = ['All', 'Coastal', 'Culture', 'Adventure', 'Budget', 'Food', 'Mountains', 'Family'];
const MONTH_OPTIONS = [
  { v: 0, label: 'Any month' },
  { v: 1, label: 'Jan' },
  { v: 2, label: 'Feb' },
  { v: 3, label: 'Mar' },
  { v: 4, label: 'Apr' },
  { v: 5, label: 'May' },
  { v: 6, label: 'Jun' },
  { v: 7, label: 'Jul' },
  { v: 8, label: 'Aug' },
  { v: 9, label: 'Sep' },
  { v: 10, label: 'Oct' },
  { v: 11, label: 'Nov' },
  { v: 12, label: 'Dec' },
];

const DEMO_TESTIMONIALS = [
  {
    name: 'Ananya Nair',
    role: 'Product Designer · Bengaluru (Demo Testimonial)',
    quote:
      'Having my trip itinerary, estimated food costs, and leave calendar side by side cut our planning time from three weekends down to one evening.',
  },
  {
    name: 'Daniel Brooks',
    role: 'Operations Lead · London (Demo Testimonial)',
    quote:
      'The virtual savings ledger helped our group see exactly how much remained toward a Kyoto trip before anyone booked flights.',
  },
  {
    name: 'Meera Kulkarni',
    role: 'Software Engineer · Pune (Demo Testimonial)',
    quote:
      'Clear demo labels and honest estimates make it easy to plan realistic budgets without getting surprised by invented prices.',
  },
];

export function HomeView({
  destinations,
  loading,
  currency,
  favoriteIds,
  onToggleFavorite,
  onSelectDestination,
  onQuickPlan,
  onNavigate,
}: HomeViewProps) {
  const [heroDest, setHeroDest] = useState('');
  const [regionFilter, setRegionFilter] = useState('All');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [monthFilter, setMonthFilter] = useState(0);
  const [localSearch, setLocalSearch] = useState('');

  // Live Worldwide Geocoding Search (OSM Nominatim + REST Countries)
  const [worldQuery, setWorldQuery] = useState('');
  const [worldResults, setWorldResults] = useState<WorldSearchResult[]>([]);
  const [worldLoading, setWorldLoading] = useState(false);
  const [worldError, setWorldError] = useState('');
  const [hasSearchedWorld, setHasSearchedWorld] = useState(false);

  const filteredDestinations = destinations.filter((d) => {
    if (regionFilter !== 'All' && d.region !== regionFilter) return false;
    if (
      categoryFilter !== 'All' &&
      !d.categories.some((c) => c.toLowerCase() === categoryFilter.toLowerCase())
    ) {
      return false;
    }
    if (monthFilter > 0 && !d.bestMonths.includes(monthFilter) && !d.shoulderMonths.includes(monthFilter)) {
      return false;
    }
    if (localSearch.trim()) {
      const q = localSearch.toLowerCase();
      return (
        d.city.toLowerCase().includes(q) ||
        d.country.toLowerCase().includes(q) ||
        d.summary.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const handleWorldSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (worldQuery.trim().length < 2) {
      setWorldError('Enter at least 2 characters (for example, Reykjavik, Lisbon, or Queenstown).');
      return;
    }
    setWorldLoading(true);
    setWorldError('');
    setHasSearchedWorld(true);
    try {
      const resp = await fetch(`/api/destinations/world-search?q=${encodeURIComponent(worldQuery.trim())}`);
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || 'World search failed.');
      setWorldResults(data.results ?? []);
    } catch (err) {
      setWorldError(err instanceof Error ? err.message : 'Unable to reach worldwide search.');
      setWorldResults([]);
    } finally {
      setWorldLoading(false);
    }
  };

  return (
    <div className="space-y-16 pb-16">
      {/* Hero Section */}
      <section className="relative overflow-hidden bg-slate-950">
        <div className="absolute inset-0">
          <img
            src="/src/assets/images/hero_amalfi_coast_1798793461089.jpg"
            alt="Golden hour coastal panorama along the Amalfi Coast"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover opacity-80"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-slate-950/35" />
        </div>

        <div className="relative mx-auto flex min-h-[500px] max-w-6xl flex-col justify-end px-4 py-16 sm:px-6 lg:min-h-[540px] lg:py-20">
          <p className="text-sm font-medium text-cyan-200">
            TripNest AI · Worldwide Planning, Dynamic Budgeting & Leave Coordination
          </p>
          <h1 className="mt-3 max-w-3xl font-display text-[clamp(2.25rem,4.5vw,3.75rem)] font-bold leading-[1.08] tracking-tight text-white [text-wrap:balance]">
            Your Journey. Your Budget. Your Experiences.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-200">
            Build tailored day-by-day itineraries with AI, explore worldwide destinations, track savings toward every trip, coordinate team leave dates, and split group expenses inside one workspace.
          </p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              onQuickPlan({ destination: heroDest.trim() || 'Kyoto, Japan' });
            }}
            className="mt-8 flex w-full max-w-3xl flex-col gap-3 rounded-xl border border-white/15 bg-white/95 p-3 shadow-xl backdrop-blur dark:border-slate-700 dark:bg-slate-900/95 sm:flex-row sm:items-center"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={heroDest}
                onChange={(e) => setHeroDest(e.target.value)}
                placeholder="Where do you want to go? (e.g., Kyoto, Goa, Interlaken)"
                className="h-11 w-full rounded-lg border border-transparent bg-transparent pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-500 focus:border-[#0E9AA7] focus:outline-none dark:text-slate-100 dark:placeholder:text-slate-400"
              />
            </div>
            <button
              type="submit"
              className="flex h-11 items-center justify-center gap-2 rounded-lg bg-[#EA6A32] px-6 text-sm font-semibold text-white transition-colors hover:bg-[#D45922] whitespace-nowrap shrink-0"
            >
              Plan My Dream Trip
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-200/90">
            <span>AI-structured itineraries</span>
            <span>·</span>
            <span>Multi-currency decimal budgets</span>
            <span>·</span>
            <span>Virtual savings ledger</span>
            <span>·</span>
            <span>Employee leave & group trips</span>
          </div>
        </div>
      </section>

      {/* Featured Destinations Grid */}
      <section className="mx-auto max-w-6xl space-y-6 px-4 sm:px-6">
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 lg:flex-row lg:items-end">
          <div>
            <p className="text-xs font-medium text-[#0E9AA7]">Curated Demo Catalog</p>
            <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
              Featured Destinations
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Filter catalog..."
              aria-label="Filter catalog destinations"
              className="h-10 w-44 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <select
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              aria-label="Filter by region"
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {REGIONS.map((r) => (
                <option key={r} value={r}>
                  {r === 'All' ? 'All regions' : r}
                </option>
              ))}
            </select>
            <select
              value={monthFilter}
              onChange={(e) => setMonthFilter(Number(e.target.value))}
              aria-label="Filter by best travel month"
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {MONTH_OPTIONS.map((m) => (
                <option key={m.v} value={m.v}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap gap-2">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              onClick={() => setCategoryFilter(cat)}
              className={`rounded-md border px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                categoryFilter === cat
                  ? 'border-[#0B4F6C] bg-[#0B4F6C] text-white dark:border-cyan-500 dark:bg-cyan-600'
                  : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900 dark:border-slate-800 dark:bg-[#111B2E] dark:text-slate-300'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <div key={n} className="h-80 animate-pulse rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-800/50" />
            ))}
          </div>
        ) : filteredDestinations.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 p-10 text-center dark:border-slate-700">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              No curated destinations match those filters. Try resetting filters or search live worldwide below.
            </p>
            <button
              onClick={() => {
                setRegionFilter('All');
                setCategoryFilter('All');
                setMonthFilter(0);
                setLocalSearch('');
              }}
              className="mt-4 rounded-lg bg-[#0B4F6C] px-4 py-2 text-sm font-medium text-white hover:bg-[#07384D]"
            >
              Reset Filters
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filteredDestinations.map((dest) => {
              const saved = favoriteIds.has(dest.id);
              const dailyLocal = convertUsdToCurrency(dest.avgDailyBudgetUsd, currency);
              return (
                <article
                  key={dest.id}
                  className="group flex flex-col overflow-hidden rounded-xl border border-slate-200 bg-white transition-colors hover:border-slate-300 dark:border-slate-800 dark:bg-[#111B2E] dark:hover:border-slate-700"
                >
                  <div
                    onClick={() => onSelectDestination(dest.slug)}
                    className="relative aspect-[4/3] w-full cursor-pointer overflow-hidden"
                  >
                    <ImageWithFallback
                      src={dest.imageUrl}
                      alt={`${dest.city}, ${dest.country}`}
                      title={dest.city}
                      subtitle={dest.country}
                      className="h-full w-full transition-transform duration-300 group-hover:scale-[1.03]"
                    />
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavorite(dest.id);
                      }}
                      aria-label={saved ? `Remove ${dest.city} from saved` : `Save ${dest.city}`}
                      className={`absolute right-3 top-3 flex h-9 w-9 items-center justify-center rounded-lg border transition-colors ${
                        saved
                          ? 'border-[#EA6A32] bg-[#EA6A32] text-white'
                          : 'border-white/30 bg-slate-950/55 text-white hover:bg-slate-950/75'
                      }`}
                    >
                      <Heart className="h-4 w-4" fill={saved ? 'currentColor' : 'none'} />
                    </button>
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-5">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {dest.region} · {dest.categories.slice(0, 2).join(' · ')}
                      </p>
                      <button
                        onClick={() => onSelectDestination(dest.slug)}
                        className="mt-1 text-left font-display text-lg font-semibold text-slate-900 hover:text-[#0B4F6C] dark:text-slate-100 dark:hover:text-cyan-300"
                      >
                        {dest.city}, {dest.country}
                      </button>
                      <p className="mt-1.5 line-clamp-2 text-sm text-slate-600 dark:text-slate-300">
                        {dest.summary}
                      </p>
                    </div>
                    <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3.5 dark:border-slate-800/80">
                      <div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Est. daily / person</p>
                        <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatMoney(dailyLocal, currency)}
                        </p>
                      </div>
                      <button
                        onClick={() => onSelectDestination(dest.slug)}
                        className="text-xs font-semibold text-[#0B4F6C] hover:underline dark:text-cyan-300 whitespace-nowrap"
                      >
                        Season & details →
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Live Worldwide Search Adapter */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E] sm:p-8">
          <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#0E9AA7]">
                <Globe className="h-4 w-4" />
                Live OpenStreetMap + REST Countries Lookup
              </div>
              <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                Search Any City Worldwide
              </h2>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
                Look up real coordinates, official currencies, capitals, and timezones for destinations beyond our curated catalog.
              </p>
            </div>
            <form onSubmit={handleWorldSearch} className="flex w-full gap-2 md:w-auto">
              <input
                type="text"
                value={worldQuery}
                onChange={(e) => setWorldQuery(e.target.value)}
                placeholder="e.g., Lisbon, Reykjavik, Queenstown"
                className="h-10 flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 md:w-72"
              />
              <button
                type="submit"
                disabled={worldLoading}
                className="h-10 rounded-lg bg-[#0B4F6C] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#07384D] disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                {worldLoading ? 'Searching...' : 'Lookup'}
              </button>
            </form>
          </div>

          {worldError && (
            <p className="mt-4 text-sm text-rose-600 dark:text-rose-400">{worldError}</p>
          )}

          {hasSearchedWorld && !worldLoading && !worldError && worldResults.length === 0 && (
            <p className="mt-4 text-sm text-slate-500 dark:text-slate-400">
              No matching places returned. Try another spelling or include the country name.
            </p>
          )}

          {worldResults.length > 0 && (
            <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {worldResults.map((place, idx) => (
                <div
                  key={`${place.lat}-${place.lng}-${idx}`}
                  className="flex flex-col justify-between rounded-lg border border-slate-200 p-4 dark:border-slate-800"
                >
                  <div>
                    <p className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                      <MapPin className="h-3.5 w-3.5 text-[#0E9AA7]" />
                      {place.country || 'Worldwide'} · {Number(place.lat).toFixed(2)}, {Number(place.lng).toFixed(2)}
                    </p>
                    <h3 className="mt-1 font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                      {place.name}
                    </h3>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                      {place.displayName}
                    </p>
                    {place.countryInfo && (
                      <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
                        {[
                          place.countryInfo.capital ? `Capital: ${place.countryInfo.capital}` : '',
                          place.countryInfo.currencyCode
                            ? `Currency: ${place.countryInfo.currencyCode}`
                            : '',
                          place.countryInfo.timezones?.[0] ?? '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={() => onQuickPlan({ destination: `${place.name}${place.country ? `, ${place.country}` : ''}` })}
                    className="mt-4 w-full rounded-lg border border-slate-300 py-2 text-xs font-semibold text-slate-800 transition-colors hover:border-[#0B4F6C] hover:text-[#0B4F6C] dark:border-slate-700 dark:text-slate-200 dark:hover:border-cyan-400 dark:hover:text-cyan-300"
                  >
                    Plan AI Trip Here
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Capabilities Asymmetric Bento */}
      <section className="mx-auto max-w-6xl space-y-6 px-4 sm:px-6">
        <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 sm:text-3xl">
          Everything needed from first idea to return flight
        </h2>
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          <button
            onClick={() => onNavigate('planner')}
            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 text-left transition-colors hover:border-[#0E9AA7] dark:border-slate-800 dark:bg-[#111B2E] md:col-span-2"
          >
            <div>
              <p className="text-xs font-medium text-[#0E9AA7]">01. AI Itinerary & Cost Engine</p>
              <h3 className="mt-2 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                Personalized day plans backed by decimal budget tracking
              </h3>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                Generate structured daily schedules respecting group size, children, dietary rules, and target budgets. Edit any stop, track actual spend against 12 expense categories, and export a formatted PDF itinerary.
              </p>
            </div>
            <p className="mt-5 text-xs font-semibold text-[#0B4F6C] dark:text-cyan-300">
              Open AI Trip Planner →
            </p>
          </button>

          <button
            onClick={() => onNavigate('wallet')}
            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 text-left transition-colors hover:border-[#0E9AA7] dark:border-slate-800 dark:bg-[#111B2E]"
          >
            <div>
              <Wallet className="h-5 w-5 text-[#EA6A32]" />
              <p className="mt-3 text-xs font-medium text-[#0E9AA7]">02. Savings Wallet</p>
              <h3 className="mt-1 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Immutable virtual savings tracker
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                Record goal contributions with idempotency keys and track remaining targets with auditable corrections.
              </p>
            </div>
            <p className="mt-5 text-xs font-semibold text-[#0B4F6C] dark:text-cyan-300">
              Preview Savings Goals →
            </p>
          </button>

          <button
            onClick={() => onNavigate('explore')}
            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 text-left transition-colors hover:border-[#0E9AA7] dark:border-slate-800 dark:bg-[#111B2E]"
          >
            <div>
              <p className="text-xs font-medium text-[#0E9AA7]">03. Curated Explorer</p>
              <h3 className="mt-2 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                Stays, dietary dining, adventures & events
              </h3>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                Filter clearly labeled demo listings and launch direct Booking.com, Ticketmaster, or OpenStreetMap searches.
              </p>
            </div>
            <p className="mt-5 text-xs font-semibold text-[#0B4F6C] dark:text-cyan-300">
              Browse Experiences →
            </p>
          </button>

          <button
            onClick={() => onNavigate('workspace')}
            className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 text-left transition-colors hover:border-[#0E9AA7] dark:border-slate-800 dark:bg-[#111B2E] md:col-span-2"
          >
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-[#0E9AA7]">
                <ShieldCheck className="h-4 w-4" />
                04. Leave Management & Group Trips
              </div>
              <h3 className="mt-2 font-display text-xl font-semibold text-slate-900 dark:text-slate-100">
                Coordinate PTO holidays, team approvals, and shared group budgets
              </h3>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                Calculate exact working days excluding weekends and public holidays, submit leave requests with role-protected manager reviews, vote on group destinations, and split trip expenses transparently.
              </p>
            </div>
            <p className="mt-5 text-xs font-semibold text-[#0B4F6C] dark:text-cyan-300">
              Open Workspace →
            </p>
          </button>
        </div>
      </section>

      {/* Demo Testimonials */}
      <section className="mx-auto max-w-6xl space-y-6 px-4 sm:px-6">
        <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Illustrative Demo Content
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              How travelers use TripNest AI
            </h2>
          </div>
        </div>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {DEMO_TESTIMONIALS.map((t) => (
            <blockquote
              key={t.name}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#111B2E]"
            >
              <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-200">“{t.quote}”</p>
              <footer className="mt-5 border-t border-slate-100 pt-3 dark:border-slate-800/80">
                <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{t.name}</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">{t.role}</p>
              </footer>
            </blockquote>
          ))}
        </div>
      </section>
    </div>
  );
}
