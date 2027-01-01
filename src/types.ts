export interface ClimateMonth {
  month: string;
  tempC: number;
  rainfallMm: number;
  crowd: string;
  priceIndex: number;
}

export interface DestinationSummary {
  id: number;
  slug: string;
  city: string;
  country: string;
  region: string;
  lat: string;
  lng: string;
  currency: string;
  timezone: string;
  summary: string;
  description: string;
  imageUrl: string | null;
  categories: string[];
  bestMonths: number[];
  shoulderMonths: number[];
  crowdLevel: string;
  avgDailyBudgetUsd: string;
  climateData: ClimateMonth[];
  seasonNotes: string;
  festivals: string[];
  sourceLabel: string;
  isDemo: boolean;
}

export interface CatalogItem {
  id: number;
  destinationId: number;
  destinationCity?: string;
  destinationCountry?: string;
  destinationSlug?: string;
  kind: 'hotel' | 'restaurant' | 'adventure' | 'event' | 'attraction';
  name: string;
  subtitle: string;
  description: string;
  area: string;
  estimatedPriceUsd: string;
  priceUnit: string;
  rating: string | null;
  starRating: number | null;
  durationHours: string | null;
  difficulty: string | null;
  tags: string[];
  dietaryOptions: string[];
  dietaryVerified: boolean;
  accessibilityFeatures: string[];
  ageRequirement: string | null;
  safetyNote: string | null;
  weatherSuitability: string | null;
  eventDate: string | null;
  openingHours: string | null;
  externalSearchUrl: string | null;
  isDemo: boolean;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  role: 'employee' | 'manager' | 'admin';
  homeCity: string;
  preferredCurrency: string;
  dietaryPreference: string;
  foodAllergies: string;
  travelInterests: string[];
}

export interface ItineraryItem {
  id: number;
  tripId: number;
  dayNumber: number;
  itemDate: string;
  startTime: string;
  category: string;
  title: string;
  location: string;
  notes: string;
  distanceKm: string | null;
  estimatedCost: string;
  actualCost: string | null;
  currency: string;
  isEstimate: boolean;
  sourceLabel: string;
  sortOrder: number;
}

export interface TripBudgetLine {
  id: number;
  tripId: number;
  category: string;
  estimatedAmount: string;
  actualAmount: string;
  currency: string;
  notes: string;
}

export interface TripRecord {
  id: number;
  userId: number;
  title: string;
  startingCity: string;
  destinationName: string;
  destinationCountry: string;
  destinationId: number | null;
  startDate: string;
  endDate: string;
  travelers: number;
  children: number;
  currency: string;
  fxRateToUsd: string;
  targetBudget: string;
  transportPref: string;
  accommodationPref: string;
  foodPref: string;
  interests: string[];
  overview: string;
  bestTimeNote: string;
  dataSourceLabel: string;
  status: string;
  createdAt: string;
  items?: ItineraryItem[];
  budgetLines?: TripBudgetLine[];
}

export interface WalletTransaction {
  id: number;
  goalId: number;
  entryType: 'contribution' | 'correction_add' | 'correction_subtract';
  amount: string;
  currency: string;
  note: string;
  idempotencyKey: string;
  balanceAfter: string;
  createdAt: string;
}

export interface SavingsGoal {
  id: number;
  tripId: number | null;
  name: string;
  destinationName: string;
  currency: string;
  targetAmount: string;
  savedAmount: string;
  targetDate: string | null;
  createdAt: string;
  transactions: WalletTransaction[];
}

export interface LeavePolicy {
  id: number;
  name: string;
  annualAllowance: string;
  casualAllowance: string;
  sickAllowance: string;
  workingDays: number[];
  holidayCalendar: string;
}

export interface LeaveBalance {
  id: number;
  leaveType: string;
  year: number;
  allocated: string;
  used: string;
}

export interface LeaveRequest {
  id: number;
  userId: number;
  tripId: number | null;
  leaveType: string;
  startDate: string;
  endDate: string;
  workingDays: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  reviewerNote: string;
  reviewedAt: string | null;
  createdAt: string;
  employeeName?: string;
  employeeEmail?: string;
}

export interface GroupMember {
  id: number;
  groupId: number;
  memberName: string;
  memberEmail: string;
  role: string;
  responsibility: string;
  contributionAmount: string;
}

export interface GroupVote {
  id: number;
  groupId: number;
  destinationName: string;
  proposedBy: string;
  votes: number;
  estimatedPerPerson: string;
  voterEmails: string[];
}

export interface GroupExpense {
  id: number;
  groupId: number;
  description: string;
  category: string;
  amount: string;
  currency: string;
  paidBy: string;
  splitCount: number;
  createdAt: string;
}

export interface GroupTrip {
  id: number;
  ownerId: number;
  tripId: number | null;
  name: string;
  description: string;
  currency: string;
  targetDate: string | null;
  inviteCode: string;
  createdAt: string;
  members: GroupMember[];
  votes: GroupVote[];
  expenses: GroupExpense[];
}

export interface WorldSearchResult {
  name: string;
  displayName: string;
  country: string;
  lat: string;
  lng: string;
  countryInfo?: {
    capital?: string;
    region?: string;
    currencyCode?: string;
    currencyName?: string;
    timezones?: string[];
    languages?: string[];
    population?: number;
  };
  source: string;
}
