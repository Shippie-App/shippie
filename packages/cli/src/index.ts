#!/usr/bin/env node
/**
 * @shippieapp/cli — deploy apps to Shippie from the terminal.
 *
 * Commands:
 *   login                Authenticate via browser device-code flow
 *   logout               Remove the local token
 *   whoami               Show the current authenticated user
 *   deploy [dir]         Deploy a directory (auto-detects build output)
 *     --trial            Post to /api/deploy/trial — no signup, 24h TTL
 *     --watch            Replay the deploy intelligence stream after upload
 *   init                 Scaffold a shippie.json
 *   remix <slug>         Show source, license, fork URL, and redeploy commands
 *   status <deploy-id>   Check deploy status (use --watch to follow)
 *
 * MIT license.
 */
import { Command } from 'commander';
import { existsSync, unlinkSync } from 'node:fs';
import { resolve } from 'node:path';
import { homedir } from 'node:os';
import { deployCommand } from './commands/deploy.js';
import { dropCommand } from './commands/drop.js';
import { graduateScaffold } from './commands/graduate.js';
import { initCommand } from './commands/init.js';
import { loginCommand } from './commands/login.js';
import { rollbackCommand } from './commands/rollback.js';
import { remixCommand } from './commands/remix.js';
import { statusCommand } from './commands/status.js';
import { whoamiCommand } from './commands/whoami.js';
import { wrapCommand } from './commands/wrap.js';
import { inviteCreate, inviteList, inviteRevoke } from './commands/invite.js';
import { streamCommand } from './commands/stream.js';
import { classifyCommand } from './commands/classify.js';
import { installCommand } from './commands/install.js';
import { localizePlanCommand } from './commands/localize-plan.js';
import { appsCommand } from './commands/apps.js';
import { logsCommand } from './commands/logs.js';
import { configCommand } from './commands/config.js';
import { dataDoctorCommand } from './commands/data.js';
import { templatesCommand } from './commands/templates.js';
import { workspaceCommand } from './commands/workspace.js';
import { promoteCommand, visibilityCommand } from './commands/visibility.js';

function deriveSlug(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '');
    return host.split('.')[0] ?? 'app';
  } catch {
    return 'app';
  }
}

const program = new Command();

program
  .name('shippie')
  .description('Ship local, private apps to shippie.app from your terminal.')
  .version('0.1.1');

program
  .command('login')
  .description('Authenticate via browser (device-code flow)')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .option('--no-open', "Don't try to open a browser automatically")
  .action(loginCommand);

program
  .command('logout')
  .description('Remove the local Shippie token')
  .action(() => {
    const tokenPath = resolve(homedir(), '.shippie', 'token');
    if (existsSync(tokenPath)) {
      unlinkSync(tokenPath);
      console.log(`Removed ${tokenPath}`);
    } else {
      console.log('No token found — already logged out.');
    }
  });

program
  .command('whoami')
  .description('Show the current authenticated user')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .action(whoamiCommand);

program
  .command('apps')
  .description('List your deployed Shippie apps')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .option('--json', 'Emit JSON instead of human-readable output')
  .action(appsCommand);

program
  .command('logs [slug]')
  .description('Show privacy-preserving feedback, usage rollups, and function logs')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .option('--limit <n>', 'Rows per section', '20')
  .option('--json', 'Emit JSON instead of human-readable output')
  .action(logsCommand);

program
  .command('config <slug>')
  .description('Read, replace, or reset the maker shippie.json override for an app')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .option('--set <json>', 'Replace override with this JSON object')
  .option('--file <path>', 'Replace override with JSON read from a file')
  .option('--reset', 'Clear the override and return to deploy defaults')
  .option('--json', 'Emit JSON instead of human-readable output')
  .action(configCommand);

const dataProgram = program
  .command('data')
  .description('Inspect Shippie app data inheritance, sealed-copy recovery, and handover readiness');

dataProgram
  .command('doctor [path]')
  .description('Validate shippie.json against the Shippie Your Data inheritance contract')
  .option('--json', 'Emit JSON instead of human-readable output')
  .action(dataDoctorCommand);

program
  .command('templates [id]')
  .description('List Shippie starter templates and the capability each proves')
  .option('--json', 'Emit JSON instead of human-readable output')
  .action(templatesCommand);

program
  .command('remix <slug>')
  .description('Show source, license, fork URL, and redeploy commands for a remixable app')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .option('--json', 'Emit JSON instead of human-readable output')
  .option('--clone [dir]', 'Clone the source locally and write shippie-workspace.json')
  .action(remixCommand);

program
  .command('workspace [path]')
  .description('Deploy every app in a shippie-workspace.json file')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .option('--trial', 'Deploy every app as a no-signup trial')
  .option('--dry-run', 'Read and validate the workspace without uploading')
  .option('--json', 'Emit JSON instead of human-readable output')
  .action(workspaceCommand);

program
  .command('drop [path]')
  .description('Drop an app and get an unlisted live link')
  .option('--html <content>', 'Complete HTML document to make live')
  .option('--files <json>', 'Generated files as a JSON path-to-text map')
  .option('--title <title>', 'Display title for the returned result')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .action(dropCommand);

program
  .command('deploy [path]')
  .description('Deploy a local app directory, .zip, or single .html file to Shippie')
  .option('-s, --slug <slug>', 'App slug (defaults to path name)')
  .option('--remix <slug>', 'Deploy as a remix of an existing public app slug')
  .option('--skip-build', 'Skip install + build, deploy as-is')
  .option('--trial', 'Deploy as a 24-hour no-signup trial (no auth required)')
  .option('--visibility <scope>', 'Visibility: public, unlisted, private, or team')
  .option('--org <org>', 'Organization id or slug for --visibility team / --team')
  .option('--private', 'Deploy as a hosted private app')
  .option('--unlisted', 'Deploy as an unlisted app')
  .option('--public', 'Deploy as a listed public app')
  .option('--team', 'Deploy as a team app for --org')
  .option('-w, --watch', 'Replay the deploy intelligence stream after upload')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .action(deployCommand);

program
  .command('visibility <slug> <scope>')
  .description('Change app visibility: public, unlisted, private, or team')
  .option('--org <org>', 'Organization id or slug when scope is team')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .action(visibilityCommand);

program
  .command('promote <slug>')
  .description('Promote an app to a broader visibility tier')
  .option('--to <scope>', 'Target visibility: public or team', 'public')
  .option('--org <org>', 'Organization id or slug when promoting to team')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .action(promoteCommand);

program
  .command('init')
  .description('Scaffold a shippie.json in the current directory')
  .action(initCommand);

program
  .command('graduate <slug>')
  .description(
    'Retired: native wrappers are not part of the launch maker path',
  )
  .option('-o, --out-dir <dir>', 'Where to scaffold (default: ./<slug>-native)')
  .option('--server-url <url>', 'Override the wrapped PWA URL (default: https://<slug>.shippie.app)')
  .option('--force', 'Overwrite an existing scaffold')
  .action((slug: string, opts: { outDir?: string; serverUrl?: string; force?: boolean }) => {
    try {
      graduateScaffold({
        slug,
        outDir: opts.outDir,
        serverUrl: opts.serverUrl,
        force: opts.force,
      });
    } catch (err) {
      console.error((err as Error).message);
      process.exitCode = 1;
    }
  });

program
  .command('status <deploy-id>')
  .description('Check deploy status. Use --watch to poll until complete.')
  .option('-w, --watch', 'Poll until the deploy reaches a terminal phase')
  .option('-i, --interval <ms>', 'Polling interval in milliseconds', '2000')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .action(statusCommand);

program
  .command('rollback <slug>')
  .description('Point an app at a prior successful deploy')
  .option('--to <version>', 'Roll back to this specific version (default: previous)')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .action(rollbackCommand);

program
  .command('wrap <upstream-url>')
  .description('Retired: hosted URL wraps are not accepted for local app deploys')
  .option('-s, --slug <slug>', 'App slug (defaults to upstream hostname)')
  .option('-n, --name <name>', 'Human-readable name (defaults to slug)')
  .option('-t, --tagline <tagline>', 'Short tagline')
  .option('--type <type>', 'app | web_app | website', 'app')
  .option('-c, --category <category>', 'Marketplace category', 'tools')
  .option('--strict-csp', 'Pass upstream CSP through instead of the default Shippie CSP')
  .option('--remix <slug>', 'Register this wrap as a remix of an existing public app slug')
  .option('--source-repo <url>', 'Public source repository URL for this wrapped app')
  .option('--license <id>', 'SPDX-style license identifier for the wrapped app source')
  .option('--remixable', 'Allow future remixes when source repo and license are present')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .action(
    async (
      upstreamUrl: string,
      opts: {
        slug?: string;
        name?: string;
        tagline?: string;
        type?: string;
        category?: string;
        strictCsp?: boolean;
        remix?: string;
        sourceRepo?: string;
        license?: string;
        remixable?: boolean;
        api?: string;
      },
    ) => {
      const type =
        opts.type === 'web_app' || opts.type === 'website' || opts.type === 'app'
          ? opts.type
          : 'app';
      try {
        await wrapCommand({
          upstreamUrl,
          slug: opts.slug ?? deriveSlug(upstreamUrl),
          apiUrl: opts.api ?? 'https://shippie.app',
          name: opts.name,
          tagline: opts.tagline,
          type,
          category: opts.category,
          cspMode: opts.strictCsp ? 'strict' : undefined,
          remix: opts.remix,
          sourceRepo: opts.sourceRepo,
          license: opts.license,
          remixable: opts.remixable,
        });
      } catch (err) {
        console.error((err as Error).message);
        process.exitCode = 1;
      }
    },
  );

program
  .command('invite <slug>')
  .description('Create a link invite for a private app')
  .option('--max-uses <n>', 'Hard cap on claims', (v) => Number(v))
  .option('--expires <days>', 'Expire after this many days', (v) => Number(v))
  .option('--space-invite', 'Append generated private-space context to the invite URL')
  .option('--space <id>', 'Use an existing private space id')
  .option('--role <role>', 'Role hint for the person claiming this invite')
  .option('--join-token <token>', 'Use a specific space join token')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .action(
    async (
      slug: string,
      opts: {
        maxUses?: number;
        expires?: number;
        spaceInvite?: boolean;
        space?: string;
        role?: string;
        joinToken?: string;
        api?: string;
      },
    ) => {
      await inviteCreate({
        slug,
        apiUrl: opts.api ?? 'https://shippie.app',
        maxUses: opts.maxUses,
        expiresDays: opts.expires,
        spaceInvite: opts.spaceInvite,
        spaceId: opts.space,
        role: opts.role,
        joinToken: opts.joinToken,
      });
    },
  );

program
  .command('invites <slug>')
  .description('List active invites for an app')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .action(async (slug: string, opts: { api?: string }) => {
    await inviteList({ slug, apiUrl: opts.api ?? 'https://shippie.app' });
  });

program
  .command('invite:revoke <slug> <id>')
  .description('Revoke an invite by id')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .action(async (slug: string, id: string, opts: { api?: string }) => {
    await inviteRevoke({ slug, id, apiUrl: opts.api ?? 'https://shippie.app' });
  });

program
  .command('stream <deploy-id>')
  .description('Replay the deploy event stream (security, privacy, kind, health)')
  .option('--api <url>', 'Platform API URL', 'https://shippie.app')
  .option('--delay <ms>', 'Replay delay between events (server-side, capped 200)', '30')
  .action(streamCommand);

program
  .command('classify [dir]')
  .description('Check an app directory against the Local App policy (offline)')
  .option('--json', 'Emit JSON instead of human-readable output')
  .action(classifyCommand);

program
  .command('install <package>')
  .description('Verify a .shippie package and install it to a Hub or local mirror')
  .option('--target <target>', 'Hub URL/host or local mirror directory', './shippie-mirror')
  .option('--origin <url>', 'Origin written into local mirror collections', 'http://hub.local')
  .option('--dry-run', 'Verify only; do not write or post the package')
  .action(installCommand);

program
  .command('localize-plan [dir]')
  .description('Preview the source migration that would localize a cloud app')
  .option('--json', 'Emit JSON instead of human-readable output')
  .option('--transforms <list>', 'Comma-separated list of transforms (supabase,firebase,auth)')
  .action(localizePlanCommand);

program.parse();
