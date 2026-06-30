import type { RailGroups, RailApp } from './rail-groups';
import { DRAWER_PER_SECTION } from '$lib/components/app-surface/scale';

export type AppSwitcherSectionId = 'open' | 'saved' | 'recent' | 'results';

export interface AppSwitcherSection {
  id: AppSwitcherSectionId;
  label: string;
  apps: RailApp[];
  total: number;
  hidden: number;
}

export interface AppSwitcherInput {
  groups: RailGroups;
  allApps: RailApp[];
  query?: string;
  maxPerSection?: number;
}

function matches(app: RailApp, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return (
    app.name.toLowerCase().includes(q) ||
    app.slug.toLowerCase().includes(q) ||
    app.icon.toLowerCase().includes(q) ||
    (app.category ?? '').toLowerCase().includes(q)
  );
}

function uniqueBySlug(apps: RailApp[]): RailApp[] {
  const seen = new Set<string>();
  const out: RailApp[] = [];
  for (const app of apps) {
    if (seen.has(app.slug)) continue;
    seen.add(app.slug);
    out.push(app);
  }
  return out;
}

function section(
  id: AppSwitcherSectionId,
  label: string,
  apps: RailApp[],
  max: number,
): AppSwitcherSection | null {
  if (apps.length === 0) return null;
  return {
    id,
    label,
    apps: apps.slice(0, max),
    total: apps.length,
    hidden: Math.max(0, apps.length - max),
  };
}

export function buildAppSwitcherSections(input: AppSwitcherInput): AppSwitcherSection[] {
  const max = input.maxPerSection ?? DRAWER_PER_SECTION;
  const query = (input.query ?? '').trim();
  const switcherApps = uniqueBySlug([
    ...input.groups.open,
    ...input.groups.saved,
    ...input.groups.recent,
  ]);

  if (query) {
    return [
      section('results', 'Results', switcherApps.filter((app) => matches(app, query)), max),
    ].filter((s): s is AppSwitcherSection => Boolean(s));
  }

  return [
    section('open', 'Running', input.groups.open, max),
    section('saved', 'Saved', input.groups.saved, max),
    section('recent', 'Recent', input.groups.recent, max),
  ].filter((s): s is AppSwitcherSection => Boolean(s));
}
