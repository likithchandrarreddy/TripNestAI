export interface PublicHoliday {
  date: string; // YYYY-MM-DD
  name: string;
  calendar: string;
}

export const PUBLIC_HOLIDAYS: PublicHoliday[] = [
  { date: '2027-01-01', name: "New Year's Day", calendar: 'Global' },
  { date: '2027-01-26', name: 'Republic Day', calendar: 'India (Standard)' },
  { date: '2027-03-22', name: 'Holi', calendar: 'India (Standard)' },
  { date: '2027-03-26', name: 'Good Friday', calendar: 'Global' },
  { date: '2027-05-01', name: 'Labour Day', calendar: 'India (Standard)' },
  { date: '2027-05-31', name: 'Memorial Day', calendar: 'United States' },
  { date: '2027-07-04', name: 'Independence Day (US)', calendar: 'United States' },
  { date: '2027-08-15', name: 'Independence Day (IN)', calendar: 'India (Standard)' },
  { date: '2027-08-30', name: 'Summer Bank Holiday', calendar: 'United Kingdom' },
  { date: '2027-10-02', name: 'Gandhi Jayanti', calendar: 'India (Standard)' },
  { date: '2027-10-29', name: 'Diwali (Demo Calendar)', calendar: 'India (Standard)' },
  { date: '2027-11-25', name: 'Thanksgiving Day', calendar: 'United States' },
  { date: '2027-12-25', name: 'Christmas Day', calendar: 'Global' },
  { date: '2027-12-26', name: 'Boxing Day', calendar: 'United Kingdom' },
];

export function getHolidaysForCalendar(calendar: string): PublicHoliday[] {
  return PUBLIC_HOLIDAYS.filter((h) => h.calendar === 'Global' || h.calendar === calendar);
}

export function calculateWorkingDays(
  startDateStr: string,
  endDateStr: string,
  workingDaysOfWeek: number[] = [1, 2, 3, 4, 5],
  calendar = 'India (Standard)',
): { workingDays: number; holidaysHit: PublicHoliday[]; weekendDays: number; totalDays: number } {
  const start = new Date(`${startDateStr}T00:00:00Z`);
  const end = new Date(`${endDateStr}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) {
    return { workingDays: 0, holidaysHit: [], weekendDays: 0, totalDays: 0 };
  }

  const holidayMap = new Map<string, PublicHoliday>();
  for (const h of getHolidaysForCalendar(calendar)) {
    holidayMap.set(h.date, h);
  }

  let workingDays = 0;
  let weekendDays = 0;
  let totalDays = 0;
  const holidaysHit: PublicHoliday[] = [];

  const cur = new Date(start);
  while (cur <= end && totalDays < 366) {
    totalDays += 1;
    const dow = cur.getUTCDay();
    const iso = cur.toISOString().slice(0, 10);
    const holiday = holidayMap.get(iso);

    if (!workingDaysOfWeek.includes(dow)) {
      weekendDays += 1;
    } else if (holiday) {
      holidaysHit.push(holiday);
    } else {
      workingDays += 1;
    }
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  return { workingDays, holidaysHit, weekendDays, totalDays };
}
