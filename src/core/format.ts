/**
 * 显示格式化（唯一 1-based 出口，ARCHITECTURE §4.1 铁律 3）。
 * UI 组件禁止自己写 `+1` / `-1`，一律走这里。
 */
import type { Range, Topology } from '../types';
import { rangeLength, toDisplayBase } from './coords';

const EM_DASH = '—';

/** 千分位：4732 → '4,732' */
export function groupThousands(n: number): string {
  const rounded = Math.round(n);
  const neg = rounded < 0;
  const digits = Math.abs(rounded).toString();
  let out = '';
  for (let i = 0; i < digits.length; i += 1) {
    if (i > 0 && (digits.length - i) % 3 === 0) {
      out += ',';
    }
    out += digits[i];
  }
  return neg ? `-${out}` : out;
}

/** 长度：4732 → '4,732 bp' */
export function formatLength(bp: number): string {
  return `${groupThousands(bp)} bp`;
}

/**
 * 区间显示（1-based 闭区间）：{start:600,end:626} → '601–626'
 * 空区间返回 '—'。
 */
export function formatRange(range: Range | null, len: number, topo: Topology): string {
  if (range === null) {
    return EM_DASH;
  }
  const length = rangeLength(range, len, topo);
  if (length <= 0) {
    return EM_DASH;
  }
  const start1 = toDisplayBase(range.start, len);
  // 跨原点（end > len）时终点按 len 环绕：10503–2 而不是 10503–10522
  const end1 =
    length >= len
      ? start1 + length - 1
      : ((start1 - 1 + length - 1) % len) + 1;
  return `${groupThousands(start1)}–${groupThousands(end1)}`;
}

/** 区间 + 长度：'601–626 (26 bp)' */
export function formatRangeWithLength(range: Range | null, len: number, topo: Topology): string {
  if (range === null) {
    return EM_DASH;
  }
  const length = rangeLength(range, len, topo);
  if (length <= 0) {
    return EM_DASH;
  }
  return `${formatRange(range, len, topo)} (${formatLength(length)})`;
}

/** 单个碱基坐标（1-based）：600 → '601' */
export function formatBase(i0: number, len: number): string {
  return groupThousands(toDisplayBase(i0, len));
}

/** Tm：62.34 → '62.3 ℃'；null → '—' */
export function formatTm(tm: number | null): string {
  if (tm === null || !Number.isFinite(tm)) {
    return EM_DASH;
  }
  return `${tm.toFixed(1)} ℃`;
}

/** GC 含量：52.35 → '52.4%'；null → '—' */
export function formatGc(gc: number | null): string {
  if (gc === null || !Number.isFinite(gc)) {
    return EM_DASH;
  }
  return `${gc.toFixed(1)}%`;
}

/** 百分比（一位小数） */
export function formatPercent(v: number): string {
  if (!Number.isFinite(v)) {
    return EM_DASH;
  }
  return `${v.toFixed(1)}%`;
}

/** 分数计数显示：'3/17' */
export function formatCounter(current: number, total: number): string {
  return `${current}/${total}`;
}

/** 文件大小：3400 → '3.4 KB'，1048576 → '1.0 MB'，小于 1 KB 用 B */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return EM_DASH;
  }
  if (bytes < 1024) {
    return `${Math.round(bytes)} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** epoch ms → '2026-11-15 01:44'（本地时区，避免依赖 Intl 的 locale 差异） */
export function formatDateTime(epochMs: number): string {
  const d = new Date(epochMs);
  const pad = (n: number): string => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 一组数字化成「最接近的档位」，用于字体缩放吸附 */
export function snapToStep(value: number, steps: readonly number[]): number {
  if (steps.length === 0) {
    return value;
  }
  let best = steps[0];
  let bestDelta = Math.abs(value - best);
  for (const s of steps) {
    const delta = Math.abs(value - s);
    if (delta < bestDelta) {
      best = s;
      bestDelta = delta;
    }
  }
  return best;
}

/** 高精度时间戳（Node 与浏览器都有 globalThis.performance） */
export function nowMs(): number {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

/**
 * 分块处理并在每块后让出主线程。
 * 用于 >200 kb 文本解析、>50 kb 特征清洗（ARCHITECTURE §12.5）。
 */
export async function chunked<T>(
  items: readonly T[],
  size: number,
  fn: (chunk: readonly T[]) => void,
): Promise<void> {
  const step = Math.max(1, Math.floor(size));
  for (let i = 0; i < items.length; i += step) {
    fn(items.slice(i, i + step));
    if (i + step < items.length) {
      // setTimeout(0) 让浏览器有机会渲染一帧，避免 ANR
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 0);
      });
    }
  }
}
