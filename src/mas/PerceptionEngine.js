import { syncChangeEventsToLedger, recordDecision } from '../memory.js';
import vectorMemory from './VectorMemoryStore.js';
import autonomyGatekeeper, { AUTONOMY_TIERS } from './AutonomyGatekeeper.js';
import ElevenStrategiesAuditor from './ElevenStrategiesAuditor.js';
import swarmEngine from './SwarmEngine.js';

function mean(arr) {
  if (!arr.length) return 0;
  return arr.reduce((a, b) => a + b, 0) / arr.length;
}

function stdDev(arr) {
  if (arr.length < 2) return 0;
  const avg = mean(arr);
  const sq = arr.map((x) => (x - avg) ** 2);
  return Math.sqrt(sq.reduce((a, b) => a + b, 0) / arr.length);
}

/**
 * Perception Engine & Heartbeat (Pillar 1):
 * Permanent Telemetry & Audit Loop sitting between the operator and Google Ads API.
 * Detects Change Events, Creative Fatigue, Rising CPA, Budget Exhaustion, Impression Share Losses,
 * Z-Score Anomalies, and 11-Strategy Gaps; dispatches actions under Tier 0 / Tier 1 / Tier 2 Guardrails.
 */
export class PerceptionEngine {
  static async runAuditCycle(
    registry,
    {
      customerId = 'default',
      loginCustomerId = '',
      dateRange = 'LAST_30_DAYS',
      triggerTierActions = true,
      dryRunOnly = false
    } = {}
  ) {
    const common = { customer_id: customerId, login_customer_id: loginCustomerId };

    // 1. Collect multi-table telemetry concurrently via MCP Tool Registry
    const [
      changeRes,
      campRes,
      agRes,
      adsRes,
      assetsRes,
      isRes,
      locRes,
      convRes,
      pmaxRes,
      audRes
    ] = await Promise.all([
      registry.invoke('report_change_history', { ...common, days_back: 7, limit: 100 }).catch(() => ({ results: [] })),
      registry.invoke('report_campaigns', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] })),
      registry.invoke('report_ad_groups', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] })),
      registry.invoke('report_ads', { ...common, date_range: dateRange, limit: 150 }).catch(() => ({ results: [] })),
      registry.invoke('report_assets', { ...common, date_range: dateRange, limit: 150 }).catch(() => ({ results: [] })),
      registry.invoke('report_impression_share', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] })),
      registry.invoke('report_locations', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] })),
      registry.invoke('report_conversion_actions', { ...common }).catch(() => ({ results: [] })),
      registry.invoke('report_asset_groups', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] })),
      registry.invoke('report_audiences', { ...common, date_range: dateRange, limit: 100 }).catch(() => ({ results: [] }))
    ]);

    const campaigns = campRes.results || [];
    const adGroups = agRes.results || [];
    const ads = adsRes.results || [];
    const assets = assetsRes.results || [];
    const isRows = isRes.results || [];

    // 2. Sync Google Ads Change History & index newly seen changes in Vector Memory
    const changeSync = syncChangeEventsToLedger(customerId, changeRes.results || []);
    for (const ev of changeSync.newEvents.slice(0, 15)) {
      vectorMemory.upsertSync({
        customerId,
        type: 'change_event',
        text: `Change ${ev.operation} on ${ev.resourceType} (${ev.resourceName}) by ${ev.userEmail || 'unknown'} fields=${(ev.changedFields || []).join(',')}`,
        metadata: ev,
        timestamp: ev.changeDateTime || new Date().toISOString()
      });
    }

    // 3. Detect Account Anomalies, Fatigue, Rising CPA & Budget/Rank IS Loss
    const events = [];
    const campaignCpas = [];
    const adCtrs = [];

    for (const c of campaigns) {
      const m = c.metrics || {};
      const cost = Number(c.computed?.cost ?? (m.costMicros || 0) / 1e6);
      const conv = Number(m.conversions || 0);
      const cpa = conv > 0 ? cost / conv : (cost > 0 ? cost : 0);
      if (cost > 0) campaignCpas.push(cpa);
    }

    const medianCpa = mean(campaignCpas) || 50;
    const cpaStd = stdDev(campaignCpas) || Math.max(10, medianCpa * 0.25);

    for (const c of campaigns) {
      const camp = c.campaign || {};
      const m = c.metrics || {};
      const cost = Number(c.computed?.cost ?? (m.costMicros || 0) / 1e6);
      const conv = Number(m.conversions || 0);
      const cpa = conv > 0 ? cost / conv : cost;
      const budgetLostIs = Number(m.searchBudgetLostImpressionShare || 0);
      const rankLostIs = Number(m.searchRankLostImpressionShare || 0);

      if (budgetLostIs >= 0.15 && conv > 0) {
        events.push({
          type: 'BUDGET_EXHAUSTION',
          severity: budgetLostIs >= 0.3 ? 'HIGH' : 'MEDIUM',
          campaignId: camp.id,
          campaignName: camp.name,
          metricValue: Number((budgetLostIs * 100).toFixed(1)),
          detail: `Campaign "${camp.name}" losing ${(budgetLostIs * 100).toFixed(1)}% Impression Share due to budget exhaustion while converting (${conv} conv).`,
          recommendedAgent: 'rd-budget-scaling'
        });
      }

      if (rankLostIs >= 0.25) {
        events.push({
          type: 'RANK_IMPRESSION_SHARE_LOSS',
          severity: rankLostIs >= 0.45 ? 'HIGH' : 'MEDIUM',
          campaignId: camp.id,
          campaignName: camp.name,
          metricValue: Number((rankLostIs * 100).toFixed(1)),
          detail: `Campaign "${camp.name}" losing ${(rankLostIs * 100).toFixed(1)}% Search Rank IS (Ad Strength / Quality Score / Bid constraint).`,
          recommendedAgent: 'rd-asset-intelligence'
        });
      }

      const zCpa = cpaStd > 0 ? (cpa - medianCpa) / cpaStd : 0;
      if (cost > 80 && (cpa > medianCpa * 1.35 || zCpa >= 1.8)) {
        events.push({
          type: 'RISING_CPA',
          severity: zCpa >= 2.2 ? 'CRITICAL' : 'HIGH',
          campaignId: camp.id,
          campaignName: camp.name,
          metricValue: Number(cpa.toFixed(2)),
          detail: `Campaign "${camp.name}" CPA (€${cpa.toFixed(2)}) spiked vs account baseline (€${medianCpa.toFixed(2)}, z=${zCpa.toFixed(2)}).`,
          recommendedAgent: 'rd-anomaly-health'
        });
      }
    }

    // Impression Share dedicated report scan (if report_impression_share carried distinct rows)
    for (const row of isRows) {
      const m = row.metrics || {};
      const bLost = Number(m.searchBudgetLostImpressionShare || 0);
      if (bLost >= 0.25 && !events.some((e) => e.type === 'BUDGET_EXHAUSTION' && String(e.campaignId) === String(row.campaign?.id))) {
        events.push({
          type: 'BUDGET_EXHAUSTION',
          severity: 'HIGH',
          campaignId: row.campaign?.id,
          campaignName: row.campaign?.name,
          metricValue: Number((bLost * 100).toFixed(1)),
          detail: `Search IS report: "${row.campaign?.name}" losing ${(bLost * 100).toFixed(1)}% IS due to budget cap.`,
          recommendedAgent: 'rd-budget-scaling'
        });
      }
    }

    // Creative Fatigue detection across active RSAs
    for (const row of ads) {
      const impr = Number(row.metrics?.impressions || 0);
      const clicks = Number(row.metrics?.clicks || 0);
      if (impr >= 100) {
        adCtrs.push((clicks / impr) * 100);
      }
    }
    const avgAdCtr = mean(adCtrs) || 4.0;
    const fatiguedAds = [];
    const swarmCandidateAds = [];

    for (const row of ads) {
      const ad = row.adGroupAd?.ad || {};
      const ag = row.adGroup || {};
      const camp = row.campaign || {};
      const status = row.adGroupAd?.status;
      const impr = Number(row.metrics?.impressions || 0);
      const clicks = Number(row.metrics?.clicks || 0);
      const ctr = impr > 0 ? (clicks / impr) * 100 : 0;
      const adStrength = row.adGroupAd?.adStrength;

      if (status === 'ENABLED' && impr >= 250) {
        const ctrDropPct = avgAdCtr > 0 ? ((avgAdCtr - ctr) / avgAdCtr) * 100 : 0;
        if (ctrDropPct >= 25 || adStrength === 'POOR') {
          const item = {
            adId: ad.id,
            adGroupId: ag.id,
            adGroupResource: row.adGroup?.resourceName || `customers/${customerId}/adGroups/${ag.id}`,
            adGroupAdResource: row.adGroupAd?.resourceName || `customers/${customerId}/adGroupAds/${ag.id}~${ad.id}`,
            campaignId: camp.id,
            campaignName: camp.name,
            impressions: impr,
            clicks,
            ctrPercent: Number(ctr.toFixed(2)),
            ctrDropPct: Number(Math.max(0, ctrDropPct).toFixed(1)),
            adStrength
          };
          fatiguedAds.push(item);
          events.push({
            type: 'CREATIVE_FATIGUE',
            severity: ctrDropPct >= 40 ? 'CRITICAL' : 'HIGH',
            campaignId: camp.id,
            adGroupId: ag.id,
            adId: ad.id,
            detail: `Fatigued ad ${ad.id} (AdGroup ${ag.id}): CTR ${item.ctrPercent}% (${item.ctrDropPct}% below ${avgAdCtr.toFixed(2)}% peer mean, ${impr} impr).`,
            recommendedAgent: 'mas-swarm-preproduce'
          });
        }
      } else if (status === 'PAUSED') {
        // Check if this PAUSED ad matches a high-scoring Swarm prediction ready for Tier 2 activation
        const matchingPred = swarmEngine.getPredictions(100).find(
          (p) => (p.adId && String(p.adId) === String(ad.id)) || (p.adGroupId && String(p.adGroupId) === String(ag.id) && p.weightedScore >= 7.5)
        );
        if (matchingPred) {
          swarmCandidateAds.push({
            adId: ad.id,
            adGroupId: ag.id,
            campaignId: camp.id,
            adGroupAdResource: row.adGroupAd?.resourceName || `customers/${customerId}/adGroupAds/${ag.id}~${ad.id}`,
            prediction: matchingPred
          });
        }
      }
    }

    // 4. Continuous 11-Strategy Audit
    const strategyAudit = ElevenStrategiesAuditor.audit({
      customerId,
      campaigns,
      adGroups,
      ads,
      assets,
      conversions: convRes.results || [],
      locations: locRes.results || [],
      assetGroups: pmaxRes.results || [],
      audiences: audRes.results || []
    });

    for (const weak of strategyAudit.strategies.filter((s) => s.status === 'MISSING_GAP')) {
      events.push({
        type: 'STRATEGY_GAP',
        severity: 'MEDIUM',
        strategyId: weak.id,
        detail: `Strategy #${weak.number} (${weak.name}) scored ${weak.score}/100: ${weak.actionBrief}`,
        recommendedAgent: weak.recommendedAgent
      });
    }

    // 5. Tiered Autonomy Dispatch
    const policy = autonomyGatekeeper.getPolicy();
    const tierActions = [];
    let mutationsUsed = 0;

    if (triggerTierActions) {
      if (policy.tier === AUTONOMY_TIERS.TIER_0) {
        tierActions.push({
          tier: policy.tier,
          action: 'EMIT_ACTION_BRIEF_ONLY',
          reason: 'Read-Only Audit Mode active: no API writes attempted.',
          briefCount: events.length
        });
      } else if (policy.tier === AUTONOMY_TIERS.TIER_2) {
        // Tier 2: Supervised Micro-Autonomy -> pause verified fatigued ads & activate Swarm-tested winners
        for (const fat of fatiguedAds) {
          const auth = autonomyGatekeeper.authorizeMutation({
            actionType: 'PAUSE_FATIGUED',
            targetStatus: 'PAUSED',
            campaignId: fat.campaignId,
            impressions: fat.impressions,
            clicks: fat.clicks,
            ctrDropPct: fat.ctrDropPct,
            mutationsUsedInCycle: mutationsUsed
          });

          if (auth.allowed) {
            try {
              if (!dryRunOnly) {
                const res = await registry.invoke('update_entity_status', {
                  customer_id: customerId,
                  login_customer_id: loginCustomerId,
                  entity_type: 'AD_GROUP_AD',
                  resource_names_or_ids: [fat.adGroupAdResource],
                  status: 'PAUSED',
                  validate_only: Boolean(policy.guardrails.requireValidateOnlyFirst)
                });
                let liveRes = res;
                if (policy.guardrails.requireValidateOnlyFirst) {
                  liveRes = await registry.invoke('update_entity_status', {
                    customer_id: customerId,
                    login_customer_id: loginCustomerId,
                    entity_type: 'AD_GROUP_AD',
                    resource_names_or_ids: [fat.adGroupAdResource],
                    status: 'PAUSED',
                    validate_only: false
                  });
                }
                recordDecision({
                  agentId: 'mas-heartbeat',
                  toolName: 'update_entity_status',
                  customerId,
                  tier: AUTONOMY_TIERS.TIER_2,
                  dryRun: false,
                  summaryTitle: `Tier 2 Auto-Pause Fatigued Ad ${fat.adId}`,
                  payload: { entity_type: 'AD_GROUP_AD', resource_names_or_ids: [fat.adGroupAdResource], status: 'PAUSED' },
                  response: liveRes,
                  baselineSnapshot: fat
                });
              }
              mutationsUsed += 1;
              tierActions.push({ tier: 'TIER_2', action: 'PAUSED_FATIGUED_AD', adId: fat.adId, dryRunOnly, decision: auth.decision });
            } catch (err) {
              tierActions.push({ tier: 'TIER_2', action: 'PAUSE_FAILED', adId: fat.adId, error: err.message });
            }
          } else {
            tierActions.push({ tier: 'TIER_2', action: 'GUARDRAIL_BLOCKED_PAUSE', adId: fat.adId, reason: auth.reason });
          }
        }

        for (const win of swarmCandidateAds) {
          const auth = autonomyGatekeeper.authorizeMutation({
            actionType: 'ENABLE_WINNER',
            targetStatus: 'ENABLED',
            campaignId: win.campaignId,
            swarmTestedWinner: true,
            mutationsUsedInCycle: mutationsUsed
          });
          if (auth.allowed) {
            try {
              if (!dryRunOnly) {
                const liveRes = await registry.invoke('update_entity_status', {
                  customer_id: customerId,
                  login_customer_id: loginCustomerId,
                  entity_type: 'AD_GROUP_AD',
                  resource_names_or_ids: [win.adGroupAdResource],
                  status: 'ENABLED',
                  validate_only: false
                });
                recordDecision({
                  agentId: 'mas-heartbeat',
                  toolName: 'update_entity_status',
                  customerId,
                  tier: AUTONOMY_TIERS.TIER_2,
                  dryRun: false,
                  summaryTitle: `Tier 2 Auto-Enable Swarm Winner Ad ${win.adId}`,
                  payload: { entity_type: 'AD_GROUP_AD', resource_names_or_ids: [win.adGroupAdResource], status: 'ENABLED' },
                  response: liveRes,
                  baselineSnapshot: win.prediction
                });
              }
              mutationsUsed += 1;
              tierActions.push({ tier: 'TIER_2', action: 'ACTIVATED_SWARM_WINNER', adId: win.adId, dryRunOnly });
            } catch (err) {
              tierActions.push({ tier: 'TIER_2', action: 'ACTIVATE_FAILED', adId: win.adId, error: err.message });
            }
          } else {
            tierActions.push({ tier: 'TIER_2', action: 'GUARDRAIL_BLOCKED_ENABLE', adId: win.adId, reason: auth.reason });
          }
        }
      } else {
        // Tier 1: Staged Execution -> flag fatigue & queue PAUSED recommendations
        if (fatiguedAds.length) {
          tierActions.push({
            tier: 'TIER_1',
            action: 'RECOMMEND_PAUSED_REPLACEMENT_STAGING',
            reason: `${fatiguedAds.length} fatigued ad(s) detected. Stage PAUSED replacements via mas-swarm-preproduce (Human-in-the-Loop).`,
            fatiguedAdIds: fatiguedAds.map((f) => f.adId)
          });
        }
      }
    }

    // Store compact heartbeat telemetry snapshot in Vector Memory
    vectorMemory.upsertSync({
      customerId,
      type: 'heartbeat_audit',
      text: `Heartbeat audit: compliance=${strategyAudit.overallComplianceScore}/100 events=${events.length} fatigue=${fatiguedAds.length} changeEvents=${changeSync.newEvents.length}`,
      metadata: {
        overallComplianceScore: strategyAudit.overallComplianceScore,
        eventsCount: events.length,
        fatiguedAdsCount: fatiguedAds.length,
        tier: policy.tier
      }
    });

    return {
      auditedAt: new Date().toISOString(),
      customerId,
      activeTier: policy.tier,
      telemetrySummary: {
        campaigns: campaigns.length,
        adGroups: adGroups.length,
        ads: ads.length,
        assets: assets.length,
        newChangeEventsDetected: changeSync.newEvents.length,
        totalTrackedChangeEvents: changeSync.totalTracked
      },
      eventsDetected: events,
      fatiguedAds,
      swarmWinnerCandidates: swarmCandidateAds,
      elevenStrategiesAudit: strategyAudit,
      tierActionsExecuted: tierActions
    };
  }
}

export default PerceptionEngine;
