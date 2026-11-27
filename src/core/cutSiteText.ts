/**
 * 双链切割位点的文本表示（酶切分析列表用）。
 *
 * 上链 5′→3′ 标 ↓，下链 3′→5′ 标 ↑；IIS 型酶（BsaI、FokI 等）切口在识别序列之外，
 * 序列外用 N 补齐；N 连续超过 4 个时写成 N(n) 省略，避免一行过长。
 *
 * 例：BsaI → 上 GGTCTCN↓NNNN，下 CCAGAGN(5)↑；EcoRI → 上 G↓AATTC，下 CTTAA↑G。
 */
import { complement } from './seq';

export interface CutSiteText {
  top: string;
  bottom: string;
}

interface CutSiteInput {
  site: string;
  cutTop: number;
  cutBottomAbs: number;
}

/** N 段：≤4 个写实体 N，更多写 N(n) */
function nRun(count: number): string {
  if (count <= 0) {
    return '';
  }
  return count <= 4 ? 'N'.repeat(count) : `N(${count})`;
}

export function cutSiteText(enzyme: CutSiteInput): CutSiteText {
  const site = enzyme.site.toUpperCase();
  const bottomSite = complement(site);
  const length = site.length;
  const start = Math.min(0, enzyme.cutTop, enzyme.cutBottomAbs);
  const end = Math.max(length, enzyme.cutTop, enzyme.cutBottomAbs);

  const build = (strand: 'top' | 'bottom', cut: number): string => {
    let out = '';
    let pendingN = 0;
    const flushN = (): void => {
      out += nRun(pendingN);
      pendingN = 0;
    };
    for (let pos = start; pos <= end; pos += 1) {
      if (pos === cut) {
        flushN();
        out += strand === 'top' ? '↓' : '↑';
      }
      if (pos === end) {
        break;
      }
      const inSite = pos >= 0 && pos < length;
      if (inSite) {
        flushN();
        out += strand === 'top' ? site[pos] : bottomSite[pos];
      } else {
        pendingN += 1;
      }
    }
    flushN();
    return out;
  };

  return { top: build('top', enzyme.cutTop), bottom: build('bottom', enzyme.cutBottomAbs) };
}
