import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(fileURLToPath(new URL('./+page.svelte', import.meta.url)), 'utf8');
// The desktop/mobile primary nav lives in the shared floating dock now.
const floatingDockSource = readFileSync(
  fileURLToPath(new URL('../../lib/components/ui/FloatingDock.svelte', import.meta.url)),
  'utf8',
);

describe('focused Apps drawer labels', () => {
  it('uses the Apps / Ship / You product vocabulary', () => {
    const drawerActions = source.match(/<nav class="focused-drawer-actions"[\s\S]*?<\/nav>/)?.[0] ?? '';

    expect(drawerActions).toContain('>Apps<');
    expect(drawerActions).toContain('>Ship<');
    expect(drawerActions).toContain('>You<');
    expect(drawerActions).not.toContain('>Browse<');
    expect(drawerActions).not.toContain('>Dock<');
    expect(drawerActions).not.toContain('>Data<');
  });

  it('keeps the focused switcher launcher movable without a settings toggle', () => {
    expect(source).toContain("const SWITCHER_NUB_Y_KEY = 'shippie:platform:switcher-nub-y-v1'");
    expect(source).toContain('startFocusedNubDrag');
    expect(source).toContain('handleFocusedNubClick');
    expect(source).toContain('focused-nub-move-hint');
    expect(source).not.toContain('>Side<');
    expect(source).not.toContain('>Up<');
    expect(source).toContain("viewportWidth <= 640 ? 'bottom' : 'right'");
  });

  it('shows a one-time first-run Shippie guide on the Apps arrival surface', () => {
    expect(source).toContain("const FIRST_RUN_GUIDE_KEY = 'shippie:platform:first-run-guide-seen-v1'");
    expect(source).toContain('Your Shippie home');
    expect(source).toContain('Install Shippie from your browser menu');
    expect(source).toContain('Inside an app, tap the rocket');
    expect(source).toContain('Shippie does not track or see the data inside your apps');
    expect(source).toContain('href="/docs"');
  });

  it('keeps the primary floating nav on Apps / Ship / You language', () => {
    const primary = floatingDockSource.match(/const items:[\s\S]*?\];/)?.[0] ?? '';

    expect(primary).toContain("label: 'Apps'");
    expect(primary).toContain("label: 'Ship'");
    expect(primary).toContain("label: 'You'");
    expect(primary).not.toContain('Browse');
    expect(primary).not.toContain("label: 'Dock'");
    expect(primary).not.toContain('Data');
    expect(primary).not.toContain('Sign in to sync');
  });
});
