import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Traveler'),
  role: text('role').notNull().default('employee'), // 'employee' | 'manager' | 'admin'
  homeCity: text('home_city').notNull().default('Bengaluru'),
  preferredCurrency: text('preferred_currency').notNull().default('INR'),
  dietaryPreference: text('dietary_preference').notNull().default('Vegetarian'),
  foodAllergies: text('food_allergies').notNull().default(''),
  travelInterests: jsonb('travel_interests').$type<string[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const destinations = pgTable(
  'destinations',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    city: text('city').notNull(),
    country: text('country').notNull(),
    region: text('region').notNull(),
    lat: numeric('lat', { precision: 9, scale: 6 }).notNull(),
    lng: numeric('lng', { precision: 9, scale: 6 }).notNull(),
    currency: text('currency').notNull(),
    timezone: text('timezone').notNull(),
    summary: text('summary').notNull(),
    description: text('description').notNull(),
    imageUrl: text('image_url'),
    categories: jsonb('categories').$type<string[]>().notNull().default([]),
    bestMonths: jsonb('best_months').$type<number[]>().notNull().default([]),
    shoulderMonths: jsonb('shoulder_months').$type<number[]>().notNull().default([]),
    crowdLevel: text('crowd_level').notNull().default('Moderate'),
    avgDailyBudgetUsd: numeric('avg_daily_budget_usd', { precision: 10, scale: 2 }).notNull(),
    climateData: jsonb('climate_data')
      .$type<Array<{ month: string; tempC: number; rainfallMm: number; crowd: string; priceIndex: number }>>()
      .notNull()
      .default([]),
    seasonNotes: text('season_notes').notNull(),
    festivals: jsonb('festivals').$type<string[]>().notNull().default([]),
    sourceLabel: text('source_label').notNull().default('Curated Demo Catalog'),
    isDemo: boolean('is_demo').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    index('destinations_city_idx').on(t.city),
    index('destinations_country_idx').on(t.country),
    index('destinations_region_idx').on(t.region),
  ],
);

export const catalogItems = pgTable(
  'catalog_items',
  {
    id: serial('id').primaryKey(),
    destinationId: integer('destination_id')
      .references(() => destinations.id, { onDelete: 'cascade' })
      .notNull(),
    kind: text('kind').notNull(), // 'hotel' | 'restaurant' | 'adventure' | 'event' | 'attraction'
    name: text('name').notNull(),
    subtitle: text('subtitle').notNull(),
    description: text('description').notNull(),
    area: text('area').notNull(),
    estimatedPriceUsd: numeric('estimated_price_usd', { precision: 10, scale: 2 }).notNull(),
    priceUnit: text('price_unit').notNull().default('per person'),
    rating: numeric('rating', { precision: 3, scale: 1 }),
    starRating: integer('star_rating'),
    durationHours: numeric('duration_hours', { precision: 4, scale: 1 }),
    difficulty: text('difficulty'),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    dietaryOptions: jsonb('dietary_options').$type<string[]>().notNull().default([]),
    dietaryVerified: boolean('dietary_verified').notNull().default(false),
    accessibilityFeatures: jsonb('accessibility_features').$type<string[]>().notNull().default([]),
    ageRequirement: text('age_requirement'),
    safetyNote: text('safety_note'),
    weatherSuitability: text('weather_suitability'),
    eventDate: text('event_date'),
    openingHours: text('opening_hours'),
    externalSearchUrl: text('external_search_url'),
    isDemo: boolean('is_demo').notNull().default(true),
  },
  (t) => [
    index('catalog_items_dest_idx').on(t.destinationId),
    index('catalog_items_kind_idx').on(t.kind),
  ],
);

export const favorites = pgTable(
  'favorites',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    destinationId: integer('destination_id')
      .references(() => destinations.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('favorites_user_dest_idx').on(t.userId, t.destinationId)],
);

export const trips = pgTable(
  'trips',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    startingCity: text('starting_city').notNull(),
    destinationName: text('destination_name').notNull(),
    destinationCountry: text('destination_country').notNull().default(''),
    destinationId: integer('destination_id').references(() => destinations.id, { onDelete: 'set null' }),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    travelers: integer('travelers').notNull().default(2),
    children: integer('children').notNull().default(0),
    currency: text('currency').notNull().default('INR'),
    fxRateToUsd: numeric('fx_rate_to_usd', { precision: 12, scale: 6 }).notNull().default('0.011900'),
    targetBudget: numeric('target_budget', { precision: 14, scale: 2 }).notNull().default('0.00'),
    transportPref: text('transport_pref').notNull().default('Flight'),
    accommodationPref: text('accommodation_pref').notNull().default('Boutique Hotel'),
    foodPref: text('food_pref').notNull().default('Vegetarian'),
    interests: jsonb('interests').$type<string[]>().notNull().default([]),
    overview: text('overview').notNull().default(''),
    bestTimeNote: text('best_time_note').notNull().default(''),
    dataSourceLabel: text('data_source_label').notNull().default('AI Estimate'),
    status: text('status').notNull().default('planned'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('trips_user_idx').on(t.userId)],
);

export const itineraryItems = pgTable(
  'itinerary_items',
  {
    id: serial('id').primaryKey(),
    tripId: integer('trip_id')
      .references(() => trips.id, { onDelete: 'cascade' })
      .notNull(),
    dayNumber: integer('day_number').notNull(),
    itemDate: text('item_date').notNull(),
    startTime: text('start_time').notNull().default('09:00'),
    category: text('category').notNull(), // 'attraction' | 'hotel' | 'restaurant' | 'adventure' | 'event' | 'transport' | 'shopping' | 'emergency' | 'other'
    title: text('title').notNull(),
    location: text('location').notNull().default(''),
    notes: text('notes').notNull().default(''),
    distanceKm: numeric('distance_km', { precision: 8, scale: 2 }).default('0.00'),
    estimatedCost: numeric('estimated_cost', { precision: 12, scale: 2 }).notNull().default('0.00'),
    actualCost: numeric('actual_cost', { precision: 12, scale: 2 }),
    currency: text('currency').notNull().default('INR'),
    isEstimate: boolean('is_estimate').notNull().default(true),
    sourceLabel: text('source_label').notNull().default('User Added'),
    sortOrder: integer('sort_order').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('itinerary_trip_idx').on(t.tripId, t.dayNumber)],
);

export const tripBudgetLines = pgTable(
  'trip_budget_lines',
  {
    id: serial('id').primaryKey(),
    tripId: integer('trip_id')
      .references(() => trips.id, { onDelete: 'cascade' })
      .notNull(),
    category: text('category').notNull(), // flights, trains, buses, taxis, hotels, restaurants, attractions, adventures, events, shopping, additional, emergency
    estimatedAmount: numeric('estimated_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    actualAmount: numeric('actual_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    currency: text('currency').notNull().default('INR'),
    notes: text('notes').notNull().default(''),
  },
  (t) => [uniqueIndex('trip_budget_line_unique_idx').on(t.tripId, t.category)],
);

export const savingsGoals = pgTable(
  'savings_goals',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tripId: integer('trip_id').references(() => trips.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    destinationName: text('destination_name').notNull(),
    currency: text('currency').notNull().default('INR'),
    targetAmount: numeric('target_amount', { precision: 14, scale: 2 }).notNull(),
    savedAmount: numeric('saved_amount', { precision: 14, scale: 2 }).notNull().default('0.00'),
    targetDate: text('target_date'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [index('savings_goals_user_idx').on(t.userId)],
);

export const walletTransactions = pgTable(
  'wallet_transactions',
  {
    id: serial('id').primaryKey(),
    goalId: integer('goal_id')
      .references(() => savingsGoals.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    entryType: text('entry_type').notNull(), // 'contribution' | 'correction_add' | 'correction_subtract'
    amount: numeric('amount', { precision: 14, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('INR'),
    note: text('note').notNull().default(''),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    balanceAfter: numeric('balance_after', { precision: 14, scale: 2 }).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('wallet_tx_goal_idx').on(t.goalId)],
);

export const leavePolicies = pgTable('leave_policies', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  annualAllowance: numeric('annual_allowance', { precision: 5, scale: 1 }).notNull().default('22.0'),
  casualAllowance: numeric('casual_allowance', { precision: 5, scale: 1 }).notNull().default('8.0'),
  sickAllowance: numeric('sick_allowance', { precision: 5, scale: 1 }).notNull().default('10.0'),
  workingDays: jsonb('working_days').$type<number[]>().notNull().default([1, 2, 3, 4, 5]), // 0=Sun..6=Sat
  holidayCalendar: text('holiday_calendar').notNull().default('India (Standard)'),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const leaveBalances = pgTable(
  'leave_balances',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    leaveType: text('leave_type').notNull(), // 'Annual' | 'Casual' | 'Sick'
    year: integer('year').notNull(),
    allocated: numeric('allocated', { precision: 5, scale: 1 }).notNull(),
    used: numeric('used', { precision: 5, scale: 1 }).notNull().default('0.0'),
  },
  (t) => [uniqueIndex('leave_balance_unique_idx').on(t.userId, t.leaveType, t.year)],
);

export const leaveRequests = pgTable(
  'leave_requests',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    tripId: integer('trip_id').references(() => trips.id, { onDelete: 'set null' }),
    leaveType: text('leave_type').notNull(), // 'Annual' | 'Casual' | 'Sick'
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    workingDays: numeric('working_days', { precision: 5, scale: 1 }).notNull(),
    reason: text('reason').notNull().default(''),
    status: text('status').notNull().default('pending'), // 'pending' | 'approved' | 'rejected'
    reviewerId: integer('reviewer_id').references(() => users.id, { onDelete: 'set null' }),
    reviewerNote: text('reviewer_note').notNull().default(''),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('leave_requests_user_idx').on(t.userId)],
);

export const groupTrips = pgTable('group_trips', {
  id: serial('id').primaryKey(),
  ownerId: integer('owner_id')
    .references(() => users.id, { onDelete: 'cascade' })
    .notNull(),
  tripId: integer('trip_id').references(() => trips.id, { onDelete: 'set null' }),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  currency: text('currency').notNull().default('INR'),
  targetDate: text('target_date'),
  inviteCode: text('invite_code').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const groupMembers = pgTable(
  'group_members',
  {
    id: serial('id').primaryKey(),
    groupId: integer('group_id')
      .references(() => groupTrips.id, { onDelete: 'cascade' })
      .notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    memberName: text('member_name').notNull(),
    memberEmail: text('member_email').notNull(),
    role: text('role').notNull().default('member'), // 'owner' | 'member'
    responsibility: text('responsibility').notNull().default('General Planning'),
    contributionAmount: numeric('contribution_amount', { precision: 12, scale: 2 }).notNull().default('0.00'),
    joinedAt: timestamp('joined_at').defaultNow().notNull(),
  },
  (t) => [index('group_members_group_idx').on(t.groupId)],
);

export const groupVotes = pgTable(
  'group_votes',
  {
    id: serial('id').primaryKey(),
    groupId: integer('group_id')
      .references(() => groupTrips.id, { onDelete: 'cascade' })
      .notNull(),
    destinationName: text('destination_name').notNull(),
    proposedBy: text('proposed_by').notNull(),
    votes: integer('votes').notNull().default(1),
    estimatedPerPerson: numeric('estimated_per_person', { precision: 12, scale: 2 }).notNull().default('0.00'),
    voterEmails: jsonb('voter_emails').$type<string[]>().notNull().default([]),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('group_votes_group_idx').on(t.groupId)],
);

export const groupExpenses = pgTable(
  'group_expenses',
  {
    id: serial('id').primaryKey(),
    groupId: integer('group_id')
      .references(() => groupTrips.id, { onDelete: 'cascade' })
      .notNull(),
    description: text('description').notNull(),
    category: text('category').notNull().default('Shared'),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    currency: text('currency').notNull().default('INR'),
    paidBy: text('paid_by').notNull(),
    splitCount: integer('split_count').notNull().default(2),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('group_expenses_group_idx').on(t.groupId)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('audit_logs_entity_idx').on(t.entityType, t.entityId)],
);
