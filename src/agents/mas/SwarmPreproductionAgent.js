import chalk from 'chalk';
import { select, input, confirm } from '@inquirer/prompts';
import { BaseCliAgent, truncStr } from '../BaseCliAgent.js';
import PreproductionEngine from '../../mas/PreproductionEngine.js';
import swarmEngine from '../../mas/SwarmEngine.js';
import autonomyGatekeeper, { AUTONOMY_TIERS } from '../../mas/AutonomyGatekeeper.js';

export class SwarmPreproductionAgent extends BaseCliAgent {
  constructor() {
    super({
      id: 'mas-swarm-preproduce',
      name: 'Pre-Production & 5-Agent Calibrated Swarm Pipeline',
      group: 'MULTI_AGENT_SYSTEM',
      category: 'Pillar 3 — Unified AI Ads Pipeline + Vector Memory Swarm',
      description:
        'Unifies Landing Page scraping, Semantic Vector Memory recall (Walter veto check), up to 400 English copy variants across 40 angles & 25 hooks, 6-D Decision Matrix, Holt-Winters 30d ETS forecast, 5-Persona weighted Swarm prediction logging, and Tier 1 PAUSED upload.',
      pairedTools: [
        'report_campaigns',
        'report_ads',
        'report_asset_groups',
        'create_ad',
        'create_asset_group',
        'create_and_upload_asset'
      ]
    });
  }

  async run(registry, ctx = {}) {
    this.printBanner(ctx);
    const cid = ctx.customerId || 'default';

    let theme = ctx.theme || 'B2B Lead Generation & Google Ads Audit';
    let offer = ctx.offer || 'Free 48-Hour Account Audit';
    let track = (ctx.track || 'RSA').toUpperCase();
    let finalUrl = ctx.url || '';
    let count = Number(ctx.count || 120);
    let targetAudience = ctx.targetAudience || 'B2B Growth Leaders';

    if (!ctx.nonInteractive) {
      theme = await input({ message: 'Campaign Theme / Focus Topic:', default: theme });
      offer = await input({ message: 'Core Offer / Value Proposition:', default: offer });
      track = await select({
        message: 'Target Campaign Track:',
        choices: [
          { name: 'Responsive Search Ads (RSA)', value: 'RSA' },
          { name: 'Performance Max (Asset Group)', value: 'PMAX' }
        ],
        default: track
      });
      finalUrl = await input({ message: 'Landing Page URL (optional https://... for live scrape):', default: finalUrl });
      targetAudience = await input({ message: 'Target Audience Segment (for Episodic Memory matching):', default: targetAudience });
      count = Number(await input({ message: 'Variants to pre-produce (10-400):', default: String(count) })) || 120;
    }

    // Fetch live baseline metrics if available from Google Ads
    let baseline = { ctrPercent: 4.8, cpcEuro: 3.1, cplEuro: 49.0 };
    try {
      const campsRes = await this.invoke(registry, 'report_campaigns', { date_range: 'LAST_30_DAYS', limit: 25 }, ctx);
      const camps = campsRes.results || [];
      if (camps.length) {
        const totImpr = camps.reduce((s, r) => s + Number(r.metrics?.impressions || 0), 0);
        const totClicks = camps.reduce((s, r) => s + Number(r.metrics?.clicks || 0), 0);
        const totConv = camps.reduce((s, r) => s + Number(r.metrics?.conversions || 0), 0);
        const totCost = camps.reduce((s, r) => s + Number(r.computed?.cost ?? (r.metrics?.costMicros || 0) / 1e6), 0);
        if (totImpr > 0 && totClicks > 0) {
          baseline = {
            ctrPercent: Number(((totClicks / totImpr) * 100).toFixed(2)),
            cpcEuro: Number((totCost / totClicks).toFixed(2)),
            cplEuro: totConv > 0 ? Number((totCost / totConv).toFixed(2)) : 52.0
          };
        }
      }
    } catch {
      // keep clean baseline if API not reachable or empty
    }

    const report = await PreproductionEngine.runPipeline({
      customerId: cid,
      theme,
      offer,
      finalUrl,
      track,
      count,
      targetAudience,
      baseline,
      runSwarm: true,
      useLiveLlm: Boolean(ctx.useLiveLlm)
    });

    this.saveArtifact(report, Boolean(ctx.json));

    const winner = report.swarmPredictiveReport?.winner;
    let recordedPrediction = null;
    if (winner) {
      recordedPrediction = swarmEngine.recordPrediction({
        customerId: cid,
        campaignId: ctx.campaignId || null,
        adGroupId: ctx.adGroupId || null,
        candidateId: winner.candidateId,
        angleName: winner.angleName,
        framework: winner.framework,
        targetAudience,
        predictedCtrPercent: winner.swarmSummary.projectedMetrics.ctrPercent,
        predictedCplEuro: winner.swarmSummary.projectedMetrics.costPerLeadEuro,
        predictedCpcEuro: winner.swarmSummary.projectedMetrics.cpcEuro,
        weightedScore: winner.swarmSummary.weightedScore,
        personaScores: winner.personaScores,
        weightsSnapshot: report.swarmPredictiveReport.weightsUsed,
        headlinesSample: winner.headlines
      });
      report.recordedPredictionId = recordedPrediction.id;
    }

    if (ctx.json) {
      console.log(JSON.stringify(report, null, 2));
      return report;
    }

    console.log(chalk.bold.green(`\n=== PRE-PRODUCTION COMPLETE: ${report.totalVariantsProduced} VARIANTS GRADED ===`));
    console.log(`  Grades -> A: ${report.gradeCounts.A} | B: ${report.gradeCounts.B} | C: ${report.gradeCounts.C} | D: ${report.gradeCounts.D}`);

    if (report.etsForecast?.aggregatedForecast) {
      const agg = report.etsForecast.aggregatedForecast;
      console.log(
        chalk.cyan(
          `  30d ETS Forecast -> Avg CTR: ${agg.avgProjectedCtrPercent}% | Avg CPL: €${agg.avgProjectedCpl} | Projected Conv: ${agg.totalProjectedConversions}`
        )
      );
    }

    if (winner) {
      console.log(chalk.bold.magenta(`\n[SWARM WINNER] ${winner.candidateId}: ${winner.angleName}`));
      console.log(
        `  Weighted Swarm Score: ${winner.swarmSummary.weightedScore}/10 | Approval: ${winner.swarmSummary.approvalRatePercent}% | Walter Verdict: ${winner.swarmSummary.walterVerdict}`
      );
      console.log(
        `  Predicted CTR: ${winner.swarmSummary.projectedMetrics.ctrPercent}% | Predicted CPL: €${winner.swarmSummary.projectedMetrics.costPerLeadEuro} (Logged as ${recordedPrediction.id} for 14-day Calibration)`
      );
      this.printTable(
        ['Persona', 'Weight', 'Score', 'Statement'],
        winner.personaStatements.map((p) => [
          p.personaName,
          p.weight.toFixed(2),
          `${p.score}/10`,
          truncStr(p.statement, 56)
        ]),
        { title: '5-Persona Council Breakdown (Calibrated Weights)' }
      );
    }

    if (!ctx.nonInteractive && winner) {
      const policy = autonomyGatekeeper.getPolicy();
      if (policy.tier === AUTONOMY_TIERS.TIER_0) {
        console.log(chalk.yellow('Tier 0 (Read-Only Audit) active — winner logged as Action Brief only.'));
      } else {
        const shouldStage = await confirm({
          message: `Stage winning ${track} creative as PAUSED in Google Ads now (validate_only first)?`,
          default: false
        });
        if (shouldStage && finalUrl) {
          if (track === 'PMAX') {
            const campaignId = await this.pickCampaign(registry, ctx, { allowAll: false, channelType: 'PERFORMANCE_MAX' });
            if (campaignId) {
              await this.mutate(
                registry,
                {
                  toolName: 'create_asset_group',
                  payload: {
                    campaign_id: campaignId,
                    name: `${winner.candidateId}-${winner.angleIndex}`.slice(0, 40),
                    status: 'PAUSED',
                    final_urls: [finalUrl],
                    search_themes: winner.headlines.slice(0, 10)
                  },
                  summaryTitle: `Stage PAUSED PMax Asset Group (${winner.candidateId})`,
                  summaryLines: [`Campaign: ${campaignId}`, `URL: ${finalUrl}`, `Swarm Pred ID: ${recordedPrediction?.id}`]
                },
                ctx
              );
            }
          } else {
            const adGroupId = await this.pickAdGroup(registry, ctx, { allowAll: false });
            if (adGroupId) {
              await this.mutate(
                registry,
                {
                  toolName: 'create_ad',
                  payload: {
                    ad_group_id: adGroupId,
                    ad_type: 'RESPONSIVE_SEARCH_AD',
                    status: 'PAUSED',
                    final_urls: [finalUrl],
                    headlines: winner.headlines.slice(0, 15),
                    descriptions: winner.descriptions.slice(0, 4)
                  },
                  summaryTitle: `Stage PAUSED Swarm Winner RSA (${winner.candidateId})`,
                  summaryLines: [`AdGroup: ${adGroupId}`, `URL: ${finalUrl}`, `Swarm Pred ID: ${recordedPrediction?.id}`]
                },
                ctx
              );
            }
          }
        }
      }
    }

    return report;
  }
}
