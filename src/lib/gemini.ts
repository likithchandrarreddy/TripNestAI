import { GoogleGenAI } from '@google/genai';

let _aiClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  if (!_aiClient) {
    _aiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return _aiClient;
}

export interface PlanTripInput {
  startingCity: string;
  destination: string;
  startDate: string;
  endDate: string;
  travelers: number;
  children: number;
  currency: string;
  totalBudget: number;
  transportPref: string;
  accommodationPref: string;
  foodPref: string;
  interests: string[];
  foodAllergies?: string;
}

export interface GeneratedItinerary {
  title: string;
  overview: string;
  bestTimeNote: string;
  days: Array<{
    dayNumber: number;
    theme: string;
    items: Array<{
      startTime: string;
      category: 'attraction' | 'hotel' | 'restaurant' | 'adventure' | 'event' | 'transport' | 'shopping' | 'other';
      title: string;
      location: string;
      notes: string;
      distanceKm: number;
      estimatedCost: number;
    }>;
  }>;
  budgetBreakdown: Array<{
    category: 'flights' | 'trains' | 'buses' | 'taxis' | 'hotels' | 'restaurants' | 'attractions' | 'adventures' | 'events' | 'shopping' | 'additional' | 'emergency';
    estimatedAmount: number;
    notes: string;
  }>;
}

const ITINERARY_SCHEMA = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    overview: { type: 'string' },
    bestTimeNote: { type: 'string' },
    days: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          dayNumber: { type: 'integer' },
          theme: { type: 'string' },
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                startTime: { type: 'string', description: 'HH:MM 24-hour format' },
                category: {
                  type: 'string',
                  enum: ['attraction', 'hotel', 'restaurant', 'adventure', 'event', 'transport', 'shopping', 'other'],
                },
                title: { type: 'string' },
                location: { type: 'string' },
                notes: { type: 'string' },
                distanceKm: { type: 'number' },
                estimatedCost: { type: 'number', description: 'Estimated total cost for the group in requested currency' },
              },
              required: ['startTime', 'category', 'title', 'location', 'notes', 'distanceKm', 'estimatedCost'],
            },
          },
        },
        required: ['dayNumber', 'theme', 'items'],
      },
    },
    budgetBreakdown: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          category: {
            type: 'string',
            enum: ['flights', 'trains', 'buses', 'taxis', 'hotels', 'restaurants', 'attractions', 'adventures', 'events', 'shopping', 'additional', 'emergency'],
          },
          estimatedAmount: { type: 'number' },
          notes: { type: 'string' },
        },
        required: ['category', 'estimatedAmount', 'notes'],
      },
    },
  },
  required: ['title', 'overview', 'bestTimeNote', 'days', 'budgetBreakdown'],
};

export async function generateTripItinerary(input: PlanTripInput): Promise<GeneratedItinerary> {
  const ai = getGeminiClient();

  const start = new Date(`${input.startDate}T00:00:00Z`);
  const end = new Date(`${input.endDate}T00:00:00Z`);
  const rawDays = Math.max(1, Math.round((end.getTime() - start.getTime()) / 86400000) + 1);
  const cappedDays = Math.min(rawDays, 7);

  const prompt = `Create a realistic, practical, well-paced ${cappedDays}-day travel itinerary.
Starting city: ${input.startingCity}
Destination: ${input.destination}
Dates: ${input.startDate} to ${input.endDate} (${rawDays} total days; generate detailed schedule for days 1..${cappedDays})
Group: ${input.travelers} adults, ${input.children} children
Currency: ${input.currency}
Target total budget: ${input.totalBudget} ${input.currency}
Preferred transportation: ${input.transportPref}
Accommodation style: ${input.accommodationPref}
Dietary preference: ${input.foodPref}${input.foodAllergies ? ` (Allergies: ${input.foodAllergies})` : ''}
Interests: ${input.interests.length ? input.interests.join(', ') : 'Sightseeing, local food, culture'}

Rules:
- Provide 4 to 5 well-sequenced items per day with HH:MM start times and realistic travel distances in km.
- Respect the dietary preference strictly when recommending cuisine styles or neighborhood eateries.
- Clearly keep all costs as realistic ESTIMATES in ${input.currency} matching the target budget range (include emergency reserve ~5-8%).
- Do NOT invent phone numbers, fake reservation URLs, fake live ticket URLs, or pretend hotel availability is verified. Refer to generic accommodation styles/areas or well-known public landmarks.
- Include all 12 budget categories (flights, trains, buses, taxis, hotels, restaurants, attractions, adventures, events, shopping, additional, emergency) in budgetBreakdown using 0 when not applicable.
- Keep overview concise (2-3 sentences) and explain best-time-to-visit season fit honestly.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: prompt,
    system_instruction:
      'You are a careful travel planner producing structured JSON itineraries. Never fabricate hotel phone numbers, booking URLs, live prices, or event schedules. Mark estimates clearly in notes.',
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: ITINERARY_SCHEMA,
    },
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('AI planner returned an empty response. Please try again.');
  }
  return JSON.parse(text) as GeneratedItinerary;
}

const RECOMMENDATION_SCHEMA = {
  type: 'object',
  properties: {
    recommendations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          destination: { type: 'string' },
          country: { type: 'string' },
          category: { type: 'string', enum: ['Budget Pick', 'Hidden Gem', 'Adventure', 'Family-Friendly', 'Alternative Dates'] },
          estimatedDailyBudget: { type: 'string' },
          whyItFits: { type: 'string' },
          bestSeason: { type: 'string' },
        },
        required: ['destination', 'country', 'category', 'estimatedDailyBudget', 'whyItFits', 'bestSeason'],
      },
    },
  },
  required: ['recommendations'],
};

export async function generateSmartRecommendations(params: {
  homeCity: string;
  currency: string;
  budget: number;
  durationDays: number;
  interests: string[];
  foodPref: string;
}) {
  const ai = getGeminiClient();
  const prompt = `Recommend 5 tailored travel ideas for a traveler based in ${params.homeCity} with a total budget of ${params.budget} ${params.currency} for ${params.durationDays} days.
Interests: ${params.interests.join(', ') || 'culture, nature, food'}
Food preference: ${params.foodPref}
Include a mix of Budget Pick, Hidden Gem, Adventure, Family-Friendly, and Alternative Dates advice. Give concise, honest reasoning explaining why each matches the traveler's constraints. Do not fabricate phone numbers or URLs.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: prompt,
    system_instruction: 'Return crisp, practical travel recommendations as structured JSON.',
    generation_config: { thinking_level: 'low' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: RECOMMENDATION_SCHEMA,
    },
    store: false,
  });

  const text = interaction.output_text?.trim();
  if (!text) {
    throw new Error('Recommendation engine returned an empty response.');
  }
  return JSON.parse(text) as {
    recommendations: Array<{
      destination: string;
      country: string;
      category: string;
      estimatedDailyBudget: string;
      whyItFits: string;
      bestSeason: string;
    }>;
  };
}
