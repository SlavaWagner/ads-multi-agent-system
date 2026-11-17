import { sanitizeAdCopy } from '../safety.js';
import { scrapeLandingPage } from '../landingPageScraper.js';
import { saveAngleKnowledgeEntry } from '../memory.js';
import vectorMemory from './VectorMemoryStore.js';
import { buildAngleCatalog } from './FrameworksLibrary.js';
import DecisionMatrix from './DecisionMatrix.js';
import ETSForecaster from './ETSForecaster.js';
import swarmEngine from './SwarmEngine.js';

/**
 * Pre-Production Engine (Pillar 3):
 * Combines Landing Page Scraping + Vector Memory Historical Recall (90d+ lookback & Walter vetoes)
 * + up to 400 Variants across 40 Angles & 25 Hooks + 6-D DecisionMatrix
 * + 5-Persona Weighted Predictive Swarm + Holt-Winters 30-Day ETS Forecast.
 */
export class PreproductionEngine {
  static async runPipeline({
    customerId = 'default',
    theme = 'High-Precision Google Ads Lead Gen',
    offer = 'Strategic Performance Audit',
    finalUrl = '',
    track = 'RSA',
    count = 120,
    targetAudience = 'Decision Makers',
    baseline = { ctrPercent: 4.6, cpcEuro: 3.1, cplEuro: 49.0, dailySeries: null },
    runSwarm = true,
    useLiveLlm = false
  } = {}) {
    let scraped = null;
    if (finalUrl && /^https?:\/\//i.test(finalUrl)) {
      try {
        scraped = await scrapeLandingPage(finalUrl);
      } catch {
        scraped = null;
      }
    }

    const totalVariants = Math.max(10, Math.min(400, Number(count || 120)));
    const angleCount = Math.min(40, Math.max(8, Math.ceil(totalVariants / 4)));
    const catalog = buildAngleCatalog(
      { theme, industry: scraped?.title || theme, offer },
      angleCount
    );

    const safeBrand = String(scraped?.title || theme).split(/[-|:]/)[0].trim().slice(0, 18) || 'Verified Team';
    const rawVariants = [];

    for (let i = 0; i < totalVariants; i++) {
      const spine = catalog[i % catalog.length];
      const walterMatches = vectorMemory.recallWalterRejections({
        customerId,
        queryText: `${spine.name} ${spine.pain} ${spine.frame}`,
        threshold: 0.36,
        topK: 2
      });
      const failedMatches = vectorMemory.recallHistoricalOutcomes({
        customerId,
        queryText: `${spine.name} ${spine.framework}`,
        targetAudience,
        outcomes: ['FAILED'],
        minAgeDays: 0,
        minSimilarity: 0.25,
        topK: 2
      });

      const headlinesPool = [
        `${safeBrand} ${spine.offer}`.slice(0, 30),
        spine.hookTemplate,
        spine.highHypeRisk ? 'Guaranteed 10x Instant ROI' : 'Audited 14-Day Benchmarks',
        'Transparent Unit Cost Control',
        'Cut Wasted Search Ad Spend',
        'Senior Operator Execution',
        'Verified B2B Case Proof',
        '48-Hour Diagnostic Scorecard',
        'No Long-Term Lock-In Plans',
        'CRM Revenue Alignment',
        'Data-Backed Bidding Setup',
        'Hyper-Local Geo Precision',
        'Compare Real Performance Now',
        'Request Non-Binding Audit',
        'Structured Creative Testing'
      ];

      const longHeadlinesPool = [
        `${safeBrand}: ${spine.hookTemplate} — built around transparent unit economics`,
        `Eliminate ${spine.pain} with ${spine.frame} backed by live telemetry`,
        `Reviewed weekly using verified conversion value hierarchy and closed-loop scoring`,
        `Flexible monthly optimization without rigid multi-quarter agency lock-in contracts`
      ];

      const descriptionsPool = [
        `${spine.highHypeRisk ? 'Guaranteed overnight growth without effort.' : `Replace ${spine.pain} with ${spine.frame}.`}`,
        `Full Google Ads API visibility, 14-day testing cadence, and verifiable CRM pipeline impact.`,
        `Request your 48-hour scorecard for ${offer} with clear fixed benchmarks and zero guesswork.`,
        `Structured across PAS, AIDA, and Proof-First messaging for high-intent B2B buyers.`
      ];

      const sanitized = sanitizeAdCopy({
        headlines: headlinesPool,
        longHeadlines: longHeadlinesPool,
        descriptions: descriptionsPool
      });

      const candidateBase = {
        variantId: `VAR-${String(i + 1).padStart(3, '0')}`,
        candidateId: `CAND-${spine.index}`,
        angleIndex: spine.index,
        angleName: spine.name,
        spineTheme: `${spine.name} — ${spine.hookType}`,
        framework: spine.framework,
        hookType: spine.hookType,
        hookTemplate: spine.hookTemplate,
        lifecycle: spine.lifecycle,
        track: track.toUpperCase(),
        highHypeRisk: spine.highHypeRisk,
        walterRejectionMatches: walterMatches.length,
        failedHistoryMatches: failedMatches.length,
        ...sanitized
      };

      const matrix = DecisionMatrix.evaluate(candidateBase);
      rawVariants.push({
        ...candidateBase,
        matrixScore: matrix.weightedScore,
        matrixGrade: matrix.grade,
        matrixBreakdown: matrix.breakdown,
        matrixRecommendation: matrix.recommendation,
        vectorization: matrix.vectorization
      });
    }

    const gradeCounts = { A: 0, B: 0, C: 0, D: 0 };
    rawVariants.forEach((v) => {
      gradeCounts[v.matrixGrade] = (gradeCounts[v.matrixGrade] || 0) + 1;
    });

    rawVariants.sort((a, b) => b.matrixScore - a.matrixScore);

    // Select one distinct top candidate per Angle Spine (up to 40) for 5-Agent Weighted Swarm Testing
    const spineRepresentatives = [];
    const seenAngles = new Set();
    for (const v of rawVariants) {
      if (!seenAngles.has(v.angleIndex)) {
        seenAngles.add(v.angleIndex);
        spineRepresentatives.push(v);
      }
      if (spineRepresentatives.length >= angleCount) break;
    }

    let swarmReport = null;
    if (runSwarm) {
      swarmReport = await swarmEngine.evaluateCandidates({
        customerId,
        candidates: spineRepresentatives,
        baseline,
        targetAudience,
        persistRejectedToMemory: true,
        useLiveLlm
      });
    }

    // Build 30-day Holt-Winters ETS forecast from live or synthetic baseline
    const series = baseline.dailySeries && baseline.dailySeries.length >= 7
      ? baseline.dailySeries
      : this.#synthesizeBaselineSeries(baseline);

    const topWinner = swarmReport?.winner || rawVariants[0];
    const etsForecast = ETSForecaster.forecast(
      { source: baseline.dailySeries ? 'Google Ads Account Historical Stream' : 'Calibrated Baseline Stream', dailySeries: series },
      {
        ctrUplift: topWinner?.swarmSummary
          ? Math.max(0.85, topWinner.swarmSummary.projectedMetrics.ctrPercent / (baseline.ctrPercent || 4.6))
          : 1.12,
        cplUplift: topWinner?.swarmSummary
          ? Math.min(1.15, topWinner.swarmSummary.projectedMetrics.costPerLeadEuro / (baseline.cplEuro || 49.0))
          : 0.91
      },
      30
    );

    // Record discovered angle intelligence into persistent KB & Vector Memory
    saveAngleKnowledgeEntry(customerId, {
      theme,
      offer,
      finalUrl,
      angles: spineRepresentatives.slice(0, 6).map((s) => ({ name: s.angleName, framework: s.framework, score: s.matrixScore }))
    });

    return {
      generatedAt: new Date().toISOString(),
      customerId,
      track: track.toUpperCase(),
      theme,
      offer,
      finalUrl,
      totalVariantsProduced: rawVariants.length,
      gradeCounts,
      decisionMatrixSummary: {
        topScoringAdId: rawVariants[0]?.variantId,
        highestScore: rawVariants[0]?.matrixScore || 0
      },
      etsForecast,
      swarmPredictiveReport: swarmReport
        ? {
            industry: theme,
            offer,
            targetAudience,
            weightsUsed: swarmReport.weightsUsed,
            calibrationCount: swarmReport.calibrationCount,
            winner: swarmReport.winner,
            evaluatedCandidates: swarmReport.evaluatedCandidates
          }
        : null,
      allVariantsSample: rawVariants.slice(0, 40)
    };
  }

  static #synthesizeBaselineSeries(baseline) {
    const baseCtr = Number(baseline.ctrPercent || 4.6);
    const baseCpc = Number(baseline.cpcEuro || 3.1);
    const baseCpl = Number(baseline.cplEuro || 49.0);
    const rows = [];
    for (let i = 0; i < 14; i++) {
      const wave = Math.sin((i / 7) * Math.PI * 2) * 0.08;
      rows.push({
        ctrPercent: Number((baseCtr * (1 + wave)).toFixed(2)),
        cpcEuro: Number((baseCpc * (1 - wave * 0.5)).toFixed(2)),
        cplEuro: Number((baseCpl * (1 - wave * 0.4)).toFixed(2)),
        conversions: Number((3.2 * (1 + wave)).toFixed(1)),
        costEuro: Number((156 * (1 + wave * 0.3)).toFixed(2))
      });
    }
    return rows;
  }
}

export default PreproductionEngine;
