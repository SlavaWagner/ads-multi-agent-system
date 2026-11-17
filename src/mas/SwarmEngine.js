import path from 'path';
import { getConfig } from '../config.js';
import { hasGeminiKey, generateText } from '../gemini.js';
import { getMemoryDir, readJsonFile, writeJsonFile } from '../memory.js';
import vectorMemory from './VectorMemoryStore.js';

export const CORE_FIVE_PERSONAS = [
  {
    id: 'walter',
    name: 'Walter (The Skeptic)',
    role: 'Risk-Averse Skeptical Auditor',
    focus: 'Detects hype, vague promises, missing proof, and recurring gimmick angles.',
    strictness: 1.35
  },
  {
    id: 'elena',
    name: 'Elena (Efficiency Adopter)',
    role: 'Speed & Workflow Practitioner',
    focus: 'Evaluates clarity, immediate relevance, setup velocity, and friction removal.',
    strictness: 0.95
  },
  {
    id: 'marcus',
    name: 'Marcus (Unit-Economics Buyer)',
    role: 'ROI & CFO Budget Controller',
    focus: 'Evaluates CPL/CAC realism, numbers, fixed scope, and downside protection.',
    strictness: 1.15
  },
  {
    id: 'sophia',
    name: 'Sophia (Trust-First Buyer)',
    role: 'Credibility & Proof Evaluator',
    focus: 'Evaluates verified benchmarks, transparency, and non-aggressive tone.',
    strictness: 1.1
  },
  {
    id: 'david',
    name: 'David (Enterprise Growth Scaler)',
    role: 'Competitive Moat & Scale Buyer',
    focus: 'Evaluates specificity, mechanism strength, and differentiation from generic agencies.',
    strictness: 1.0
  }
];

export const DEFAULT_SWARM_WEIGHTS = {
  version: 1,
  updatedAt: null,
  weights: {
    walter: 0.20,
    elena: 0.20,
    marcus: 0.20,
    sophia: 0.20,
    david: 0.20
  },
  calibrationCount: 0,
  history: []
};

export class SwarmEngine {
  get weightsPath() {
    return path.join(getMemoryDir(), 'swarm-weights.json');
  }

  get predictionsPath() {
    return path.join(getMemoryDir(), 'predictions-ledger.json');
  }

  getWeightsState() {
    const saved = readJsonFile(this.weightsPath, {});
    const mergedWeights = {
      ...DEFAULT_SWARM_WEIGHTS.weights,
      ...(saved.weights || {})
    };
    return {
      ...DEFAULT_SWARM_WEIGHTS,
      ...saved,
      weights: mergedWeights
    };
  }

  saveWeightsState(state) {
    const next = {
      ...DEFAULT_SWARM_WEIGHTS,
      ...state,
      updatedAt: new Date().toISOString()
    };
    writeJsonFile(this.weightsPath, next);
    return next;
  }

  getPredictions(limit = 100) {
    const ledger = readJsonFile(this.predictionsPath, { predictions: [] });
    return (ledger.predictions || []).slice(0, limit);
  }

  recordPrediction(entry) {
    const ledger = readJsonFile(this.predictionsPath, { predictions: [] });
    const record = {
      id: entry.id || `PRED-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      createdAt: entry.createdAt || new Date().toISOString(),
      maturityDays: entry.maturityDays ?? 14,
      status: 'PENDING_CALIBRATION',
      customerId: String(entry.customerId || 'default'),
      campaignId: entry.campaignId || null,
      adGroupId: entry.adGroupId || null,
      adId: entry.adId || null,
      candidateId: entry.candidateId,
      angleName: entry.angleName,
      framework: entry.framework,
      targetAudience: entry.targetAudience || 'General Audience',
      predictedCtrPercent: Number(entry.predictedCtrPercent),
      predictedCplEuro: Number(entry.predictedCplEuro),
      predictedCpcEuro: Number(entry.predictedCpcEuro || 0),
      weightedScore: Number(entry.weightedScore),
      personaScores: entry.personaScores,
      weightsSnapshot: entry.weightsSnapshot,
      headlinesSample: (entry.headlinesSample || []).slice(0, 5),
      calibrationResult: null
    };
    ledger.predictions.unshift(record);
    if (ledger.predictions.length > 500) {
      ledger.predictions = ledger.predictions.slice(0, 500);
    }
    writeJsonFile(this.predictionsPath, ledger);
    return record;
  }

  updatePrediction(predictionId, patch) {
    const ledger = readJsonFile(this.predictionsPath, { predictions: [] });
    const idx = ledger.predictions.findIndex((p) => p.id === predictionId);
    if (idx < 0) return null;
    ledger.predictions[idx] = { ...ledger.predictions[idx], ...patch };
    writeJsonFile(this.predictionsPath, ledger);
    return ledger.predictions[idx];
  }

  /**
   * Evaluates creative candidates using the 5 Calibrated Council Personas (led by Walter the Skeptic)
   * grounded in Episodic & Semantic Vector Memory.
   */
  async evaluateCandidates({
    customerId = 'default',
    candidates = [],
    baseline = { ctrPercent: 4.5, cpcEuro: 3.2, cplEuro: 52.0 },
    targetAudience = 'Decision Makers',
    persistRejectedToMemory = true,
    useLiveLlm = true
  }) {
    const weightsState = this.getWeightsState();
    const weights = weightsState.weights;
    const cfg = getConfig();
    const evaluated = [];

    for (const cand of candidates) {
      const textQuery = [
        cand.angleName || '',
        cand.framework || '',
        ...(cand.headlines || []).slice(0, 6),
        ...(cand.descriptions || []).slice(0, 2)
      ].join(' ');

      const walterPriorRejections = vectorMemory.recallWalterRejections({
        customerId,
        queryText: textQuery,
        threshold: 0.36,
        topK: 3
      });

      const historicalFailures = vectorMemory.recallHistoricalOutcomes({
        customerId,
        queryText: textQuery,
        outcomes: ['FAILED'],
        minSimilarity: 0.28,
        topK: 3
      });

      const historicalWinners = vectorMemory.recallHistoricalOutcomes({
        customerId,
        queryText: textQuery,
        outcomes: ['WINNER'],
        minSimilarity: 0.28,
        topK: 2
      });

      let scores = this.#deterministicPersonaEvaluation(cand, {
        walterPriorRejections,
        historicalFailures,
        historicalWinners
      });

      let statements = this.#buildPersonaStatements(cand, scores, {
        walterPriorRejections,
        historicalFailures,
        historicalWinners
      });

      if (useLiveLlm && hasGeminiKey(cfg.geminiApiKey) && candidates.indexOf(cand) < 5) {
        try {
          const llmRaw = await generateText({
            systemPrompt: `You represent the 5-Persona Ad Creative Swarm Council: walter (The Skeptic), elena (Efficiency), marcus (Unit Economics), sophia (Trust), david (Scaler). Return STRICT JSON {"scores":{"walter":0-10,"elena":0-10,"marcus":0-10,"sophia":0-10,"david":0-10},"statements":{"walter":"...","elena":"...","marcus":"...","sophia":"...","david":"..."}}`,
            userPrompt: `Angle: ${cand.angleName} | Framework: ${cand.framework}\nHeadlines: ${JSON.stringify(cand.headlines?.slice(0, 6))}\nDescriptions: ${JSON.stringify(cand.descriptions?.slice(0, 2))}\nWalter Past Rejections: ${JSON.stringify(walterPriorRejections.map((r) => r.text))}\nHistorical Failed Tests: ${JSON.stringify(historicalFailures.map((r) => r.text))}`,
            jsonMode: true,
            allowInteractiveBridge: false
          });
          if (llmRaw) {
            const parsed = JSON.parse(llmRaw);
            if (parsed.scores) {
              for (const k of ['walter', 'elena', 'marcus', 'sophia', 'david']) {
                if (typeof parsed.scores[k] === 'number') {
                  scores[k] = Number(Math.max(1, Math.min(9.9, parsed.scores[k])).toFixed(2));
                }
              }
            }
            if (parsed.statements) {
              statements = { ...statements, ...parsed.statements };
            }
          }
        } catch {
          // keep deterministic evaluation as resilient fallback
        }
      }

      const weightedScore = Number(
        Object.keys(weights).reduce((acc, k) => acc + (scores[k] || 5) * (weights[k] || 0.2), 0).toFixed(2)
      );

      const approvedCount = Object.values(scores).filter((s) => s >= 6.5).length;
      const approvalRatePercent = Math.round((approvedCount / CORE_FIVE_PERSONAS.length) * 100);
      const walterVetoed = scores.walter < 5.5;

      // Predict CTR & CPL proportional to calibrated swarm weighted score relative to baseline
      const perfDelta = (weightedScore - 6.0) / 10; // e.g. 8.0 => +0.20 (+20%), 4.5 => -0.15 (-15%)
      const ctrMultiplier = Math.max(0.55, Math.min(1.65, 1 + perfDelta * 1.45));
      const cpcMultiplier = Math.max(0.75, Math.min(1.25, 1 - perfDelta * 0.28));
      const cplMultiplier = Math.max(0.60, Math.min(1.65, 1 - perfDelta * 0.95));

      const predictedCtrPercent = Number((Number(baseline.ctrPercent || 4.5) * ctrMultiplier).toFixed(2));
      const predictedCpcEuro = Number((Number(baseline.cpcEuro || 3.2) * cpcMultiplier).toFixed(2));
      const predictedCplEuro = Number((Number(baseline.cplEuro || 52.0) * cplMultiplier).toFixed(2));

      if (persistRejectedToMemory && walterVetoed) {
        vectorMemory.recordWalterRejection({
          customerId,
          angleName: cand.angleName,
          metaphor: cand.hookTemplate || cand.framework,
          reason: statements.walter,
          headlinesSample: cand.headlines,
          targetAudience,
          walterScore: scores.walter
        });
      }

      evaluated.push({
        ...cand,
        memorySignals: {
          walterPriorRejections: walterPriorRejections.length,
          historicalFailures: historicalFailures.length,
          historicalWinners: historicalWinners.length
        },
        swarmSummary: {
          weightedScore,
          weightsUsed: { ...weights },
          approvalRatePercent,
          approvedPersonasCount: approvedCount,
          totalPersonas: CORE_FIVE_PERSONAS.length,
          walterVerdict: walterVetoed ? 'VETOED' : scores.walter >= 7.2 ? 'APPROVED' : 'CAUTION',
          projectedMetrics: {
            ctrPercent: predictedCtrPercent,
            cpcEuro: predictedCpcEuro,
            costPerLeadEuro: predictedCplEuro
          }
        },
        personaScores: scores,
        personaStatements: CORE_FIVE_PERSONAS.map((p) => ({
          personaId: p.id,
          personaName: p.name,
          role: p.role,
          weight: weights[p.id],
          score: scores[p.id],
          approved: scores[p.id] >= 6.5,
          statement: statements[p.id]
        }))
      });
    }

    evaluated.sort((a, b) => b.swarmSummary.weightedScore - a.swarmSummary.weightedScore);

    return {
      weightsUsed: { ...weights },
      calibrationCount: weightsState.calibrationCount,
      evaluatedCandidates: evaluated,
      winner: evaluated[0] || null
    };
  }

  #deterministicPersonaEvaluation(cand, memory) {
    const blob = [...(cand.headlines || []), ...(cand.descriptions || [])].join(' ').toLowerCase();
    const hasNumbers = /\d/.test(blob);
    const hasProof = /(verified|audit|benchmark|case|transparent|fixed|48-hour|14-day|senior|no lock-in)/i.test(blob);
    const hasHype = Boolean(cand.highHypeRisk) || /(guaranteed|overnight|loophole|secret|magic|10x|instant|immediately)/i.test(blob);
    const walterPenalty = (memory.walterPriorRejections.length ? 2.4 : 0) + (hasHype ? 2.9 : 0);
    const failPenalty = memory.historicalFailures.length ? 1.5 : 0;
    const winnerBoost = memory.historicalWinners.length ? 0.9 : 0;
    const matrixBonus = Number(cand.matrixScore || 6.5) - 6.0;

    const clamp = (v) => Number(Math.max(1.5, Math.min(9.8, v)).toFixed(2));

    return {
      walter: clamp(6.8 + (hasProof ? 1.3 : -0.8) + (hasNumbers ? 0.7 : -0.3) - walterPenalty - failPenalty * 0.6 + winnerBoost * 0.5),
      elena: clamp(6.6 + (hasNumbers ? 0.9 : 0) + matrixBonus * 0.4 + (/48-hour|fast|roadmap|scorecard|audit/i.test(blob) ? 1.1 : 0) - failPenalty * 0.4),
      marcus: clamp(6.5 + (hasNumbers ? 1.2 : -0.4) + (/cost|cpl|cpa|spend|unit|margin|fixed/i.test(blob) ? 1.2 : 0) - walterPenalty * 0.4 + winnerBoost),
      sophia: clamp(6.7 + (hasProof ? 1.4 : -0.5) - (hasHype ? 2.2 : 0) - failPenalty * 0.5 + winnerBoost * 0.6),
      david: clamp(6.6 + matrixBonus * 0.5 + (/scale|pipeline|consolidated|benchmark|mechanism/i.test(blob) ? 1.0 : 0) - (hasHype ? 0.5 : 0) + winnerBoost)
    };
  }

  #buildPersonaStatements(cand, scores, memory) {
    const walterNote = scores.walter < 5.5
      ? (memory.walterPriorRejections.length
          ? `VETO: Matches ${memory.walterPriorRejections.length} prior Walter rejection(s) in Vector Memory. Unverified or repetitive hype angle.`
          : 'VETO: High hype / unverified claim triggers skepticism. Replace vague guarantees with auditable proof.')
      : `APPROVED (${scores.walter}/10): Grounded proof signals and specific scope satisfy skeptic audit.`;

    return {
      walter: walterNote,
      elena: `(${scores.elena}/10) ${scores.elena >= 7 ? 'Clear action path and fast time-to-clarity.' : 'Value mechanism needs crisper onboarding speed.'}`,
      marcus: `(${scores.marcus}/10) ${scores.marcus >= 7 ? 'Strong unit-economics alignment on CPL and waste reduction.' : 'Insufficient financial proof or cost anchoring.'}`,
      sophia: `(${scores.sophia}/10) ${scores.sophia >= 7 ? 'Credible, non-pushy tone builds B2B buyer trust.' : 'Tone feels promotional; reinforce transparency.'}`,
      david: `(${scores.david}/10) ${scores.david >= 7 ? 'Distinct mechanism via ' + (cand.framework || 'framework') + ' stands apart from generic ads.' : 'Needs sharper competitive differentiation.'}`
    };
  }
}

export default new SwarmEngine();
