export const SHIPPIE_TOOLING_CONTRACT_VERSION = '2026-06-27';

export const SHIPPIE_PACKAGES = {
  cli: '@shippieapp/cli',
  mcp: '@shippieapp/mcp',
  sdk: '@shippie/sdk',
} as const;

export const SHIPPIE_INSTALL_COMMANDS = {
  cliNpx: `npx ${SHIPPIE_PACKAGES.cli}`,
  cliGlobal: `npm install -g ${SHIPPIE_PACKAGES.cli}`,
  mcpNpx: `npx -y ${SHIPPIE_PACKAGES.mcp}@latest`,
} as const;

export const SHIPPIE_API_ROUTES = {
  deploy: '/api/deploy',
  deployTrial: '/api/deploy/trial',
  deployRollback: '/api/deploy/rollback',
  deployStatus: (deployId: string) =>
    `/api/deploy/${encodeURIComponent(deployId)}/status`,
  deployStream: (deployId: string) =>
    `/api/deploy/${encodeURIComponent(deployId)}/stream`,
  cliDeviceAuth: '/api/auth/cli/device',
  cliPollAuth: '/api/auth/cli/poll',
  cliWhoami: '/api/auth/cli/whoami',
} as const;

export const DEPLOY_STATUS_PHASES = [
  'building',
  'ready',
  'cold-pending',
  'done',
  'failed',
] as const;

export type DeployStatusPhase = (typeof DEPLOY_STATUS_PHASES)[number];

export const TERMINAL_DEPLOY_STATUS_PHASES = ['done', 'failed'] as const;

export function isDeployStatusPhase(value: unknown): value is DeployStatusPhase {
  return (
    typeof value === 'string' &&
    (DEPLOY_STATUS_PHASES as readonly string[]).includes(value)
  );
}

export function isTerminalDeployStatusPhase(value: unknown): boolean {
  return (
    typeof value === 'string' &&
    (TERMINAL_DEPLOY_STATUS_PHASES as readonly string[]).includes(value)
  );
}

export const ROLLBACK_COPY = {
  legacyCspWarning:
    'Note: this target deploy predates stored CSP/meta snapshots. Redeploy to refresh if allowed_connect_domains has changed.',
  metaRestored:
    'Restored the stored app metadata snapshot for the target version.',
} as const;
