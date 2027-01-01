import { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Calendar, Heart, MapPin, X } from 'lucide-react';
import type { CatalogItem, DestinationSummary } from '../types.ts';
import { convertUsdToCurrency, formatMoney } from '../lib/currency.ts';
import { ImageWithFallback } from './ImageWithFallback.tsx';

interface DestinationModalProps {
  slug: string;
  currency: string;
  isFavorite: boolean;
  onToggleFavorite: (destId: number) => void;
  onPlanTrip: (dest: DestinationSummary) => void;
  onClose: () => void;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function DestinationModal({
  slug,
  currency,
  isFavorite,
  onToggleFavorite,
  onPlanTrip,
  onClose,
}: DestinationModalProps) {
  const [dest, setDest] = useState<DestinationSummary | null>(null);
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [priority, setPriority] = useState<'weather' | 'cost' | 'crowds'>('weather');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    fetch(`/api/destinations/${encodeURIComponent(slug)}`)
      .then(async (r) => {
        const data = await r.json();
        if (!r.ok) throw new Error(data.error || 'Could not load destination.');
        return data;
      })
      .then((data) => {
        if (!active) return;
        setDest(data.destination);
        setItems(data.items ?? []);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load destination.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const bestSeasonRecommendation = (() => {
    if (!dest?.climateData?.length) return null;
    const sorted = [...dest.climateData].sort((a, b) => {
      if (priority === 'cost') return a.priceIndex - b.priceIndex;
      if (priority === 'crowds') {
        const rank: Record<string, number> = { Low: 1, Moderate: 2, High: 3, Peak: 4 };
        return (rank[a.crowd] ?? 2) - (rank[b.crowd] ?? 2);
      }
      // Comfortable temp around 22C and lower rainfall
      const scoreA = Math.abs(a.tempC - 22) * 3 + a.rainfallMm / 25;
      const scoreB = Math.abs(b.tempC - 22) * 3 + b.rainfallMm / 25;
      return scoreA - scoreB;
    });
    return sorted.slice(0, 3);
  })();

  const lat = Number(dest?.lat ?? 0);
  const lng = Number(dest?.lng ?? 0);
  const osmEmbedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${lng - 0.12}%2C${lat - 0.08}%2C${lng + 0.12}%2C${lat + 0.08}&layer=mapnik&marker=${lat}%2C${lng}`;
  const bookingSearchUrl = dest
    ? `https://www.booking.com/searchresults.html?ss=${encodeURIComponent(`${dest.city}, ${dest.country}`)}`
    : '#';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-4 backdrop-blur-sm sm:p-8"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        className="relative my-4 w-full max-w-4xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#111B2E]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          onClick={onClose}
          aria-label="Close destination details"
          className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-lg bg-slate-950/70 text-white transition-colors hover:bg-slate-950"
        >
          <X className="h-5 w-5" />
        </button>

        {loading && (
          <div className="space-y-4 p-8">
            <div className="h-60 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
            <div className="h-6 w-1/2 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
            <div className="h-24 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
          </div>
        )}

        {error && !loading && (
          <div className="p-8 text-center">
            <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>
            <button
              onClick={onClose}
              className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white dark:bg-slate-100 dark:text-slate-900"
            >
              Close
            </button>
          </div>
        )}

        {dest && !loading && (
          <div>
            <div className="relative h-64 w-full sm:h-80">
              <ImageWithFallback
                src={dest.imageUrl}
                alt={`${dest.city}, ${dest.country}`}
                title={dest.city}
                subtitle={dest.country}
                className="h-full w-full"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent" />
              <div className="absolute bottom-6 left-6 right-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
                <div className="text-white">
                  <p className="text-xs font-medium text-cyan-200">
                    {dest.region} · {dest.currency} · {dest.timezone}
                  </p>
                  <h2 className="mt-1 font-display text-3xl font-bold tracking-tight">
                    {dest.city}, {dest.country}
                  </h2>
                  <p className="mt-1 max-w-xl text-sm text-slate-200">{dest.summary}</p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    onClick={() => onToggleFavorite(dest.id)}
                    className={`flex h-10 items-center gap-2 rounded-lg border px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isFavorite
                        ? 'border-[#EA6A32] bg-[#EA6A32] text-white'
                        : 'border-white/30 bg-white/10 text-white hover:bg-white/20'
                    }`}
                  >
                    <Heart className="h-4 w-4" fill={isFavorite ? 'currentColor' : 'none'} />
                    {isFavorite ? 'Saved' : 'Save'}
                  </button>
                  <button
                    onClick={() => onPlanTrip(dest)}
                    className="flex h-10 items-center rounded-lg bg-[#EA6A32] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#D45922] whitespace-nowrap shrink-0"
                  >
                    Plan My Dream Trip
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-8 p-6 sm:p-8">
              {/* Key Facts */}
              <div className="grid grid-cols-2 gap-4 border-b border-slate-200 pb-6 dark:border-slate-800 sm:grid-cols-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Est. Daily Budget</p>
                  <p className="mt-1 font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatMoney(convertUsdToCurrency(dest.avgDailyBudgetUsd, currency), currency)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Best Months</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {dest.bestMonths.map((m) => MONTH_NAMES[m - 1]).join(', ')}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Crowd Pattern</p>
                  <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">{dest.crowdLevel}</p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Catalog Source</p>
                  <p className="mt-1 text-sm font-semibold text-[#0B4F6C] dark:text-cyan-300">
                    {dest.isDemo ? 'Demo Data' : dest.sourceLabel}
                  </p>
                </div>
              </div>

              {/* Overview + Map */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                <div className="space-y-4">
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Destination Overview
                  </h3>
                  <p className="text-sm leading-relaxed text-slate-600 dark:text-slate-300">{dest.description}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Categories: {dest.categories.join(' · ')}
                  </p>
                  {dest.festivals.length > 0 && (
                    <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                        <Calendar className="h-3.5 w-3.5 text-[#0E9AA7]" />
                        Notable Seasonal Festivals (verify dates annually)
                      </p>
                      <ul className="mt-2 space-y-1 text-sm text-slate-600 dark:text-slate-300">
                        {dest.festivals.map((f) => (
                          <li key={f}>· {f}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="flex flex-wrap gap-3 pt-2">
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=12/${lat}/${lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0B4F6C] hover:underline dark:text-cyan-300"
                    >
                      <MapPin className="h-3.5 w-3.5" />
                      Open in OpenStreetMap
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                    <a
                      href={bookingSearchUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#0B4F6C] hover:underline dark:text-cyan-300"
                    >
                      Search Stays on Booking.com
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
                <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800">
                  <iframe
                    title={`OpenStreetMap of ${dest.city}`}
                    src={osmEmbedUrl}
                    className="h-64 w-full border-0 lg:h-full"
                    loading="lazy"
                  />
                </div>
              </div>

              {/* Best Time to Visit Engine */}
              <div className="border-t border-slate-200 pt-6 dark:border-slate-800">
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                      Best Time to Visit
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Historical monthly climate averages (distinct from live short-term forecasts)
                    </p>
                  </div>
                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
                    {(
                      [
                        ['weather', 'Best Weather'],
                        ['cost', 'Lowest Cost'],
                        ['crowds', 'Fewer Crowds'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        key={id}
                        onClick={() => setPriority(id)}
                        className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          priority === id
                            ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                {bestSeasonRecommendation && (
                  <p className="mt-3 text-sm text-slate-700 dark:text-slate-200">
                    Top recommended months for{' '}
                    <span className="font-semibold">
                      {priority === 'weather'
                        ? 'comfortable weather'
                        : priority === 'cost'
                        ? 'lower estimated lodging costs'
                        : 'fewer crowds'}
                    </span>
                    :{' '}
                    <span className="font-semibold text-[#0B4F6C] dark:text-cyan-300">
                      {bestSeasonRecommendation.map((m) => `${m.month} (${m.tempC}°C)`).join(' · ')}
                    </span>
                  </p>
                )}

                <div className="mt-4 h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={dest.climateData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                      <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: '8px',
                          border: '1px solid #e2e8f0',
                          fontSize: '12px',
                        }}
                        formatter={(val: unknown, name: unknown) => {
                          const label = String(name);
                          if (label === 'tempC') return [`${val}°C`, 'Avg Temp'];
                          if (label === 'rainfallMm') return [`${val} mm`, 'Avg Rainfall'];
                          return [String(val), 'Price Index'];
                        }}
                      />
                      <Bar dataKey="tempC" fill="#0E9AA7" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="rainfallMm" fill="#0B4F6C" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="mt-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {dest.seasonNotes}
                </p>
              </div>

              {/* Sample Local Highlights */}
              {items.length > 0 && (
                <div className="border-t border-slate-200 pt-6 dark:border-slate-800">
                  <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
                    Highlights in {dest.city}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Illustrative demo entries · Confirm hours, phone numbers, and bookings with live providers
                  </p>
                  <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
                    {items.map((item) => (
                      <div key={item.id} className="flex flex-col justify-between gap-2 py-3.5 sm:flex-row sm:items-center">
                        <div>
                          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{item.name}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {item.kind.charAt(0).toUpperCase() + item.kind.slice(1)} · {item.area}
                            {item.rating ? ` · ${item.rating} est. rating` : ''}
                            {item.durationHours ? ` · ${item.durationHours} hrs` : ''}
                          </p>
                        </div>
                        <div className="text-right font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatMoney(convertUsdToCurrency(item.estimatedPriceUsd, currency), currency)}
                          <span className="ml-1 font-sans text-xs font-normal text-slate-500">
                            {item.priceUnit}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
