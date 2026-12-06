/**
 * QA 补充测试｜大文件与性能红线（PRD F-06、ARCHITECTURE §5.2/§5.3/§5.4 预算）
 *
 * 目的不是卡死性能，而是确保「导入任意 ≤ 2 Mb 合法文件不崩溃、不 ANR」这一 P0：
 *   - 2 Mb GenBank 解析（F-06 首屏 ≤ 8 s）
 *   - 2 Mb × 428 酶扫描不崩（架构规定 > 50 kb 走 Worker，这里验证主线程可完成）
 *   - 2 Mb 参考 + 800 bp 读段比对（架构预算 900 ms）
 *   - 20 kb 参考的比对 / 引物设计红线（120 ms / 500 ms）
 *
 * 断言阈值留了裕量（繁忙机器不误报），实际耗时全部打印，供 QA 报告引用。
 */
import { describe, expect, it } from 'vitest';

import { alignPair } from '../../core/align';
import { findEnzymeSites } from '../../core/enzymes';
import { nowMs } from '../../core/format';
import { designPrimers, DEFAULT_PRIMER_PARAMS } from '../../core/primers';
import { DEFAULT_TM_OPTIONS } from '../../core/tm';
import { ENZYMES } from '../../data/enzymes';
import { parseGenBank } from '../../io/genbank';
import { makeRandomSequence } from '../fixtures';

function gbText(seq: string, topology: 'linear' | 'circular'): string {
  const lines = [
    `LOCUS       big-${seq.length} ${seq.length} bp    DNA     ${topology} SYN 15-NOV-2026`,
    'DEFINITION  qa large fixture.',
    'FEATURES             Location/Qualifiers',
    `     CDS             1..${Math.min(300, seq.length)}`,
    '                     /label="CDS1"',
    'ORIGIN',
  ];
  const lower = seq.toLowerCase();
  for (let i = 0; i < lower.length; i += 60) {
    lines.push(`${(i + 1).toString().padStart(9, ' ')} ${lower.slice(i, i + 60).match(/.{1,10}/g)!.join(' ')}`);
  }
  lines.push('//');
  return lines.join('\n');
}

describe('QA 性能与健壮性｜2 Mb 文件（F-06）', () => {
  const BIG = makeRandomSequence(2_000_000, 424242);

  it('2 Mb 环状 GenBank 解析 ≤ 8 s，长度与拓扑正确', () => {
    const text = gbText(BIG, 'circular');
    const t0 = nowMs();
    const parsed = parseGenBank(text, 'big.gb');
    const elapsed = nowMs() - t0;
    console.log(`[QA perf] 2 Mb GenBank 解析 ${Math.round(elapsed)} ms，文件 ${(text.length / 1e6).toFixed(2)} MB`);
    expect(parsed.kind).toBe('doc');
    if (parsed.kind === 'doc') {
      expect(parsed.doc.seqLength).toBe(2_000_000);
      expect(parsed.doc.topology).toBe('circular');
      expect(parsed.doc.sequence).toBe(BIG.toLowerCase());
    }
    expect(elapsed).toBeLessThan(8000);
  });

  it('2 Mb 序列 × 428 酶扫描不崩（记录耗时；> 50 kb 应由 Worker 承担）', () => {
    const t0 = nowMs();
    const sites = findEnzymeSites(BIG, ENZYMES, 'circular');
    const elapsed = nowMs() - t0;
    console.log(`[QA perf] 2 Mb × ${ENZYMES.length} 酶扫描 ${Math.round(elapsed)} ms，命中酶 ${sites.size}`);
    expect(sites.size).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(30_000);
  });

  it('2 Mb 参考 + 800 bp 读段比对 ≤ 2 s 且位置正确', () => {
    const read = BIG.slice(1_000_000, 1_000_800);
    const t0 = nowMs();
    const r = alignPair(BIG, read, 'linear');
    const elapsed = nowMs() - t0;
    console.log(`[QA perf] 2 Mb 参考 + 800 bp 读段比对 ${Math.round(elapsed)} ms`);
    expect(r).not.toBeNull();
    expect(r?.identity).toBe(100);
    expect(r?.refRange).toEqual({ start: 1_000_000, end: 1_000_800 });
    expect(elapsed).toBeLessThan(2000);
  });
});

describe('QA 性能与健壮性｜20 kb 红线（ARCHITECTURE §5.2/§5.3/§5.4）', () => {
  const REF = makeRandomSequence(20_000, 9911);

  it('20 kb 参考 + 800 bp 读段比对 ≤ 300 ms（红线 120 ms）', () => {
    const read = REF.slice(5_000, 5_800);
    const t0 = nowMs();
    const r = alignPair(REF, read, 'circular');
    const elapsed = nowMs() - t0;
    console.log(`[QA perf] 20 kb 比对 ${Math.round(elapsed)} ms`);
    expect(r?.identity).toBe(100);
    expect(elapsed).toBeLessThan(300);
  });

  it('20 kb 序列引物设计 ≤ 500 ms（红线 120 ms）', () => {
    const t0 = nowMs();
    const r = designPrimers({
      seq: REF,
      topo: 'circular',
      region: { start: 600, end: 1400 },
      params: DEFAULT_PRIMER_PARAMS,
      tmOpts: DEFAULT_TM_OPTIONS,
    });
    const elapsed = nowMs() - t0;
    console.log(`[QA perf] 20 kb 引物设计 ${Math.round(elapsed)} ms，产出 ${r.pairs.length} 对`);
    expect(r.pairs.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(500);
  });

  it('20 kb × 428 酶扫描 ≤ 300 ms', () => {
    const t0 = nowMs();
    const sites = findEnzymeSites(REF, ENZYMES, 'circular');
    const elapsed = nowMs() - t0;
    console.log(`[QA perf] 20 kb × 428 酶扫描 ${Math.round(elapsed)} ms`);
    expect(sites.size).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(300);
  });
});
