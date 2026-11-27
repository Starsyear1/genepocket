import { beforeEach, describe, expect, it } from 'vitest';

import {
  EMPTY_METHYL_SELECTIONS,
  scanMethylation,
  type MethylSelections,
} from '../core/methylation';
import { useMethylStore } from '../store/methylationStore';

const pick = (systems: Array<keyof MethylSelections>): MethylSelections => {
  const out = { ...EMPTY_METHYL_SELECTIONS };
  for (const system of systems) {
    out[system] = true;
  }
  return out;
};

describe('scanMethylation', () => {
  it('dam：GATC 标识两条链的腺嘌呤', () => {
    const result = scanMethylation('GGGATCCC', 'linear', pick(['dam']));
    expect(result.sites).toHaveLength(1);
    expect(result.sites[0].enzyme).toBe('Dam');
    expect(result.sites[0].start).toBe(2);
    // 正链 A 在起点 +1；负链 A 对应正链 T（起点 +2）
    expect([...result.topBases]).toEqual([3]);
    expect([...result.bottomBases]).toEqual([4]);
  });

  it('dcm：CCWGG 标识内部胞嘧啶（W 可为 A / T）', () => {
    const result = scanMethylation('TCCAGGA', 'linear', pick(['dcm']));
    expect(result.sites).toHaveLength(1);
    expect(result.sites[0].enzyme).toBe('Dcm');
    expect([...result.topBases]).toEqual([2]);
    expect([...result.bottomBases]).toEqual([4]);
  });

  it('EcoKI：AAC(N6)GTGC 每链一个腺嘌呤', () => {
    const result = scanMethylation('AACAAAAAAGTGC', 'linear', pick(['typeI']));
    expect(result.sites).toHaveLength(1);
    expect(result.sites[0].enzyme).toBe('EcoKI');
    expect([...result.topBases]).toEqual([0]);
    expect([...result.bottomBases]).toEqual([10]);
  });

  it('EcoBI：TGA(N8)TGCT 每链一个腺嘌呤', () => {
    const result = scanMethylation('TGAAAAAAAAATGCT', 'linear', pick(['typeI']));
    expect(result.sites).toHaveLength(1);
    expect(result.sites[0].enzyme).toBe('EcoBI');
    expect([...result.topBases]).toEqual([2]);
  });

  it('CpG：只扫 CG 二核苷酸', () => {
    const result = scanMethylation('ACGTA', 'linear', pick(['cpg']));
    expect(result.sites).toHaveLength(1);
    expect(result.sites[0].enzyme).toBe('CpG');
    expect([...result.topBases]).toEqual([1]);
  });

  it('环状序列跨原点也能命中', () => {
    const linear = scanMethylation('ATCG', 'linear', pick(['dam']));
    expect(linear.sites).toHaveLength(0);
    const circular = scanMethylation('ATCG', 'circular', pick(['dam']));
    expect(circular.sites).toHaveLength(1);
    // ATCG 环化后从 3 号位读起是 GATC（G→A→T→C）
    expect(circular.sites[0].start).toBe(3);
    expect([...circular.topBases]).toEqual([0]);
    expect([...circular.bottomBases]).toEqual([1]);
  });

  it('未勾选任何系统时返回空结果', () => {
    const result = scanMethylation('GATCGATC', 'linear', { ...EMPTY_METHYL_SELECTIONS });
    expect(result.sites).toHaveLength(0);
    expect(result.topBases.size).toBe(0);
  });
});

describe(' methylationStore 互斥', () => {
  beforeEach(() => {
    useMethylStore.getState().clear();
  });

  it('勾选 CpG 会清掉 dam / dcm / I 型', () => {
    const store = useMethylStore.getState();
    store.toggle('dam');
    store.toggle('dcm');
    store.toggle('cpg');
    const next = useMethylStore.getState().selections;
    expect(next).toEqual({ dam: false, dcm: false, typeI: false, cpg: true });
  });

  it('勾选 dam 会清掉 CpG', () => {
    useMethylStore.getState().toggle('cpg');
    useMethylStore.getState().toggle('dam');
    const next = useMethylStore.getState().selections;
    expect(next).toEqual({ dam: true, dcm: false, typeI: false, cpg: false });
  });
});
