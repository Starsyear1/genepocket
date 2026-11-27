import { describe, expect, it } from 'vitest';

import {
  formatBase,
  formatCounter,
  formatDateTime,
  formatGc,
  formatLength,
  formatPercent,
  formatRange,
  formatRangeWithLength,
  formatTm,
  groupThousands,
  snapToStep,
} from '../core/format';
import { GENETIC_CODE, isStopCodon, translate } from '../core/geneticCode';
import { PLASMID_SEQ } from './fixtures';

describe('工具链冒烟', () => {
  it('纯函数层可在 Node 里直接跑（不依赖 DOM）', () => {
    expect(typeof PLASMID_SEQ).toBe('string');
    expect(PLASMID_SEQ.length).toBe(4732);
  });

  it('json 酶库能被静态导入', async () => {
    const mod = await import('../data/enzymes');
    expect(mod.ENZYME_COUNT).toBe(428);
  });
});

describe('format（唯一 1-based 出口）', () => {
  it('长度：4,732 bp', () => {
    expect(formatLength(4732)).toBe('4,732 bp');
    expect(formatLength(60)).toBe('60 bp');
    expect(groupThousands(1234567)).toBe('1,234,567');
  });

  it('区间：601–626 (26 bp)', () => {
    const range = { start: 600, end: 626 };
    expect(formatRange(range, 4732, 'circular')).toBe('601–626');
    expect(formatRangeWithLength(range, 4732, 'circular')).toBe('601–626 (26 bp)');
    expect(formatRange({ start: 0, end: 1 }, 4732, 'circular')).toBe('1–1');
    expect(formatBase(600, 4732)).toBe('601');
  });

  it('区间：环状跨原点终点按 len 环绕（4,601–120）', () => {
    expect(formatRange({ start: 4600, end: 4852 }, 4732, 'circular')).toBe('4,601–120');
    expect(formatRangeWithLength({ start: 4600, end: 4852 }, 4732, 'circular')).toBe(
      '4,601–120 (252 bp)',
    );
  });

  it('Tm：62.3 ℃；GC：52.4%；百分比', () => {
    expect(formatTm(62.34)).toBe('62.3 ℃');
    expect(formatTm(62.36)).toBe('62.4 ℃');
    expect(formatTm(null)).toBe('—');
    expect(formatGc(52.35)).toBe('52.4%');
    expect(formatGc(null)).toBe('—');
    expect(formatPercent(99.95)).toBe('100.0%');
    expect(formatCounter(3, 17)).toBe('3/17');
  });

  it('空区间显示占位符', () => {
    expect(formatRange(null, 100, 'linear')).toBe('—');
    expect(formatRange({ start: 5, end: 5 }, 100, 'linear')).toBe('—');
  });

  it('日期与档位吸附', () => {
    expect(formatDateTime(new Date(2026, 10, 15, 1, 44).getTime())).toBe('2026-11-15 01:44');
    expect(snapToStep(16.4, [8, 10, 12, 14, 16, 18, 20])).toBe(16);
    expect(snapToStep(9, [8, 10, 12])).toBe(8);
    // 正好中点时取较小档位（确定性行为，避免 UI 抖动）
    expect(snapToStep(15, [14, 16])).toBe(14);
  });
});

describe('translate', () => {
  it('密码表 64 项', () => {
    expect(Object.keys(GENETIC_CODE)).toHaveLength(64);
    expect(GENETIC_CODE.ATG).toBe('M');
    expect(GENETIC_CODE.TAA).toBe('*');
    expect(isStopCodon('TAG')).toBe(true);
  });

  it('已知 CDS 翻译正确', () => {
    // ATG + AAA + GGG + TGC + TAA
    expect(translate('ATGAAAGGGTGCTAA', 0)).toBe('MKGC*');
  });

  it('frame 偏移与末尾不足 3 个碱基丢弃', () => {
    expect(translate('XXATGAAATAA', 2)).toBe('MK*');
    expect(translate('ATGAAAT', 0)).toBe('MK');
  });

  it('简并/未知密码子 → X', () => {
    expect(translate('ATNAAA', 0)).toBe('XK');
  });
});
