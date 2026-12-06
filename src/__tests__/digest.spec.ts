import { describe, expect, it } from 'vitest';

import { digestFragments, overhangKind } from '../core/digest';
import type { EnzymeSite } from '../types';

function site(enzyme: string, cutTop: number): EnzymeSite {
  return {
    enzyme,
    strand: 1,
    siteStart: Math.max(0, cutTop - 1),
    siteEnd: cutTop + 3,
    cutTop,
    cutBottom: cutTop + 4,
    ambiguous: false,
  };
}

describe('overhangKind', () => {
  it('负值 = 5′，正值 = 3′，0 = 平端', () => {
    expect(overhangKind(-4)).toBe(-1);
    expect(overhangKind(2)).toBe(1);
    expect(overhangKind(0)).toBe(0);
  });
});

describe('digestFragments 线性', () => {
  const inputs = [{ name: 'EcoRI', overhang: -4, sites: [site('EcoRI', 1), site('EcoRI', 11)] }];

  it('两端不完整片段没有切酶，内部片段左右都是该酶', () => {
    const fragments = digestFragments(inputs, 20, 'linear');
    expect(fragments).toHaveLength(3);
    expect(fragments[0]).toMatchObject({
      start: 0,
      end: 1,
      length: 1,
      leftCutters: [],
      rightCutters: ['EcoRI'],
      rightOverhang: -4,
    });
    expect(fragments[1]).toMatchObject({
      start: 1,
      end: 11,
      length: 10,
      leftCutters: ['EcoRI'],
      leftOverhang: -4,
      rightCutters: ['EcoRI'],
    });
    expect(fragments[2]).toMatchObject({
      start: 11,
      end: 20,
      length: 9,
      leftCutters: ['EcoRI'],
      rightCutters: [],
    });
  });
});

describe('digestFragments 环状', () => {
  it('最后一段跨原点，长度按环长计算', () => {
    const inputs = [
      { name: 'PvuI', overhang: 2, sites: [site('PvuI', 100), site('PvuI', 300)] },
      { name: 'NdeI', overhang: -2, sites: [site('NdeI', 200)] },
    ];
    const fragments = digestFragments(inputs, 1000, 'circular');
    expect(fragments.map((fragment) => [fragment.start, fragment.end, fragment.length])).toEqual([
      [100, 200, 100],
      [200, 300, 100],
      [300, 1100, 800],
    ]);
    expect(fragments[0]).toMatchObject({
      leftCutters: ['PvuI'],
      leftOverhang: 2,
      rightCutters: ['NdeI'],
      rightOverhang: -2,
    });
    expect(fragments[2]).toMatchObject({
      leftCutters: ['PvuI'],
      rightCutters: ['PvuI'],
    });
  });

  it('没有位点时返回整条序列', () => {
    const fragments = digestFragments([{ name: 'AarI', overhang: 0, sites: [] }], 500, 'circular');
    expect(fragments).toEqual([
      {
        start: 0,
        end: 500,
        length: 500,
        leftCutters: [],
        leftOverhang: 0,
        rightCutters: [],
        rightOverhang: 0,
      },
    ]);
  });

  it('多个酶同位点时合并显示切酶', () => {
    const fragments = digestFragments(
      [
        { name: 'EcoRI', overhang: -4, sites: [site('EcoRI', 10)] },
        { name: 'BamHI', overhang: -4, sites: [site('BamHI', 10)] },
      ],
      100,
      'circular',
    );
    expect(fragments[0].leftCutters.sort()).toEqual(['BamHI', 'EcoRI']);
    expect(fragments[0].rightCutters.sort()).toEqual(['BamHI', 'EcoRI']);
  });
});
