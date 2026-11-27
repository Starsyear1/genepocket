/**
 * 编辑联动（纯函数，ARCHITECTURE §5.7）。
 *
 * 所有编辑都产出 `DocPatch`（序列 splice 参数 + 变更后的完整 features/primers 数组），
 * store 只负责把 patch 应用到文档并入撤销栈，算法逻辑全部留在这里以便单测。
 */
import type { DocPatch, Feature, PaintSpan, Primer, Range, SequenceDoc, Topology } from '../types';
import { mapRangeAcrossOriginEdit, rangeLength, shiftFeatureAfterEdit } from './coords';

/** 序列 splice（支持环状跨原点删除） */
function spliceSequence(
  seq: string,
  start: number,
  delCount: number,
  insert: string,
  topo: Topology,
): string {
  const len = seq.length;
  const at = Math.min(Math.max(0, Math.round(start)), len);
  if (delCount <= 0) {
    return seq.slice(0, at) + insert + seq.slice(at);
  }
  const end = at + delCount;
  if (topo === 'linear' || end <= len) {
    return seq.slice(0, at) + insert + seq.slice(Math.min(end, len));
  }
  // 环状跨原点删除：被删段是 [at, len) ∪ [0, end - len)。
  // 保留残余段 [end - len, at) 并把插入内容接在其后（等价于从 at 处剪开后重接）。
  return seq.slice(end - len, at) + insert;
}

/** 特征数组按编辑点整体位移；完全被删除的返回 null 并剔除 */
function shiftFeatures(
  features: readonly Feature[],
  at: number,
  delCount: number,
  insLen: number,
  len: number,
  topo: Topology,
): Feature[] {
  const shifted: Feature[] = [];
  for (const f of features) {
    const next = shiftFeatureAfterEdit({ start: f.start, end: f.end }, at, delCount, insLen, len, topo);
    if (next === null) {
      continue;
    }
    if (next.start === f.start && next.end === f.end) {
      shifted.push(f);
    } else {
      shifted.push({ ...f, start: next.start, end: next.end });
    }
  }
  return shifted;
}

/**
 * 引物位移：引物完全落在编辑区间内 → 移除；被部分覆盖 → 也移除（半条引物无意义）。
 */
function shiftPrimers(
  primers: readonly Primer[],
  at: number,
  delCount: number,
  insLen: number,
  len: number,
  topo: Topology,
): Primer[] {
  const delEnd = at + delCount;
  const out: Primer[] = [];
  for (const p of primers) {
    const covered = delCount > 0 && p.bindStart >= at && p.bindEnd <= delEnd;
    const partially = delCount > 0 && p.bindStart < delEnd && p.bindEnd > at;
    if (covered || partially) {
      continue;
    }
    const next = shiftFeatureAfterEdit(
      { start: p.bindStart, end: p.bindEnd },
      at,
      delCount,
      insLen,
      len,
      topo,
    );
    if (next === null) {
      continue;
    }
    out.push({ ...p, bindStart: next.start, bindEnd: next.end });
  }
  return out;
}

/**
 * 着色段随序列编辑位移：与特征同一套坐标变换；被整段删除的直接丢弃。
 */
function shiftPaint(
  spans: readonly PaintSpan[] | undefined,
  at: number,
  delCount: number,
  insLen: number,
  len: number,
  topo: Topology,
): PaintSpan[] {
  if (spans === undefined || spans.length === 0) {
    return [];
  }
  const out: PaintSpan[] = [];
  for (const span of spans) {
    const next = shiftFeatureAfterEdit(
      { start: span.start, end: span.end },
      at,
      delCount,
      insLen,
      len,
      topo,
    );
    if (next === null) {
      continue;
    }
    out.push({ ...span, start: next.start, end: next.end });
  }
  return out;
}

/** 插入序列 */
export function applyInsert(doc: SequenceDoc, at: number, text: string): DocPatch {
  const len = doc.seqLength;
  const pos = Math.min(Math.max(0, Math.round(at)), len);
  return {
    seqStart: pos,
    seqDeleteCount: 0,
    seqInsert: text,
    features: shiftFeatures(doc.features, pos, 0, text.length, len, doc.topology),
    primers: shiftPrimers(doc.primers, pos, 0, text.length, len, doc.topology),
    paint: shiftPaint(doc.paint, pos, 0, text.length, len, doc.topology),
    label: 'history.edit.insert',
  };
}

/** 替换区间（长度可不同） */
export function applyReplace(doc: SequenceDoc, range: Range, text: string): DocPatch {
  const len = doc.seqLength;
  const start = Math.min(Math.max(0, Math.round(range.start)), len);
  const delCount = rangeLength({ start, end: range.end }, len, doc.topology);
  const wraps = doc.topology === 'circular' && start + delCount > len;

  if (wraps) {
    /**
     * 跨原点删除/替换：`spliceSequence` 会把序列重排成「从删除终点起算」，
     * 原点因此前移 `originShift`。特征/引物必须一起旋转，否则整条注释与序列错位（QA-10）。
     */
    const originShift = start + delCount - len;
    const mapRange = (r: Range): Range | null =>
      mapRangeAcrossOriginEdit(r, start, delCount, text.length, len);

    const features: Feature[] = [];
    for (const f of doc.features) {
      const next = mapRange({ start: f.start, end: f.end });
      if (next === null) {
        continue;
      }
      features.push(
        next.start === f.start && next.end === f.end ? f : { ...f, start: next.start, end: next.end },
      );
    }

    const primers: Primer[] = [];
    for (const p of doc.primers) {
      const next = mapRange({ start: p.bindStart, end: p.bindEnd });
      // 半条引物无意义：映射后长度变了（被部分删除）就整条移除
      if (next === null || next.end - next.start !== p.bindEnd - p.bindStart) {
        continue;
      }
      primers.push({ ...p, bindStart: next.start, bindEnd: next.end });
    }

    const paint: PaintSpan[] = [];
    for (const span of doc.paint ?? []) {
      const next = mapRange({ start: span.start, end: span.end });
      if (next === null) {
        continue;
      }
      paint.push({ ...span, start: next.start, end: next.end });
    }

    return {
      seqStart: start,
      seqDeleteCount: delCount,
      seqInsert: text,
      features,
      primers,
      paint,
      label: 'history.edit.replace',
      originShift,
    };
  }

  return {
    seqStart: start,
    seqDeleteCount: delCount,
    seqInsert: text,
    features: shiftFeatures(doc.features, start, delCount, text.length, len, doc.topology),
    primers: shiftPrimers(doc.primers, start, delCount, text.length, len, doc.topology),
    paint: shiftPaint(doc.paint, start, delCount, text.length, len, doc.topology),
    label: 'history.edit.replace',
  };
}

/** 删除区间 */
export function applyDelete(doc: SequenceDoc, range: Range): DocPatch {
  return applyReplace(doc, range, '');
}

/**
 * 只转换选区大小写（不改长度 / 坐标 / 原点）。
 *
 * 用「整条等长替换」实现：
 * - 环状跨原点选区也能逐位取模处理；
 * - 不经过 applyReplace 的跨原点重排，标注 / 引物 / 着色 / 原点都保持原位。
 */
export function applyCaseConversion(
  doc: SequenceDoc,
  range: Range,
  mode: 'upper' | 'lower',
): DocPatch {
  const len = doc.seqLength;
  if (len === 0) {
    return {
      seqStart: 0,
      seqDeleteCount: 0,
      seqInsert: '',
      features: doc.features,
      primers: doc.primers,
      paint: doc.paint,
      label: mode === 'upper' ? 'history.case.upper' : 'history.case.lower',
    };
  }
  const start = Math.max(0, Math.min(len - 1, Math.round(range.start)));
  const count = Math.max(0, Math.min(len, Math.round(range.end - range.start)));
  const chars = doc.sequence.split('');
  for (let i = 0; i < count; i += 1) {
    const index = (start + i) % len;
    const ch = chars[index];
    chars[index] = mode === 'upper' ? ch.toUpperCase() : ch.toLowerCase();
  }
  return {
    seqStart: 0,
    seqDeleteCount: len,
    seqInsert: chars.join(''),
    features: [...doc.features],
    primers: [...doc.primers],
    paint: doc.paint === undefined ? undefined : [...doc.paint],
    label: mode === 'upper' ? 'history.case.upper' : 'history.case.lower',
  };
}

/** 新增特征（不改变序列） */
export function applyFeatureAdd(doc: SequenceDoc, f: Feature): DocPatch {
  return {
    seqStart: 0,
    seqDeleteCount: 0,
    seqInsert: '',
    features: [...doc.features, f],
    primers: doc.primers,
    label: 'history.feature.add',
  };
}

/** 更新特征：按 id 替换（`before` 用于校验 id 一致，防止传错对象） */
export function applyFeatureUpdate(doc: SequenceDoc, before: Feature, after: Feature): DocPatch {
  const features = doc.features.map((f) => (f.id === before.id ? { ...after, id: before.id } : f));
  return {
    seqStart: 0,
    seqDeleteCount: 0,
    seqInsert: '',
    features,
    primers: doc.primers,
    label: 'history.feature.update',
  };
}

/** 删除特征 */
export function applyFeatureDelete(doc: SequenceDoc, id: string): DocPatch {
  return {
    seqStart: 0,
    seqDeleteCount: 0,
    seqInsert: '',
    features: doc.features.filter((f) => f.id !== id),
    primers: doc.primers,
    label: 'history.feature.delete',
  };
}

/** 批量写入引物（「写入注释」一次产生 2 条） */
export function applyPrimersAdd(doc: SequenceDoc, primers: readonly Primer[]): DocPatch {
  return {
    seqStart: 0,
    seqDeleteCount: 0,
    seqInsert: '',
    features: doc.features,
    primers: [...doc.primers, ...primers],
    label: 'history.primers.add',
  };
}

/**
 * 生成反向 patch（撤销用）。
 * `docBefore` 必须是 patch 应用**之前**的文档快照。
 */
export function invertPatch(patch: DocPatch, docBefore: SequenceDoc): DocPatch {
  // 跨原点编辑把序列整体旋转过，delta 反转无法把原点转回去（QA-11）。
  // 这里退化为「整环替换」：撤销后序列逐字符等于初始值，代价是 patch 里带一份完整序列。
  if (patch.originShift !== undefined && patch.originShift !== 0) {
    const lengthAfter = docBefore.seqLength - patch.seqDeleteCount + patch.seqInsert.length;
    return {
      seqStart: 0,
      seqDeleteCount: Math.max(0, lengthAfter),
      seqInsert: docBefore.sequence,
      features: docBefore.features,
      primers: docBefore.primers,
      paint: docBefore.paint ?? [],
      label: patch.label,
    };
  }
  const restored =
    patch.seqDeleteCount > 0
      ? docBefore.sequence.slice(patch.seqStart, patch.seqStart + patch.seqDeleteCount)
      : '';
  // 环状跨原点删除的还原文本要按环状取，避免 slice 越界拿不到内容
  const restoredText =
    patch.seqDeleteCount > 0 &&
    patch.seqStart + patch.seqDeleteCount > docBefore.seqLength &&
    docBefore.topology === 'circular'
      ? docBefore.sequence.slice(patch.seqStart) +
        docBefore.sequence.slice(0, patch.seqStart + patch.seqDeleteCount - docBefore.seqLength)
      : restored;
  return {
    seqStart: patch.seqStart,
    seqDeleteCount: patch.seqInsert.length,
    seqInsert: restoredText,
    features: docBefore.features,
    primers: docBefore.primers,
    paint: docBefore.paint ?? [],
    label: patch.label,
  };
}

/** 应用 patch（纯函数，返回新对象；绝不改写传入文档） */
export function applyPatch(doc: SequenceDoc, patch: DocPatch): SequenceDoc {
  const sequence = spliceSequence(
    doc.sequence,
    patch.seqStart,
    patch.seqDeleteCount,
    patch.seqInsert,
    doc.topology,
  );
  return {
    ...doc,
    sequence,
    seqLength: sequence.length,
    features: patch.features,
    primers: patch.primers,
    paint: patch.paint ?? doc.paint,
    updatedAt: Date.now(),
    dirty: true,
  };
}

// ---------------------------------------------------------------------------
// 碱基着色
// ---------------------------------------------------------------------------

/** 环状跨原点的区间拆成两段（0-based 半开） */
function paintPieces(range: Range, len: number): Range[] {
  const start = Math.max(0, Math.min(len, Math.round(range.start)));
  const end = Math.max(start, Math.round(range.end));
  if (end <= len) {
    return [{ start, end }];
  }
  const pieces: Range[] = [];
  if (start < len) {
    pieces.push({ start, end: len });
  }
  const tail = end - len;
  if (tail > 0) {
    pieces.push({ start: 0, end: Math.min(len, tail) });
  }
  return pieces;
}

/** 在单条链上把区间设为 color（null = 清除该区间） */
function paintOne(
  spans: readonly PaintSpan[],
  piece: Range,
  strand: 1 | -1,
  color: string | null,
): PaintSpan[] {
  if (piece.end <= piece.start) {
    return [...spans];
  }
  const out: PaintSpan[] = [];
  for (const span of spans) {
    if (span.strand !== strand || span.end <= piece.start || span.start >= piece.end) {
      out.push(span);
      continue;
    }
    // 与目标区间相交：保留左右残余
    if (span.start < piece.start) {
      out.push({ ...span, end: piece.start });
    }
    if (span.end > piece.end) {
      out.push({ ...span, start: piece.end });
    }
  }
  if (color !== null) {
    out.push({ start: piece.start, end: piece.end, strand, color });
  }
  return out;
}

/** 排序 + 合并同链同色且相接的区间，避免着色段无限膨胀 */
function normalizePaint(spans: readonly PaintSpan[]): PaintSpan[] {
  const sorted = [...spans].filter((s) => s.end > s.start).sort((a, b) => a.strand - b.strand || a.start - b.start);
  const out: PaintSpan[] = [];
  for (const span of sorted) {
    const last = out[out.length - 1];
    if (
      last !== undefined &&
      last.strand === span.strand &&
      last.color === span.color &&
      span.start <= last.end
    ) {
      last.end = Math.max(last.end, span.end);
      continue;
    }
    out.push({ ...span });
  }
  return out;
}

/**
 * 给区间着色。
 * @param strand 0 = 上下链同时；1 = 上链；-1 = 下链
 * @param color  null = 清除该链在该区间的着色
 */
export function applyPaint(
  doc: SequenceDoc,
  range: Range,
  strand: 0 | 1 | -1,
  color: string | null,
): DocPatch {
  const len = Math.max(1, doc.seqLength);
  const pieces = paintPieces(range, len);
  const strands: Array<1 | -1> = strand === 0 ? [1, -1] : [strand];
  let paint = [...(doc.paint ?? [])];
  for (const piece of pieces) {
    for (const s of strands) {
      paint = paintOne(paint, piece, s, color);
    }
  }
  return {
    seqStart: 0,
    seqDeleteCount: 0,
    seqInsert: '',
    features: doc.features,
    primers: doc.primers,
    paint: normalizePaint(paint),
    label: 'history.paint',
  };
}

/** 清除文档的全部着色（「重置无色」） */
export function applyPaintReset(doc: SequenceDoc): DocPatch {
  return {
    seqStart: 0,
    seqDeleteCount: 0,
    seqInsert: '',
    features: doc.features,
    primers: doc.primers,
    paint: [],
    label: 'history.paint.reset',
  };
}
