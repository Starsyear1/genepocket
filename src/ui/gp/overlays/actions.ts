/**
 * 浮层共享行为（浮层 worker 独占）。
 *
 * 所有菜单项 / 浮层按钮都调这里，避免各组件重复拼 store 调用。
 * 文案一律 gpT()；编辑一律走 useDocStore.commit + core/edits 的 patch。
 */
import { sliceRange } from '../../../core/coords';
import {
  applyBaseCaseMode,
  applyEditCase,
  reverseComplementKeepCase,
} from '../../../core/seq';
import { translate } from '../../../core/geneticCode';
import {
  applyCaseConversion,
  applyDelete,
  applyInsert,
  applyPaint,
  applyPaintReset,
  applyReplace,
} from '../../../core/edits';
import { findOrfs, orfLabel } from '../../../core/orfs';
import { gpT } from '../../../i18n/gp';
import { baseNameOf } from '../../../io/naming';
import { formatCopyText, writeClipboard } from '../../../native/clipboard';
import {
  copySequenceToClipboard,
  docWithBaseCase,
  exportAndShare,
  serializeDoc,
} from '../../../native/share';
import { writeRealText } from '../../../native/fileTools';
import { useCalcLibraryStore } from '../../../store/calcLibraryStore';
import { useDocStore } from '../../../store/docStore';
import { useFolderStore } from '../../../store/folderStore';
import { useGpOverlayStore, type GpOverlayId, type GpOverlayPayload } from '../../../store/gpOverlayStore';
import { writeSource } from '../../../store/persist';
import { useUiStore } from '../../../store/uiStore';
import { gpFeatureColor } from '../gp';
import type { Feature, FeatureType, Primer, Range, Strand } from '../../../types';

export type ExportKind = 'genbank' | 'fasta' | 'gjson' | 'dna' | 'gen' | 'rna';

/** Toast 提示（统一出口） */
export function notify(message: string): void {
  useUiStore.getState().showToast({ message });
}

/** 关闭当前浮层 */
export function closeOverlay(): void {
  useGpOverlayStore.getState().close();
}

/** 打开另一个浮层 */
export function openOverlay(id: Exclude<GpOverlayId, null>, payload: GpOverlayPayload = {}): void {
  useGpOverlayStore.getState().open(id, payload);
}

/** payload 里的 range 优先，否则用当前选区 */
export function resolveRange(preferred?: Range | null): Range | null {
  if (preferred != null) {
    return preferred;
  }
  return useUiStore.getState().selection.range;
}

/** 复制选区（正/反义链） */
export async function copySelection(range: Range | null, reverseComplement = false): Promise<void> {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    notify(gpT('gp.common.noDoc', '请先打开一个序列文件', 'Open a sequence file first'));
    return;
  }
  const { settings } = useUiStore.getState();
  const text = await copySequenceToClipboard(doc, {
    withLineBreaks: settings.copyWithLineBreaks,
    range,
    reverseComplement,
    baseCase: settings.seqView.baseCase,
  });
  notify(text.length > 0 ? gpT('gp.common.copied', '已复制', 'Copied') : gpT('gp.toast.copyFailed', '复制失败', 'Copy failed'));
}

/** 复制六种形式之一 */
export type CopyVariantKind = 'dna' | 'dnaRev' | 'rna' | 'rnaRev' | 'aa' | 'aaRev';

export async function copyVariant(range: Range | null, kind: CopyVariantKind): Promise<void> {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    notify(gpT('gp.common.noDoc', '请先打开一个序列文件', 'Open a sequence file first'));
    return;
  }
  const { settings } = useUiStore.getState();
  const raw = range !== null ? sliceRange(doc.sequence, range, doc.topology) : doc.sequence;
  const seq = applyBaseCaseMode(raw, settings.seqView.baseCase);
  const toRna = (value: string): string =>
    value.replace(/[Tt]/g, (ch) => (ch === 'T' ? 'U' : 'u'));
  let text = seq;
  if (kind === 'dnaRev') {
    text = reverseComplementKeepCase(seq);
  } else if (kind === 'rna') {
    text = toRna(seq);
  } else if (kind === 'rnaRev') {
    text = toRna(reverseComplementKeepCase(seq));
  } else if (kind === 'aa') {
    text = translate(seq);
  } else if (kind === 'aaRev') {
    text = translate(reverseComplementKeepCase(seq));
  }
  await writeClipboard(
    formatCopyText(text, useUiStore.getState().settings.copyWithLineBreaks),
  );
  notify(
    text.length > 0
      ? gpT('gp.common.copied', '已复制', 'Copied')
      : gpT('gp.toast.copyFailed', '复制失败', 'Copy failed'),
  );
}

/**
 * 把当前选区存进计算器资料库（自动统计碱基数），
 * 计算器里可一键把该碱基数填进载体 / 片段。
 */
export function saveSelectionToLibrary(range: Range | null): void {
  const doc = useDocStore.getState().current;
  if (range === null || range.end <= range.start) {
    notify(gpT('gp.toast.needSelection', '请先选择一段序列', 'Select a sequence range first'));
    return;
  }
  const store = useCalcLibraryStore.getState();
  const index = store.selections.length + 1;
  const item = store.addSelection({
    name: gpT('gp.selection.savedName', `选区 ${index}`, `Selection ${index}`),
    start: range.start,
    end: range.end,
    docName: doc?.name ?? '',
  });
  notify(
    gpT(
      'gp.toast.selectionSaved',
      `已保存 ${item.name}（${item.length} bp）到计算器`,
      `Saved ${item.name} (${item.length} bp) to the calculator`,
    ),
  );
}

/** 复制引物自身 5′→3′ 序列（引物是单链，不做反向互补） */
export async function copyPrimer(primer: Primer): Promise<void> {
  await writeClipboard(primer.sequence.toUpperCase());
  notify(gpT('gp.common.copied', '已复制', 'Copied'));
}

const NCBI_BLAST_URL =
  'https://blast.ncbi.nlm.nih.gov/Blast.cgi?PROGRAM=blastn&PAGE_TYPE=BlastSearch&LINK_LOC=blasthome';
const CNCB_BLAST_URL = 'https://blast.cncb.ac.cn/';

/** 复制选区并跳转 NCBI / CNCB BLAST */
export async function blastRange(range: Range | null, which: 'ncbi' | 'cncb'): Promise<void> {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    notify(gpT('gp.common.noDoc', '请先打开一个序列文件', 'Open a sequence file first'));
    return;
  }
  const { settings } = useUiStore.getState();
  const raw = range !== null ? sliceRange(doc.sequence, range, doc.topology) : doc.sequence;
  await writeClipboard(applyBaseCaseMode(raw, settings.seqView.baseCase));
  const url = which === 'ncbi' ? NCBI_BLAST_URL : CNCB_BLAST_URL;
  window.open(url, '_blank', 'noopener');
  notify(
    gpT(
      'gp.ctx.blastHint',
      `序列已复制，正在打开 ${which === 'ncbi' ? 'NCBI' : 'CNCB'} BLAST`,
      `Sequence copied; opening ${which === 'ncbi' ? 'NCBI' : 'CNCB'} BLAST`,
    ),
  );
}

/** 触发浏览器下载（GJSON 用） */
function downloadText(fileName: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/** 真实文件选择并导入（「打开」） */
export function openFilePicker(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.gb,.gbk,.gbff,.genbank,.fasta,.fa,.fna,.fas,.dna,.gjson,.gen,.txt';
  input.onchange = () => {
    const file = input.files?.[0];
    if (file === undefined) {
      return;
    }
    void (async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const outcome = await useDocStore.getState().importBytes(bytes, file.name, file.type);
      if (outcome.kind === 'doc') {
        useUiStore.getState().setTab('seq');
        notify(gpT('gp.toast.opened', '已打开文件', 'File opened'));
      } else if (outcome.kind === 'fasta-multi') {
        useUiStore.getState().setTab('files');
      } else {
        notify(gpT('gp.toast.openFailed', '无法打开该文件', 'Cannot open this file'));
      }
    })();
  };
  input.click();
}

/** 导出：GenBank / FASTA 真导出；SnapGene 三类明确提示不支持 */
export async function exportDoc(kind: ExportKind): Promise<void> {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    notify(gpT('gp.common.noDoc', '请先打开一个序列文件', 'Open a sequence file first'));
    return;
  }
  if (kind === 'dna' || kind === 'gen' || kind === 'rna') {
    notify(gpT('gp.export.unsupported', '该格式暂不支持导出', 'This format is not supported for export yet'));
    return;
  }
  const { settings } = useUiStore.getState();
  try {
    if (kind === 'gjson') {
      const fileName = `${baseNameOf(doc.name)}_edited.gjson`;
      const target = docWithBaseCase(doc, settings.seqView.baseCase);
      downloadText(fileName, JSON.stringify(target, null, 2), 'application/json');
      notify(gpT('gp.toast.exported', '已导出', 'Exported'));
      return;
    }
    await exportAndShare(doc, kind, {
      lineWidth: settings.exportLineWidth,
      baseCase: settings.seqView.baseCase,
    });
    notify(gpT('gp.toast.exported', '已导出', 'Exported'));
  } catch {
    notify(gpT('gp.toast.exportFailed', '导出失败', 'Export failed'));
  }
}

/** 保存：持久化草稿；若 GenePocket 下有真实文件且格式可写，直接覆盖原文件（不再生成 (1)） */
export async function saveDocToSource(): Promise<void> {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    notify(gpT('gp.common.noDoc', '请先打开一个序列文件', 'Open a sequence file first'));
    return;
  }
  await useDocStore.getState().flush();
  const path = useFolderStore.getState().placements[doc.id]?.sourcePath ?? null;
  const format = doc.source.format;
  if (path !== null && (format === 'genbank' || format === 'fasta')) {
    const { settings } = useUiStore.getState();
    // 保存覆盖原文件：按当前视图实际显示的大小写写入
    const serialized = serializeDoc(
      doc,
      format,
      settings.exportLineWidth,
      settings.seqView.baseCase,
    );
    const ok = await writeRealText(path, serialized);
    if (!ok) {
      notify(gpT('gp.toast.saveFailed', '保存失败，请检查文件权限', 'Save failed; check file permissions'));
      return;
    }
    // 新文件即新的“原始文件”：同步应用内缓存，之后「恢复原始 / 随原始文件」用新内容
    await writeSource(
      doc.id,
      format,
      new TextEncoder().encode(serialized),
      doc.name,
      doc.source.mime,
    );
    // 保存即基线：清空该文件的修改历史（内存 + 缓存文件）
    useDocStore.getState().clearHistory();
    notify(
      gpT(
        'gp.toast.savedFile',
        '已保存，已覆盖原文件；修改记录已清除',
        'Saved; original file overwritten and edit history cleared',
      ),
    );
    return;
  }
  useDocStore.getState().clearHistory();
  notify(
    gpT('gp.toast.saved', '已保存；修改记录已清除', 'Saved; edit history cleared'),
  );
}

/** 撤销 / 重做 */
export function undo(): void {
  useDocStore.getState().undo();
}
export function redo(): void {
  useDocStore.getState().redo();
}

/** 删除选区 */
export function deleteRange(range: Range): void {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    return;
  }
  useDocStore.getState().commit(applyDelete(doc, range));
  useUiStore.getState().clearSelection();
  notify(gpT('gp.toast.deleted', '已删除', 'Deleted'));
}

/** 剪切：先复制再删除 */
export async function cutRange(range: Range): Promise<void> {
  await copySelection(range, false);
  deleteRange(range);
}

/**
 * 给选区着色（浮层保持打开，方便连续上色 / 换色）。
 * @param strand 0 = 上下链；1 = 上链；-1 = 下链
 * @param color  null = 清除该链在该区间的颜色
 */
export function paintRange(range: Range | null, strand: 0 | 1 | -1, color: string | null): void {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    return;
  }
  if (range === null) {
    notify(gpT('gp.toast.needSelection', '请先选择一段序列', 'Select a sequence range first'));
    return;
  }
  useDocStore.getState().commit(applyPaint(doc, range, strand, color));
}

/** 重置本文档的全部着色（无论之前是什么颜色，一律恢复原样） */
export function resetPaint(): void {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    return;
  }
  if ((doc.paint ?? []).length === 0) {
    notify(gpT('gp.paint.alreadyClear', '当前没有着色', 'No coloring to reset'));
    return;
  }
  useDocStore.getState().commit(applyPaintReset(doc));
  notify(gpT('gp.paint.resetDone', '已重置为无色', 'Coloring cleared'));
}

/** 粘贴到选区（替换）或文档末尾（插入） */
export async function paste(): Promise<void> {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    return;
  }
  let text = '';
  try {
    text = await navigator.clipboard.readText();
  } catch {
    notify(gpT('gp.toast.pasteFailed', '无法读取剪贴板', 'Cannot read clipboard'));
    return;
  }
  const clean = text.replace(/\s+/g, '').replace(/[^A-Za-z-]/g, '');
  if (clean.length === 0) {
    notify(gpT('gp.toast.pasteEmpty', '剪贴板无序列', 'No sequence in clipboard'));
    return;
  }
  const range = useUiStore.getState().selection.range;
  const { baseCase } = useUiStore.getState().settings.seqView;
  const styled = applyEditCase(doc.sequence, range?.start ?? doc.seqLength, clean, baseCase);
  const patch = range !== null
    ? applyReplace(doc, range, styled)
    : applyInsert(doc, doc.seqLength, styled);
  useDocStore.getState().commit(patch);
  notify(gpT('gp.toast.pasted', '已粘贴', 'Pasted'));
}

/** 全选 */
export function selectAll(): void {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    return;
  }
  useUiStore.getState().setSelection({ start: 0, end: doc.seqLength });
}

/** 替换选区 */
export function replaceRange(range: Range, text: string): void {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    return;
  }
  const clean = text.replace(/\s+/g, '').replace(/[^A-Za-z-]/g, '');
  const { baseCase } = useUiStore.getState().settings.seqView;
  const styled = applyEditCase(doc.sequence, range.start, clean, baseCase);
  useDocStore.getState().commit(applyReplace(doc, range, styled));
  notify(gpT('gp.toast.replaced', '已替换', 'Replaced'));
}

/** 选区大小写转换（长按菜单「大小写转换」） */
export function convertSelectionCase(range: Range | null, mode: 'upper' | 'lower'): void {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    notify(gpT('gp.common.noDoc', '请先打开一个序列文件', 'Open a sequence file first'));
    return;
  }
  if (range === null || range.end <= range.start) {
    notify(gpT('gp.toast.needSelection', '请先选择一段序列', 'Select a sequence range first'));
    return;
  }
  useDocStore.getState().commit(applyCaseConversion(doc, range, mode));
  notify(
    mode === 'upper'
      ? gpT('gp.toast.caseUpper', '已转换为大写', 'Converted to uppercase')
      : gpT('gp.toast.caseLower', '已转换为小写', 'Converted to lowercase'),
  );
}

/** 跳转到坐标（并切回序列页） */
export function jumpToBase(base: number): void {
  const doc = useDocStore.getState().current;
  const len = doc?.seqLength ?? 0;
  const ui = useUiStore.getState();
  ui.setFocusBase(base);
  ui.setHighlight({ start: base, end: Math.min(len, base + 1) }, 'goto');
  ui.setTab('seq');
  closeOverlay();
}

/** 新增一条标注（featureEditor / 自动标注共用） */
export interface FeatureDraftLike {
  name: string;
  type: FeatureType;
  start: number;
  end: number;
  strand: Strand;
  note?: string;
}

export function makeFeature(draft: FeatureDraftLike): Omit<Feature, 'id'> {
  return {
    name: draft.name.trim(),
    type: draft.type,
    start: draft.start,
    end: draft.end,
    strand: draft.strand,
    color: gpFeatureColor(draft.type, draft.strand === -1 ? -1 : 1),
    colorSource: 'user',
    note: draft.note,
    qualifiers: {},
    fromFile: false,
  };
}

/** 自动标注全序列：六框 ORF → CDS 标注（一次 commit，可整体撤销） */
export function autoAnnotate(): void {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    notify(gpT('gp.common.noDoc', '请先打开一个序列文件', 'Open a sequence file first'));
    return;
  }
  const orfs = findOrfs(doc.sequence, {
    minAa: 50,
    circular: doc.topology === 'circular',
  }).slice(0, 30);
  if (orfs.length === 0) {
    notify(gpT('gp.toast.autoAnnotateEmpty', '未找到可标注的 ORF', 'No ORF to annotate'));
    return;
  }
  const added: Feature[] = orfs.map((orf, i) => ({
    ...makeFeature({
      name: orfLabel(orf),
      type: 'cds',
      start: orf.start,
      end: orf.end,
      strand: orf.strand,
      note: gpT('gp.feature.autoNote', '自动标注 ORF', 'Auto-annotated ORF'),
    }),
    id: `f-auto-${Date.now().toString(36)}-${i}`,
  }));
  useDocStore.getState().commit({
    seqStart: 0,
    seqDeleteCount: 0,
    seqInsert: '',
    features: [...doc.features, ...added],
    primers: doc.primers,
    label: 'history.feature.add',
  });
  notify(gpT('gp.toast.autoAnnotated', '已自动标注', 'Auto-annotated'));
}

/** 环状坐标取模 */
function mod(value: number, len: number): number {
  return ((value % len) + len) % len;
}

/** 反转整个序列（反向互补），同步反转标注与引物坐标，可撤销 */
export function reverseComplementSequence(): void {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    notify(gpT('gp.common.noDoc', '请先打开一个序列文件', 'Open a sequence file first'));
    return;
  }
  const len = doc.seqLength;
  if (len === 0) {
    return;
  }
  const sequence = reverseComplementKeepCase(doc.sequence);
  const mapRange = (range: Range): Range => {
    const width = range.end - range.start;
    const start = mod(len - range.end, len);
    return { start, end: start + width };
  };
  const features: Feature[] = doc.features.map((feature) => {
    const mapped = mapRange({ start: feature.start, end: feature.end });
    return {
      ...feature,
      start: mapped.start,
      end: mapped.end,
      strand: feature.strand === 1 ? -1 : feature.strand === -1 ? 1 : feature.strand,
      segments: feature.segments?.map(mapRange),
    };
  });
  const primers = doc.primers.map((primer) => {
    const mapped = mapRange({ start: primer.bindStart, end: primer.bindEnd });
    return { ...primer, bindStart: mapped.start, bindEnd: mapped.end };
  });
  useDocStore.getState().commit({
    seqStart: 0,
    seqDeleteCount: len,
    seqInsert: sequence,
    features,
    primers,
    label: 'history.sequence.replace',
  });
  notify(gpT('gp.toast.revcomp', '已反转整个序列（反向互补）', 'Whole sequence reverse-complemented'));
}

/** 把某个碱基设为新的 0 号原点（仅环状），序列与注释坐标同步旋转，可撤销 */
export function setOriginAt(base: number): void {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    notify(gpT('gp.common.noDoc', '请先打开一个序列文件', 'Open a sequence file first'));
    return;
  }
  if (doc.topology !== 'circular') {
    notify(gpT('gp.toast.originLinear', '只有环状质粒可以重设 0 号原点', 'Only circular plasmids can set a new origin'));
    return;
  }
  const len = doc.seqLength;
  if (len === 0) {
    return;
  }
  const origin = mod(base, len);
  if (origin === 0) {
    notify(gpT('gp.toast.originSame', '该碱基已经是 0 号原点', 'This base is already the origin'));
    return;
  }
  const sequence = doc.sequence.slice(origin) + doc.sequence.slice(0, origin);
  const shift = (value: number): number => mod(value - origin, len);
  const mapRange = (range: Range): Range => {
    const start = shift(range.start);
    return { start, end: start + (range.end - range.start) };
  };
  const features: Feature[] = doc.features.map((feature) => {
    const mapped = mapRange({ start: feature.start, end: feature.end });
    return {
      ...feature,
      start: mapped.start,
      end: mapped.end,
      segments: feature.segments?.map(mapRange),
    };
  });
  const primers = doc.primers.map((primer) => {
    const mapped = mapRange({ start: primer.bindStart, end: primer.bindEnd });
    return { ...primer, bindStart: mapped.start, bindEnd: mapped.end };
  });
  useDocStore.getState().commit({
    seqStart: 0,
    seqDeleteCount: len,
    seqInsert: sequence,
    features,
    primers,
    label: 'history.sequence.replace',
  });
  useUiStore.getState().setFocusBase(0);
  notify(gpT('gp.toast.originSet', '已将该碱基设为 0 号原点', 'New origin applied'));
}
