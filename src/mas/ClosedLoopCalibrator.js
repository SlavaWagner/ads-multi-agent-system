import swarmEngine, { CORE_FIVE_PERSONAS } from './SwarmEngine.js';
import vectorMemory from './VectorMemoryStore.js';

/**
 * Closed-Loop Feedback & Auto-Calibration Engine (Pillar 4):
 * Compares Swarm predictions (e.g. predicted CTR 7.8% & CPL €45) against real Google Ads
 * outcomes after >=14 days (or provided metrics) and dynamically updates the 5 Persona weights.
 */
export class ClosedLoopCalibrator {
  /**
   * Calibrates a single prediction against actual Google Ads metrics.
   * Updates weights via bounded multiplicative reinforcement learning and logs to Vector Memory.
   */
  static calibratePrediction({
    prediction,
    actualCtrPercent,
    actualCplEuro,
    actualImpressions = 0,
    actualClicks = 0,
    actualConversions = 0,
    learningRate = 0.25,
    customerId = 'default'
  }) {
    if (!prediction) {
      throw new Error('Cannot calibrate: prediction record is required.');
    }

    const predCtr = Math.max(0.1, Number(prediction.predictedCtrPercent || 4.5));
    const predCpl = Math.max(1, Number(prediction.predictedCplEuro || 45));
    const actCtr = Math.max(0, Number(actualCtrPercent || 0));
    const actCpl = Math.max(0.5, Number(actualCplEuro || predCpl));

    const ctrRatio = actCtr / predCtr;
    const cplEfficiency = predCpl / actCpl; // >1.0 means cheaper CPL than forecast (better!)

    // Map real-world performance onto 0..10 empirical score aligned with Swarm 0..10 scoring
    const rawEmpiricalScore = 6.5 * (0.45 * ctrRatio + 0.55 * cplEfficiency);
    const empiricalScore = Number(Math.max(1.0, Math.min(9.9, rawEmpiricalScore)).toFixed(2));

    const currentState = swarmEngine.getWeightsState();
    const oldWeights = { ...currentState.weights };
    const personaScores = prediction.personaScores || { walter: 6.5, elena: 6.5, marcus: 6.5, sophia: 6.5, david: 6.5 };

    // Calculate per-persona prediction accuracy (smaller error => positive reward!)
    const errors = {};
    let totalErr = 0;
    const keys = CORE_FIVE_PERSONAS.map((p) => p.id);
    for (const k of keys) {
      errors[k] = Math.abs(Number(personaScores[k] || 6.5) - empiricalScore);
      totalErr += errors[k];
    }
    const meanErr = totalErr / keys.length;

    const rawNewWeights = {};
    const personaDeltas = {};
    for (const k of keys) {
      // Positive advantage if persona was closer to empirical reality than council mean
      const advantage = meanErr - errors[k];
      const scale = Math.exp(learningRate * advantage);
      rawNewWeights[k] = Math.max(0.05, Math.min(0.55, oldWeights[k] * scale));
    }

    const sumNew = Object.values(rawNewWeights).reduce((s, w) => s + w, 0) || 1;
    const normalizedWeights = {};
    for (const k of keys) {
      normalizedWeights[k] = Number((rawNewWeights[k] / sumNew).toFixed(4));
      personaDeltas[k] = {
        personaScore: personaScores[k],
        predictionError: Number(errors[k].toFixed(2)),
        oldWeight: Number(oldWeights[k].toFixed(4)),
        newWeight: normalizedWeights[k],
        delta: Number((normalizedWeights[k] - oldWeights[k]).toFixed(4))
      };
    }

    // Rebalance rounding residue onto largest weight so sum is exact 1.0000
    const weightSum = Object.values(normalizedWeights).reduce((s, w) => s + w, 0);
    const diff = Number((1 - weightSum).toFixed(4));
    if (diff !== 0) {
      const topKey = keys.slice().sort((a, b) => normalizedWeights[b] - normalizedWeights[a])[0];
      normalizedWeights[topKey] = Number((normalizedWeights[topKey] + diff).toFixed(4));
      personaDeltas[topKey].newWeight = normalizedWeights[topKey];
    }

    const calibrationSummary = {
      predictionId: prediction.id,
      candidateId: prediction.candidateId,
      angleName: prediction.angleName,
      calibratedAt: new Date().toISOString(),
      forecastVsReality: {
        predictedCtrPercent: predCtr,
        actualCtrPercent: actCtr,
        ctrDeltaPercent: Number((actCtr - predCtr).toFixed(2)),
        predictedCplEuro: predCpl,
        actualCplEuro: actCpl,
        cplDeltaEuro: Number((actCpl - predCpl).toFixed(2)),
        empiricalScore
      },
      volume: {
        impressions: actualImpressions,
        clicks: actualClicks,
        conversions: actualConversions
      },
      personaDeltas,
      updatedWeights: normalizedWeights
    };

    const nextHistory = [calibrationSummary, ...(currentState.history || [])].slice(0, 100);
    swarmEngine.saveWeightsState({
      ...currentState,
      weights: normalizedWeights,
      calibrationCount: (currentState.calibrationCount || 0) + 1,
      history: nextHistory
    });

    swarmEngine.updatePrediction(prediction.id, {
      status: 'CALIBRATED',
      calibrationResult: calibrationSummary
    });

    // Record outcome in Episodic & Semantic Vector Memory
    const outcome = empiricalScore >= 7.0 ? 'WINNER' : empiricalScore < 5.5 ? 'FAILED' : 'NEUTRAL';
    vectorMemory.recordMetaphorOutcome({
      customerId,
      campaignId: prediction.campaignId,
      targetAudience: prediction.targetAudience || 'General Audience',
      framework: prediction.framework,
      angleName: prediction.angleName,
      metaphor: (prediction.headlinesSample || []).join(' | '),
      ctrPercent: actCtr,
      cplEuro: actCpl,
      conversionRate: actualClicks > 0 ? Number(((actualConversions / actualClicks) * 100).toFixed(2)) : null,
      outcome,
      notes: `Closed-Loop Calibration: Predicted CTR ${predCtr}%/CPL €${predCpl} vs Actual CTR ${actCtr}%/CPL €${actCpl}. Walter=${personaScores.walter}/10.`
    });

    return calibrationSummary;
  }

  /**
   * Scans ledger for mature predictions (>= minAgeDays) and reconciles against live Google Ads report_ads/report_campaigns.
   */
  static async runCalibrationSweep(registry, { customerId = 'default', loginCustomerId = '', minAgeDays = 14, forceMature = false } = {}) {
    const pending = swarmEngine.getPredictions(200).filter((p) => p.status === 'PENDING_CALIBRATION');
    if (!pending.length) {
      return {
        status: 'NO_PENDING_PREDICTIONS',
        calibratedCount: 0,
        weights: swarmEngine.getWeightsState().weights
      };
    }

    const now = Date.now();
    const eligible = pending.filter((p) => {
      if (forceMature) return true;
      const ageDays = (now - new Date(p.createdAt).getTime()) / 86_400_000;
      return ageDays >= (p.maturityDays ?? minAgeDays);
    });

    if (!eligible.length) {
      return {
        status: 'WAITING_FOR_MATURITY',
        pendingCount: pending.length,
        calibratedCount: 0,
        message: `Found ${pending.length} pending Swarm prediction(s), none >= ${minAgeDays} days mature yet (pass --force-mature to calibrate immediately).`,
        weights: swarmEngine.getWeightsState().weights
      };
    }

    // Pull live Google Ads ads & campaigns telemetry
    const [adsRes, campsRes] = await Promise.all([
      registry.invoke('report_ads', { customer_id: customerId, login_customer_id: loginCustomerId, date_range: 'LAST_30_DAYS', limit: 200 }).catch(() => ({ results: [] })),
      registry.invoke('report_campaigns', { customer_id: customerId, login_customer_id: loginCustomerId, date_range: 'LAST_30_DAYS', limit: 100 }).catch(() => ({ results: [] }))
    ]);

    const ads = adsRes.results || [];
    const camps = campsRes.results || [];
    const calibrations = [];

    for (const pred of eligible) {
      const matchedAd = ads.find((a) => pred.adId && String(a.adGroupAd?.ad?.id) === String(pred.adId))
        || ads.find((a) => pred.adGroupId && String(a.adGroup?.id) === String(pred.adGroupId));
      const matchedCamp = camps.find((c) => pred.campaignId && String(c.campaign?.id) === String(pred.campaignId)) || camps[0];

      const row = matchedAd || matchedCamp;
      if (!row) continue;

      const impr = Number(row.metrics?.impressions || 0);
      const clicks = Number(row.metrics?.clicks || 0);
      const conv = Number(row.metrics?.conversions || 0);
      const cost = Number(row.computed?.cost ?? (row.metrics?.costMicros || 0) / 1e6);
      if (impr <= 0 && cost <= 0) continue;

      const actualCtr = impr > 0 ? Number(((clicks / impr) * 100).toFixed(2)) : pred.predictedCtrPercent;
      const actualCpl = conv > 0 ? Number((cost / conv).toFixed(2)) : Number((cost > 0 ? cost : pred.predictedCplEuro * 1.3).toFixed(2));

      calibrations.push(
        this.calibratePrediction({
          prediction: pred,
          actualCtrPercent: actualCtr,
          actualCplEuro: actualCpl,
          actualImpressions: impr,
          actualClicks: clicks,
          actualConversions: conv,
          customerId
        })
      );
    }

    return {
      status: calibrations.length ? 'CALIBRATED' : 'NO_MATCHING_LIVE_METRICS',
      calibratedCount: calibrations.length,
      calibrations,
      weights: swarmEngine.getWeightsState().weights
    };
  }
}

export default ClosedLoopCalibrator;
