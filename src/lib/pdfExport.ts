import { jsPDF } from 'jspdf';
import type { ItineraryItem, TripBudgetLine, TripRecord } from '../types.ts';
import { BUDGET_CATEGORIES, formatMoney } from './currency.ts';

export function exportTripToPdf(
  trip: {
    title: string;
    startingCity: string;
    destinationName: string;
    startDate: string;
    endDate: string;
    travelers: number;
    children: number;
    currency: string;
    targetBudget: string | number;
    overview: string;
    bestTimeNote?: string;
    foodPref?: string;
    transportPref?: string;
  },
  items: ItineraryItem[],
  budgetLines: TripBudgetLine[],
) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 44;
  let y = 48;

  const ensureSpace = (needed = 40) => {
    if (y + needed > doc.internal.pageSize.getHeight() - 48) {
      doc.addPage();
      y = 48;
    }
  };

  // Header
  doc.setFillColor(11, 79, 108);
  doc.rect(0, 0, pageWidth, 86, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.text(trip.title || `Trip to ${trip.destinationName}`, margin, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(
    `TripNest AI  ·  ${trip.startingCity} to ${trip.destinationName}  ·  ${trip.startDate} to ${trip.endDate}`,
    margin,
    62,
  );
  doc.text(
    `${trip.travelers} Adults${trip.children ? `, ${trip.children} Children` : ''}  ·  Budget Target: ${formatMoney(trip.targetBudget, trip.currency)}  ·  Estimates only`,
    margin,
    76,
  );

  y = 112;
  doc.setTextColor(15, 23, 42);

  if (trip.overview) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.text('Overview', margin, y);
    y += 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    const lines = doc.splitTextToSize(trip.overview, pageWidth - margin * 2);
    doc.text(lines, margin, y);
    y += lines.length * 14 + 10;
  }

  if (trip.bestTimeNote) {
    ensureSpace(50);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.text('Season & Best-Time Note', margin, y);
    y += 15;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    const lines = doc.splitTextToSize(trip.bestTimeNote, pageWidth - margin * 2);
    doc.text(lines, margin, y);
    y += lines.length * 13 + 12;
    doc.setTextColor(15, 23, 42);
  }

  // Group items by day
  const byDay = new Map<number, ItineraryItem[]>();
  for (const item of items) {
    const arr = byDay.get(item.dayNumber) ?? [];
    arr.push(item);
    byDay.set(item.dayNumber, arr);
  }
  const dayNumbers = Array.from(byDay.keys()).sort((a, b) => a - b);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Daily Itinerary', margin, y);
  y += 18;

  for (const day of dayNumbers) {
    ensureSpace(60);
    doc.setFillColor(241, 245, 249);
    doc.rect(margin, y - 12, pageWidth - margin * 2, 22, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(11, 79, 108);
    doc.text(`Day ${day}`, margin + 8, y + 3);
    doc.setTextColor(15, 23, 42);
    y += 22;

    const dayItems = byDay.get(day) ?? [];
    for (const item of dayItems) {
      ensureSpace(46);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.text(`${item.startTime}  —  ${item.title}`, margin + 8, y);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9.5);
      doc.text(
        formatMoney(item.estimatedCost, item.currency || trip.currency),
        pageWidth - margin - 8,
        y,
        { align: 'right' },
      );
      y += 13;
      const meta = [item.category, item.location, item.distanceKm && Number(item.distanceKm) > 0 ? `${item.distanceKm} km` : '']
        .filter(Boolean)
        .join(' · ');
      doc.setTextColor(100, 116, 139);
      doc.setFontSize(8.5);
      if (meta) {
        doc.text(meta, margin + 8, y);
        y += 11;
      }
      if (item.notes) {
        const noteLines = doc.splitTextToSize(item.notes, pageWidth - margin * 2 - 20);
        doc.text(noteLines, margin + 8, y);
        y += noteLines.length * 11;
      }
      doc.setTextColor(15, 23, 42);
      y += 8;
    }
    y += 6;
  }

  // Budget Summary
  if (budgetLines.length > 0) {
    ensureSpace(120);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text('Estimated Budget Breakdown', margin, y);
    y += 18;
    doc.setFontSize(9.5);
    let totalEst = 0;
    for (const line of budgetLines) {
      const val = Number(line.estimatedAmount) || 0;
      totalEst += val;
      if (val <= 0) continue;
      ensureSpace(20);
      const label = BUDGET_CATEGORIES.find((c) => c.key === line.category)?.label ?? line.category;
      doc.setFont('helvetica', 'normal');
      doc.text(label, margin + 8, y);
      doc.text(formatMoney(val, trip.currency), pageWidth - margin - 8, y, { align: 'right' });
      y += 15;
    }
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y, pageWidth - margin, y);
    y += 16;
    doc.setFont('helvetica', 'bold');
    doc.text('Total Estimated Cost', margin + 8, y);
    doc.text(formatMoney(totalEst, trip.currency), pageWidth - margin - 8, y, { align: 'right' });
    y += 18;
  }

  ensureSpace(30);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Note: Prices, opening hours, and itineraries are planning estimates generated by TripNest AI. Verify bookings directly with licensed providers.',
    margin,
    y,
  );

  const safeSlug = (trip.destinationName || 'tripnest').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`tripnest-${safeSlug}-itinerary.pdf`);
}

export function exportSavedTripPdf(trip: TripRecord) {
  exportTripToPdf(trip, trip.items ?? [], trip.budgetLines ?? []);
}
