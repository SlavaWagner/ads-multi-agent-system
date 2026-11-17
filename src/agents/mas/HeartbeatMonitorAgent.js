import chalk from 'chalk';
import { BaseCliAgent, truncStr } from '../BaseCliAgent.js';
import PerceptionEngine from '../../mas/PerceptionEngine.js';

export class HeartbeatMonitorAgent extends BaseCliAgent {
  constructor() {
    super({
      id: 'mas-heartbeat',
      name: 'Multi-Agent-System Perception Engine & Heartbeat Monitor',
      group: 'MULTI_AGENT_SYSTEM',
      category: 'Pillar 1 — Permanent Telemetry & Continuous Audit Loop',
      description:
        'Permanently monitors Change History, Creative Fatigue, Rising CPA, Budget/Rank Impression Share losses, Z-score anomalies, and all 11 Strategies — executing within Tier 0/1/2 Guardrails.',
      pairedTools: [
        'report_change_history',
        'report_campaigns',
        'report_ad_groups',
        'report_ads',
        'report_assets',
        'report_impression_share',
        'report_locations',
        'report_conversion_actions',
        'report_asset_groups',
        'report_audiences',
        'update_entity_status'
      ]
    });
  }

  async run(registry, ctx = {}) {
    this.printBanner(ctx);
    const cid = ctx.customerId || 'default';
    const watch = Boolean(ctx.watch);
    const intervalSec = Math.max(15, Number(ctx.intervalSec || 60));

    let running = true;
    const stopHandler = () => {
      running = false;
    };
    if (watch) {
      process.once('SIGINT', stopHandler);
    }

    let lastReport = null;
    let cycle = 0;

    do {
      cycle += 1;
      if (!ctx.json) {
        console.log(chalk.cyan(`[Heartbeat Cycle #${cycle}] Scanning Google Ads telemetry & 11 Strategies for ${cid}...`));
      }

      const report = await PerceptionEngine.runAuditCycle(registry, {
        customerId: cid,
        loginCustomerId: ctx.loginCustomerId,
        dateRange: ctx.dateRange || 'LAST_30_DAYS',
        triggerTierActions: ctx.triggerTierActions !== false,
        dryRunOnly: Boolean(ctx.dryRunOnly)
      });

      lastReport = report;
      this.saveArtifact(report, Boolean(ctx.json));

      if (ctx.json) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(
          chalk.white(
            `  Tier: ${chalk.bold.yellow(report.activeTier)} | Compliance: ${chalk.bold.green(
              report.elevenStrategiesAudit.overallComplianceScore + '/100'
            )} | New Changes: ${report.telemetrySummary.newChangeEventsDetected} | Events: ${report.eventsDetected.length} | Fatigued Ads: ${report.fatiguedAds.length}`
          )
        );

        if (report.eventsDetected.length) {
          this.printTable(
            ['Severity', 'Type', 'Detail', 'Recommended Agent'],
            report.eventsDetected.map((e) => [
              e.severity,
              e.type,
              truncStr(e.detail, 54),
              e.recommendedAgent
            ]),
            { maxRows: 12, title: 'Detected Account Events & Signals' }
          );
        }

        if (report.tierActionsExecuted.length) {
          this.printTable(
            ['Tier', 'Action', 'Details'],
            report.tierActionsExecuted.map((a) => [
              a.tier,
              a.action,
              truncStr(a.reason || a.adId || a.error || 'Executed', 58)
            ]),
            { title: 'Tiered Autonomy Dispatch Log' }
          );
        }
      }

      if (!watch || !running) break;
      if (!ctx.json) {
        console.log(chalk.gray(`Sleeping ${intervalSec}s until next Heartbeat poll (Ctrl+C to stop)...\n`));
      }
      await new Promise((resolve) => setTimeout(resolve, intervalSec * 1000));
    } while (running);

    if (watch) {
      process.removeListener('SIGINT', stopHandler);
    }
    return lastReport;
  }
}
