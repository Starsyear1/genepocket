import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { createDocSkeleton, createSourceInfo } from '../io/naming';
import CircularMap from '../ui/map/CircularMap';
import LinearMap from '../ui/map/LinearMap';
import type { Feature, SequenceDoc } from '../types';

function makeDoc(): SequenceDoc {
  const seq = 'ATGC'.repeat(1183);
  const source = createSourceInfo('pGP-EGFP.gb', 'genbank', 100, seq);
  const doc = createDocSkeleton({ id: 'd1', name: 'pGP-EGFP.gb', sequence: seq, topology: 'circular', source });
  const defs: Array<[string, number, number, string]> = [
    ['CMV enhancer', 0, 380, '#7C3AED'],
    ['CMV promoter', 380, 589, '#7C3AED'],
    ['EGFP', 700, 1422, '#0E7C86'],
    ['BGH poly(A)', 1423, 1650, '#7E22CE'],
    ['pUC ori', 1650, 2200, '#4B5563'],
    ['AmpR', 2200, 3000, '#B91C1C'],
    ['SV40 ori', 3000, 3200, '#4B5563'],
    ['T7 promoter', 3200, 3300, '#7C3AED'],
    ['WPRE', 3300, 3800, '#6B7280'],
    ['Kozak', 3800, 3830, '#6B7280'],
  ];
  doc.features = defs.map(([name, start, end, color], i) => ({
    id: `f${i}`,
    name,
    type: 'misc',
    start,
    end,
    strand: 1,
    color,
    colorSource: 'file',
    qualifiers: {},
    fromFile: true,
  })) as Feature[];
  doc.primers = [
    { id: 'p1', name: 'CMV-F', sequence: 'ATGC', bindStart: 400, bindEnd: 420, strand: 1, tm: 60, color: '#B25E00', createdAt: 0 },
  ];
  return doc;
}

const layers = { features: true, primers: true, enzymes: true, labels: true };
const sites = Array.from({ length: 24 }, (_v, i) => ({ name: `E${i}`, base: i * 190 }));

describe('map render', () => {
  it('线性图谱无 NaN，且每个特征名都出现', () => {
    const html = renderToString(
      createElement(LinearMap, {
        doc: makeDoc(),
        layers,
        enzymeSites: sites,
        selectedId: null,
        coverage: null,
        mode: 'light' as const,
        onSelect: () => undefined,
        onOverflow: () => undefined,
      }),
    );
    expect(html).not.toContain('NaN');
    for (const name of ['CMV enhancer', 'EGFP', 'BGH poly', 'pUC ori', 'AmpR', 'WPRE', 'Kozak']) {
      expect(html).toContain(name);
    }
  });

  it('环形图谱无 NaN，标签可见', () => {
    const html = renderToString(
      createElement(CircularMap, {
        doc: makeDoc(),
        layers,
        enzymeSites: sites,
        selectedId: null,
        coverage: null,
        mode: 'dark' as const,
        onSelect: () => undefined,
        onOverflow: () => undefined,
      }),
    );
    expect(html).not.toContain('NaN');
    // GenePad 风格：双环骨架（2 个 circle）+ 特征箭头带 + 环外标签
    expect(html).toContain('EGFP');
    expect(html).toContain('Kozak');
    expect(html).toContain('AmpR');
    expect(html.match(/<circle/g)?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(html.match(/<path/g)?.length ?? 0).toBeGreaterThan(10);
    // 刻度按 1/2/2.5/5×10ⁿ 凑整（4732 bp → 0 / 500 / 1000 …）
    expect(html).toContain('>500<');
    expect(html).toContain('Circular');
  });
});
