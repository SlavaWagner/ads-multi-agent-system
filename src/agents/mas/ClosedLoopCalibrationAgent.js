import chalk from 'chalk';
import { BaseCliAgent } from '../BaseCliAgent.js';
import ClosedLoopCalibrator from '../../mas/ClosedLoopCalibrator.js';
import swarmEngine, { CORE_FIVE_PERSONAS } from '../../mas/SwarmEngine.js';

export class ClosedLoopCalibrationAgent extends BaseCliAgent {
  constructor() {
    super({
      id: 'mas-calibrate',
      name: 'Closed-Loop Feedback & 5-Persona Swarm Calibrator',
      group: 'MULTI_AGENT_SYSTEM',
      category: 'Pillar 4 — Reinforcement Learning & Weight Calibration',
      description:
        'Reconciles Swarm CTR/CPL predictions against real Google Ads outcomes after >=14 days, attributes error across the 5 Council Personas (led by Walter), and updates persisted calibration weights.',
      pairedTools: ['report_ads', 'report_campaigns']
    });
  }

  async run(registry, ctx = {}) {
    this.printBanner(ctx);
    const cid = ctx.customerId || 'default';
    const result = await ClosedLoopCalibrator.runCalibrationSweep(registry, {
      customerId: cid,
      loginCustomerId: ctx.loginCustomerId,
      minAgeDays: Number(ctx.minAgeDays ?? 14),
      forceMature: Boolean(ctx.forceMature)
    });

    this.saveArtifact(result, Boolean(ctx.json));

    if (ctx.json) {
      console.log(JSON.stringify(result, null, 2));
      return result;
    }

    const weightsState = swarmEngine.getWeightsState();
    console.log(chalk.cyan(`Calibration Status: ${chalk.bold(result.status)} | Completed Calibrations: ${weightsState.calibrationCount}`));
    if (result.message) {
      console.log(chalk.gray(`  ${result.message}`));
    }

    this.printTable(
      ['Persona ID', 'Role', 'Current Calibrated Weight'],
      CORE_FIVE_PERSONAS.map((p) => [
        p.name,
        p.role,
        `${(Number(weightsState.weights[p.id] || 0.2) * 100).toFixed(2)}%`
      ]),
      { title: 'Active 5-Persona Swarm Council Weights' }
    );

    if (result.calibrations?.length) {
      this.printTable(
        ['Prediction', 'Pred CTR / CPL', 'Actual CTR / CPL', 'Emp Score'],
        result.calibrations.map((c) => [
          c.predictionId,
          `${c.forecastVsReality.predictedCtrPercent}% / €${c.forecastVsReality.predictedCplEuro}`,
          `${c.forecastVsReality.actualCtrPercent}% / €${c.forecastVsReality.actualCplEuro}`,
          `${c.forecastVsReality.empiricalScore}/10`
        ]),
        { title: 'Newly Calibrated Closed-Loop Outcomes' }
      );
    }

    return result;
  }
}
