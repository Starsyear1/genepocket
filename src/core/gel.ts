/**
 * 1% 琼脂糖凝胶电泳模拟图（纯函数，输出 SVG 字符串）。
 *
 * 只做“按片段大小画条带”的示意，不做迁移率物理模拟：
 *   - 纵轴按 log10(bp) 排布，符合 0.5–10 kb 区间的直观分离效果；
 *   - 条带亮度按片段质量（长度）相对值；
 *   - Marker 使用 1 kb ladder，条带旁标大小；
 *   - 每个泳道可独立给标签，组合酶切 / 单酶切都能画。
 */
import { getLanguage } from '../i18n';

export interface GelBand {
  /** 片段长度 bp */
  size: number;
  /** 0–1，条带亮度；按质量占比计算 */
  intensity: number;
  /** 条带右侧文字；不传则自动格式化 */
  label?: string;
}

export interface GelLane {
  label: string;
  bands: readonly GelBand[];
  /** Marker 泳道：条带用冷色，标签放左侧 */
  ladder?: boolean;
}

export interface GelSvgOptions {
  title: string;
  subtitle?: string;
  lanes: readonly GelLane[];
  width?: number;
  height?: number;
  /** 凝胶浓度文案，默认 1% */
  agarose?: string;
  /** 左侧刻度使用的条带大小；默认 1 kb ladder，自定义 Marker 时传入其条带 */
  ladderSizes?: readonly number[];
}

/** 1 kb DNA ladder（常见条带） */
export const GEL_LADDER_1KB: readonly number[] = [
  10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1000, 500,
];

const MIN_BP = 100;
const MAX_BP = 15000;
const TOP = 76;
const BOTTOM = 48;
const LEFT = 92;
const RIGHT = 24;

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function formatGelSize(size: number): string {
  if (size >= 1000) {
    const kb = size / 1000;
    return `${Number.isInteger(kb) ? kb.toFixed(0) : kb.toFixed(1)} kb`;
  }
  return `${Math.round(size)} bp`;
}

/** bp → 凝胶纵坐标（log 刻度） */
export function gelY(size: number, top: number, height: number): number {
  const clamped = Math.max(MIN_BP, Math.min(MAX_BP, size));
  const ratio = Math.log10(MAX_BP / clamped) / Math.log10(MAX_BP / MIN_BP);
  return top + ratio * height;
}

/** 单条带亮度：质量越大越亮，最低 0.28 */
export function bandIntensity(size: number, maxSize: number): number {
  if (maxSize <= 0) {
    return 0.6;
  }
  return 0.28 + 0.72 * Math.min(1, size / maxSize);
}

export function buildGelSvg(options: GelSvgOptions): string {
  const width = options.width ?? 760;
  const height = options.height ?? 520;
  const lanes = options.lanes.length > 0 ? options.lanes : [{ label: 'Digest', bands: [] }];
  const gelLeft = LEFT;
  const gelWidth = width - LEFT - RIGHT;
  const gelTop = TOP;
  const gelHeight = height - TOP - BOTTOM;
  const laneWidth = gelWidth / lanes.length;
  // 左侧刻度跟随当前 Marker 的条带：自定义 Marker 后标签立即更新。
  const ladderSizes = Array.from(
    new Set(
      (options.ladderSizes ?? GEL_LADDER_1KB)
        .filter((size) => Number.isFinite(size) && size > 0)
        .map((size) => Math.round(size)),
    ),
  ).sort((a, b) => b - a);
  let lastLabelY = Number.NEGATIVE_INFINITY;
  const grid = ladderSizes
    .map((size) => {
      const y = gelY(size, gelTop + 26, gelHeight - 40);
      // 刻度太密时隔一条标一次文字，避免左侧标签互相压住
      const showLabel = y - lastLabelY >= 13;
      if (showLabel) {
        lastLabelY = y;
      }
      return `<g>
        <line x1="${gelLeft}" x2="${gelLeft + gelWidth}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#1f3a4a" stroke-width="1" stroke-dasharray="3 4" opacity="0.55"/>
        ${
          showLabel
            ? `<text x="${gelLeft - 9}" y="${(y + 3.5).toFixed(1)}" text-anchor="end" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#8fb3c4">${formatGelSize(size)}</text>`
            : ''
        }
      </g>`;
    })
    .join('');

  const laneSvg = lanes
    .map((lane, laneIndex) => {
      const center = gelLeft + laneWidth * (laneIndex + 0.5);
      const bandWidth = Math.min(72, laneWidth * 0.58);
      const wellWidth = Math.min(64, laneWidth * 0.52);
      const label = lane.label.length > 18 ? `${lane.label.slice(0, 17)}…` : lane.label;
      const bands = lane.bands
        .slice()
        .sort((a, b) => b.size - a.size)
        .map((band, index) => {
          const y = gelY(band.size, gelTop + 26, gelHeight - 40);
          const opacity = Math.max(0.3, Math.min(1, band.intensity));
          const color = lane.ladder ? '#8be9fd' : '#9dffb0';
          const text = band.label ?? formatGelSize(band.size);
          // 标签放在条带正上方，避免相邻泳道的数字互相压住
          const labelSvg = lane.ladder
            ? ''
            : `<text x="${center.toFixed(1)}" y="${(y - 7).toFixed(1)}" text-anchor="middle" font-size="11" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" fill="#d7f7e4" opacity="0.92">${escapeXml(text)}</text>`;
          return `<g>
            <rect x="${(center - bandWidth / 2).toFixed(1)}" y="${(y - 3).toFixed(1)}" width="${bandWidth.toFixed(1)}" height="6" rx="2" fill="${color}" opacity="${opacity.toFixed(2)}" filter="url(#gelGlow)"/>
            ${labelSvg}
          </g>`;
        })
        .join('');
      return `<g>
        <text x="${center.toFixed(1)}" y="${(gelTop - 10).toFixed(1)}" text-anchor="middle" font-size="12" font-weight="700" fill="#d9edf5">${escapeXml(label)}</text>
        <rect x="${(center - wellWidth / 2).toFixed(1)}" y="${(gelTop + 4).toFixed(1)}" width="${wellWidth.toFixed(1)}" height="9" rx="2" fill="#061018" stroke="#2a4d5e" stroke-width="1"/>
        ${bands}
      </g>`;
    })
    .join('');

  const subtitle = options.subtitle === undefined ? '' : escapeXml(options.subtitle);
  const agarose = options.agarose ?? '1% agarose';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(options.title)}">
  <defs>
    <linearGradient id="gelBg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#0a1a24"/>
      <stop offset="55%" stop-color="#07131b"/>
      <stop offset="100%" stop-color="#040b10"/>
    </linearGradient>
    <linearGradient id="gelGlowGradient" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#9dffb0" stop-opacity="0.2"/>
      <stop offset="50%" stop-color="#d8ffe4" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="#9dffb0" stop-opacity="0.2"/>
    </linearGradient>
    <filter id="gelGlow" x="-60%" y="-60%" width="220%" height="220%">
      <feGaussianBlur stdDeviation="2.2" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  </defs>
  <rect width="${width}" height="${height}" rx="12" fill="url(#gelBg)"/>
  <text x="${LEFT}" y="30" font-size="18" font-weight="800" fill="#eaf6fb" font-family="ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif">${escapeXml(options.title)}</text>
  <text x="${LEFT}" y="50" font-size="12" fill="#8fb3c4" font-family="ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif">${subtitle}</text>
  <text x="${width - RIGHT}" y="30" text-anchor="end" font-size="12" font-weight="700" fill="#8be9fd" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">${escapeXml(agarose)}</text>
  <rect x="${gelLeft}" y="${gelTop}" width="${gelWidth}" height="${gelHeight}" rx="6" fill="url(#gelBg)" stroke="#1e3a49"/>
  ${grid}
  ${laneSvg}
  <text x="${LEFT}" y="${height - 16}" font-size="10" fill="#7c9dad" font-family="ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif">${getLanguage() === 'en' ? 'Simulation · y-axis log(bp) · band brightness relative to fragment mass' : '模拟图 · 纵轴 log(bp) · 条带亮度按片段质量相对值'}</text>
</svg>`;
}

export default buildGelSvg;
