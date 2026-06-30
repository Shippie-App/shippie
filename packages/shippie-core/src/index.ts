/**
 * @shippie/core — shared logic for the Shippie maker toolchain.
 *
 * Both @shippieapp/mcp (Claude Code / Cursor) and @shippieapp/cli
 * consume this package. The contract: the SAME code path runs against
 * https://shippie.app and against http://hub.local — the only difference
 * is the `apiUrl` config option.
 *
 * Public surface (Phase 1B minimal cut):
 *   - createClient({ apiUrl?, token? }) → Client
 *   - client.auth.getToken()
 *   - client.deploy({ directory, slug?, trial? })
 *   - client.status(deployId)
 *   - client.remix(slug)
 *   - client.appsList()
 *   - client.logs({ slug?, limit? })
 *   - client.config.get/set/reset(slug)
 *   - listTemplates() / getTemplate(id)
 *   - client.workspace.plan/deploy(path)
 */
export * from './client.ts';
export * from './deploy.ts';
export * from './status.ts';
export * from './remix.ts';
export * from './apps.ts';
export * from './logs.ts';
export * from './config.ts';
export * from './auth.ts';
export * from './stream.ts';
export * from './format-stream.ts';
export * from './classify.ts';
export * from './install.ts';
export * from './templates.ts';
export * from './workspace.ts';
export * from './visibility.ts';
export * from './drop-app.ts';
export * from './tooling-contract.ts';
