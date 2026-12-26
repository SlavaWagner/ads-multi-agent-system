#!/usr/bin/env node

import fs from 'fs';
import os from 'os';
import path from 'path';
import { Command } from 'commander';
import chalk from 'chalk';
import { select, input, password, confirm } from '@inquirer/prompts';
import { enforceAntigravityRuntime } from '../src/guard.js';
import {
  PROJECT_ROOT,
  resolveConfigPath,
  resolveStorageDir,
  getConfig,
  saveConfig,
  refreshAccessToken
} from '../src/config.js';
import { runOAuthFlow } from '../src/auth.js';
import { apiGet, normalizeCustomerId } from '../src/googleAdsClient.js';
import { createToolRegistry } from '../src/mcp/toolRegistry.js';
import { createAgentRegistryWithSynthesized } from '../src/agents/agentRegistry.js';
import { getDecisions, getTrackedChangeEvents } from '../src/memory.js';
import vectorMemory from '../src/mas/VectorMemoryStore.js';
import autonomyGatekeeper, { AUTONOMY_TIERS } from '../src/mas/AutonomyGatekeeper.js';
import swarmEngine from '../src/mas/SwarmEngine.js';
import ClosedLoopCalibrator from '../src/mas/ClosedLoopCalibrator.js';
import SelfBuilderEngine from '../src/mas/SelfBuilderEngine.js';
import { checkGcloudPrerequisite, GcloudBigQueryExporter, MAS_BQ_TABLE_SCHEMAS } from '../src/mas/GcloudBigQueryExporter.js';

const isMcpCmd = process.argv[2] === 'mcp';
enforceAntigravityRuntime(isMcpCmd ? 'mcp' : 'cli');

function getAgyMcpConfigPath() {
  return path.join(os.homedir(), '.gemini', 'config', 'mcp_config.json');
}

function maskSecret(val) {
  if (!val) return chalk.red('(not set)');
  if (val.length <= 8) return chalk.green('***' + val.slice(-2));
  return chalk.green(`${val.slice(0, 4)}...${val.slice(-4)}`);
}

function installIntoAntigravity({ dryRun = false } = {}) {
  const mcpConfigPath = getAgyMcpConfigPath();
  const serverEntryPath = path.resolve(PROJECT_ROOT, 'bin', 'mcp-server.js');
  const cfgPath = resolveConfigPath();

  let current = {};
  if (fs.existsSync(mcpConfigPath)) {
    const raw = fs.readFileSync(mcpConfigPath, 'utf8').trim();
    if (raw) current = JSON.parse(raw);
  }

  const next = {
    ...current,
    mcpServers: {
      ...(current.mcpServers || {}),
      'ads-multi-agent-system': {
        command: 'node',
        args: [serverEntryPath],
        env: {
          AGY_SESSION: '1',
          ADS_MAS_CONFIG: cfgPath
        }
      }
    }
  };

  if (dryRun) {
    console.log(chalk.cyan(`\n[Dry Run] Would write ${mcpConfigPath}:`));
    console.log(JSON.stringify(next, null, 2));
    return mcpConfigPath;
  }

  const dir = path.dirname(mcpConfigPath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(mcpConfigPath, JSON.stringify(next, null, 2) + '\n', 'utf8');
  return mcpConfigPath;
}

async function interactiveSetup() {
  const current = getConfig();
  const cfgPath = resolveConfigPath();
  console.log(chalk.bold.cyan('\n=== ads-multi-agent-system — Interactive Setup ==='));
  console.log(chalk.gray('Created with Google Antigravity CLI. Google retired Developer Tokens on Sept 9, 2026 — only Google Cloud OAuth2 + Customer ID are required.\n'));

  const customerId = await input({
    message: 'Default Google Ads Customer ID (10 digits, hyphens OK):',
    default: current.customerId || ''
  });

  const loginCustomerId = await input({
    message: 'Manager MCC Login Customer ID (optional — only if accessing through an MCC):',
    default: current.loginCustomerId || ''
  });

  const clientId = await input({
    message: 'Google Cloud OAuth2 Client ID:',
    default: current.clientId || ''
  });

  const clientSecret = await password({
    message: current.clientSecret
      ? 'Google Cloud OAuth2 Client Secret (leave blank to keep existing):'
      : 'Google Cloud OAuth2 Client Secret:',
    mask: '*'
  });

  const googleAdsVersion = await input({
    message: 'Google Ads REST API Version:',
    default: current.googleAdsVersion || 'v26'
  });

  const geminiKey = await password({
    message: `Gemini API Key ("antigravity" = Antigravity Bridge, current: ${current.geminiApiKey || 'antigravity'}, blank to keep):`,
    mask: '*'
  });

  const updated = {
    ...current,
    customerId: normalizeCustomerId(customerId),
    loginCustomerId: normalizeCustomerId(loginCustomerId),
    clientId: clientId.trim(),
    clientSecret: clientSecret ? clientSecret.trim() : current.clientSecret,
    googleAdsVersion: googleAdsVersion.trim() || 'v26',
    geminiApiKey: geminiKey ? geminiKey.trim() : (current.geminiApiKey || 'antigravity')
  };

  if (!saveConfig(updated)) {
    console.error(chalk.red(`Failed to write ${cfgPath}`));
    process.exit(1);
  }
  console.log(chalk.green(`\n✔ Credentials saved to ${cfgPath}`));

  const runAuthNow = await confirm({
    message: 'Launch browser OAuth2 login flow now (http://localhost:8085) to obtain refresh token?',
    default: !updated.refreshToken
  });

  if (runAuthNow) {
    await runOAuthFlow();
  }

  const registerMcp = await confirm({
    message: `Register ads-multi-agent-system MCP server in Antigravity (${getAgyMcpConfigPath()})?`,
    default: true
  });

  if (registerMcp) {
    const p = installIntoAntigravity();
    console.log(chalk.green(`✔ Registered in ${p}`));
    console.log(chalk.yellow('Start a new Antigravity session or reload MCP so all 63 tools appear.'));
  }
}

async function interactiveLauncher(toolRegistry) {
  while (true) {
    const agentRegistry = await createAgentRegistryWithSynthesized();
    const cfg = getConfig();
    const cid = cfg.customerId || 'default';
    const masAgents = agentRegistry.list('MULTI_AGENT_SYSTEM');
    const pairedAgents = agentRegistry.list('MCP_PAIRED');
    const rdAgents = agentRegistry.list('RD_INTELLIGENCE');
    const synthAgents = agentRegistry.list('SYNTHESIZED');
    const policy = autonomyGatekeeper.getPolicy();
    const swarm = swarmEngine.getWeightsState();
    const vecStats = vectorMemory.getStats(cid);
    const pendingProps = SelfBuilderEngine.listProposals('PENDING_APPROVAL');
    const trackedEvents = getTrackedChangeEvents(cid);
    const decisions = getDecisions(100);

    console.clear();
    console.log(chalk.bold.cyan('+============================================================================+'));
    console.log(chalk.bold.cyan('|   ADS MULTI-AGENT-SYSTEM — Google Ads Central Control Plane (agy CLI)      |'));
    console.log(chalk.bold.cyan('+============================================================================+'));
    console.log(
      chalk.white(
        `  Tier: ${chalk.bold.yellow(policy.tier)} | Account: ${cid} | Tools: ${toolRegistry.list().length} (56 Google Ads + 7 Multi-Agent-System)\n`
      ) +
        chalk.gray(
          `  Swarm Weights -> Walter: ${(swarm.weights.walter * 100).toFixed(0)}% | Elena: ${(swarm.weights.elena * 100).toFixed(0)}% | Marcus: ${(swarm.weights.marcus * 100).toFixed(0)}% | Sophia: ${(swarm.weights.sophia * 100).toFixed(0)}% | David: ${(swarm.weights.david * 100).toFixed(0)}%\n` +
            `  Vector Memory: ${vecStats.totalEntries} | Walter Rejections: ${vecStats.walterRejectionsCount} | Events: ${trackedEvents.length} | Decisions: ${decisions.length}\n` +
            (pendingProps.length ? chalk.bold.yellow(`  ALERT: ${pendingProps.length} Self-Built Agent Proposal(s) awaiting approval!\n`) : '')
        )
    );

    const section = await select({
      message: 'Central Control Plane — Select Module:',
      choices: [
        { name: `1) Multi-Agent-System Core Engines (${masAgents.length}: Heartbeat, 400-Variant Swarm, Calibrator, 11 Strategies, Self-Builder)`, value: 'mas_agents' },
        { name: `2) Paired MCP Domain Agents (${pairedAgents.length}: 1:1 over all 56 Google Ads MCP APIs)`, value: 'mcp_agents' },
        { name: `3) R&D Intelligence Agents (${rdAgents.length}: API-Grounded Autonomous Systems)`, value: 'rd_agents' },
        { name: `4) Self-Built Approved Agents (${synthAgents.length} mounted) & Activation Queue (${pendingProps.length} pending)`, value: 'self_built' },
        { name: '5) Start Continuous Perception & 11-Strategy Event Listener (--watch)', value: 'heartbeat' },
        { name: '6) Direct 64-Tool MCP Inspector & Execution Console', value: 'tools' },
        { name: '7) BigQuery Cloud Sync (gcloud SDK — Push AI Assets, Responses & Event Logs)', value: 'bigquery' },
        { name: '8) Setup / OAuth2 Auth / Status Diagnostics', value: 'settings' },
        { name: 'Exit', value: 'exit' }
      ]
    });

    if (section === 'exit') {
      console.log(chalk.gray('Goodbye!'));
      break;
    }

    if (section === 'mas_agents' || section === 'mcp_agents' || section === 'rd_agents') {
      const groupMap = {
        mas_agents: { title: 'Central Multi-Agent-System & Meta-Agent:', list: masAgents },
        mcp_agents: { title: 'Paired MCP Domain Agent:', list: pairedAgents },
        rd_agents: { title: 'R&D Intelligence Agent:', list: rdAgents }
      };
      const pickedGroup = groupMap[section];
      const id = await select({
        message: `Select ${pickedGroup.title}`,
        pageSize: 18,
        choices: [
          ...pickedGroup.list.map((a) => ({
            name: `${a.id.padEnd(26)} | ${a.name}`,
            value: a.id
          })),
          { name: 'Back to Control Plane', value: '__BACK__' }
        ]
      });
      if (id !== '__BACK__') {
        await agentRegistry.get(id).run(toolRegistry, {
          customerId: cfg.customerId,
          loginCustomerId: cfg.loginCustomerId,
          existingAgentIds: agentRegistry.list().map((a) => a.id)
        });
        await input({ message: 'Press Enter to return to Control Plane...', default: '' });
      }
    }

    if (section === 'self_built') {
      const sub = await select({
        message: 'Self-Replicating Swarm Management:',
        choices: [
          { name: 'Run agents-build-agents (Scan Leverage Gaps + Daily Trends -> Stage New Agents)', value: 'scan' },
          ...synthAgents.map((a) => ({ name: `Run Self-Built Agent: ${a.id} (${a.name})`, value: `run:${a.id}` })),
          { name: 'Back', value: '__BACK__' }
        ]
      });
      if (sub === 'scan') {
        await agentRegistry.get('agents-build-agents').run(toolRegistry, {
          customerId: cfg.customerId,
          loginCustomerId: cfg.loginCustomerId,
          existingAgentIds: agentRegistry.list().map((a) => a.id)
        });
        await input({ message: 'Press Enter to return...', default: '' });
      } else if (sub.startsWith('run:')) {
        const aid = sub.slice(4);
        await agentRegistry.get(aid).run(toolRegistry, { customerId: cfg.customerId, loginCustomerId: cfg.loginCustomerId });
        await input({ message: 'Press Enter to return...', default: '' });
      }
    }

    if (section === 'bigquery') {
      await agentRegistry.get('mas-bigquery-sync').run(toolRegistry, {
        customerId: cfg.customerId,
        loginCustomerId: cfg.loginCustomerId
      });
      await input({ message: 'Press Enter to return to Control Plane...', default: '' });
    }

    if (section === 'heartbeat') {
      await agentRegistry.get('mas-heartbeat').run(toolRegistry, {
        customerId: cfg.customerId,
        loginCustomerId: cfg.loginCustomerId,
        watch: true,
        intervalSec: 60
      });
    }

    if (section === 'tools') {
      const allTools = toolRegistry.list();
      const toolName = await select({
        message: `Select from ${allTools.length} Registered MCP Tools:`,
        pageSize: 20,
        choices: [
          ...allTools.map((t) => ({ name: `[${t.category.padEnd(8)}] ${t.name.padEnd(34)} ${t.title}`, value: t.name })),
          { name: 'Back', value: '__BACK__' }
        ]
      });
      if (toolName !== '__BACK__') {
        const rawJson = await input({ message: `JSON arguments for ${toolName}:`, default: '{}' });
        try {
          const args = JSON.parse(rawJson || '{}');
          const res = await toolRegistry.invoke(toolName, args);
          console.log(JSON.stringify(res, null, 2));
        } catch (err) {
          console.error(chalk.red(`Error: ${err.message}`));
        }
        await input({ message: 'Press Enter to continue...', default: '' });
      }
    }

    if (section === 'settings') {
      const sub = await select({
        message: 'Setup & Diagnostics:',
        choices: [
          { name: 'Interactive Setup Wizard (Credentials + OAuth2 + Antigravity MCP)', value: 'setup' },
          { name: 'Re-run OAuth2 Browser Consent (Port 8085)', value: 'auth' },
          { name: 'Register MCP Server in Antigravity (~/.gemini/config/mcp_config.json)', value: 'install' },
          { name: 'Back', value: '__BACK__' }
        ]
      });
      if (sub === 'setup') await interactiveSetup();
      else if (sub === 'auth') await runOAuthFlow();
      else if (sub === 'install') {
        const p = installIntoAntigravity();
        console.log(chalk.green(`✔ Registered in ${p}`));
      }
      if (sub !== '__BACK__') {
        await input({ message: 'Press Enter to continue...', default: '' });
      }
    }
  }
}

const program = new Command();

program
  .name('ads-multi-agent-system')
  .description(
    'Unofficial Google Ads Multi-Agent-System & Self-Replicating Control Plane (Built with Antigravity CLI) unifying 56 Google Ads MCP tools, 7 Multi-Agent-System MCP tools, 16 Paired MCP Agents, 9 R&D Agents, 11-Strategy AI Ads Pipeline, Episodic Vector Memory, 5-Persona Closed-Loop Swarm, Tiered Autonomy, and agents-build-agents.'
  )
  .version('1.0.0')
  .option('--inside-agy', 'Flag confirming execution inside Google Antigravity CLI')
  .option('--force', 'Bypass Antigravity environment variable check');

program
  .command('setup')
  .description('Configure Google Ads API credentials, run port 8085 OAuth2 flow, and register MCP in Antigravity')
  .action(async () => {
    await interactiveSetup();
  });

program
  .command('auth')
  .description('Run OAuth2 loopback authorization flow on port 8085')
  .action(async () => {
    await runOAuthFlow();
  });

program
  .command('refresh-token')
  .description('Refresh OAuth2 access token non-interactively using stored refreshToken')
  .action(async () => {
    await refreshAccessToken();
    console.log(chalk.green('✔ OAuth2 access token refreshed and saved.'));
  });

program
  .command('config-import <sourcePath>')
  .description('Import existing config.json from SlavaWagner/ai-ads-pipeline or ads-automation-kit')
  .action((sourcePath) => {
    const absSrc = path.resolve(sourcePath);
    if (!fs.existsSync(absSrc)) {
      console.error(chalk.red(`Source config file not found: ${absSrc}`));
      process.exit(1);
    }
    const imported = JSON.parse(fs.readFileSync(absSrc, 'utf8'));
    saveConfig({ ...getConfig(), ...imported });
    console.log(chalk.green(`✔ Imported configuration from ${absSrc} -> ${resolveConfigPath()}`));
  });

program
  .command('status')
  .alias('doctor')
  .description('Inspect config, OAuth2 status, Tiered Autonomy policy, Swarm weights, Vector Memory, Pending Proposals, and optional live API check')
  .option('--live', 'Run live customers:listAccessibleCustomers check')
  .action(async (opts) => {
    const cfg = getConfig();
    const cid = cfg.customerId || 'default';
    const cfgPath = resolveConfigPath();
    const mcpConfigPath = getAgyMcpConfigPath();
    const toolReg = createToolRegistry();
    const agentReg = await createAgentRegistryWithSynthesized();
    const policy = autonomyGatekeeper.getPolicy();
    const swarm = swarmEngine.getWeightsState();
    const vecStats = vectorMemory.getStats(cid);
    const pendingProps = SelfBuilderEngine.listProposals('PENDING_APPROVAL');

    let isRegistered = false;
    try {
      if (fs.existsSync(mcpConfigPath)) {
        const parsed = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf8') || '{}');
        isRegistered = Boolean(parsed?.mcpServers?.['ads-multi-agent-system']);
      }
    } catch {
      isRegistered = false;
    }

    const tokenRemainingSec = cfg.tokenExpiry ? Math.round((cfg.tokenExpiry - Date.now()) / 1000) : 0;

    console.log(chalk.bold.cyan('\n=== ads-multi-agent-system Control Plane Diagnostics ===\n'));
    console.log(`Config File:       ${cfgPath} ${fs.existsSync(cfgPath) ? chalk.green('(exists)') : chalk.yellow('(missing)')}`);
    console.log(`Storage Dir:       ${resolveStorageDir()}`);
    console.log(`API Version:       ${chalk.white(cfg.googleAdsVersion || 'v26')}`);
    console.log(`Customer ID:       ${cfg.customerId ? chalk.green(cfg.customerId) : chalk.yellow('(not set)')}`);
    console.log(`Auth Mode:         ${chalk.green('Google Cloud OAuth2 (No Developer Token Required)')}`);
    console.log(`Refresh Token:     ${maskSecret(cfg.refreshToken)}`);
    console.log(
      `Access Token:      ${cfg.accessToken ? (tokenRemainingSec > 0 ? chalk.green(`valid (${tokenRemainingSec}s left)`) : chalk.yellow('expired (auto-refreshes)')) : chalk.gray('(none yet)')}`
    );
    console.log(`Autonomy Tier:     ${chalk.bold.yellow(policy.tier)} (Tier2 Authorized: ${policy.tier2Authorized})`);
    console.log(
      `Swarm Weights:     Walter=${(swarm.weights.walter * 100).toFixed(1)}% Elena=${(swarm.weights.elena * 100).toFixed(1)}% Marcus=${(swarm.weights.marcus * 100).toFixed(1)}% Sophia=${(swarm.weights.sophia * 100).toFixed(1)}% David=${(swarm.weights.david * 100).toFixed(1)}% (Calibrations: ${swarm.calibrationCount})`
    );
    console.log(
      `Vector Memory:     ${vecStats.totalEntries} vectors (${vecStats.walterRejectionsCount} Walter rejections, ${vecStats.olderThan90Days} >=90d entries)`
    );
    console.log(`Registered Tools:  ${chalk.green(toolReg.list().length)} Total (56 Google Ads MCP + 7 Multi-Agent-System MCP)`);
    console.log(
      `CLI Agents:        ${agentReg.list().length} (${agentReg.list('MULTI_AGENT_SYSTEM').length} Multi-Agent-System + ${agentReg.list('MCP_PAIRED').length} MCP + ${agentReg.list('RD_INTELLIGENCE').length} R&D + ${agentReg.list('SYNTHESIZED').length} Self-Built)`
    );
    console.log(`Pending Proposals: ${pendingProps.length ? chalk.yellow(`${pendingProps.length} awaiting human approval`) : chalk.gray('0')}`);
    console.log(`Antigravity MCP:   ${isRegistered ? chalk.green('Registered') : chalk.yellow('Not registered (run install-agy)')}`);

    if (opts.live) {
      console.log(chalk.cyan('\nTesting Google Ads API connectivity...'));
      try {
        const res = await apiGet('customers:listAccessibleCustomers', {}, 'doctor');
        console.log(chalk.green(`✔ Connected! Accessible customers (${(res.resourceNames || []).length}):`));
        (res.resourceNames || []).forEach((rn) => console.log(`  - ${rn}`));
      } catch (err) {
        console.error(chalk.red(`✖ API test failed: ${err.message}`));
        process.exitCode = 1;
      }
    }
    console.log('');
  });

program
  .command('heartbeat')
  .description('Run Pillar 1 Perception Engine & 11-Strategy Audit Loop (--once or --watch event listener)')
  .option('-c, --customer-id <id>', 'Target Customer ID')
  .option('--watch', 'Run continuous Heartbeat Event Listener loop')
  .option('--once', 'Run single pass and exit (default when --watch omitted)')
  .option('-i, --interval <seconds>', 'Event Listener poll interval seconds (min 15)', '60')
  .option('--dry-run', 'Disable live Tier 2 write mutations')
  .option('--json', 'Output JSON')
  .action(async (opts) => {
    const toolReg = createToolRegistry();
    const agentReg = await createAgentRegistryWithSynthesized();
    const cfg = getConfig();
    await agentReg.get('mas-heartbeat').run(toolReg, {
      customerId: normalizeCustomerId(opts.customerId || cfg.customerId) || 'default',
      loginCustomerId: cfg.loginCustomerId,
      watch: Boolean(opts.watch),
      intervalSec: Number(opts.interval || 60),
      dryRunOnly: Boolean(opts.dryRun),
      json: Boolean(opts.json),
      nonInteractive: true
    });
  });

program
  .command('preproduce')
  .description('Run Pillar 3 Pre-Production + 5-Persona Weighted Swarm + 30d ETS Forecast')
  .option('-t, --theme <topic>', 'Campaign theme / industry', 'B2B High-Ticket Lead Gen')
  .option('-o, --offer <offer>', 'Core offer', 'Free 48-Hour Strategy Audit')
  .option('-k, --track <type>', 'Track (rsa or pmax)', 'rsa')
  .option('-c, --count <number>', 'Number of ad variants (10-400)', '120')
  .option('-u, --url <url>', 'Target landing page URL', '')
  .option('--audience <segment>', 'Target audience segment', 'Decision Makers')
  .option('--json', 'Output JSON')
  .action(async (opts) => {
    const toolReg = createToolRegistry();
    const agentReg = await createAgentRegistryWithSynthesized();
    const cfg = getConfig();
    await agentReg.get('mas-swarm-preproduce').run(toolReg, {
      customerId: normalizeCustomerId(cfg.customerId) || 'default',
      loginCustomerId: cfg.loginCustomerId,
      theme: opts.theme,
      offer: opts.offer,
      track: opts.track,
      count: Number(opts.count || 120),
      url: opts.url,
      targetAudience: opts.audience,
      nonInteractive: true,
      json: Boolean(opts.json)
    });
  });

program
  .command('calibrate')
  .description('Run Pillar 4 Closed-Loop Swarm Weight Calibration against real Google Ads metrics')
  .option('-c, --customer-id <id>', 'Target Customer ID')
  .option('--min-age <days>', 'Minimum maturity days (default 14)', '14')
  .option('--force-mature', 'Calibrate pending predictions immediately regardless of age')
  .option('--json', 'Output JSON')
  .action(async (opts) => {
    const toolReg = createToolRegistry();
    const cfg = getConfig();
    const res = await ClosedLoopCalibrator.runCalibrationSweep(toolReg, {
      customerId: normalizeCustomerId(opts.customerId || cfg.customerId) || 'default',
      loginCustomerId: cfg.loginCustomerId,
      minAgeDays: Number(opts.minAge || 14),
      forceMature: Boolean(opts.forceMature)
    });
    if (opts.json) console.log(JSON.stringify(res, null, 2));
    else console.log(chalk.green(`Calibration finished: ${res.status} (${res.calibratedCount} updated). Weights:`), res.weights);
  });

program
  .command('tier')
  .description('Inspect or switch Autonomy Tier Policy (TIER_0, TIER_1, TIER_2)')
  .option('--set <tier>', 'Target tier: TIER_0, TIER_1, or TIER_2')
  .option('--approve-by <operator>', 'Operator identifier required to authorize TIER_2')
  .action((opts) => {
    if (opts.set) {
      const updated = opts.set.toUpperCase() === AUTONOMY_TIERS.TIER_2
        ? autonomyGatekeeper.authorizeTier2({ approvedBy: opts.approveBy || 'operator' })
        : autonomyGatekeeper.setTier(opts.set);
      console.log(chalk.green(`✔ Autonomy Tier updated -> ${updated.tier}`));
    }
    console.log(JSON.stringify(autonomyGatekeeper.getPolicy(), null, 2));
  });

program
  .command('memory')
  .description('Search Episodic & Semantic Vector Memory with fine-grained metadata filters')
  .option('--search <query>', 'Semantic search query')
  .option('--walter', 'List angles rejected by Walter (The Skeptic)')
  .option('--campaign-id <id>', 'Filter by Campaign ID')
  .option('--audience <aud>', 'Filter by target audience')
  .option('--angle <name>', 'Filter by angle name')
  .option('--framework <name>', 'Filter by copywriting framework')
  .option('--outcome <outcome>', 'Filter by outcome (WINNER, FAILED, NEUTRAL, etc.)')
  .option('--tags <tags>', 'Filter by comma-separated tags')
  .option('--min-ctr <val>', 'Filter by minimum CTR %')
  .option('--max-cpl <val>', 'Filter by maximum CPL in EUR')
  .option('--top-k <num>', 'Maximum results to return', '10')
  .option('--json', 'Output JSON')
  .action((opts) => {
    const cid = normalizeCustomerId(getConfig().customerId) || 'default';
    if (opts.walter) {
      const items = vectorMemory.listEntries({ customerId: cid, type: 'walter_rejection', limit: 30 });
      console.log(JSON.stringify(items, null, 2));
      return;
    }
    if (opts.search || opts.campaignId || opts.audience || opts.angle || opts.framework || opts.outcome || opts.tags) {
      const hits = vectorMemory.searchSemantic({
        customerId: cid,
        queryText: opts.search || '',
        campaignId: opts.campaignId || null,
        targetAudience: opts.audience || null,
        angleName: opts.angle || null,
        framework: opts.framework || null,
        outcomes: opts.outcome ? [opts.outcome.toUpperCase()] : null,
        tags: opts.tags || null,
        minCtr: opts.minCtr ? Number(opts.minCtr) : null,
        maxCpl: opts.maxCpl ? Number(opts.maxCpl) : null,
        topK: Number(opts.topK || 10)
      });
      console.log(JSON.stringify(hits, null, 2));
      return;
    }
    console.log(JSON.stringify({ stats: vectorMemory.getStats(cid), sample: vectorMemory.listEntries({ customerId: cid, limit: 10 }) }, null, 2));
  });

const proposalsCmd = program.command('proposals').description('Manage self-built agent proposals from agents-build-agents');

proposalsCmd
  .command('scan')
  .description('Run agents-build-agents scan (Google Search trends + leverage gaps -> staging/)')
  .option('--skip-network-trends', 'Skip external RSS fetch and use resilient offline trends')
  .option('--json', 'Output JSON')
  .action(async (opts) => {
    const toolReg = createToolRegistry();
    const agentReg = await createAgentRegistryWithSynthesized();
    const cfg = getConfig();
    await agentReg.get('agents-build-agents').run(toolReg, {
      customerId: normalizeCustomerId(cfg.customerId) || 'default',
      loginCustomerId: cfg.loginCustomerId,
      existingAgentIds: agentReg.list().map((a) => a.id),
      skipNetworkTrends: Boolean(opts.skipNetworkTrends),
      nonInteractive: true,
      json: Boolean(opts.json)
    });
  });

proposalsCmd
  .command('list')
  .description('List all staged, approved, and rejected self-built agent proposals')
  .action(() => {
    console.log(JSON.stringify(SelfBuilderEngine.listProposals(), null, 2));
  });

proposalsCmd
  .command('approve <proposalId>')
  .description('Approve a staged Self-Built Agent Proposal and mount it into the live registry')
  .option('--by <operator>', 'Approver handle', 'operator')
  .action((proposalId, opts) => {
    const reg = createToolRegistry();
    const registeredTools = new Set(reg.list().map((t) => t.name));
    const approved = SelfBuilderEngine.approveProposal(proposalId, {
      approvedBy: opts.by,
      registeredToolNames: registeredTools
    });
    console.log(chalk.green(`✔ Approved "${approved.agentId}" -> active at ${approved.activePath}`));
  });

proposalsCmd
  .command('reject <proposalId>')
  .description('Reject a staged Self-Built Agent Proposal and record feedback')
  .option('--reason <text>', 'Rejection reason', 'Rejected by operator')
  .action((proposalId, opts) => {
    const rejected = SelfBuilderEngine.rejectProposal(proposalId, { reason: opts.reason });
    console.log(chalk.yellow(`✔ Rejected "${rejected.agentId}" (logged to Vector Memory).`));
  });

program
  .command('agents')
  .description('List all registered CLI Agents (Multi-Agent-System, MCP Paired, R&D Intelligence, Self-Built)')
  .option('--group <group>', 'Filter by ALL, MULTI_AGENT_SYSTEM, MCP_PAIRED, RD_INTELLIGENCE, or SYNTHESIZED', 'ALL')
  .option('--json', 'Output JSON')
  .action(async (opts) => {
    const reg = await createAgentRegistryWithSynthesized();
    const list = reg.list(opts.group).map((a) => a.getDescriptor());
    if (opts.json) {
      console.log(JSON.stringify(list, null, 2));
      return;
    }
    console.log(chalk.bold.cyan(`\n=== Registered CLI Agents (${list.length}) ===\n`));
    for (const a of list) {
      const badge = a.group === 'MULTI_AGENT_SYSTEM'
        ? chalk.green('[MAS]  ')
        : a.group === 'RD_INTELLIGENCE'
          ? chalk.magenta('[R&D]  ')
          : a.group === 'SYNTHESIZED'
            ? chalk.yellow('[SELF] ')
            : chalk.cyan('[MCP]  ');
      console.log(`${badge} ${chalk.bold.white(a.id.padEnd(28))} ${chalk.white(a.name)}`);
      console.log(`        ${chalk.gray('Tools:')} ${chalk.green(a.pairedTools.join(', '))}`);
    }
    console.log('');
  });

program
  .command('run <agentId>')
  .description('Run any CLI Agent (Multi-Agent-System, MCP Paired, R&D Intelligence, or Self-Built) directly by ID')
  .option('-c, --customer-id <id>', 'Override Google Ads Customer ID')
  .option('-d, --date-range <range>', 'Date range macro')
  .option('--campaign-id <id>', 'Pre-filter by Campaign ID')
  .option('--non-interactive', 'Run non-interactive report/analysis step only')
  .option('--json', 'Output JSON report')
  .option('--dry-run', 'Force validate_only=true for any mutate step')
  .option('--push-bq', 'Push generated assets, responses & event logs to BigQuery via gcloud after run')
  .action(async (agentId, opts) => {
    const toolReg = createToolRegistry();
    const agentReg = await createAgentRegistryWithSynthesized();
    const agent = agentReg.get(agentId);
    if (!agent) {
      console.error(chalk.red(`Unknown agent "${agentId}". Run "ads-multi-agent-system agents" to see valid IDs.`));
      process.exit(1);
    }
    const cfg = getConfig();
    await agent.run(toolReg, {
      customerId: normalizeCustomerId(opts.customerId || cfg.customerId),
      loginCustomerId: cfg.loginCustomerId,
      dateRange: opts.dateRange,
      campaignId: opts.campaignId,
      existingAgentIds: agentReg.list().map((a) => a.id),
      nonInteractive: Boolean(opts.nonInteractive || opts.json),
      json: Boolean(opts.json),
      dryRunOnly: Boolean(opts.dryRun)
    });
    if (opts.pushBq || (cfg.bigQuery?.enabled && cfg.bigQuery?.autoPushOnRun)) {
      const exporter = new GcloudBigQueryExporter(cfg.bigQuery);
      const bqRes = await exporter.pushAll({ triggerMode: 'AUTO_RUN', dryRun: Boolean(opts.dryRun) });
      if (!opts.json) {
        console.log(chalk.green(`✔ BigQuery Auto-Push (${bqRes.projectId}.${bqRes.datasetId}): ${bqRes.totalRows} rows synced.`));
      }
    }
  });

program
  .command('bq-setup')
  .description('Configure optional Google Cloud BigQuery export (Prerequisite: Google Cloud SDK / gcloud)')
  .action(async () => {
    const cfg = getConfig();
    const pre = checkGcloudPrerequisite({ gcloudAccount: cfg.bigQuery?.gcloudAccount });
    console.log(chalk.bold.cyan('\n=== ads-multi-agent-system — Optional BigQuery Setup (gcloud SDK) ===\n'));
    console.log(`  Google Cloud SDK: ${pre.installed ? chalk.green(pre.version) : chalk.red('NOT INSTALLED')}`);
    console.log(`  Active Account:   ${pre.authenticated ? chalk.green(pre.account) : chalk.yellow('NOT LOGGED IN')}`);
    if (!pre.ready) {
      console.log(chalk.yellow('\nPlease install/authenticate Google Cloud SDK first:'));
      pre.instructions.forEach((l) => console.log(chalk.gray(`  ${l}`)));
      console.log('');
    }
    const enabled = await confirm({ message: 'Enable optional BigQuery sync for generated assets, responses & event logs?', default: true });
    const projectId = await input({ message: 'GCP Project ID:', default: cfg.bigQuery?.projectId || pre.defaultProject || '' });
    const datasetId = await input({ message: 'BigQuery Dataset ID (naming convention: swa_ads_mas):', default: cfg.bigQuery?.datasetId || 'swa_ads_mas' });
    const location = await input({ message: 'BigQuery Location (e.g. us-central1 or EU):', default: cfg.bigQuery?.location || 'us-central1' });
    const autoPushOnRun = await confirm({ message: 'Automatically push to BigQuery after CLI agent runs?', default: Boolean(cfg.bigQuery?.autoPushOnRun) });

    saveConfig({
      ...cfg,
      bigQuery: {
        ...(cfg.bigQuery || {}),
        enabled,
        projectId: projectId.trim(),
        datasetId: datasetId.trim() || 'swa_ads_mas',
        location: location.trim() || 'us-central1',
        gcloudAccount: pre.account || cfg.bigQuery?.gcloudAccount || '',
        autoPushOnRun
      }
    });
    console.log(chalk.green('\n✔ BigQuery settings saved to config.json.'));
    if (enabled && pre.ready && projectId.trim()) {
      const initNow = await confirm({ message: 'Provision BigQuery dataset, tables & views now?', default: true });
      if (initNow) {
        const exporter = new GcloudBigQueryExporter({ projectId: projectId.trim(), datasetId: datasetId.trim(), location: location.trim() });
        const prov = await exporter.provisionDataset();
        console.log(chalk.green(`✔ Dataset ${prov.projectId}.${prov.datasetId} (${prov.datasetAction}) | ${prov.tables.length} tables | ${prov.views.length} views ready.\n`));
      }
    }
  });

program
  .command('bq-status')
  .description('Check Google Cloud SDK (gcloud) prerequisite and local BigQuery export payload counts')
  .option('--json', 'Output JSON')
  .action((opts) => {
    const cfg = getConfig();
    const exporter = new GcloudBigQueryExporter(cfg.bigQuery);
    const pre = checkGcloudPrerequisite({ gcloudAccount: exporter.config.gcloudAccount });
    const payloads = exporter.collectLocalPayloads();
    const counts = Object.fromEntries(Object.entries(payloads).map(([k, v]) => [k, v.length]));
    if (opts.json) {
      console.log(JSON.stringify({ prerequisite: pre, config: exporter.config, tablesDefined: MAS_BQ_TABLE_SCHEMAS.length, localRowCounts: counts }, null, 2));
      return;
    }
    console.log(chalk.bold.cyan('\n=== ads-multi-agent-system — BigQuery Sync Status ===\n'));
    console.log(`  gcloud SDK:    ${pre.installed ? chalk.green(pre.version) : chalk.red('NOT INSTALLED')}`);
    console.log(`  gcloud Auth:   ${pre.authenticated ? chalk.green(pre.account) : chalk.yellow('NOT LOGGED IN')}`);
    console.log(`  Target:        ${exporter.config.projectId || pre.defaultProject || '(unset)'}.${exporter.config.datasetId} (${exporter.config.location})`);
    console.log(`  Enabled:       ${exporter.config.enabled ? chalk.green('YES') : chalk.yellow('NO (run "bq-setup" to enable)')}`);
    console.log(chalk.bold.white('\nLocal Records Ready for BigQuery Push:'));
    for (const [tbl, cnt] of Object.entries(counts)) {
      console.log(`  ${tbl.padEnd(34)} -> ${cnt} rows`);
    }
    if (!pre.ready) {
      console.log(chalk.yellow('\nPrerequisite Instructions:'));
      pre.instructions.forEach((l) => console.log(chalk.gray(`  ${l}`)));
    }
    console.log('');
  });

program
  .command('bq-push')
  .description('Push generated AI assets, agent responses, event listener logs & swarm tests to BigQuery via gcloud')
  .option('--project <id>', 'Override GCP Project ID')
  .option('--dataset <id>', 'Override BigQuery Dataset ID')
  .option('--location <loc>', 'Override BigQuery Location')
  .option('--dry-run', 'Preview row counts without writing to BigQuery')
  .action(async (opts) => {
    const cfg = getConfig();
    const exporter = new GcloudBigQueryExporter({
      ...(cfg.bigQuery || {}),
      ...(opts.project ? { projectId: opts.project } : {}),
      ...(opts.dataset ? { datasetId: opts.dataset } : {}),
      ...(opts.location ? { location: opts.location } : {})
    });
    const res = await exporter.pushAll({ triggerMode: 'MANUAL', dryRun: Boolean(opts.dryRun) });
    console.log(chalk.bold.green(`\n✔ BigQuery Push (${opts.dryRun ? 'DRY-RUN' : 'LIVE'}) -> ${res.projectId}.${res.datasetId} (${res.totalRows} rows)`));
    for (const t of res.tables) {
      console.log(`  ${t.target_table.padEnd(34)} -> ${String(t.rows_written).padStart(5)} rows (${t.status})`);
    }
    console.log('');
  });

program
  .command('tools')
  .description('List all 63 registered MCP tools (56 Google Ads + 7 Multi-Agent-System)')
  .option('--category <cat>', 'Filter by ALL, GOOGLE_ADS, MAS, CORE, REPORT, RESEARCH, or MUTATE', 'ALL')
  .option('--json', 'Output JSON')
  .action((opts) => {
    const reg = createToolRegistry();
    const list = reg.list(opts.category);
    if (opts.json) {
      console.log(JSON.stringify(list, null, 2));
      return;
    }
    console.log(chalk.bold.cyan(`\n=== Registered MCP Tools (${list.length}) ===\n`));
    for (const t of list) {
      const tag = t.category === 'MUTATE'
        ? chalk.magenta('[MUTATE]  ')
        : t.category === 'MAS'
          ? chalk.green('[MAS]     ')
          : chalk.blue(`[${t.category}]`.padEnd(10));
      console.log(`${tag} ${chalk.bold.white(t.name.padEnd(34))} ${chalk.gray(t.title)}`);
    }
    console.log('');
  });

program
  .command('call <toolName>')
  .description('Invoke any registered MCP tool directly with JSON args')
  .option('-a, --args <json>', 'JSON object payload', '{}')
  .option('--validate-only', 'Inject validate_only: true if supported')
  .action(async (toolName, opts) => {
    const reg = createToolRegistry();
    const args = JSON.parse(opts.args || '{}');
    if (opts.validateOnly) args.validate_only = true;
    const res = await reg.invoke(toolName, args);
    console.log(JSON.stringify(res, null, 2));
  });

program
  .command('mcp')
  .description('Start the Stdio Model Context Protocol (MCP) server exposing all 63 tools')
  .action(async () => {
    await import('./mcp-server.js');
  });

program
  .command('install-agy')
  .description('Register ads-multi-agent-system MCP server in ~/.gemini/config/mcp_config.json')
  .option('--dry-run', 'Preview mcp_config.json without writing')
  .action((opts) => {
    const outPath = installIntoAntigravity({ dryRun: Boolean(opts.dryRun) });
    if (!opts.dryRun) {
      console.log(chalk.green(`✔ Registered ads-multi-agent-system in ${outPath}`));
    }
  });

program
  .command('uninstall-agy')
  .description('Remove ads-multi-agent-system from ~/.gemini/config/mcp_config.json')
  .action(() => {
    const mcpConfigPath = getAgyMcpConfigPath();
    if (!fs.existsSync(mcpConfigPath)) {
      console.log(chalk.yellow('No mcp_config.json found.'));
      return;
    }
    const json = JSON.parse(fs.readFileSync(mcpConfigPath, 'utf8') || '{}');
    if (json.mcpServers?.['ads-multi-agent-system']) {
      delete json.mcpServers['ads-multi-agent-system'];
      fs.writeFileSync(mcpConfigPath, JSON.stringify(json, null, 2) + '\n', 'utf8');
      console.log(chalk.green(`✔ Removed ads-multi-agent-system from ${mcpConfigPath}`));
    } else {
      console.log(chalk.yellow('ads-multi-agent-system is not currently registered.'));
    }
  });

program
  .action(async () => {
    const toolReg = createToolRegistry();
    await interactiveLauncher(toolReg);
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(chalk.red(`\nError: ${err.message}`));
  process.exit(1);
});
