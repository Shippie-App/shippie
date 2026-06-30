import { describe, expect, test } from 'bun:test';
import {
  DEPLOY_STATUS_PHASES,
  ROLLBACK_COPY,
  SHIPPIE_API_ROUTES,
  SHIPPIE_INSTALL_COMMANDS,
  SHIPPIE_PACKAGES,
  isDeployStatusPhase,
  isTerminalDeployStatusPhase,
} from './tooling-contract.ts';

describe('tooling contract', () => {
  test('keeps published package names in one place', () => {
    expect(SHIPPIE_PACKAGES.cli).toBe('@shippieapp/cli');
    expect(SHIPPIE_PACKAGES.mcp).toBe('@shippieapp/mcp');
    expect(SHIPPIE_INSTALL_COMMANDS.cliNpx).toBe('npx @shippieapp/cli');
  });

  test('builds encoded deploy API routes', () => {
    expect(SHIPPIE_API_ROUTES.deployStatus('abc/123')).toBe(
      '/api/deploy/abc%2F123/status',
    );
    expect(SHIPPIE_API_ROUTES.deployRollback).toBe('/api/deploy/rollback');
  });

  test('recognizes deploy status phases and terminal phases', () => {
    expect(DEPLOY_STATUS_PHASES).toContain('cold-pending');
    expect(isDeployStatusPhase('done')).toBe(true);
    expect(isDeployStatusPhase('queued')).toBe(false);
    expect(isTerminalDeployStatusPhase('done')).toBe(true);
    expect(isTerminalDeployStatusPhase('building')).toBe(false);
  });

  test('captures rollback operator copy', () => {
    expect(ROLLBACK_COPY.legacyCspWarning).toContain('stored CSP/meta snapshots');
  });
});
