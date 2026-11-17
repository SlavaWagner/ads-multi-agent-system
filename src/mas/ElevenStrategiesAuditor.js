import { getAngleKnowledgeBase } from '../memory.js';
import vectorMemory from './VectorMemoryStore.js';

export const ELEVEN_STRATEGIES = [
  {
    id: '01-conversion-value-hierarchy',
    number: 1,
    name: 'Conversion Value Hierarchy (Hockey-Stick Pyramid)',
    summary: 'Exponentially weighted value stages from Micro Conversions -> Mid-Funnel -> Main Lead -> Offline CRM Deals.',
    recommendedAgent: 'conversion-attribution-agent',
    sopGuidance: [
      'Ensure GA4 micro-conversions (scroll, key clicks), main lead forms, and CRM offline stages (MQL/SQL/Won) carry exponential value ratios.',
      'Use Maximize Conversion Value bidding so Google Ads optimizes toward bottom-funnel deal value rather than shallow lead volume.'
    ]
  },
  {
    id: '02-angles-detection',
    number: 2,
    name: 'Monthly Angles Detection & Competitor Analysis',
    summary: 'Monthly extraction of Customer Pain Points x Solution Frames from search terms, competitors, and landing pages.',
    recommendedAgent: 'rd-angle-discovery',
    sopGuidance: [
      'Refresh creative angles at least every 30 days using search_term_view intent clusters and landing page proof.',
      'Cross-check new angles against Episodic Vector Memory and Walter rejection logs before entering production.'
    ]
  },
  {
    id: '03-ads-frameworks',
    number: 3,
    name: '6-Cluster Ads Frameworks & Scoring Pre-Selection',
    summary: 'Structured variation across Business, Copywriting, Market Sophistication, Lifecycle, Angles, and Sub-Audiences.',
    recommendedAgent: 'mas-swarm-preproduce',
    sopGuidance: [
      'Enforce diversity across all 6 framework clusters and 25 High-Conversion Hooks to prevent repetitive ad fatigue.',
      'Pre-score every variant through the 6-D Decision Matrix (Grades A-D) before paid impression allocation.'
    ]
  },
  {
    id: '04-massen-asset-testing',
    number: 4,
    name: 'Mass Asset Testing per Offer (5-10 Ads x 6 Frameworks)',
    summary: 'Systematic multi-variant creative testing per offer followed by 14-day statistical learning cycles.',
    recommendedAgent: 'rd-asset-testing',
    sopGuidance: [
      'Maintain at least 5 active or staged creative variants across active ad groups and evaluate winners after 14 days.',
      'Promote LOW/underperforming asset replacements using Swarm-approved variants under Tier 1/2 governance.'
    ]
  },
  {
    id: '05-ai-assets-bulk-launch',
    number: 5,
    name: 'AI Assets Bulk Launch (Consolidated Architecture)',
    summary: 'Scalable generation of policy-sanitized RSAs and PMax Asset Groups staged strictly PAUSED before release.',
    recommendedAgent: 'mas-swarm-preproduce',
    sopGuidance: [
      'Avoid fragmented single-keyword/micro campaigns that starve Smart Bidding signal density.',
      'Stage bulk PMax Asset Groups and RSAs as PAUSED with validate_only=true verification.'
    ]
  },
  {
    id: '06-budget-shifting',
    number: 6,
    name: 'Systematic Budget Shifting Across 9 Reporting Levels',
    summary: 'Reallocate daily spend away from high-CPA / capped segments toward lowest-CPL and budget-constrained winners.',
    recommendedAgent: 'rd-budget-scaling',
    sopGuidance: [
      'Inspect Search Budget Lost IS > 15% on profitable campaigns and high-CPA variance across ad groups, locations, schedules, and audiences.',
      'Shift budget in <=20% bounded steps to protect Smart Bidding learning stability.'
    ]
  },
  {
    id: '07-micro-location-testing',
    number: 7,
    name: 'Hyper-Local Micro Location Testing (1-km Radius Pins)',
    summary: 'Geo-granular radius & postal targeting isolating high-income/high-intent micro-markets over broad city targets.',
    recommendedAgent: 'location-geo-agent',
    sopGuidance: [
      'Test granular geographic segments / 1-km coordinates alongside regional campaigns, then shift budget onto top CPA zones.',
      'Exclude geographically unprofitable regions with >=100 clicks and zero conversions.'
    ]
  },
  {
    id: '08-pmax-zielgruppensignale',
    number: 8,
    name: 'PMax 5-Tier Audience Signals (Narrow -> Broad)',
    summary: 'Parallel testing of Narrow, Standard, Broad, 30s Engaged Visitors, and Competitor audience signals in PMax.',
    recommendedAgent: 'audience-agent',
    sopGuidance: [
      'Attach distinct audience signal tiers to PMax Asset Groups rather than running signal-blind automation.',
      'Compare 30s engaged visitor / narrow intent groups vs broad signals every 14-30 days.'
    ]
  },
  {
    id: '09-ziel-cpa-tests',
    number: 9,
    name: 'Continuous Target CPA Ladder Training',
    summary: 'Multi-month controlled tCPA adjustments training Maximize Conversions algorithms toward lower CPL.',
    recommendedAgent: 'bidding-budget-agent',
    sopGuidance: [
      'Calibrate tCPA gradually (10-15% increments) over multi-week windows rather than abrupt daily resets.',
      'Detect campaigns limited by overly restrictive tCPA targets starving conversion volume.'
    ]
  },
  {
    id: '10-ziel-roas-tests',
    number: 10,
    name: 'Continuous Target ROAS Ladder Training',
    summary: 'Stepwise tROAS adjustments atop the Strategy 01 Conversion Value Hierarchy under Maximize Conversion Value.',
    recommendedAgent: 'bidding-budget-agent',
    sopGuidance: [
      'Only enable tROAS once Strategy 01 (tiered conversion values) is live and recording differentiated conversion values.',
      'Batch tROAS experiments cautiously if target inflation chokes impression delivery.'
    ]
  },
  {
    id: '11-kuenstliche-budget-ueberhoehung',
    number: 11,
    name: 'Controlled Budget Elevation (Top-of-Page Trust Strategy)',
    summary: 'Last-resort Target Impression Share strategy for high-ticket low-volume search (strict CPC ceiling guardrails).',
    recommendedAgent: 'bidding-budget-agent',
    sopGuidance: [
      'Reserve TARGET_IMPRESSION_SHARE for high-ticket trust-driven queries with low search volume and sustainable CPC (<= 7 EUR benchmark).',
      'Monitor click price closely to avoid runaway CPM/CPC inflation when artificial headroom is active.'
    ]
  }
];

/**
 * Evaluates live/telemetry Google Ads snapshots against all 11 ai-ads-pipeline Strategies.
 */
export class ElevenStrategiesAuditor {
  static audit({
    customerId = 'default',
    campaigns = [],
    adGroups = [],
    ads = [],
    assets = [],
    conversions = [],
    locations = [],
    assetGroups = [],
    audiences = []
  } = {}) {
    const enabledCampaigns = campaigns.filter((c) => c.campaign?.status === 'ENABLED');
    const pmaxCampaigns = enabledCampaigns.filter((c) => c.campaign?.advertisingChannelType === 'PERFORMANCE_MAX');
    const searchCampaigns = enabledCampaigns.filter((c) => c.campaign?.advertisingChannelType === 'SEARCH');

    const totalCost = campaigns.reduce((s, r) => s + Number(r.computed?.cost ?? (r.metrics?.costMicros || 0) / 1e6), 0);
    const totalConv = campaigns.reduce((s, r) => s + Number(r.metrics?.conversions || 0), 0);
    const totalConvVal = campaigns.reduce((s, r) => s + Number(r.metrics?.conversionsValue || 0), 0);

    const activeConvActions = conversions.filter((c) => c.conversionAction?.status === 'ENABLED');
    const distinctConvValues = new Set(
      activeConvActions.map((c) => Number(c.conversionAction?.valueSettings?.defaultValue || 0)).filter((v) => v > 0)
    );

    const angleKb = getAngleKnowledgeBase(customerId);
    const vecStats = vectorMemory.getStats(customerId);
    const latestAngleAgeDays = angleKb.length
      ? (Date.now() - new Date(angleKb[0].recordedAt).getTime()) / 86_400_000
      : 999;

    const results = [];

    // 01: Conversion Value Hierarchy
    {
      const hasHierarchy = activeConvActions.length >= 2 && distinctConvValues.size >= 2;
      const usesValueBidding = enabledCampaigns.some((c) =>
        ['MAXIMIZE_CONVERSION_VALUE', 'TARGET_ROAS'].includes(c.campaign?.biddingStrategyType)
      );
      const score = (activeConvActions.length ? 30 : 0) + (distinctConvValues.size >= 2 ? 40 : 10) + (usesValueBidding ? 30 : 0);
      results.push(this.#formatEntry(ELEVEN_STRATEGIES[0], score, {
        activeConversionActions: activeConvActions.length,
        distinctNonZeroValues: distinctConvValues.size,
        usesValueBidding,
        totalConversionValue: Number(totalConvVal.toFixed(2))
      }, hasHierarchy && usesValueBidding
        ? 'Tiered conversion actions & value-based bidding active.'
        : 'Configure multi-tier Micro -> Main -> Offline conversion values with exponential scaling.'));
    }

    // 02: Angles Detection
    {
      const freshAngles = latestAngleAgeDays <= 30;
      const score = (angleKb.length > 0 ? 45 : 0) + (freshAngles ? 35 : 0) + (vecStats.totalEntries > 0 ? 20 : 0);
      results.push(this.#formatEntry(ELEVEN_STRATEGIES[1], score, {
        recordedAngleRuns: angleKb.length,
        daysSinceLastDiscovery: latestAngleAgeDays < 900 ? Number(latestAngleAgeDays.toFixed(1)) : null,
        vectorMemoryEntries: vecStats.totalEntries
      }, freshAngles
        ? 'Monthly angle knowledge base is fresh and vector-indexed.'
        : 'Run rd-angle-discovery or mas-swarm-preproduce to refresh monthly pain-point x solution frames.'));
    }

    // 03: 6-Cluster Ads Frameworks
    {
      const adTexts = ads.length;
      const uniqueFrameworksUsed = new Set(
        vectorMemory.listEntries({ customerId, type: 'metaphor_outcome', limit: 100 }).map((e) => e.metadata?.framework).filter(Boolean)
      ).size;
      const score = Math.min(100, (adTexts >= 3 ? 40 : adTexts * 12) + Math.min(60, uniqueFrameworksUsed * 12));
      results.push(this.#formatEntry(ELEVEN_STRATEGIES[2], score, {
        adsEvaluated: adTexts,
        frameworksTrackedInMemory: uniqueFrameworksUsed
      }, uniqueFrameworksUsed >= 4
        ? 'Diverse copywriting & persuasion framework coverage verified.'
        : 'Generate multi-framework RSAs/PMax variants via mas-swarm-preproduce (PAS, AIDA, 4U, Proof, Contrarian, Hooks).'));
    }

    // 04: Mass Asset Testing
    {
      const avgAdsPerGroup = adGroups.length ? ads.length / adGroups.length : ads.length;
      const hasStagedBacklog = ads.some((a) => a.adGroupAd?.status === 'PAUSED');
      const score = Math.min(100, (avgAdsPerGroup >= 3 ? 55 : avgAdsPerGroup * 18) + (hasStagedBacklog ? 25 : 5) + (assets.length >= 10 ? 20 : assets.length * 2));
      results.push(this.#formatEntry(ELEVEN_STRATEGIES[3], score, {
        totalAds: ads.length,
        adGroupsCount: adGroups.length,
        avgAdsPerGroup: Number(avgAdsPerGroup.toFixed(2)),
        totalAssets: assets.length,
        hasPausedBacklog: hasStagedBacklog
      }, avgAdsPerGroup >= 3
        ? 'Healthy multi-variant asset testing density.'
        : `Low creative test density (${avgAdsPerGroup.toFixed(1)} ads/adGroup). Pre-produce Swarm-tested alternatives.`));
    }

    // 05: AI Assets Bulk Launch (Consolidated Architecture)
    {
      const fragmented = enabledCampaigns.length > 15 && totalConv > 0 && totalConv / enabledCampaigns.length < 15;
      const score = enabledCampaigns.length === 0 ? 40 : fragmented ? 45 : 85;
      results.push(this.#formatEntry(ELEVEN_STRATEGIES[4], score, {
        enabledCampaigns: enabledCampaigns.length,
        avgConversionsPerCampaign: enabledCampaigns.length ? Number((totalConv / enabledCampaigns.length).toFixed(1)) : 0,
        fragmentationRisk: fragmented
      }, fragmented
        ? 'Campaign fragmentation risks diluting Smart Bidding conversion density. Consolidate offers.'
        : 'Consolidated campaign footprint suitable for bulk AI asset scaling.'));
    }

    // 06: Budget Shifting
    {
      const budgetLostCampaigns = enabledCampaigns.filter((c) => Number(c.metrics?.searchBudgetLostImpressionShare || 0) >= 0.15);
      const zeroConvBleed = enabledCampaigns.filter((c) => {
        const cost = Number(c.computed?.cost ?? (c.metrics?.costMicros || 0) / 1e6);
        return cost > 100 && Number(c.metrics?.conversions || 0) === 0;
      });
      const penalty = budgetLostCampaigns.length * 18 + zeroConvBleed.length * 25;
      const score = Math.max(15, Math.min(100, 95 - penalty));
      results.push(this.#formatEntry(ELEVEN_STRATEGIES[5], score, {
        budgetConstrainedCampaigns: budgetLostCampaigns.map((c) => c.campaign?.name),
        zeroConversionBleedCampaigns: zeroConvBleed.map((c) => c.campaign?.name),
        totalSpendAnalyzed: Number(totalCost.toFixed(2))
      }, budgetLostCampaigns.length || zeroConvBleed.length
        ? 'Run rd-budget-scaling to shift spend from zero-conversion bleeders to budget-capped winners.'
        : 'Budget allocation is balanced relative to impression share and CPA.'));
    }

    // 07: Micro Location Testing
    {
      const granularLocations = locations.length;
      const score = granularLocations >= 15 ? 88 : granularLocations >= 5 ? 65 : 35;
      results.push(this.#formatEntry(ELEVEN_STRATEGIES[6], score, {
        targetedLocationRows: granularLocations
      }, granularLocations >= 10
        ? 'Multi-location geo segmentation detected.'
        : 'Deploy granular postal / 1-km pin location targets via location-geo-agent to isolate top-converting micro-markets.'));
    }

    // 08: PMax Audience Signals
    {
      const pmaxActive = pmaxCampaigns.length > 0;
      const agCount = assetGroups.length;
      const audCount = audiences.length;
      let score = 70;
      let rec = 'No active PMax campaigns detected; audience signals standby.';
      if (pmaxActive) {
        score = Math.min(100, (agCount >= 3 ? 45 : agCount * 15) + (audCount >= 5 ? 55 : audCount * 11));
        rec = agCount >= 3 && audCount >= 3
          ? 'Multiple PMax Asset Groups with distinct audience signals active.'
          : 'Structure 5-tier PMax signals (Narrow, Standard, Broad, 30s Visitors, Competitors) via pmax-asset-group-agent.';
      }
      results.push(this.#formatEntry(ELEVEN_STRATEGIES[7], score, {
        pmaxCampaigns: pmaxCampaigns.length,
        pmaxAssetGroups: agCount,
        audiencesConfigured: audCount
      }, rec));
    }

    // 09: Target CPA Ladder
    {
      const tcpaCamps = enabledCampaigns.filter((c) =>
        ['TARGET_CPA', 'MAXIMIZE_CONVERSIONS'].includes(c.campaign?.biddingStrategyType)
      );
      const score = tcpaCamps.length ? 80 : searchCampaigns.length ? 55 : 70;
      results.push(this.#formatEntry(ELEVEN_STRATEGIES[8], score, {
        tcpaOrMaxConvCampaigns: tcpaCamps.length
      }, tcpaCamps.length
        ? 'tCPA / Maximize Conversions active; evaluate stepwise 10-15% CPA ladder tuning.'
        : 'Consider Maximize Conversions + tCPA ladder testing for Search lead-gen campaigns.'));
    }

    // 10: Target ROAS Ladder
    {
      const troasCamps = enabledCampaigns.filter((c) =>
        ['TARGET_ROAS', 'MAXIMIZE_CONVERSION_VALUE'].includes(c.campaign?.biddingStrategyType)
      );
      const score = troasCamps.length ? (distinctConvValues.size >= 2 ? 90 : 60) : 50;
      results.push(this.#formatEntry(ELEVEN_STRATEGIES[9], score, {
        troasOrMaxValCampaigns: troasCamps.length,
        strategy01PrereqMet: distinctConvValues.size >= 2
      }, troasCamps.length
        ? 'Value-based ROAS bidding active; continue gradual ladder tests where volume allows.'
        : 'Prerequisite: Complete Strategy 01 Conversion Value Hierarchy before running Target ROAS tests.'));
    }

    // 11: Controlled Budget Elevation (Top-of-Page)
    {
      const tisCamps = enabledCampaigns.filter((c) => c.campaign?.biddingStrategyType === 'TARGET_IMPRESSION_SHARE');
      const highCpcTis = tisCamps.filter((c) => Number(c.computed?.cpc ?? 0) > 7);
      const score = highCpcTis.length ? 45 : tisCamps.length ? 85 : 80;
      results.push(this.#formatEntry(ELEVEN_STRATEGIES[10], score, {
        targetImpressionShareCampaigns: tisCamps.length,
        exceedsSevenEuroCpcGuardrail: highCpcTis.map((c) => c.campaign?.name)
      }, highCpcTis.length
        ? 'WARNING: TARGET_IMPRESSION_SHARE campaign exceeds 7 EUR CPC ceiling guardrail.'
        : 'Top-of-Page last-resort guardrail clean (or reserved cleanly for low-volume high-ticket terms <= 7 EUR CPC).'));
    }

    const overallScore = Math.round(results.reduce((s, r) => s + r.score, 0) / results.length);
    return {
      customerId,
      auditedAt: new Date().toISOString(),
      overallComplianceScore: overallScore,
      missingOrWeakStrategies: results.filter((r) => r.status !== 'ACTIVE_HEALTHY').map((r) => r.id),
      strategies: results
    };
  }

  static #formatEntry(def, rawScore, evidence, actionBrief) {
    const score = Math.max(0, Math.min(100, Math.round(rawScore)));
    const status = score >= 75 ? 'ACTIVE_HEALTHY' : score >= 50 ? 'NEEDS_TUNING' : 'MISSING_GAP';
    return {
      id: def.id,
      number: def.number,
      name: def.name,
      status,
      score,
      recommendedAgent: def.recommendedAgent,
      evidence,
      actionBrief
    };
  }
}

export default ElevenStrategiesAuditor;
