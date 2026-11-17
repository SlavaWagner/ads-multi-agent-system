import chalk from 'chalk';
import { select, input, confirm } from '@inquirer/prompts';
import { BaseCliAgent, truncStr } from '../BaseCliAgent.js';
import autonomyGatekeeper, { AUTONOMY_TIERS, TIER_DESCRIPTIONS } from '../../mas/AutonomyGatekeeper.js';
import vectorMemory from '../../mas/VectorMemoryStore.js';
import { getDecisions } from '../../memory.js';

export class AutonomyGovernanceAgent extends BaseCliAgent {
  constructor() {
    super({
      id: 'mas-governance',
      name: 'Tiered Autonomy & Episodic Vector Memory Governance',
      group: 'MULTI_AGENT_SYSTEM',
      category: 'Pillars 2 & 5 — Guardrails, Semantic Recall & Audit Ledger',
      description:
        'Configure Tier 0 / Tier 1 / Tier 2 execution guardrails, search 90+ day Episodic Vector Memory (failed metaphors, Walter rejections), and audit decision receipts.',
      pairedTools: ['report_change_history']
    });
  }

  async run(_registry, ctx = {}) {
    this.printBanner(ctx);
    const cid = ctx.customerId || 'default';

    if (ctx.nonInteractive) {
      const summary = {
        policy: autonomyGatekeeper.getPolicy(),
        vectorMemoryStats: vectorMemory.getStats(cid),
        recentDecisions: getDecisions(15),
        recentWalterRejections: vectorMemory.listEntries({ customerId: cid, type: 'walter_rejection', limit: 10 })
      };
      if (ctx.json) console.log(JSON.stringify(summary, null, 2));
      return summary;
    }

    let keepRunning = true;
    while (keepRunning) {
      const policy = autonomyGatekeeper.getPolicy();
      const memStats = vectorMemory.getStats(cid);

      console.log(chalk.cyan(`Active Tier: ${chalk.bold.yellow(TIER_DESCRIPTIONS[policy.tier]?.label || policy.tier)}`));
      console.log(
        chalk.gray(
          `Guardrails -> MaxMutations/Cycle: ${policy.guardrails.maxMutationsPerCycle} | MaxBudgetDelta: ${policy.guardrails.maxBudgetShiftPct}% | MinImprBeforePause: ${policy.guardrails.minImpressionsBeforePause}`
        )
      );
      console.log(
        chalk.gray(
          `Vector Memory -> Entries: ${memStats.totalEntries} | Walter Rejections: ${memStats.walterRejectionsCount} | 90d+ Historical: ${memStats.olderThan90Days}\n`
        )
      );

      const action = await select({
        message: 'Governance & Memory Action:',
        choices: [
          { name: '1) Switch Autonomy Tier (Tier 0 Audit / Tier 1 Staged PAUSED / Tier 2 Micro-Autonomy)', value: 'set_tier' },
          { name: '2) Semantic Vector Search across Episodic Memory & 90d+ History', value: 'search_vec' },
          { name: '3) Inspect Angles Rejected by Walter (The Skeptic)', value: 'walter_log' },
          { name: '4) Inspect Immutable Mutation & Tier Decision Log', value: 'decisions' },
          { name: '5) Back', value: 'exit' }
        ]
      });

      if (action === 'exit') {
        keepRunning = false;
        break;
      }

      if (action === 'set_tier') {
        const nextTier = await select({
          message: 'Select Autonomy Tier:',
          choices: [
            { name: TIER_DESCRIPTIONS.TIER_0.label, value: AUTONOMY_TIERS.TIER_0 },
            { name: TIER_DESCRIPTIONS.TIER_1.label, value: AUTONOMY_TIERS.TIER_1 },
            { name: TIER_DESCRIPTIONS.TIER_2.label, value: AUTONOMY_TIERS.TIER_2 }
          ],
          default: policy.tier
        });

        if (nextTier === AUTONOMY_TIERS.TIER_2) {
          const ok = await confirm({
            message: 'Authorize Tier 2 (allows auto-pausing fatigued ads & enabling Swarm-tested winners within guardrails)?',
            default: false
          });
          if (ok) {
            const approver = await input({ message: 'Approver name / handle:', default: 'operator' });
            autonomyGatekeeper.authorizeTier2({ approvedBy: approver });
            console.log(chalk.green('✔ TIER_2 authorized and persisted.'));
          }
        } else {
          autonomyGatekeeper.setTier(nextTier);
          console.log(chalk.green(`✔ Switched policy to ${nextTier}.`));
        }
      }

      if (action === 'search_vec') {
        const query = await input({ message: 'Semantic query (e.g. "instant ROI metaphor for B2B" or "valuation"):' });
        const matches = vectorMemory.searchSemantic({ customerId: cid, queryText: query, topK: 8, minSimilarity: 0.05 });
        this.printTable(
          ['Similarity', 'Type', 'Age (d)', 'Summary'],
          matches.map((m) => [m.similarity.toFixed(3), m.type, m.ageDays, truncStr(m.text, 64)]),
          { title: 'Semantic Vector Memory Matches' }
        );
      }

      if (action === 'walter_log') {
        const walterEntries = vectorMemory.listEntries({ customerId: cid, type: 'walter_rejection', limit: 20 });
        this.printTable(
          ['Angle', 'Count', 'Score', 'Reason'],
          walterEntries.map((e) => [
            truncStr(e.metadata?.angleName, 28),
            e.metadata?.rejectionCount || 1,
            e.metadata?.walterScore,
            truncStr(e.metadata?.reason, 46)
          ]),
          { title: 'Angles Repeatedly Rejected by Walter (The Skeptic)' }
        );
      }

      if (action === 'decisions') {
        const decs = getDecisions(15);
        this.printTable(
          ['Time', 'Tier', 'Tool', 'DryRun', 'Title'],
          decs.map((d) => [d.timestamp.slice(0, 19), d.tier || 'N/A', d.toolName, String(d.dryRun), truncStr(d.summaryTitle, 38)]),
          { title: 'Decision & Mutation Audit Trail' }
        );
      }
    }
  }
}
