/** ISO YYYY-MM-DD pattern */
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

function parseISO(iso: string): Date {
  return new Date(`${iso}T00:00:00`);
}

function parseISOParts(iso: string): { year: number; month: number; day: number } {
  const [year, month, day] = iso.split('-').map(Number) as [number, number, number];
  return { year, month, day };
}

function formatISOParts(parts: { month: number; day: number }): string {
  return `${parts.day} ${MONTHS[parts.month - 1]}`;
}

/**
 * Format a trip date range for display.
 *
 * - Same month ISO pair → "14–17 Sep" (en dash, no spaces)
 * - Cross-month ISO pair → "28 Sep – 3 Oct" (en dash with spaces)
 * - Single ISO from (to null/undefined) → "14 Sep"
 * - Non-ISO (legacy free-text) → return `from ?? to ?? ''` as-is
 */
export function formatDateRange(
  from: string | null | undefined,
  to: string | null | undefined,
): string {
  const fromISO = from && ISO_RE.test(from);
  const toISO = to && ISO_RE.test(to);

  // If from is not ISO, pass through as legacy free-text
  if (!fromISO) {
    return from ?? to ?? '';
  }

  const fromDate = parseISOParts(from!);

  if (!toISO) {
    // Only from is ISO — single date
    return formatISOParts(fromDate);
  }

  const toDate = parseISOParts(to!);

  // Both are ISO dates
  if (fromDate.month === toDate.month && fromDate.year === toDate.year) {
    // Same month: "14–17 Sep"
    return `${fromDate.day}–${formatISOParts(toDate)}`;
  } else {
    // Cross-month: "28 Sep – 3 Oct"
    return `${formatISOParts(fromDate)} – ${formatISOParts(toDate)}`;
  }
}

/**
 * Compute a countdown label relative to a trip's date range.
 *
 * @param date_from ISO YYYY-MM-DD start date
 * @param date_to   ISO YYYY-MM-DD end date (may be null/undefined)
 * @param nowMs     Current time in milliseconds (DO NOT call Date.now() here — must be pure)
 * @returns { label, imminent } or null if date_from is not parseable ISO
 */
export function tripCountdown(
  date_from: string | null | undefined,
  date_to: string | null | undefined,
  nowMs: number,
): { label: string; imminent: boolean } | null {
  // date_from must be ISO
  if (!date_from || !ISO_RE.test(date_from)) return null;

  // "Today" as YYYY-MM-DD in local time
  const nowDate = new Date(nowMs).toLocaleDateString('en-CA'); // gives YYYY-MM-DD

  const startMidnight = parseISO(date_from).getTime();
  const todayMidnight = parseISO(nowDate).getTime();

  // Check if start is today
  if (nowDate === date_from) {
    return { label: 'Starts today', imminent: true };
  }

  // Check if start is tomorrow
  const oneDayMs = 86400000;
  if (startMidnight - todayMidnight === oneDayMs) {
    return { label: 'Tomorrow', imminent: true };
  }

  // Check if start is in the future (more than 1 day away)
  if (startMidnight > todayMidnight) {
    const N = Math.round((startMidnight - todayMidnight) / oneDayMs);
    return { label: `in ${N} days`, imminent: N <= 7 };
  }

  // Start is in the past or today (nowDate > date_from already handled above)
  // Check for "ongoing" state
  const toISO = date_to && ISO_RE.test(date_to);

  if (toISO) {
    // Ongoing: nowDate >= date_from AND nowDate <= date_to
    if (nowDate >= date_from && nowDate <= date_to!) {
      const X = Math.round((todayMidnight - startMidnight) / oneDayMs) + 1;
      const endMidnight = parseISO(date_to!).getTime();
      const Y = Math.round((endMidnight - startMidnight) / oneDayMs) + 1;
      return { label: `Day ${X} of ${Y}`, imminent: true };
    }
    // Past
    if (nowDate > date_to!) {
      return { label: 'Wrapped up', imminent: false };
    }
  } else {
    // No valid date_to — treat single-day: ongoing = on date_from, past = after
    // We already handled "today === date_from" above (returns "Starts today")
    // So here nowDate > date_from means past
    return { label: 'Wrapped up', imminent: false };
  }

  return null;
}
