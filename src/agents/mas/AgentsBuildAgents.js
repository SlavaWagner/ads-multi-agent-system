import fs from 'fs';
import chalk from 'chalk';
import { select, input, confirm } from '@inquirer/prompts';
import { BaseCliAgent, truncStr } from '../BaseCliAgent.js';
import SelfBuilderEngine from '../../mas/SelfBuilderEngine.js';

export class AgentsBuildAgents extends BaseCliAgent {
  constructor() {
    super({
      id: 'agents-build-agents',
      name: 'Self-Replicating Meta-Agent (agents-build-agents)',
      group: 'MULTI_AGENT_SYSTEM',
      category: 'Meta-Intelligence — Self-Replicating & Market-Trend Driven Agent Swarm',
      description:
        'Detects extreme-leverage bottlenecks in Google Ads telemetry, researches daily Google Search/Trends for cutting-edge workflows, designs & sandbox-validates new ESM CLI Agents into staging/, and dispatches Human-in-the-Loop Activation Proposals.',
      pairedTools: [
        'report_campaigns',
        'report_search_terms',
        'report_ads',
        'report_keywords',
        'report_asset_groups',
        'report_locations',
        'get_gaql_field_metadata'
      ]
    });
  }

  async run(registry, ctx = {}) {
    this.printBanner(ctx);
    const cid = ctx.customerId || 'default';
    const existingAgentIds = Array.isArray(ctx.existingAgentIds) ? ctx.existingAgentIds : [];

    const cycleReport = await SelfBuilderEngine.runSelfReplicationCycle(registry, {
      customerId: cid,
      loginCustomerId: ctx.loginCustomerId,
      existingAgentIds,
      leverageThreshold: Number(ctx.leverageThreshold ?? 68),
      skipNetworkTrends: Boolean(ctx.skipNetworkTrends)
    });

    this.saveArtifact(cycleReport, Boolean(ctx.json));

    if (ctx.json) {
      console.log(JSON.stringify(cycleReport, null, 2));
      return cycleReport;
    }

    console.log(chalk.cyan(`Daily Market Trend Source: ${chalk.bold(cycleReport.trendSourceMode)} (${cycleReport.trendsDiscovered.length} trend signal(s))`));
    this.printTable(
      ['Archetype', 'Proposed Agent ID', 'Leverage', 'Estimated Impact'],
      cycleReport.opportunitiesEvaluated.map((o) => [
        o.archetype,
        o.suggestedAgentId,
        `${o.leverageScore}/100`,
        truncStr(o.estimatedImpact, 52)
      ]),
      { title: 'Evaluated Extreme-Leverage Opportunities' }
    );

    if (cycleReport.newProposalsCreated.length) {
      console.log(
        chalk.bold.yellow(
          `\n✔ Staged ${cycleReport.newProposalsCreated.length} new Self-Built Agent Proposal(s) awaiting Human-in-the-Loop approval!`
        )
      );
      for (const prop of cycleReport.newProposalsCreated) {
        console.log(chalk.white(`  - [${prop.proposalId}] ${prop.agentId} (Leverage: ${prop.leverageScore}/100)`));
        console.log(chalk.gray(`    Trend Basis: ${prop.marketTrendBasis?.title || 'Account Telemetry'}`));
        console.log(chalk.gray(`    Staging File: ${prop.stagingPath}`));
      }
    } else {
      console.log(chalk.gray('No unbuilt extreme-leverage opportunities crossed synthesis threshold right now.'));
    }

    if (ctx.nonInteractive) return cycleReport;

    const pending = SelfBuilderEngine.listProposals('PENDING_APPROVAL');
    if (pending.length) {
      const manage = await confirm({
        message: `Review ${pending.length} pending Self-Built Agent proposal(s) for Activation now?`,
        default: true
      });
      if (manage) {
        const pickedId = await select({
          message: 'Select proposal to inspect/activate:',
          choices: [
            ...pending.map((p) => ({
              name: `[${p.proposalId}] ${p.agentId} (${p.leverageScore}/100) — ${truncStr(p.estimatedImpact, 42)}`,
              value: p.proposalId
            })),
            { name: 'Defer for later', value: '__DEFER__' }
          ]
        });

        if (pickedId !== '__DEFER__') {
          const prop = pending.find((p) => p.proposalId === pickedId);
          if (fs.existsSync(prop.stagingPath)) {
            console.log(chalk.gray('\n--- Synthesized Code Preview (First 30 lines) ---'));
            console.log(fs.readFileSync(prop.stagingPath, 'utf8').split('\n').slice(0, 30).join('\n'));
            console.log(chalk.gray('-------------------------------------------------\n'));
          }

          const decision = await select({
            message: `Activation decision for ${prop.agentId}:`,
            choices: [
              { name: 'Approve & Mount into Active Agent Registry', value: 'approve' },
              { name: 'Reject Proposal (record self-improvement feedback)', value: 'reject' },
              { name: 'Keep Staged Pending', value: 'skip' }
            ]
          });

          if (decision === 'approve') {
            const registeredTools = new Set(registry.list().map((t) => t.name));
            const activated = SelfBuilderEngine.approveProposal(pickedId, {
              approvedBy: 'antigravity-operator',
              registeredToolNames: registeredTools
            });
            console.log(chalk.bold.green(`✔ Approved & promoted to: ${activated.activePath}`));
          } else if (decision === 'reject') {
            const reason = await input({ message: 'Rejection reason (teaches Meta-Agent):', default: 'Not needed yet' });
            SelfBuilderEngine.rejectProposal(pickedId, { reason });
            console.log(chalk.yellow('✔ Rejected & logged into Self-Improvement Vector Memory.'));
          }
        }
      }
    }

    return cycleReport;
  }
}
