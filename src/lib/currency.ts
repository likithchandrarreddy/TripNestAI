export interface CurrencyMeta {
  code: string;
  symbol: string;
  name: string;
  usdPerUnit: number;
  unitsPerUsd: number;
}

export const CURRENCIES: Record<string, CurrencyMeta> = {
  INR: { code: 'INR', symbol: '₹', name: 'Indian Rupee', usdPerUnit: 0.0119, unitsPerUsd: 84.0 },
  USD: { code: 'USD', symbol: '$', name: 'US Dollar', usdPerUnit: 1.0, unitsPerUsd: 1.0 },
  EUR: { code: 'EUR', symbol: '€', name: 'Euro', usdPerUnit: 1.08, unitsPerUsd: 0.925 },
  GBP: { code: 'GBP', symbol: '£', name: 'British Pound', usdPerUnit: 1.27, unitsPerUsd: 0.787 },
  JPY: { code: 'JPY', symbol: '¥', name: 'Japanese Yen', usdPerUnit: 0.0066, unitsPerUsd: 151.5 },
  SGD: { code: 'SGD', symbol: 'S$', name: 'Singapore Dollar', usdPerUnit: 0.75, unitsPerUsd: 1.33 },
  AED: { code: 'AED', symbol: 'AED ', name: 'UAE Dirham', usdPerUnit: 0.272, unitsPerUsd: 3.67 },
  CHF: { code: 'CHF', symbol: 'CHF ', name: 'Swiss Franc', usdPerUnit: 1.13, unitsPerUsd: 0.885 },
  THB: { code: 'THB', symbol: '฿', name: 'Thai Baht', usdPerUnit: 0.029, unitsPerUsd: 34.5 },
  AUD: { code: 'AUD', symbol: 'A$', name: 'Australian Dollar', usdPerUnit: 0.66, unitsPerUsd: 1.515 },
};

export const CURRENCY_LIST = Object.values(CURRENCIES);

// Safe decimal math via integer cents scaling
export function toMinorUnits(value: number | string): number {
  const num = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

export function fromMinorUnits(minor: number): number {
  return Number((minor / 100).toFixed(2));
}

export function addDecimal(a: number | string, b: number | string): string {
  return ((toMinorUnits(a) + toMinorUnits(b)) / 100).toFixed(2);
}

export function subtractDecimal(a: number | string, b: number | string): string {
  return ((toMinorUnits(a) - toMinorUnits(b)) / 100).toFixed(2);
}

export function convertUsdToCurrency(amountUsd: number | string, targetCurrency: string): number {
  const meta = CURRENCIES[targetCurrency] ?? CURRENCIES['USD'];
  const minorUsd = toMinorUnits(amountUsd);
  return Number(((minorUsd * meta.unitsPerUsd) / 100).toFixed(targetCurrency === 'JPY' ? 0 : 2));
}

export function convertCurrency(
  amount: number | string,
  fromCurrency: string,
  toCurrency: string,
): number {
  if (fromCurrency === toCurrency) return fromMinorUnits(toMinorUnits(amount));
  const from = CURRENCIES[fromCurrency] ?? CURRENCIES['USD'];
  const to = CURRENCIES[toCurrency] ?? CURRENCIES['USD'];
  const amountUsd = (toMinorUnits(amount) / 100) * from.usdPerUnit;
  return Number((amountUsd * to.unitsPerUsd).toFixed(toCurrency === 'JPY' ? 0 : 2));
}

export function formatMoney(amount: number | string, currency = 'INR'): string {
  const num = typeof amount === 'string' ? Number(amount) : amount;
  const safe = Number.isFinite(num) ? num : 0;
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', {
      style: 'currency',
      currency,
      maximumFractionDigits: currency === 'JPY' || Math.abs(safe) >= 100 ? 0 : 2,
    }).format(safe);
  } catch {
    const meta = CURRENCIES[currency];
    return `${meta?.symbol ?? ''}${safe.toFixed(2)}`;
  }
}

export function getFxRateToUsd(currency: string): number {
  return (CURRENCIES[currency] ?? CURRENCIES['USD']).usdPerUnit;
}

export const BUDGET_CATEGORIES = [
  { key: 'flights', label: 'Flights' },
  { key: 'trains', label: 'Trains' },
  { key: 'buses', label: 'Buses' },
  { key: 'taxis', label: 'Local Taxis & Transfers' },
  { key: 'hotels', label: 'Accommodation' },
  { key: 'restaurants', label: 'Restaurants & Food' },
  { key: 'attractions', label: 'Attractions & Entry' },
  { key: 'adventures', label: 'Adventure Activities' },
  { key: 'events', label: 'Concerts & Events' },
  { key: 'shopping', label: 'Shopping & Souvenirs' },
  { key: 'additional', label: 'Additional Expenses' },
  { key: 'emergency', label: 'Emergency Reserve' },
] as const;
