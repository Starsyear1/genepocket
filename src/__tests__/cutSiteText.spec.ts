import { describe, expect, it } from 'vitest';

import { cutSiteText } from '../core/cutSiteText';
import { getEnzyme } from '../data/enzymes';

function enzyme(name: string) {
  const found = getEnzyme(name);
  if (found === undefined) {
    throw new Error(`missing enzyme ${name}`);
  }
  return found;
}

describe('cutSiteText 双链切割文本', () => {
  it('EcoRI：上链 ↓、下链 ↑，无 N 补齐', () => {
    const lines = cutSiteText(enzyme('EcoRI'));
    expect(lines.top).toBe('G↓AATTC');
    expect(lines.bottom).toBe('CTTAA↑G');
  });

  it('BsaI（IIS）：识别序列外用 N 标出两个切口', () => {
    const lines = cutSiteText(enzyme('BsaI'));
    // GGTCTC(1/5)：上链切在第 1 个 N 后，下链切在第 5 个 N 后
    expect(lines.top).toBe('GGTCTCN↓NNNN');
    expect(lines.bottom).toBe('CCAGAGN(5)↑');
  });

  it('FokI（切口更远）：超过 4 个 N 用 N(n) 省略', () => {
    const lines = cutSiteText(enzyme('FokI'));
    // GGATG(9/13)：上链 N(9) 后切，余 4 个 N；下链 N(13) 后切
    expect(lines.top).toBe('GGATGN(9)↓NNNN');
    expect(lines.bottom).toBe('CCTACN(13)↑');
  });

  it('SphI（3′ 突出端）：下链切口在识别序列内', () => {
    const lines = cutSiteText(enzyme('SphI'));
    expect(lines.top).toBe('GCATG↓C');
    expect(lines.bottom).toBe('C↑GTACG');
  });
});

