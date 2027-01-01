import dotenv from 'dotenv';
dotenv.config();

import crypto from 'node:crypto';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import { and, desc, eq, gte, lte, ne } from 'drizzle-orm';
import { z } from 'zod';
import { db } from './src/db/index.ts';
import {
  auditLogs,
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
} from './src/db/schema.ts';
import { ensureSeeded } from './src/db/seed.ts';
import {
  getActiveLeavePolicy,
  getDestinationBySlug,
  getOrCreateUser,
  getUserFavorites,
  getUserGroupsWithDetails,
  getUserTripsWithDetails,
  getWalletGoalsWithTransactions,
  queryCatalog,
  queryDestinations,
  recordWalletTransactionAtomic,
  syncTripBudgetFromItems,
  verifyGroupAccess,
  writeAuditLog,
} from './src/db/repository.ts';
import { optionalAuth, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { BUDGET_CATEGORIES, CURRENCY_LIST, getFxRateToUsd, toMinorUnits } from './src/lib/currency.ts';
import { calculateWorkingDays, PUBLIC_HOLIDAYS } from './src/lib/leave.ts';
import { generateSmartRecommendations, generateTripItinerary } from './src/lib/gemini.ts';

const app = express();
const PORT = Number(process.env.PORT ?? 3000);
const isProduction = process.env.NODE_ENV === 'production';

app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));

// Lightweight security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

// Simple in-memory rate limiter for AI endpoints
const aiRateMap = new Map<string, { count: number; resetAt: number }>();
function checkAiRateLimit(key: string, maxPerMin = 12): boolean {
  const now = Date.now();
  const entry = aiRateMap.get(key);
  if (!entry || now > entry.resetAt) {
    aiRateMap.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= maxPerMin) return false;
  entry.count += 1;
  return true;
}

// Health check (no eager DB startup probe)
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'TripNest AI' });
});

app.get('/api/meta', (_req, res) => {
  res.json({
    currencies: CURRENCY_LIST,
    budgetCategories: BUDGET_CATEGORIES,
    holidayCalendars: ['India (Standard)', 'United States', 'United Kingdom'],
    holidays: PUBLIC_HOLIDAYS,
    demoNotice:
      'Catalog listings marked Demo Data are synthetic illustrations. Live pricing, availability, and direct reservation links require connected commercial APIs.',
  });
});

// Destinations (PostgreSQL indexed search + lazy seed)
app.get('/api/destinations', async (req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const region = typeof req.query.region === 'string' ? req.query.region : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    const maxDailyUsd = req.query.maxDailyUsd ? Number(req.query.maxDailyUsd) : undefined;
    const month = req.query.month ? Number(req.query.month) : undefined;
    const page = req.query.page ? Number(req.query.page) : 1;
    const limit = req.query.limit ? Number(req.query.limit) : 24;

    const data = await queryDestinations({ q, region, category, maxDailyUsd, month, page, limit });
    res.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load destinations.';
    res.status(500).json({ error: message });
  }
});

// Live Worldwide Geocoding via OpenStreetMap Nominatim + REST Countries
app.get('/api/destinations/world-search', async (req: Request, res: Response) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (q.length < 2) {
    res.status(400).json({ error: 'Enter at least 2 characters to search worldwide.' });
    return;
  }

  try {
    const nomUrl = `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=6&q=${encodeURIComponent(q)}`;
    const nomResp = await fetch(nomUrl, {
      headers: { 'User-Agent': 'TripNestAI-TravelPlanner/1.0' },
      signal: AbortSignal.timeout(7000),
    });
    if (!nomResp.ok) {
      throw new Error(`Geocoding service responded with status ${nomResp.status}`);
    }
    const places = (await nomResp.json()) as Array<{
      name?: string;
      display_name: string;
      lat: string;
      lon: string;
      address?: { country?: string; country_code?: string };
    }>;

    // Fetch REST Countries metadata once for unique country codes (best-effort)
    const countryCodes = Array.from(
      new Set(places.map((p) => p.address?.country_code?.toUpperCase()).filter(Boolean) as string[]),
    ).slice(0, 4);

    const countryMap = new Map<
      string,
      {
        capital?: string;
        region?: string;
        currencyCode?: string;
        currencyName?: string;
        timezones?: string[];
        languages?: string[];
        population?: number;
      }
    >();

    await Promise.all(
      countryCodes.map(async (code) => {
        try {
          const rcResp = await fetch(`https://restcountries.com/v3.1/alpha/${code}`, {
            signal: AbortSignal.timeout(5000),
          });
          if (!rcResp.ok) return;
          const rcJson = (await rcResp.json()) as Array<{
            capital?: string[];
            region?: string;
            currencies?: Record<string, { name?: string }>;
            timezones?: string[];
            languages?: Record<string, string>;
            population?: number;
          }>;
          const c = rcJson[0];
          if (!c) return;
          const firstCur = c.currencies ? Object.entries(c.currencies)[0] : undefined;
          countryMap.set(code, {
            capital: c.capital?.[0],
            region: c.region,
            currencyCode: firstCur?.[0],
            currencyName: firstCur?.[1]?.name,
            timezones: c.timezones?.slice(0, 2),
            languages: c.languages ? Object.values(c.languages).slice(0, 3) : [],
            population: c.population,
          });
        } catch {
          // Optional enrichment
        }
      }),
    );

    const results = places.map((p) => {
      const code = p.address?.country_code?.toUpperCase();
      return {
        name: p.name || p.display_name.split(',')[0],
        displayName: p.display_name,
        country: p.address?.country || '',
        lat: p.lat,
        lng: p.lon,
        countryInfo: code ? countryMap.get(code) : undefined,
        source: 'OpenStreetMap Nominatim + REST Countries',
      };
    });

    res.json({ results });
  } catch (error) {
    console.error('World search error:', error);
    res.status(502).json({
      error: 'Live worldwide search is temporarily unavailable. Browse the curated catalog below instead.',
    });
  }
});

app.get('/api/destinations/:slug', async (req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const slug = req.params.slug;
    const data = await getDestinationBySlug(slug);
    if (!data) {
      res.status(404).json({ error: 'Destination not found.' });
      return;
    }
    res.json(data);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load destination.';
    res.status(500).json({ error: message });
  }
});

app.get('/api/catalog', async (req: Request, res: Response) => {
  try {
    await ensureSeeded();
    const items = await queryCatalog({
      kind: typeof req.query.kind === 'string' ? req.query.kind : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      destinationSlug: typeof req.query.destination === 'string' ? req.query.destination : undefined,
      dietary: typeof req.query.dietary === 'string' ? req.query.dietary : undefined,
      tag: typeof req.query.tag === 'string' ? req.query.tag : undefined,
    });
    res.json({ items });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load catalog.';
    res.status(500).json({ error: message });
  }
});

// Authenticated User Profile
app.get('/api/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureSeeded();
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    res.json({ user });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to fetch user profile.';
    res.status(500).json({ error: message });
  }
});

const prefSchema = z.object({
  displayName: z.string().min(1).max(80).optional(),
  homeCity: z.string().min(1).max(80).optional(),
  preferredCurrency: z.string().length(3).optional(),
  dietaryPreference: z.string().max(40).optional(),
  foodAllergies: z.string().max(200).optional(),
  travelInterests: z.array(z.string().max(40)).max(12).optional(),
});

app.put('/api/me/preferences', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = prefSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid preferences data.' });
    return;
  }
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [updated] = await db
      .update(users)
      .set({
        ...parsed.data,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id))
      .returning();
    res.json({ user: updated });
  } catch (error) {
    console.error('Update prefs error:', error);
    res.status(500).json({ error: 'Could not update preferences.' });
  }
});

// Favorites
app.get('/api/favorites', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const items = await getUserFavorites(user.id);
    res.json({ favorites: items });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load favorites.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/favorites/toggle', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = z.object({ destinationId: z.number().int().positive() }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid destinationId.' });
    return;
  }
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [existing] = await db
      .select()
      .from(favorites)
      .where(and(eq(favorites.userId, user.id), eq(favorites.destinationId, parsed.data.destinationId)))
      .limit(1);

    if (existing) {
      await db.delete(favorites).where(eq(favorites.id, existing.id));
      res.json({ saved: false });
    } else {
      await db.insert(favorites).values({ userId: user.id, destinationId: parsed.data.destinationId });
      res.json({ saved: true });
    }
  } catch (error) {
    console.error('Toggle favorite error:', error);
    res.status(500).json({ error: 'Could not update saved destinations.' });
  }
});

// Gemini AI Trip Planner
const planTripSchema = z.object({
  startingCity: z.string().min(2).max(100),
  destination: z.string().min(2).max(100),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  travelers: z.number().int().min(1).max(30).default(2),
  children: z.number().int().min(0).max(20).default(0),
  currency: z.string().length(3).default('INR'),
  totalBudget: z.number().positive().max(100_000_000),
  transportPref: z.string().max(60).default('Flight'),
  accommodationPref: z.string().max(60).default('Boutique Hotel'),
  foodPref: z.string().max(60).default('Vegetarian'),
  foodAllergies: z.string().max(200).optional(),
  interests: z.array(z.string().max(40)).max(12).default([]),
  saveToAccount: z.boolean().optional(),
});

app.post('/api/ai/plan-trip', optionalAuth, async (req: AuthRequest, res: Response) => {
  const parsed = planTripSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please check your trip dates, destination, and budget fields.' });
    return;
  }
  if (parsed.data.endDate < parsed.data.startDate) {
    res.status(400).json({ error: 'Return date must be on or after the departure date.' });
    return;
  }
  const rateKey = req.user?.uid ?? req.ip ?? 'guest';
  if (!checkAiRateLimit(rateKey, 10)) {
    res.status(429).json({ error: 'Too many itinerary requests. Please wait a minute and try again.' });
    return;
  }

  try {
    const plan = await generateTripItinerary(parsed.data);
    let savedTrip = null;

    if (parsed.data.saveToAccount && req.user) {
      const user = await getOrCreateUser(req.user.uid, req.user.email ?? '', req.user.name);
      const [created] = await db
        .insert(trips)
        .values({
          userId: user.id,
          title: plan.title,
          startingCity: parsed.data.startingCity,
          destinationName: parsed.data.destination,
          startDate: parsed.data.startDate,
          endDate: parsed.data.endDate,
          travelers: parsed.data.travelers,
          children: parsed.data.children,
          currency: parsed.data.currency,
          fxRateToUsd: String(getFxRateToUsd(parsed.data.currency)),
          targetBudget: parsed.data.totalBudget.toFixed(2),
          transportPref: parsed.data.transportPref,
          accommodationPref: parsed.data.accommodationPref,
          foodPref: parsed.data.foodPref,
          interests: parsed.data.interests,
          overview: plan.overview,
          bestTimeNote: plan.bestTimeNote,
          dataSourceLabel: 'AI-Generated Estimate',
        })
        .returning();

      const startMs = new Date(`${parsed.data.startDate}T00:00:00Z`).getTime();
      const itemValues = [];
      for (const d of plan.days) {
        const dayDate = new Date(startMs + (d.dayNumber - 1) * 86400000).toISOString().slice(0, 10);
        for (let i = 0; i < d.items.length; i++) {
          const it = d.items[i];
          itemValues.push({
            tripId: created.id,
            dayNumber: d.dayNumber,
            itemDate: dayDate,
            startTime: it.startTime,
            category: it.category,
            title: it.title,
            location: it.location,
            notes: it.notes,
            distanceKm: String(Math.max(0, it.distanceKm || 0).toFixed(2)),
            estimatedCost: Math.max(0, it.estimatedCost || 0).toFixed(2),
            currency: parsed.data.currency,
            isEstimate: true,
            sourceLabel: 'AI Estimate',
            sortOrder: i,
          });
        }
      }
      if (itemValues.length > 0) {
        await db.insert(itineraryItems).values(itemValues);
      }

      const budgetMap = new Map(plan.budgetBreakdown.map((b) => [b.category, b]));
      await db.insert(tripBudgetLines).values(
        BUDGET_CATEGORIES.map((c) => {
          const match = budgetMap.get(c.key);
          return {
            tripId: created.id,
            category: c.key,
            estimatedAmount: Math.max(0, match?.estimatedAmount ?? 0).toFixed(2),
            actualAmount: '0.00',
            currency: parsed.data.currency,
            notes: match?.notes ?? '',
          };
        }),
      );

      await writeAuditLog(user.id, 'CREATE_AI_TRIP', 'trip', created.id, {
        destination: parsed.data.destination,
      });

      const items = await db
        .select()
        .from(itineraryItems)
        .where(eq(itineraryItems.tripId, created.id))
        .orderBy(itineraryItems.dayNumber, itineraryItems.startTime);
      const budgetLines = await db
        .select()
        .from(tripBudgetLines)
        .where(eq(tripBudgetLines.tripId, created.id))
        .orderBy(tripBudgetLines.id);
      savedTrip = { ...created, items, budgetLines };
    }

    res.json({ plan, savedTrip });
  } catch (error) {
    console.error('AI trip planning error:', error);
    const message = error instanceof Error ? error.message : 'Unable to generate itinerary right now.';
    res.status(502).json({ error: message });
  }
});

// Gemini Smart Recommendations
app.post('/api/ai/recommendations', optionalAuth, async (req: AuthRequest, res: Response) => {
  const parsed = z
    .object({
      homeCity: z.string().min(2).max(80).default('Bengaluru'),
      currency: z.string().length(3).default('INR'),
      budget: z.number().positive().max(50_000_000).default(75000),
      durationDays: z.number().int().min(1).max(30).default(5),
      interests: z.array(z.string().max(40)).max(10).default(['Nature', 'Food']),
      foodPref: z.string().max(40).default('Vegetarian'),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid recommendation preferences.' });
    return;
  }
  const rateKey = req.user?.uid ?? req.ip ?? 'guest';
  if (!checkAiRateLimit(rateKey, 10)) {
    res.status(429).json({ error: 'Rate limit reached. Please try again in a minute.' });
    return;
  }

  try {
    const data = await generateSmartRecommendations(parsed.data);
    res.json(data);
  } catch (error) {
    console.error('AI recommendations error:', error);
    const message = error instanceof Error ? error.message : 'Unable to generate recommendations right now.';
    res.status(502).json({ error: message });
  }
});

// Trips CRUD
app.get('/api/trips', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const data = await getUserTripsWithDetails(user.id);
    res.json({ trips: data });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load trips.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/trips', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = z
    .object({
      title: z.string().min(2).max(120),
      startingCity: z.string().min(2).max(100),
      destinationName: z.string().min(2).max(100),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      travelers: z.number().int().min(1).max(30).default(2),
      children: z.number().int().min(0).max(20).default(0),
      currency: z.string().length(3).default('INR'),
      targetBudget: z.number().nonnegative().max(100_000_000),
      transportPref: z.string().max(60).default('Flight'),
      accommodationPref: z.string().max(60).default('Boutique Hotel'),
      foodPref: z.string().max(60).default('Vegetarian'),
      overview: z.string().max(1500).default(''),
      bestTimeNote: z.string().max(800).default(''),
      items: z
        .array(
          z.object({
            dayNumber: z.number().int().min(1).max(30),
            startTime: z.string().max(10),
            category: z.string().max(30),
            title: z.string().min(1).max(140),
            location: z.string().max(140).default(''),
            notes: z.string().max(600).default(''),
            distanceKm: z.number().nonnegative().default(0),
            estimatedCost: z.number().nonnegative().default(0),
          }),
        )
        .optional(),
      budgetBreakdown: z
        .array(
          z.object({
            category: z.string().max(30),
            estimatedAmount: z.number().nonnegative(),
            notes: z.string().max(300).default(''),
          }),
        )
        .optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid trip payload.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [created] = await db
      .insert(trips)
      .values({
        userId: user.id,
        title: parsed.data.title,
        startingCity: parsed.data.startingCity,
        destinationName: parsed.data.destinationName,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        travelers: parsed.data.travelers,
        children: parsed.data.children,
        currency: parsed.data.currency,
        fxRateToUsd: String(getFxRateToUsd(parsed.data.currency)),
        targetBudget: parsed.data.targetBudget.toFixed(2),
        transportPref: parsed.data.transportPref,
        accommodationPref: parsed.data.accommodationPref,
        foodPref: parsed.data.foodPref,
        overview: parsed.data.overview,
        bestTimeNote: parsed.data.bestTimeNote,
      })
      .returning();

    const startMs = new Date(`${parsed.data.startDate}T00:00:00Z`).getTime();
    if (parsed.data.items?.length) {
      await db.insert(itineraryItems).values(
        parsed.data.items.map((it, idx) => ({
          tripId: created.id,
          dayNumber: it.dayNumber,
          itemDate: new Date(startMs + (it.dayNumber - 1) * 86400000).toISOString().slice(0, 10),
          startTime: it.startTime,
          category: it.category,
          title: it.title,
          location: it.location,
          notes: it.notes,
          distanceKm: it.distanceKm.toFixed(2),
          estimatedCost: it.estimatedCost.toFixed(2),
          currency: parsed.data.currency,
          isEstimate: true,
          sourceLabel: 'AI Estimate',
          sortOrder: idx,
        })),
      );
    }

    const budgetMap = new Map((parsed.data.budgetBreakdown ?? []).map((b) => [b.category, b]));
    await db.insert(tripBudgetLines).values(
      BUDGET_CATEGORIES.map((c) => {
        const match = budgetMap.get(c.key);
        return {
          tripId: created.id,
          category: c.key,
          estimatedAmount: Math.max(0, match?.estimatedAmount ?? 0).toFixed(2),
          actualAmount: '0.00',
          currency: parsed.data.currency,
          notes: match?.notes ?? '',
        };
      }),
    );

    const items = await db.select().from(itineraryItems).where(eq(itineraryItems.tripId, created.id));
    const budgetLines = await db.select().from(tripBudgetLines).where(eq(tripBudgetLines.tripId, created.id));
    res.status(201).json({ trip: { ...created, items, budgetLines } });
  } catch (error) {
    console.error('Create trip error:', error);
    res.status(500).json({ error: 'Could not save trip.' });
  }
});

app.put('/api/trips/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const tripId = Number(req.params.id);
  const parsed = z
    .object({
      title: z.string().min(2).max(120).optional(),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      targetBudget: z.number().nonnegative().optional(),
      status: z.enum(['planned', 'active', 'completed']).optional(),
    })
    .safeParse(req.body);

  if (!Number.isInteger(tripId) || !parsed.success) {
    res.status(400).json({ error: 'Invalid trip update.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const updatePayload: Record<string, unknown> = { updatedAt: new Date() };
    if (parsed.data.title !== undefined) updatePayload.title = parsed.data.title;
    if (parsed.data.startDate !== undefined) updatePayload.startDate = parsed.data.startDate;
    if (parsed.data.endDate !== undefined) updatePayload.endDate = parsed.data.endDate;
    if (parsed.data.targetBudget !== undefined) updatePayload.targetBudget = parsed.data.targetBudget.toFixed(2);
    if (parsed.data.status !== undefined) updatePayload.status = parsed.data.status;

    const [updated] = await db
      .update(trips)
      .set(updatePayload)
      .where(and(eq(trips.id, tripId), eq(trips.userId, user.id)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Trip not found.' });
      return;
    }
    res.json({ trip: updated });
  } catch (error) {
    console.error('Update trip error:', error);
    res.status(500).json({ error: 'Could not update trip.' });
  }
});

app.delete('/api/trips/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const tripId = Number(req.params.id);
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const deleted = await db
      .delete(trips)
      .where(and(eq(trips.id, tripId), eq(trips.userId, user.id)))
      .returning({ id: trips.id });
    if (!deleted.length) {
      res.status(404).json({ error: 'Trip not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete trip error:', error);
    res.status(500).json({ error: 'Could not delete trip.' });
  }
});

// Itinerary Items CRUD
app.post('/api/trips/:id/items', requireAuth, async (req: AuthRequest, res: Response) => {
  const tripId = Number(req.params.id);
  const parsed = z
    .object({
      dayNumber: z.number().int().min(1).max(30).default(1),
      startTime: z.string().max(10).default('10:00'),
      category: z.string().max(30).default('attraction'),
      title: z.string().min(1).max(140),
      location: z.string().max(140).default(''),
      notes: z.string().max(600).default(''),
      distanceKm: z.number().nonnegative().default(0),
      estimatedCost: z.number().nonnegative().default(0),
      sourceLabel: z.string().max(60).default('User Added'),
    })
    .safeParse(req.body);

  if (!Number.isInteger(tripId) || !parsed.success) {
    res.status(400).json({ error: 'Invalid itinerary item.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [trip] = await db
      .select()
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.userId, user.id)))
      .limit(1);
    if (!trip) {
      res.status(404).json({ error: 'Trip not found.' });
      return;
    }
    const startMs = new Date(`${trip.startDate}T00:00:00Z`).getTime();
    const itemDate = new Date(startMs + (parsed.data.dayNumber - 1) * 86400000).toISOString().slice(0, 10);

    const [created] = await db
      .insert(itineraryItems)
      .values({
        tripId,
        dayNumber: parsed.data.dayNumber,
        itemDate,
        startTime: parsed.data.startTime,
        category: parsed.data.category,
        title: parsed.data.title,
        location: parsed.data.location,
        notes: parsed.data.notes,
        distanceKm: parsed.data.distanceKm.toFixed(2),
        estimatedCost: parsed.data.estimatedCost.toFixed(2),
        currency: trip.currency,
        isEstimate: true,
        sourceLabel: parsed.data.sourceLabel,
      })
      .returning();

    await syncTripBudgetFromItems(tripId, trip.currency);
    const budgetLines = await db.select().from(tripBudgetLines).where(eq(tripBudgetLines.tripId, tripId));
    res.status(201).json({ item: created, budgetLines });
  } catch (error) {
    console.error('Add itinerary item error:', error);
    res.status(500).json({ error: 'Could not add activity.' });
  }
});

app.put('/api/trips/:id/items/:itemId', requireAuth, async (req: AuthRequest, res: Response) => {
  const tripId = Number(req.params.id);
  const itemId = Number(req.params.itemId);
  const parsed = z
    .object({
      title: z.string().min(1).max(140).optional(),
      startTime: z.string().max(10).optional(),
      dayNumber: z.number().int().min(1).max(30).optional(),
      location: z.string().max(140).optional(),
      notes: z.string().max(600).optional(),
      estimatedCost: z.number().nonnegative().optional(),
      actualCost: z.number().nonnegative().nullable().optional(),
    })
    .safeParse(req.body);

  if (!Number.isInteger(tripId) || !Number.isInteger(itemId) || !parsed.success) {
    res.status(400).json({ error: 'Invalid activity update.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [trip] = await db
      .select()
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.userId, user.id)))
      .limit(1);
    if (!trip) {
      res.status(404).json({ error: 'Trip not found.' });
      return;
    }
    const payload: Record<string, unknown> = {};
    if (parsed.data.title !== undefined) payload.title = parsed.data.title;
    if (parsed.data.startTime !== undefined) payload.startTime = parsed.data.startTime;
    if (parsed.data.dayNumber !== undefined) payload.dayNumber = parsed.data.dayNumber;
    if (parsed.data.location !== undefined) payload.location = parsed.data.location;
    if (parsed.data.notes !== undefined) payload.notes = parsed.data.notes;
    if (parsed.data.estimatedCost !== undefined) payload.estimatedCost = parsed.data.estimatedCost.toFixed(2);
    if (parsed.data.actualCost !== undefined) {
      payload.actualCost = parsed.data.actualCost === null ? null : parsed.data.actualCost.toFixed(2);
    }

    const [updated] = await db
      .update(itineraryItems)
      .set(payload)
      .where(and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)))
      .returning();
    if (!updated) {
      res.status(404).json({ error: 'Activity not found.' });
      return;
    }
    await syncTripBudgetFromItems(tripId, trip.currency);
    const budgetLines = await db.select().from(tripBudgetLines).where(eq(tripBudgetLines.tripId, tripId));
    res.json({ item: updated, budgetLines });
  } catch (error) {
    console.error('Update item error:', error);
    res.status(500).json({ error: 'Could not update activity.' });
  }
});

app.delete('/api/trips/:id/items/:itemId', requireAuth, async (req: AuthRequest, res: Response) => {
  const tripId = Number(req.params.id);
  const itemId = Number(req.params.itemId);
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [trip] = await db
      .select()
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.userId, user.id)))
      .limit(1);
    if (!trip) {
      res.status(404).json({ error: 'Trip not found.' });
      return;
    }
    await db
      .delete(itineraryItems)
      .where(and(eq(itineraryItems.id, itemId), eq(itineraryItems.tripId, tripId)));
    await syncTripBudgetFromItems(tripId, trip.currency);
    const budgetLines = await db.select().from(tripBudgetLines).where(eq(tripBudgetLines.tripId, tripId));
    res.json({ deleted: true, budgetLines });
  } catch (error) {
    console.error('Delete item error:', error);
    res.status(500).json({ error: 'Could not remove activity.' });
  }
});

app.put('/api/trips/:id/budget', requireAuth, async (req: AuthRequest, res: Response) => {
  const tripId = Number(req.params.id);
  const parsed = z
    .object({
      lines: z.array(
        z.object({
          category: z.string().max(30),
          estimatedAmount: z.number().nonnegative(),
          actualAmount: z.number().nonnegative(),
          notes: z.string().max(300).optional(),
        }),
      ),
    })
    .safeParse(req.body);

  if (!Number.isInteger(tripId) || !parsed.success) {
    res.status(400).json({ error: 'Invalid budget lines.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [trip] = await db
      .select()
      .from(trips)
      .where(and(eq(trips.id, tripId), eq(trips.userId, user.id)))
      .limit(1);
    if (!trip) {
      res.status(404).json({ error: 'Trip not found.' });
      return;
    }

    for (const line of parsed.data.lines) {
      await db
        .insert(tripBudgetLines)
        .values({
          tripId,
          category: line.category,
          estimatedAmount: line.estimatedAmount.toFixed(2),
          actualAmount: line.actualAmount.toFixed(2),
          currency: trip.currency,
          notes: line.notes ?? '',
        })
        .onConflictDoUpdate({
          target: [tripBudgetLines.tripId, tripBudgetLines.category],
          set: {
            estimatedAmount: line.estimatedAmount.toFixed(2),
            actualAmount: line.actualAmount.toFixed(2),
            notes: line.notes ?? '',
          },
        });
    }

    const updated = await db
      .select()
      .from(tripBudgetLines)
      .where(eq(tripBudgetLines.tripId, tripId))
      .orderBy(tripBudgetLines.id);
    res.json({ budgetLines: updated });
  } catch (error) {
    console.error('Update budget error:', error);
    res.status(500).json({ error: 'Could not update budget.' });
  }
});

// Virtual Travel Savings Wallet (Immutable Ledger + Idempotency + DB Transaction)
app.get('/api/wallet/goals', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const goals = await getWalletGoalsWithTransactions(user.id);
    res.json({ goals });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load savings wallet.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/wallet/goals', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = z
    .object({
      name: z.string().min(2).max(120),
      destinationName: z.string().min(2).max(100),
      currency: z.string().length(3).default('INR'),
      targetAmount: z.number().positive().max(100_000_000),
      targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      tripId: z.number().int().positive().nullable().optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid goal name and positive target amount.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const [goal] = await db
      .insert(savingsGoals)
      .values({
        userId: user.id,
        name: parsed.data.name,
        destinationName: parsed.data.destinationName,
        currency: parsed.data.currency,
        targetAmount: parsed.data.targetAmount.toFixed(2),
        savedAmount: '0.00',
        targetDate: parsed.data.targetDate ?? null,
        tripId: parsed.data.tripId ?? null,
      })
      .returning();
    await writeAuditLog(user.id, 'CREATE_SAVINGS_GOAL', 'savings_goal', goal.id, {
      targetAmount: goal.targetAmount,
      currency: goal.currency,
    });
    res.status(201).json({ goal: { ...goal, transactions: [] } });
  } catch (error) {
    console.error('Create savings goal error:', error);
    res.status(500).json({ error: 'Could not create savings goal.' });
  }
});

app.delete('/api/wallet/goals/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const goalId = Number(req.params.id);
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const deleted = await db
      .delete(savingsGoals)
      .where(and(eq(savingsGoals.id, goalId), eq(savingsGoals.userId, user.id)))
      .returning({ id: savingsGoals.id });
    if (!deleted.length) {
      res.status(404).json({ error: 'Savings goal not found.' });
      return;
    }
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete goal error:', error);
    res.status(500).json({ error: 'Could not delete savings goal.' });
  }
});

app.post('/api/wallet/goals/:id/transactions', requireAuth, async (req: AuthRequest, res: Response) => {
  const goalId = Number(req.params.id);
  const parsed = z
    .object({
      entryType: z.enum(['contribution', 'correction_add', 'correction_subtract']),
      amount: z.number().positive().max(100_000_000),
      note: z.string().max(240).default(''),
      idempotencyKey: z.string().min(6).max(120),
    })
    .safeParse(req.body);

  if (!Number.isInteger(goalId) || !parsed.success) {
    res.status(400).json({ error: 'Invalid savings transaction. Enter a positive amount.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const result = await recordWalletTransactionAtomic({
      userId: user.id,
      goalId,
      entryType: parsed.data.entryType,
      amount: parsed.data.amount.toFixed(2),
      note: parsed.data.note,
      idempotencyKey: parsed.data.idempotencyKey,
    });
    if (!result.duplicate) {
      await writeAuditLog(user.id, 'WALLET_TRANSACTION', 'savings_goal', goalId, {
        entryType: parsed.data.entryType,
        amount: parsed.data.amount.toFixed(2),
      });
    }
    res.status(result.duplicate ? 200 : 201).json(result);
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === 'NOT_FOUND') {
        res.status(404).json({ error: 'Savings goal not found.' });
        return;
      }
      if (error.message === 'NEGATIVE_BALANCE') {
        res.status(400).json({ error: 'Correction exceeds the currently recorded savings balance.' });
        return;
      }
      if (error.message === 'INVALID_AMOUNT') {
        res.status(400).json({ error: 'Amount must be greater than zero.' });
        return;
      }
    }
    res.status(500).json({ error: 'Could not record transaction.' });
  }
});

// Employee Leave Management (with RBAC)
app.get('/api/leave', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const policy = await getActiveLeavePolicy();
    const year = new Date().getFullYear();

    const balances = await db
      .select()
      .from(leaveBalances)
      .where(and(eq(leaveBalances.userId, user.id), eq(leaveBalances.year, year)));

    const myRequests = await db
      .select()
      .from(leaveRequests)
      .where(eq(leaveRequests.userId, user.id))
      .orderBy(desc(leaveRequests.createdAt));

    let teamRequests: unknown[] = [];
    if (user.role === 'manager' || user.role === 'admin') {
      teamRequests = await db
        .select({
          id: leaveRequests.id,
          userId: leaveRequests.userId,
          tripId: leaveRequests.tripId,
          leaveType: leaveRequests.leaveType,
          startDate: leaveRequests.startDate,
          endDate: leaveRequests.endDate,
          workingDays: leaveRequests.workingDays,
          reason: leaveRequests.reason,
          status: leaveRequests.status,
          reviewerNote: leaveRequests.reviewerNote,
          reviewedAt: leaveRequests.reviewedAt,
          createdAt: leaveRequests.createdAt,
          employeeName: users.displayName,
          employeeEmail: users.email,
        })
        .from(leaveRequests)
        .innerJoin(users, eq(leaveRequests.userId, users.id))
        .orderBy(desc(leaveRequests.createdAt));
    }

    res.json({
      role: user.role,
      policy,
      balances,
      requests: myRequests,
      teamRequests,
    });
  } catch (error) {
    console.error('Load leave error:', error);
    res.status(500).json({ error: 'Could not load leave planner.' });
  }
});

app.post('/api/leave/requests', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = z
    .object({
      leaveType: z.enum(['Annual', 'Casual', 'Sick']),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reason: z.string().max(400).default(''),
      tripId: z.number().int().positive().nullable().optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Please select valid leave dates and leave type.' });
    return;
  }
  if (parsed.data.endDate < parsed.data.startDate) {
    res.status(400).json({ error: 'End date must be on or after start date.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const policy = await getActiveLeavePolicy();
    const calc = calculateWorkingDays(
      parsed.data.startDate,
      parsed.data.endDate,
      policy.workingDays,
      policy.holidayCalendar,
    );
    if (calc.workingDays <= 0) {
      res.status(400).json({ error: 'Selected date range contains 0 working days (weekends/holidays only).' });
      return;
    }

    // Check overlapping non-rejected requests
    const overlaps = await db
      .select({ id: leaveRequests.id })
      .from(leaveRequests)
      .where(
        and(
          eq(leaveRequests.userId, user.id),
          ne(leaveRequests.status, 'rejected'),
          lte(leaveRequests.startDate, parsed.data.endDate),
          gte(leaveRequests.endDate, parsed.data.startDate),
        ),
      );
    if (overlaps.length > 0) {
      res.status(409).json({ error: 'These dates overlap an existing pending or approved leave request.' });
      return;
    }

    const [created] = await db
      .insert(leaveRequests)
      .values({
        userId: user.id,
        tripId: parsed.data.tripId ?? null,
        leaveType: parsed.data.leaveType,
        startDate: parsed.data.startDate,
        endDate: parsed.data.endDate,
        workingDays: calc.workingDays.toFixed(1),
        reason: parsed.data.reason,
        status: 'pending',
      })
      .returning();

    await writeAuditLog(user.id, 'SUBMIT_LEAVE', 'leave_request', created.id, {
      startDate: created.startDate,
      endDate: created.endDate,
      workingDays: created.workingDays,
    });

    res.status(201).json({ request: created, calculation: calc });
  } catch (error) {
    console.error('Submit leave error:', error);
    res.status(500).json({ error: 'Could not submit leave request.' });
  }
});

app.post('/api/leave/requests/:id/review', requireAuth, async (req: AuthRequest, res: Response) => {
  const requestId = Number(req.params.id);
  const parsed = z
    .object({
      decision: z.enum(['approved', 'rejected']),
      reviewerNote: z.string().max(300).default(''),
    })
    .safeParse(req.body);

  if (!Number.isInteger(requestId) || !parsed.success) {
    res.status(400).json({ error: 'Invalid review decision.' });
    return;
  }

  try {
    const reviewer = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    if (reviewer.role !== 'manager' && reviewer.role !== 'admin') {
      res.status(403).json({
        error: 'Only authorized managers or administrators can approve or reject leave requests.',
      });
      return;
    }

    const updated = await db.transaction(async (tx) => {
      const [lr] = await tx
        .select()
        .from(leaveRequests)
        .where(eq(leaveRequests.id, requestId))
        .limit(1);
      if (!lr) throw new Error('NOT_FOUND');
      if (lr.status !== 'pending') throw new Error('ALREADY_REVIEWED');

      const [resRow] = await tx
        .update(leaveRequests)
        .set({
          status: parsed.data.decision,
          reviewerId: reviewer.id,
          reviewerNote: parsed.data.reviewerNote,
          reviewedAt: new Date(),
        })
        .where(eq(leaveRequests.id, requestId))
        .returning();

      if (parsed.data.decision === 'approved') {
        const year = Number(lr.startDate.slice(0, 4));
        const [bal] = await tx
          .select()
          .from(leaveBalances)
          .where(
            and(
              eq(leaveBalances.userId, lr.userId),
              eq(leaveBalances.leaveType, lr.leaveType),
              eq(leaveBalances.year, year),
            ),
          )
          .limit(1);
        if (bal) {
          const nextUsed = ((toMinorUnits(bal.used) + toMinorUnits(lr.workingDays)) / 100).toFixed(1);
          await tx
            .update(leaveBalances)
            .set({ used: nextUsed })
            .where(eq(leaveBalances.id, bal.id));
        }
      }
      return resRow;
    });

    await writeAuditLog(reviewer.id, 'REVIEW_LEAVE', 'leave_request', requestId, {
      decision: parsed.data.decision,
    });
    res.json({ request: updated });
  } catch (error) {
    if (error instanceof Error && error.message === 'NOT_FOUND') {
      res.status(404).json({ error: 'Leave request not found.' });
      return;
    }
    if (error instanceof Error && error.message === 'ALREADY_REVIEWED') {
      res.status(409).json({ error: 'This request has already been reviewed.' });
      return;
    }
    console.error('Review leave error:', error);
    res.status(500).json({ error: 'Could not review leave request.' });
  }
});

app.put('/api/leave/policy', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = z
    .object({
      annualAllowance: z.number().min(0).max(60),
      casualAllowance: z.number().min(0).max(30),
      sickAllowance: z.number().min(0).max(30),
      workingDays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
      holidayCalendar: z.enum(['India (Standard)', 'United States', 'United Kingdom']),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid policy settings.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    if (user.role !== 'manager' && user.role !== 'admin') {
      res.status(403).json({ error: 'Only managers or administrators can modify leave policies.' });
      return;
    }
    const existing = await getActiveLeavePolicy();
    const [updated] = await db
      .update(leavePolicies)
      .set({
        annualAllowance: parsed.data.annualAllowance.toFixed(1),
        casualAllowance: parsed.data.casualAllowance.toFixed(1),
        sickAllowance: parsed.data.sickAllowance.toFixed(1),
        workingDays: parsed.data.workingDays,
        holidayCalendar: parsed.data.holidayCalendar,
        updatedAt: new Date(),
      })
      .where(eq(leavePolicies.id, existing.id))
      .returning();
    res.json({ policy: updated });
  } catch (error) {
    console.error('Update policy error:', error);
    res.status(500).json({ error: 'Could not update leave policy.' });
  }
});

// Group Trip Planning
app.get('/api/groups', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const groups = await getUserGroupsWithDetails(user.id, user.email);
    res.json({ groups });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Failed to load group trips.';
    res.status(500).json({ error: message });
  }
});

app.post('/api/groups', requireAuth, async (req: AuthRequest, res: Response) => {
  const parsed = z
    .object({
      name: z.string().min(2).max(120),
      description: z.string().max(400).default(''),
      currency: z.string().length(3).default('INR'),
      targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      tripId: z.number().int().positive().nullable().optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ error: 'Please provide a group trip name.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const inviteCode = crypto.randomBytes(4).toString('hex').toUpperCase();
    const [group] = await db
      .insert(groupTrips)
      .values({
        ownerId: user.id,
        name: parsed.data.name,
        description: parsed.data.description,
        currency: parsed.data.currency,
        targetDate: parsed.data.targetDate ?? null,
        tripId: parsed.data.tripId ?? null,
        inviteCode,
      })
      .returning();

    const [ownerMember] = await db
      .insert(groupMembers)
      .values({
        groupId: group.id,
        userId: user.id,
        memberName: user.displayName,
        memberEmail: user.email,
        role: 'owner',
        responsibility: 'Trip Coordinator',
        contributionAmount: '0.00',
      })
      .returning();

    res.status(201).json({ group: { ...group, members: [ownerMember], votes: [], expenses: [] } });
  } catch (error) {
    console.error('Create group error:', error);
    res.status(500).json({ error: 'Could not create group trip.' });
  }
});

app.post('/api/groups/:id/members', requireAuth, async (req: AuthRequest, res: Response) => {
  const groupId = Number(req.params.id);
  const parsed = z
    .object({
      memberName: z.string().min(2).max(80),
      memberEmail: z.string().email().max(120),
      responsibility: z.string().max(100).default('General Planning'),
      contributionAmount: z.number().nonnegative().default(0),
    })
    .safeParse(req.body);

  if (!Number.isInteger(groupId) || !parsed.success) {
    res.status(400).json({ error: 'Please provide valid member name and email.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const allowed = await verifyGroupAccess(groupId, user.id, user.email);
    if (!allowed) {
      res.status(403).json({ error: 'You do not have access to this group trip.' });
      return;
    }

    const [member] = await db
      .insert(groupMembers)
      .values({
        groupId,
        memberName: parsed.data.memberName,
        memberEmail: parsed.data.memberEmail,
        role: 'member',
        responsibility: parsed.data.responsibility,
        contributionAmount: parsed.data.contributionAmount.toFixed(2),
      })
      .returning();
    res.status(201).json({ member });
  } catch (error) {
    console.error('Add member error:', error);
    res.status(500).json({ error: 'Could not add member.' });
  }
});

app.post('/api/groups/:id/votes', requireAuth, async (req: AuthRequest, res: Response) => {
  const groupId = Number(req.params.id);
  const parsed = z
    .object({
      destinationName: z.string().min(2).max(100),
      estimatedPerPerson: z.number().nonnegative().default(0),
    })
    .safeParse(req.body);

  if (!Number.isInteger(groupId) || !parsed.success) {
    res.status(400).json({ error: 'Please enter a destination to propose.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    if (!(await verifyGroupAccess(groupId, user.id, user.email))) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const [vote] = await db
      .insert(groupVotes)
      .values({
        groupId,
        destinationName: parsed.data.destinationName,
        proposedBy: user.displayName,
        votes: 1,
        estimatedPerPerson: parsed.data.estimatedPerPerson.toFixed(2),
        voterEmails: [user.email],
      })
      .returning();
    res.status(201).json({ vote });
  } catch (error) {
    console.error('Propose vote error:', error);
    res.status(500).json({ error: 'Could not add destination poll option.' });
  }
});

app.post('/api/groups/:id/votes/:voteId/cast', requireAuth, async (req: AuthRequest, res: Response) => {
  const groupId = Number(req.params.id);
  const voteId = Number(req.params.voteId);
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    if (!(await verifyGroupAccess(groupId, user.id, user.email))) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const [existing] = await db
      .select()
      .from(groupVotes)
      .where(and(eq(groupVotes.id, voteId), eq(groupVotes.groupId, groupId)))
      .limit(1);
    if (!existing) {
      res.status(404).json({ error: 'Poll option not found.' });
      return;
    }
    const hasVoted = existing.voterEmails.includes(user.email);
    const nextEmails = hasVoted
      ? existing.voterEmails.filter((e) => e !== user.email)
      : [...existing.voterEmails, user.email];
    const [updated] = await db
      .update(groupVotes)
      .set({ voterEmails: nextEmails, votes: nextEmails.length })
      .where(eq(groupVotes.id, voteId))
      .returning();
    res.json({ vote: updated });
  } catch (error) {
    console.error('Cast vote error:', error);
    res.status(500).json({ error: 'Could not update vote.' });
  }
});

app.post('/api/groups/:id/expenses', requireAuth, async (req: AuthRequest, res: Response) => {
  const groupId = Number(req.params.id);
  const parsed = z
    .object({
      description: z.string().min(2).max(120),
      category: z.string().max(40).default('Shared'),
      amount: z.number().positive(),
      paidBy: z.string().min(1).max(80),
      splitCount: z.number().int().min(1).max(50).default(2),
    })
    .safeParse(req.body);

  if (!Number.isInteger(groupId) || !parsed.success) {
    res.status(400).json({ error: 'Invalid shared expense.' });
    return;
  }

  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    if (!(await verifyGroupAccess(groupId, user.id, user.email))) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const [group] = await db.select().from(groupTrips).where(eq(groupTrips.id, groupId)).limit(1);
    const [expense] = await db
      .insert(groupExpenses)
      .values({
        groupId,
        description: parsed.data.description,
        category: parsed.data.category,
        amount: parsed.data.amount.toFixed(2),
        currency: group?.currency ?? 'INR',
        paidBy: parsed.data.paidBy,
        splitCount: parsed.data.splitCount,
      })
      .returning();
    res.status(201).json({ expense });
  } catch (error) {
    console.error('Add group expense error:', error);
    res.status(500).json({ error: 'Could not add expense.' });
  }
});

app.delete('/api/groups/:id/expenses/:expId', requireAuth, async (req: AuthRequest, res: Response) => {
  const groupId = Number(req.params.id);
  const expId = Number(req.params.expId);
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    if (!(await verifyGroupAccess(groupId, user.id, user.email))) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    await db.delete(groupExpenses).where(and(eq(groupExpenses.id, expId), eq(groupExpenses.groupId, groupId)));
    res.json({ deleted: true });
  } catch (error) {
    console.error('Delete group expense error:', error);
    res.status(500).json({ error: 'Could not remove expense.' });
  }
});

app.get('/api/audit-logs', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name);
    const logs = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.userId, user.id))
      .orderBy(desc(auditLogs.createdAt))
      .limit(20);
    res.json({ logs });
  } catch {
    res.status(500).json({ error: 'Could not load activity logs.' });
  }
});

// Mount Vite in dev or serve static dist in production
async function startServer() {
  if (!isProduction) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`TripNest AI server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
