# TripNest AI

**Tagline:** Your Journey. Your Budget. Your Experiences.

TripNest AI is a full-stack worldwide travel planning web application built with **React 19, TypeScript, Tailwind CSS v4, Express, Drizzle ORM, Cloud SQL (PostgreSQL), Firebase Authentication, and Gemini AI (`gemini-helium` via `@google/genai` Interactions API)**.

## Included Modules

1. **Home & Worldwide Destination Discovery** — Curated demo destination catalog indexed in PostgreSQL plus live worldwide geocoding powered by **OpenStreetMap Nominatim** and **REST Countries**.
2. **Best Time to Visit Engine** — Interactive historical monthly climate visualization (temperature, rainfall, crowd patterns, and cost index) with priority switching (Best Weather / Lowest Cost / Fewer Crowds).
3. **AI Trip Planner & PDF Export** — Server-side Gemini Interactions API generating structured daily itineraries and 12-category decimal cost estimates. Supports editing/adding/removing items and exporting formatted PDFs via `jsPDF`.
4. **Hotels, Restaurants, Adventures & Events Explorer** — Filterable catalog with honest `Demo Data` labeling, unverified dietary markers, and safe search-results links to Booking.com, Ticketmaster, and OpenStreetMap (no fabricated phone numbers or booking URLs).
5. **Virtual Travel Savings Wallet** — Immutable transaction ledger with PostgreSQL transactions and unique idempotency keys preventing duplicate contributions. *(Virtual tracker only — no real-money custody, deposits, or withdrawals.)*
6. **Employee Leave Management** — Working-day calculator excluding weekends and configurable public holiday calendars (`India (Standard)`, `United States`, `United Kingdom`), overlap detection, trip linking, and role-protected Manager Review Queue (`manager` / `admin` RBAC).
7. **Group Trip Planning** — Shared groups with invite codes, member responsibilities, destination voting polls, and automatic per-person expense splitting.
8. **Workspace Dashboard & Analytics** — Recharts dashboards for Planned vs. Actual expenses, Expenses by Category, Savings Progress, and Monthly Contributions, plus Light/Dark mode and multi-currency settings.

## Environment Variables

See `.env.example`:
- `GEMINI_API_KEY` — Server-side key for `@google/genai` Interactions API
- `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, `SQL_DB_NAME` — Cloud SQL PostgreSQL connection pool
- `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` — Used by `src/db/drizzle.config.ts` during schema pushes

## Local & Production Commands

```bash
npm install
npm run dev      # Runs Express + Vite middlewares on port 3000
npm run lint     # TypeScript type-check (tsc --noEmit)
npm run build    # Production Vite frontend build
npm start        # Runs Express production server serving dist/ and /api/*
```

## Database & Backup Guidance

- Schema definition: `src/db/schema.ts` (17 relational PostgreSQL tables with foreign keys, unique constraints, and indexes).
- Push schema changes: `npx drizzle-kit push --config=src/db/drizzle.config.ts --force`
- Backups: Enable automated daily backups and Point-in-Time Recovery (PITR) in Cloud SQL, and export logical snapshots regularly using `pg_dump` before major migrations.

## Honesty & Demo Mode Notes

- Curated destinations, stays, restaurants, events, and testimonials are explicitly labeled as **Demo Data** / illustrative content.
- Live pricing, room availability, direct booking URLs, and Ticketmaster event tickets require connected commercial API credentials.
