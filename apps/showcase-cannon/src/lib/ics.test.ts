import { afterEach, describe, expect, it, vi } from 'vitest';
import { addToCalendar, fixtureToICS, googleCalendarUrl } from './ics';
import type { Fixture } from './types';

const fixture: Fixture = {
  id: 'pl-che-2026-09-05',
  kickoffUtc: '2026-09-05T15:00:00Z',
  comp: 'Premier League',
  opponent: 'Chelsea',
  opponentShort: 'CHE',
  venue: 'H',
  ground: 'Emirates Stadium',
  status: 'scheduled',
};

describe('fixtureToICS', () => {
  it('emits a valid VEVENT with UTC stamps, location, and a 1h alarm', () => {
    const ics = fixtureToICS(fixture, '2026-06-11T10:00:00.000Z');
    expect(ics).toContain('BEGIN:VCALENDAR');
    expect(ics).toContain('UID:cannon-pl-che-2026-09-05@shippie.app');
    expect(ics).toContain('DTSTART:20260905T150000Z');
    expect(ics).toContain('DTEND:20260905T170000Z');
    expect(ics).toContain('SUMMARY:Arsenal vs Chelsea (Premier League)');
    expect(ics).toContain('LOCATION:Emirates Stadium');
    expect(ics).toContain('TRIGGER:-PT1H');
    expect(ics).toContain('https://shippie.app/cannon?m=pl-che-2026-09-05');
    // RFC 5545 line endings
    expect(ics.includes('\r\n')).toBe(true);
  });

  it('says "away at" for away fixtures and escapes commas', () => {
    const away = fixtureToICS({ ...fixture, venue: 'A', ground: 'Stamford Bridge, London' });
    expect(away).toContain('SUMMARY:Arsenal away at Chelsea');
    expect(away).toContain('LOCATION:Stamford Bridge\\, London');
  });
});

describe('googleCalendarUrl', () => {
  it('builds a prefilled TEMPLATE event URL with title, UTC dates, location, and a deep link', () => {
    const url = googleCalendarUrl(fixture);
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(parsed.searchParams.get('action')).toBe('TEMPLATE');
    expect(parsed.searchParams.get('text')).toBe('Arsenal vs Chelsea (Premier League)');
    // Kickoff → +2h, compact UTC stamps, slash-joined.
    expect(parsed.searchParams.get('dates')).toBe('20260905T150000Z/20260905T170000Z');
    expect(parsed.searchParams.get('location')).toBe('Emirates Stadium');
    expect(parsed.searchParams.get('details')).toContain('https://shippie.app/cannon?m=pl-che-2026-09-05');
  });

  it('uses "away at" + the away ground for away fixtures', () => {
    const url = googleCalendarUrl({ ...fixture, venue: 'A', ground: 'Stamford Bridge' });
    const parsed = new URL(url);
    expect(parsed.searchParams.get('text')).toBe('Arsenal away at Chelsea (Premier League)');
    expect(parsed.searchParams.get('location')).toBe('Stamford Bridge');
  });
});

describe('addToCalendar', () => {
  afterEach(() => vi.restoreAllMocks());

  it('opens the Google Calendar event in a new tab when a window can open', () => {
    const open = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    addToCalendar(fixture);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(
      expect.stringContaining('calendar.google.com'),
      '_blank',
      expect.stringContaining('noopener'),
    );
  });

  it('falls back to the .ics download when the popup is blocked', () => {
    vi.spyOn(window, 'open').mockReturnValue(null);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    // jsdom lacks createObjectURL/revokeObjectURL — stub them.
    (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => 'blob:x';
    (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => {};
    addToCalendar(fixture);
    expect(click).toHaveBeenCalledTimes(1);
  });
});
