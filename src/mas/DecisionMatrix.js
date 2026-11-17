/**
 * Six-Dimensional (6-D) Ad Creative Decision Matrix & Scoring Engine.
 * Grades ad candidates A / B / C / D using weighted conversion, audience, hook, tension, and sentiment signals.
 */
export class DecisionMatrix {
  static evaluate(variant) {
    const framework = variant.framework || 'PAS (Problem-Agitate-Solve)';
    const angleName = variant.angleName || 'Core Offer Value';
    const hookType = variant.hookType || 'Proof Hook';
    const lifecycle = variant.lifecycle || 'Solution-Aware / Evaluation';
    const textBlob = [
      ...(variant.headlines || []),
      ...(variant.longHeadlines || []),
      ...(variant.descriptions || [])
    ]
      .join(' ')
      .toLowerCase();

    const sophistication = variant.marketSophistication || 2;
    const sentiment = variant.sentimentPolarity !== undefined
      ? variant.sentimentPolarity
      : (variant.highHypeRisk ? 0.9 : 0.35);

    const hasConcreteNumbers = /\d/.test(textBlob);
    const hasTrustSignals = /(verified|audit|transparent|benchmark|case|fixed|clear|no lock-in|48-hour|14-day)/i.test(textBlob);
    const hasHypeWords = /(guaranteed|overnight|loophole|secret|magic|10x|instant|immediately|sofort|jetzt)/i.test(textBlob);
    const hasActionCta = /(compare|review|calculate|request|audit|check|preview|explore|get)/i.test(textBlob);

    let conversionPotential = 6.2;
    if (hasConcreteNumbers) conversionPotential += 1.1;
    if (hasActionCta) conversionPotential += 0.9;
    if (hasTrustSignals) conversionPotential += 1.0;
    if (hasHypeWords) conversionPotential -= 1.4;
    if ((variant.walterRejectionMatches || 0) > 0) conversionPotential -= 1.5;

    let audienceFit = 6.5;
    if (/(b2b|team|decision|operator|lead|cost|margin|pipeline|cpa)/i.test(textBlob)) audienceFit += 1.4;
    if (/high-intent|most-aware|solution-aware/i.test(lifecycle)) audienceFit += 0.6;
    if ((variant.failedHistoryMatches || 0) > 0) audienceFit -= 1.2;

    let hookStrength = 6.4;
    if (/(proof|number|comparison|mechanism|mistake|contrarian|demonstration)/i.test(hookType)) hookStrength += 1.3;
    if ((variant.headlines || []).every((h) => h.length <= 30 && h.length >= 12)) hookStrength += 0.7;

    let emotionalTension = 6.3;
    if (/(stop|costly|hidden|leak|risk|without|zero|before|gap)/i.test(textBlob)) emotionalTension += 1.3;
    if (hasHypeWords) emotionalTension -= 1.1;

    let sentimentFit = 6.8;
    if (hasTrustSignals && !hasHypeWords) sentimentFit += 1.5;
    if (hasHypeWords) sentimentFit -= 2.2;

    const clamp = (n) => Number(Math.max(1.0, Math.min(9.9, n)).toFixed(2));
    const breakdown = {
      conversionPotential: clamp(conversionPotential),
      audienceFit: clamp(audienceFit),
      hookStrength: clamp(hookStrength),
      emotionalTension: clamp(emotionalTension),
      sentimentFit: clamp(sentimentFit)
    };

    const weightedScore = Number(
      (
        0.35 * breakdown.conversionPotential +
        0.20 * breakdown.audienceFit +
        0.15 * breakdown.hookStrength +
        0.15 * breakdown.emotionalTension +
        0.15 * breakdown.sentimentFit
      ).toFixed(2)
    );

    let grade = 'D';
    let recommendation = 'Kill / Rewrite: Fails skeptics, proof threshold, or policy alignment.';
    if (weightedScore >= 8.0) {
      grade = 'A';
      recommendation = 'PMF Candidate: Advance to Swarm Testing & Priority Scale.';
    } else if (weightedScore >= 6.5) {
      grade = 'B';
      recommendation = 'Test-Worthy: Solid structure; stage PAUSED for challenger split test.';
    } else if (weightedScore >= 5.0) {
      grade = 'C';
      recommendation = 'Marginal: Low-budget validation only after proof enrichment.';
    }

    return {
      variantId: variant.variantId,
      grade,
      weightedScore,
      breakdown,
      recommendation,
      vectorization: {
        d1_framework: framework,
        d2_angle: angleName,
        d3_lifecycle: lifecycle,
        d4_marketSophistication: sophistication,
        d5_hookType: hookType,
        d6_sentimentPolarity: sentiment
      }
    };
  }
}

export default DecisionMatrix;
