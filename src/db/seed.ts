import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import { catalogItems, destinations, leavePolicies } from './schema.ts';
import { SEED_DESTINATIONS } from './seedData.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (seedPromise) return seedPromise;
  seedPromise = (async () => {
    try {
      const existingDests = await db.select({ id: destinations.id, slug: destinations.slug }).from(destinations);
      const existingSlugs = new Set(existingDests.map((d) => d.slug));

      for (const d of SEED_DESTINATIONS) {
        if (existingSlugs.has(d.slug)) continue;

        const [inserted] = await db
          .insert(destinations)
          .values({
            slug: d.slug,
            city: d.city,
            country: d.country,
            region: d.region,
            lat: d.lat,
            lng: d.lng,
            currency: d.currency,
            timezone: d.timezone,
            summary: d.summary,
            description: d.description,
            imageUrl: d.imageUrl,
            categories: d.categories,
            bestMonths: d.bestMonths,
            shoulderMonths: d.shoulderMonths,
            crowdLevel: d.crowdLevel,
            avgDailyBudgetUsd: d.avgDailyBudgetUsd,
            climateData: d.climateData,
            seasonNotes: d.seasonNotes,
            festivals: d.festivals,
            sourceLabel: 'Curated Demo Catalog',
            isDemo: true,
          })
          .onConflictDoNothing()
          .returning({ id: destinations.id });

        let destId = inserted?.id;
        if (!destId) {
          const [found] = await db
            .select({ id: destinations.id })
            .from(destinations)
            .where(eq(destinations.slug, d.slug));
          destId = found?.id;
        }
        if (destId && d.items.length > 0) {
          await db.insert(catalogItems).values(
            d.items.map((item) => ({
              destinationId: destId!,
              kind: item.kind,
              name: item.name,
              subtitle: item.subtitle,
              description: item.description,
              area: item.area,
              estimatedPriceUsd: item.estimatedPriceUsd,
              priceUnit: item.priceUnit,
              rating: item.rating,
              starRating: item.starRating ?? null,
              durationHours: item.durationHours ?? null,
              difficulty: item.difficulty ?? null,
              tags: item.tags,
              dietaryOptions: item.dietaryOptions ?? [],
              dietaryVerified: item.dietaryVerified ?? false,
              accessibilityFeatures: item.accessibilityFeatures ?? [],
              ageRequirement: item.ageRequirement ?? null,
              safetyNote: item.safetyNote ?? null,
              weatherSuitability: item.weatherSuitability ?? null,
              eventDate: item.eventDate ?? null,
              openingHours: item.openingHours ?? null,
              externalSearchUrl: null,
              isDemo: true,
            })),
          );
        }
      }

      await db
        .insert(leavePolicies)
        .values({
          name: 'Standard Global Policy',
          annualAllowance: '22.0',
          casualAllowance: '8.0',
          sickAllowance: '10.0',
          workingDays: [1, 2, 3, 4, 5],
          holidayCalendar: 'India (Standard)',
        })
        .onConflictDoNothing();
    } catch (error) {
      seedPromise = null;
      console.error('Database seed warning:', error);
    }
  })();
  return seedPromise;
}
