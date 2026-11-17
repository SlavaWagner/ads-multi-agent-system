/**
 * Exponential Triple Smoothing (Holt-Winters ETS) 30-Day Time-Series Forecaster.
 * Adapted from SlavaWagner/ai-ads-pipeline with multi-currency unit precision.
 */
export default class ETSForecaster {
  static forecast(baselineData, swarmMetricsMultiplier = {}, horizonDays = 30, params = {}) {
    const alpha = params.alpha || 0.35;
    const beta = params.beta || 0.15;
    const gamma = params.gamma || 0.10;
    const period = params.period || 7;

    const dailySeries = baselineData?.dailySeries || [];
    if (!dailySeries.length) {
      throw new Error('ETSForecaster Error: Empty historical daily series provided.');
    }

    const ctrSeries = dailySeries.map((d) => Number(d.ctrPercent || 0));
    const cpcSeries = dailySeries.map((d) => Number(d.cpcEuro ?? d.cpc ?? 0));
    const cplSeries = dailySeries.map((d) => Number(d.cplEuro ?? d.cpa ?? 0));
    const convSeries = dailySeries.map((d) => Number(d.conversions || 0));
    const costSeries = dailySeries.map((d) => Number(d.costEuro ?? d.cost ?? 0));

    const ctrFc = this._holtWintersETS(ctrSeries, horizonDays, alpha, beta, gamma, period);
    const cpcFc = this._holtWintersETS(cpcSeries, horizonDays, alpha, beta, gamma, period);
    const cplFc = this._holtWintersETS(cplSeries, horizonDays, alpha, beta, gamma, period);
    const convFc = this._holtWintersETS(convSeries, horizonDays, alpha, beta, gamma, period);
    const costFc = this._holtWintersETS(costSeries, horizonDays, alpha, beta, gamma, period);

    const ctrUplift = swarmMetricsMultiplier.ctrUplift || 1.12;
    const cpcDiscount = swarmMetricsMultiplier.cpcDiscount || 0.96;
    const cplUplift = swarmMetricsMultiplier.cplUplift || 0.92;

    const startDate = new Date();
    const dailyForecastSeries = [];

    for (let h = 0; h < horizonDays; h++) {
      const forecastDate = new Date(startDate);
      forecastDate.setDate(forecastDate.getDate() + h + 1);
      const dateStr = forecastDate.toISOString().split('T')[0];

      const projCtr = Number(Math.max(0.4, ctrFc.pointForecast[h] * ctrUplift).toFixed(2));
      const projCpc = Number(Math.max(0.15, cpcFc.pointForecast[h] * cpcDiscount).toFixed(2));
      const projCpl = Number(Math.max(2.0, cplFc.pointForecast[h] * cplUplift).toFixed(2));
      const projConvs = Number(Math.max(0.1, convFc.pointForecast[h] * 1.08).toFixed(1));
      const projCost = Number(Math.max(5.0, costFc.pointForecast[h]).toFixed(2));

      dailyForecastSeries.push({
        date: dateStr,
        forecastDay: h + 1,
        projectedCtrPercent: projCtr,
        projectedCpc: projCpc,
        projectedCpl: projCpl,
        projectedConversions: projConvs,
        projectedCost: projCost,
        confidenceInterval: {
          ctrLower: Number(Math.max(0.1, projCtr - ctrFc.stdError * 1.96).toFixed(2)),
          ctrUpper: Number((projCtr + ctrFc.stdError * 1.96).toFixed(2)),
          cplLower: Number(Math.max(1.0, projCpl - cplFc.stdError * 1.96).toFixed(2)),
          cplUpper: Number((projCpl + cplFc.stdError * 1.96).toFixed(2))
        }
      });
    }

    const totalProjectedSpend = dailyForecastSeries.reduce((s, d) => s + d.projectedCost, 0);
    const totalProjectedConvs = dailyForecastSeries.reduce((s, d) => s + d.projectedConversions, 0);
    const avgProjectedCtr = dailyForecastSeries.reduce((s, d) => s + d.projectedCtrPercent, 0) / horizonDays;
    const avgProjectedCpc = dailyForecastSeries.reduce((s, d) => s + d.projectedCpc, 0) / horizonDays;
    const avgProjectedCpl = totalProjectedConvs > 0
      ? totalProjectedSpend / totalProjectedConvs
      : dailyForecastSeries.reduce((s, d) => s + d.projectedCpl, 0) / horizonDays;

    return {
      model: 'Exponential Triple Smoothing (Holt-Winters ETS)',
      etsParameters: { alpha, beta, gamma, seasonalPeriod: period },
      baselineSource: baselineData.source || 'Google Ads Account Baseline Stream',
      horizonDays,
      trendVelocityPercentPerWeek: Number((ctrFc.trendSlope * 7).toFixed(2)),
      aggregatedForecast: {
        totalProjectedSpend: Number(totalProjectedSpend.toFixed(2)),
        totalProjectedConversions: Number(totalProjectedConvs.toFixed(1)),
        avgProjectedCtrPercent: Number(avgProjectedCtr.toFixed(2)),
        avgProjectedCpc: Number(avgProjectedCpc.toFixed(2)),
        avgProjectedCpl: Number(avgProjectedCpl.toFixed(2))
      },
      dailyForecastSeries
    };
  }

  static _holtWintersETS(series, horizon, alpha, beta, gamma, period) {
    const len = series.length;
    let level = series[0];
    let trend = len > 1 ? (series[len - 1] - series[0]) / len : 0;
    const seasonals = new Array(period).fill(0);

    for (let i = 0; i < period && i < len; i++) {
      seasonals[i] = series[i] - level;
    }

    const errors = [];
    for (let t = 0; t < len; t++) {
      const val = series[t];
      const sIdx = t % period;
      const prevLevel = level;

      level = alpha * (val - seasonals[sIdx]) + (1 - alpha) * (prevLevel + trend);
      trend = beta * (level - prevLevel) + (1 - beta) * trend;
      seasonals[sIdx] = gamma * (val - level) + (1 - gamma) * seasonals[sIdx];

      errors.push(val - (prevLevel + trend + seasonals[sIdx]));
    }

    const mse = errors.reduce((acc, err) => acc + err * err, 0) / Math.max(1, errors.length);
    const stdError = Math.sqrt(mse);

    const pointForecast = [];
    for (let h = 1; h <= horizon; h++) {
      const sIdx = (len + h - 1) % period;
      pointForecast.push(level + h * trend + seasonals[sIdx]);
    }

    return { level, trendSlope: trend, seasonals, stdError, pointForecast };
  }
}
