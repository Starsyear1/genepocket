import { describe, expect, it } from 'vitest';

import { analyzeProtein, proteinSummary } from '../core/protein';

/**
 * 参考值由 Biopython 1.88 ProteinAnalysis 计算：
 *   MW / pI / extinction / instability / charge_at_pH
 */
const SEQ =
  'MGSSHHHHHHSSGLVPRGSHMASMTGGQQMGRGSEFELRRQACGRTRAPPPPPLRSGC' +
  'WYVQDSNGQPLWYPAQITGKTLLVTYNGSFCYVIGHEGKHVAIAKLMQEYGCPD' +
  'WYVQDSNGQPLWYPAQITGKTLLVTYNGSFCYVIGHEGKHVAIAKLMQEYGCPD';

describe('protein analysis', () => {
  it('matches ProtParam/Biopython reference values', () => {
    const result = analyzeProtein(SEQ);
    expect(result.length).toBe(166);
    expect(result.molecularWeight).toBeCloseTo(18386.6507, 1);
    expect(result.pI).toBeCloseTo(8.533825, 2);
    expect(result.extinctionReduced).toBe(36900);
    expect(result.extinctionOxidized).toBe(37275);
    expect(result.abs01Reduced).toBeCloseTo(36900 / 18386.6507, 5);
    expect(result.abs01Oxidized).toBeCloseTo(37275 / 18386.6507, 5);
    expect(result.instabilityIndex).toBeCloseTo(41.2054217, 3);
    expect(result.stable).toBe(false);
    expect(result.frequencies.A).toBeCloseTo(5.4216867, 4);
    expect(result.frequencies.G).toBeCloseTo(12.6506024, 4);
    expect(result.netCharge.find((point) => point.pH === 4)?.charge).toBeCloseTo(21.21, 2);
    expect(result.netCharge.find((point) => point.pH === 7)?.charge).toBeCloseTo(3.41, 2);
    expect(result.netCharge.find((point) => point.pH === 10)?.charge).toBeCloseTo(-11.52, 2);
  });

  it('ignores a trailing stop for properties and keeps it in the summary', () => {
    const result = analyzeProtein(`${SEQ}*`);
    expect(result.length).toBe(166);
    expect(result.hasInternalStop).toBe(false);
    expect(proteinSummary(`${SEQ}*`)).toBe('MGSS…GCPD*');
  });

  it('detects an internal stop', () => {
    const result = analyzeProtein('MK*V');
    expect(result.length).toBe(3);
    expect(result.hasInternalStop).toBe(true);
  });
});
