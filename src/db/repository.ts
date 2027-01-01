import { and, desc, eq, ilike, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  catalogItems,
  destinations,
  favorites,
  groupExpenses,
  groupMembers,
  groupTrips,
  groupVotes,
  itineraryItems,
  leaveBalances,
  leavePolicies,
  leaveRequests,
  savingsGoals,
  tripBudgetLines,
  trips,
  users,
  walletTransactions,
} from './schema.ts';
import { addDecimal, BUDGET_CATEGORIES, subtractDecimal, toMinorUnits } from '../lib/currency.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string) {
  try {
    const cleanEmail = email || `${uid}@tripnest.local`;
    const cleanName = displayName?.trim() || cleanEmail.split('@')[0] || 'Traveler';
    const [user] = await db
      .insert(users)
      .values({ uid, email: cleanEmail, displayName: cleanName })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email: cleanEmail, updatedAt: new Date() },
      })
      .returning();

    // Ensure leave balances exist for current year
    const year = new Date().getFullYear();
    const policy = await getActiveLeavePolicy();
    const allowances = [
      { type: 'Annual', amount: policy.annualAllowance },
      { type: 'Casual', amount: policy.casualAllowance },
      { type: 'Sick', amount: policy.sickAllowance },
    ];
    for (const a of allowances) {
      await db
        .insert(leaveBalances)
        .values({
          userId: user.id,
          leaveType: a.type,
          year,
          allocated: a.amount,
          used: '0.0',
        })
        .onConflictDoNothing();
    }
    return user;
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Could not load user profile right now.', { cause: error });
  }
}

export async function getActiveLeavePolicy() {
  const [existing] = await db.select().from(leavePolicies).limit(1);
  if (existing) return existing;
  const [created] = await db
    .insert(leavePolicies)
    .values({
      name: 'Standard Global Policy',
      annualAllowance: '22.0',
      casualAllowance: '8.0',
      sickAllowance: '10.0',
      workingDays: [1, 2, 3, 4, 5],
      holidayCalendar: 'India (Standard)',
    })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const [retry] = await db.select().from(leavePolicies).limit(1);
  return retry;
}

export async function writeAuditLog(
  userId: number | null,
  action: string,
  entityType: string,
  entityId: string | number,
  details: Record<string, unknown> = {},
) {
  try {
    await db.insert(auditLogs).values({
      userId,
      action,
      entityType,
      entityId: String(entityId),
      details,
    });
  } catch (err) {
    console.error('Audit log write skipped:', err);
  }
}

export async function queryDestinations(opts: {
  q?: string;
  region?: string;
  category?: string;
  maxDailyUsd?: number;
  month?: number;
  page?: number;
  limit?: number;
}) {
  try {
    const conditions = [];
    if (opts.q?.trim()) {
      const pattern = `%${opts.q.trim()}%`;
      conditions.push(
        or(
          ilike(destinations.city, pattern),
          ilike(destinations.country, pattern),
          ilike(destinations.region, pattern),
          ilike(destinations.summary, pattern),
        ),
      );
    }
    if (opts.region && opts.region !== 'All') {
      conditions.push(eq(destinations.region, opts.region));
    }
    const whereClause = conditions.length ? and(...conditions) : undefined;
    const rows = await db
      .select()
      .from(destinations)
      .where(whereClause)
      .orderBy(destinations.id);

    let filtered = rows;
    if (opts.category && opts.category !== 'All') {
      const cat = opts.category.toLowerCase();
      filtered = filtered.filter((d) => d.categories.some((c) => c.toLowerCase() === cat));
    }
    if (opts.maxDailyUsd && opts.maxDailyUsd > 0) {
      filtered = filtered.filter((d) => Number(d.avgDailyBudgetUsd) <= opts.maxDailyUsd!);
    }
    if (opts.month && opts.month >= 1 && opts.month <= 12) {
      filtered = filtered.filter(
        (d) => d.bestMonths.includes(opts.month!) || d.shoulderMonths.includes(opts.month!),
      );
    }

    const total = filtered.length;
    const page = Math.max(1, opts.page ?? 1);
    const limit = Math.min(50, Math.max(1, opts.limit ?? 24));
    const offset = (page - 1) * limit;
    return {
      destinations: filtered.slice(offset, offset + limit),
      total,
      page,
      limit,
    };
  } catch (error) {
    console.error('Destination query failed:', error);
    throw new Error('Could not search destinations right now.', { cause: error });
  }
}

export async function getDestinationBySlug(slug: string) {
  try {
    const [dest] = await db.select().from(destinations).where(eq(destinations.slug, slug)).limit(1);
    if (!dest) return null;
    const items = await db
      .select()
      .from(catalogItems)
      .where(eq(catalogItems.destinationId, dest.id))
      .orderBy(catalogItems.kind, catalogItems.id);
    return { destination: dest, items };
  } catch (error) {
    console.error('Destination detail query failed:', error);
    throw new Error('Could not load destination details.', { cause: error });
  }
}

export async function queryCatalog(opts: {
  kind?: string;
  q?: string;
  destinationSlug?: string;
  dietary?: string;
  tag?: string;
}) {
  try {
    const conditions = [];
    if (opts.kind && opts.kind !== 'all') {
      conditions.push(eq(catalogItems.kind, opts.kind));
    }
    if (opts.destinationSlug && opts.destinationSlug !== 'all') {
      conditions.push(eq(destinations.slug, opts.destinationSlug));
    }
    if (opts.q?.trim()) {
      const pattern = `%${opts.q.trim()}%`;
      conditions.push(
        or(
          ilike(catalogItems.name, pattern),
          ilike(catalogItems.subtitle, pattern),
          ilike(catalogItems.description, pattern),
          ilike(destinations.city, pattern),
          ilike(destinations.country, pattern),
        ),
      );
    }
    const rows = await db
      .select({
        id: catalogItems.id,
        destinationId: catalogItems.destinationId,
        destinationCity: destinations.city,
        destinationCountry: destinations.country,
        destinationSlug: destinations.slug,
        kind: catalogItems.kind,
        name: catalogItems.name,
        subtitle: catalogItems.subtitle,
        description: catalogItems.description,
        area: catalogItems.area,
        estimatedPriceUsd: catalogItems.estimatedPriceUsd,
        priceUnit: catalogItems.priceUnit,
        rating: catalogItems.rating,
        starRating: catalogItems.starRating,
        durationHours: catalogItems.durationHours,
        difficulty: catalogItems.difficulty,
        tags: catalogItems.tags,
        dietaryOptions: catalogItems.dietaryOptions,
        dietaryVerified: catalogItems.dietaryVerified,
        accessibilityFeatures: catalogItems.accessibilityFeatures,
        ageRequirement: catalogItems.ageRequirement,
        safetyNote: catalogItems.safetyNote,
        weatherSuitability: catalogItems.weatherSuitability,
        eventDate: catalogItems.eventDate,
        openingHours: catalogItems.openingHours,
        externalSearchUrl: catalogItems.externalSearchUrl,
        isDemo: catalogItems.isDemo,
      })
      .from(catalogItems)
      .innerJoin(destinations, eq(catalogItems.destinationId, destinations.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(destinations.city, catalogItems.kind);

    let filtered = rows;
    if (opts.dietary && opts.dietary !== 'All') {
      const target = opts.dietary.toLowerCase();
      filtered = filtered.filter((r) =>
        r.dietaryOptions.some((d) => d.toLowerCase() === target),
      );
    }
    if (opts.tag && opts.tag !== 'All') {
      const t = opts.tag.toLowerCase();
      filtered = filtered.filter((r) => r.tags.some((x) => x.toLowerCase().includes(t)));
    }
    return filtered;
  } catch (error) {
    console.error('Catalog query failed:', error);
    throw new Error('Could not load catalog items.', { cause: error });
  }
}

export async function getUserFavorites(userId: number) {
  try {
    return await db
      .select({
        favoriteId: favorites.id,
        id: destinations.id,
        slug: destinations.slug,
        city: destinations.city,
        country: destinations.country,
        region: destinations.region,
        currency: destinations.currency,
        imageUrl: destinations.imageUrl,
        summary: destinations.summary,
        avgDailyBudgetUsd: destinations.avgDailyBudgetUsd,
        categories: destinations.categories,
        bestMonths: destinations.bestMonths,
        isDemo: destinations.isDemo,
      })
      .from(favorites)
      .innerJoin(destinations, eq(favorites.destinationId, destinations.id))
      .where(eq(favorites.userId, userId))
      .orderBy(desc(favorites.createdAt));
  } catch (error) {
    console.error('Favorites query failed:', error);
    throw new Error('Could not load saved destinations.', { cause: error });
  }
}

export async function getUserTripsWithDetails(userId: number) {
  try {
    const tripRows = await db
      .select()
      .from(trips)
      .where(eq(trips.userId, userId))
      .orderBy(desc(trips.createdAt));
    const results = [];
    for (const t of tripRows) {
      const items = await db
        .select()
        .from(itineraryItems)
        .where(eq(itineraryItems.tripId, t.id))
        .orderBy(itineraryItems.dayNumber, itineraryItems.startTime, itineraryItems.sortOrder);
      const budgetLines = await db
        .select()
        .from(tripBudgetLines)
        .where(eq(tripBudgetLines.tripId, t.id))
        .orderBy(tripBudgetLines.id);
      results.push({ ...t, items, budgetLines });
    }
    return results;
  } catch (error) {
    console.error('Trips query failed:', error);
    throw new Error('Could not load trips.', { cause: error });
  }
}

export async function syncTripBudgetFromItems(tripId: number, currency: string) {
  const items = await db.select().from(itineraryItems).where(eq(itineraryItems.tripId, tripId));
  const categoryMap: Record<string, { est: number; act: number }> = {};
  for (const c of BUDGET_CATEGORIES) categoryMap[c.key] = { est: 0, act: 0 };

  const mapItemCatToBudget = (cat: string): string => {
    switch (cat) {
      case 'hotel':
        return 'hotels';
      case 'restaurant':
        return 'restaurants';
      case 'attraction':
        return 'attractions';
      case 'adventure':
        return 'adventures';
      case 'event':
        return 'events';
      case 'transport':
        return 'taxis';
      case 'shopping':
        return 'shopping';
      case 'emergency':
        return 'emergency';
      default:
        return 'additional';
    }
  };

  for (const item of items) {
    const bucket = mapItemCatToBudget(item.category);
    categoryMap[bucket].est += toMinorUnits(item.estimatedCost);
    if (item.actualCost !== null && item.actualCost !== undefined) {
      categoryMap[bucket].act += toMinorUnits(item.actualCost);
    }
  }

  for (const c of BUDGET_CATEGORIES) {
    const estStr = (categoryMap[c.key].est / 100).toFixed(2);
    const actStr = (categoryMap[c.key].act / 100).toFixed(2);
    const [existing] = await db
      .select()
      .from(tripBudgetLines)
      .where(and(eq(tripBudgetLines.tripId, tripId), eq(tripBudgetLines.category, c.key)))
      .limit(1);
    if (!existing) {
      await db.insert(tripBudgetLines).values({
        tripId,
        category: c.key,
        estimatedAmount: estStr,
        actualAmount: actStr,
        currency,
      });
    } else if (categoryMap[c.key].est > 0) {
      await db
        .update(tripBudgetLines)
        .set({ estimatedAmount: estStr, actualAmount: actStr })
        .where(eq(tripBudgetLines.id, existing.id));
    }
  }
}

export async function getWalletGoalsWithTransactions(userId: number) {
  try {
    const goals = await db
      .select()
      .from(savingsGoals)
      .where(eq(savingsGoals.userId, userId))
      .orderBy(desc(savingsGoals.createdAt));

    const results = [];
    for (const g of goals) {
      const transactions = await db
        .select()
        .from(walletTransactions)
        .where(eq(walletTransactions.goalId, g.id))
        .orderBy(desc(walletTransactions.createdAt));
      results.push({ ...g, transactions });
    }
    return results;
  } catch (error) {
    console.error('Wallet goals query failed:', error);
    throw new Error('Could not load savings goals.', { cause: error });
  }
}

export async function recordWalletTransactionAtomic(params: {
  userId: number;
  goalId: number;
  entryType: 'contribution' | 'correction_add' | 'correction_subtract';
  amount: string;
  note: string;
  idempotencyKey: string;
}) {
  try {
    return await db.transaction(async (tx) => {
      // Idempotency check
      const [existingTx] = await tx
        .select()
        .from(walletTransactions)
        .where(eq(walletTransactions.idempotencyKey, params.idempotencyKey))
        .limit(1);
      if (existingTx) {
        return { duplicate: true, transaction: existingTx };
      }

      // Lock goal row with ownership check
      const [goal] = await tx
        .select()
        .from(savingsGoals)
        .where(and(eq(savingsGoals.id, params.goalId), eq(savingsGoals.userId, params.userId)))
        .limit(1);
      if (!goal) {
        throw new Error('NOT_FOUND');
      }

      const amountMinor = toMinorUnits(params.amount);
      if (amountMinor <= 0) {
        throw new Error('INVALID_AMOUNT');
      }

      const newBalance =
        params.entryType === 'correction_subtract'
          ? subtractDecimal(goal.savedAmount, params.amount)
          : addDecimal(goal.savedAmount, params.amount);

      if (toMinorUnits(newBalance) < 0) {
        throw new Error('NEGATIVE_BALANCE');
      }

      const [updatedGoal] = await tx
        .update(savingsGoals)
        .set({ savedAmount: newBalance, updatedAt: new Date() })
        .where(eq(savingsGoals.id, goal.id))
        .returning();

      const [createdTx] = await tx
        .insert(walletTransactions)
        .values({
          goalId: goal.id,
          userId: params.userId,
          entryType: params.entryType,
          amount: (amountMinor / 100).toFixed(2),
          currency: goal.currency,
          note: params.note,
          idempotencyKey: params.idempotencyKey,
          balanceAfter: newBalance,
        })
        .returning();

      return { duplicate: false, goal: updatedGoal, transaction: createdTx };
    });
  } catch (error) {
    if (error instanceof Error && ['NOT_FOUND', 'INVALID_AMOUNT', 'NEGATIVE_BALANCE'].includes(error.message)) {
      throw error;
    }
    const pgCode = (error as { code?: string; cause?: { code?: string } })?.code ?? (error as { cause?: { code?: string } })?.cause?.code;
    if (pgCode === '23505') {
      const [existingTx] = await db
        .select()
        .from(walletTransactions)
        .where(eq(walletTransactions.idempotencyKey, params.idempotencyKey))
        .limit(1);
      return { duplicate: true, transaction: existingTx };
    }
    console.error('Wallet transaction failed:', error);
    throw new Error('Could not record transaction right now.', { cause: error });
  }
}

export async function getUserGroupsWithDetails(userId: number, userEmail: string) {
  try {
    const owned = await db.select().from(groupTrips).where(eq(groupTrips.ownerId, userId));
    const memberLinks = await db
      .select({ groupId: groupMembers.groupId })
      .from(groupMembers)
      .where(or(eq(groupMembers.userId, userId), eq(groupMembers.memberEmail, userEmail)));

    const groupIdSet = new Set<number>([...owned.map((g) => g.id), ...memberLinks.map((m) => m.groupId)]);
    const allGroups = [];
    for (const gid of groupIdSet) {
      const [g] = await db.select().from(groupTrips).where(eq(groupTrips.id, gid)).limit(1);
      if (!g) continue;
      const members = await db.select().from(groupMembers).where(eq(groupMembers.groupId, gid)).orderBy(groupMembers.id);
      const votes = await db.select().from(groupVotes).where(eq(groupVotes.groupId, gid)).orderBy(desc(groupVotes.votes), groupVotes.id);
      const expenses = await db.select().from(groupExpenses).where(eq(groupExpenses.groupId, gid)).orderBy(desc(groupExpenses.createdAt));
      allGroups.push({ ...g, members, votes, expenses });
    }
    return allGroups.sort((a, b) => b.id - a.id);
  } catch (error) {
    console.error('Groups query failed:', error);
    throw new Error('Could not load group trips.', { cause: error });
  }
}

export async function verifyGroupAccess(groupId: number, userId: number, userEmail: string): Promise<boolean> {
  const [group] = await db.select().from(groupTrips).where(eq(groupTrips.id, groupId)).limit(1);
  if (!group) return false;
  if (group.ownerId === userId) return true;
  const [member] = await db
    .select({ id: groupMembers.id })
    .from(groupMembers)
    .where(
      and(
        eq(groupMembers.groupId, groupId),
        or(eq(groupMembers.userId, userId), sql`lower(${groupMembers.memberEmail}) = lower(${userEmail})`),
      ),
    )
    .limit(1);
  return Boolean(member);
}
