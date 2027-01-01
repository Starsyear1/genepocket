/**
 * 信息类浮层：properties / history / annotations / primers / settings。
 */
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Button from '@mui/material/Button';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useRef, useState } from 'react';

import { rangeLength, sliceRange } from '../../../core/coords';
import { minPrimerMismatch } from '../../../core/approxMatch';
import { formatDateTime, formatGc, formatLength, formatRange, groupThousands } from '../../../core/format';
import {
  matchPrimerLibrary,
  matchUniversalPrimers,
  normalizePrimerSequence,
  type PrimerLibraryMatch,
  type UniversalPrimerMatch,
} from '../../../core/primerLibrary';
import { gcContent } from '../../../core/seq';
import {
  findHairpins,
  findHeterodimers,
  findHomodimers,
  minDeltaG,
  type PrimerStructureKind,
} from '../../../core/primerStructures';
import { calculateTm } from '../../../core/tm';
import { gpT } from '../../../i18n/gp';
import { writeClipboard } from '../../../native/clipboard';
import { useAnalysisStore } from '../../../store/analysisStore';
import { useDocStore } from '../../../store/docStore';
import { usePrimerLibraryStore } from '../../../store/primerLibraryStore';
import { saveUniversalPrimerToLibrary } from '../../../store/primerSync';
import { useUiStore } from '../../../store/uiStore';
import type { Feature, Primer } from '../../../types';
import { openAutoAnnotatePreview } from '../../autoAnnotatePreview';
import { PrimerStructureDialog } from '../../components/PrimerStructureDialog';
import { gpFeatureColor } from '../gp';
import { closeOverlay, openOverlay } from './actions';
import {
  GpChip,
  GpFieldGrid,
  GpGhostButton,
  GpRow,
  GpSection,
  GpSegmented,
  GpSwitchRow,
  OverlayFrame,
  useGpPalette,
} from './ui';

// ---------------------------------------------------------------------------
// properties：文档属性
// ---------------------------------------------------------------------------

/** 文档属性 */
export function PropertiesOverlay(): JSX.Element {
  const p = useGpPalette();
  const doc = useDocStore((s) => s.current);
  const sitesByEnzyme = useAnalysisStore((s) => s.sitesByEnzyme);
  const siteCount = useMemo(
    () => Object.values(sitesByEnzyme).reduce((sum, list) => sum + list.length, 0),
    [sitesByEnzyme],
  );

  if (doc === null) {
    return (
      <OverlayFrame kind="full" onClose={closeOverlay} title={gpT('gp.properties', '属性', 'Properties')}>
        <Typography sx={{ fontSize: 13, color: p.faint }}>
          {gpT('gp.common.noDoc', '请先打开一个序列文件', 'Open a sequence file first')}
        </Typography>
      </OverlayFrame>
    );
  }

  const gc = gcContent(doc.sequence);
  return (
    <OverlayFrame kind="full" onClose={closeOverlay} title={gpT('gp.properties', '属性', 'Properties')}>
      <GpSection title={gpT('gp.props.doc', '文档', 'Document')}>
        <GpRow label={gpT('gp.props.name', '名称', 'Name')} value={doc.name} />
        <GpRow label={gpT('gp.props.length', '长度', 'Length')} value={formatLength(doc.seqLength)} />
        <GpRow
          label={gpT('gp.props.topology', '拓扑', 'Topology')}
          value={doc.topology === 'circular' ? gpT('gp.props.circular', '环状', 'Circular') : gpT('gp.props.linear', '线性', 'Linear')}
        />
        <GpRow label={gpT('gp.props.gc', 'GC 含量', 'GC content')} value={formatGc(gc)} />
        <GpRow label={gpT('gp.props.format', '格式', 'Format')} value={doc.source.format} />
      </GpSection>

      <GpSection title={gpT('gp.props.counts', '统计', 'Counts')}>
        <GpFieldGrid
          items={[
            { label: gpT('gp.props.features', '特征数', 'Features'), value: groupThousands(doc.features.length) },
            { label: gpT('gp.props.primers', '引物数', 'Primers'), value: groupThousands(doc.primers.length) },
            {
              label: gpT('gp.props.sites', '酶位点数', 'Enzyme sites'),
              value: Object.keys(sitesByEnzyme).length > 0 ? groupThousands(siteCount) : '—',
            },
          ]}
          columns={3}
        />
      </GpSection>

      <GpSection title={gpT('gp.props.time', '时间', 'Timestamps')}>
        <GpRow label={gpT('gp.props.created', '创建时间', 'Created')} value={formatDateTime(doc.createdAt)} />
        <GpRow label={gpT('gp.props.updated', '修改时间', 'Modified')} value={formatDateTime(doc.updatedAt)} />
      </GpSection>
    </OverlayFrame>
  );
}

// ---------------------------------------------------------------------------
// history：撤销 / 重做（只显示真实栈，不造假列表）
// ---------------------------------------------------------------------------

/** 操作历史 */
export function HistoryOverlay(): JSX.Element {
  const p = useGpPalette();
  const undoStack = useDocStore((s) => s.undoStack);
  const redoStack = useDocStore((s) => s.redoStack);
  const undo = useDocStore((s) => s.undo);
  const redo = useDocStore((s) => s.redo);
  const dirty = useDocStore((s) => s.current?.dirty ?? false);

  return (
    <OverlayFrame kind="full" onClose={closeOverlay} title={gpT('gp.history', '历史', 'History')}>
      <GpSection title={gpT('gp.history.current', '当前状态', 'Current state')}>
        <GpRow
          label={gpT('gp.history.unsaved', '未保存修改', 'Unsaved changes')}
          value={dirty ? gpT('gp.history.yes', '是', 'Yes') : gpT('gp.history.no', '否', 'No')}
        />
        <GpRow label={gpT('gp.history.undoDepth', '可撤销步数', 'Undo steps')} value={groupThousands(undoStack.length)} />
        <GpRow label={gpT('gp.history.redoDepth', '可重做步数', 'Redo steps')} value={groupThousands(redoStack.length)} />
      </GpSection>

      {undoStack.length > 0 && (
        <GpSection title={gpT('gp.history.undoList', '撤销栈', 'Undo stack')}>
          {undoStack.map((entry, i) => (
            <GpRow
              key={`${entry.at}-${i}`}
              label={`#${groupThousands(i + 1)}`}
              value={`${entry.label.replace(/^history\./, '')} · ${formatDateTime(entry.at)}`}
            />
          ))}
        </GpSection>
      )}

      {undoStack.length === 0 && redoStack.length === 0 && (
        <Typography sx={{ fontSize: 12.5, color: p.sub, py: 1 }}>
          {gpT('gp.history.empty', '暂无可展示的历史记录', 'No history entries yet')}
        </Typography>
      )}

      <Box sx={{ display: 'flex', gap: 1, mt: 2 }}>
        <GpGhostButton onClick={undo} disabled={undoStack.length === 0}>
          {gpT('gp.menu.undo', '撤销', 'Undo')}
        </GpGhostButton>
        <GpGhostButton onClick={redo} disabled={redoStack.length === 0}>
          {gpT('gp.menu.redo', '重做', 'Redo')}
        </GpGhostButton>
      </Box>
    </OverlayFrame>
  );
}

// ---------------------------------------------------------------------------
// annotations / primers：标注表样式
// ---------------------------------------------------------------------------

type TableTab = 'atlas' | 'enzymes' | 'annotations' | 'primers';

interface TableRow {
  id: string;
  name: string;
  type: string;
  start: number;
  end: number;
  color: string;
  feature?: Feature;
  primer?: Primer;
}

/** 引物 Tm：优先用设计时写入的值，导入的引物按序列现算（不被退火温度区间过滤） */
function primerTmValue(primer: Primer): number | null {
  return primer.tm ?? calculateTm(primer.sequence);
}

/** 标注表 / 引物表 */
export function AnnotationsOverlay({
  mode,
  focusId = null,
}: {
  mode: 'annotations' | 'primers';
  /** 打开时直接展示该条详情（长按引物箭头进入） */
  focusId?: string | null;
}): JSX.Element {
  const p = useGpPalette();
  const doc = useDocStore((s) => s.current);
  const setTab = useUiStore((s) => s.setTab);
  const goSubPage = useUiStore((s) => s.goSubPage);
  const setFocusBase = useUiStore((s) => s.setFocusBase);
  const setHighlight = useUiStore((s) => s.setHighlight);
  const showToast = useUiStore((s) => s.showToast);
  const [query, setQuery] = useState('');
  const [detail, setDetail] = useState<TableRow | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const primerLibrary = usePrimerLibraryStore((state) => state.entries);
  const universalLibraries = usePrimerLibraryStore((state) => state.universal);
  const [primerAutoOpen, setPrimerAutoOpen] = useState(false);
  const [primerCandidates, setPrimerCandidates] = useState<PrimerLibraryMatch[]>([]);
  const [primerPicked, setPrimerPicked] = useState<Set<string>>(new Set());
  const [universalAutoOpen, setUniversalAutoOpen] = useState(false);
  const [universalCandidates, setUniversalCandidates] = useState<UniversalPrimerMatch[]>([]);
  const [universalPicked, setUniversalPicked] = useState<Set<string>>(new Set());
  const [universalChoice, setUniversalChoice] = useState<Record<string, number>>({});
  const isPrimers = mode === 'primers';
  const universalKey = (item: UniversalPrimerMatch): string =>
    `${item.sequence}|${item.start}|${item.strand}`;

  /** 引物库自动注释：扫描全序列，打开勾选确认 */
  const runPrimerLibraryAnnotate = (): void => {
    if (doc === null) {
      return;
    }
    const found = matchPrimerLibrary(
      doc.sequence,
      primerLibrary,
      doc.topology,
      doc.primers,
    );
    setPrimerCandidates(found);
    setPrimerPicked(new Set());
    setPrimerAutoOpen(true);
  };

  const applyPrimerLibraryAnnotate = (): void => {
    if (doc === null) {
      return;
    }
    const picked = primerCandidates.filter((item) =>
      primerPicked.has(`${item.entry.id}|${item.start}|${item.strand}`),
    );
    if (picked.length === 0) {
      return;
    }
    useDocStore.getState().addPrimers(
      picked.map((item) => ({
        name: item.entry.name,
        sequence: item.entry.sequence,
        bindStart: item.start,
        bindEnd: item.end,
        strand: item.strand,
        tm: calculateTm(item.entry.sequence),
        color: gpFeatureColor('primer_bind'),
        libraryId: item.entry.id,
      })),
    );
    setPrimerAutoOpen(false);
    showToast({
      message: gpT(
        'gp.primerLib.annotated',
        `已添加 ${picked.length} 个引物`,
        `${picked.length} primer(s) added`,
      ),
    });
  };

  /** 通用引物注释：只写入应用内元数据，不进入 GenBank */
  const runUniversalAnnotate = (): void => {
    if (doc === null) {
      return;
    }
    const blocked = new Set(
      primerLibrary.map((entry) => normalizePrimerSequence(entry.sequence)),
    );
    const found = matchUniversalPrimers(
      doc.sequence,
      universalLibraries,
      doc.topology,
      doc.primers,
      blocked,
    );
    setUniversalCandidates(found);
    setUniversalPicked(new Set());
    setUniversalChoice({});
    setUniversalAutoOpen(true);
  };

  const applyUniversalAnnotate = (): void => {
    if (doc === null) {
      return;
    }
    const picked = universalCandidates.filter((item) =>
      universalPicked.has(universalKey(item)),
    );
    if (picked.length === 0) {
      return;
    }
    useDocStore.getState().addPrimers(
      picked.map((item) => {
        const option = item.options[universalChoice[universalKey(item)] ?? 0] ?? item.options[0];
        return {
          name: option.entry.name,
          sequence: option.entry.sequence,
          bindStart: item.start,
          bindEnd: item.end,
          strand: item.strand,
          tm: calculateTm(option.entry.sequence),
          color: gpFeatureColor('primer_bind'),
          universal: {
            libraryId: option.libraryId,
            libraryName: option.libraryName,
            entryId: option.entry.id,
            sources: item.options.map((entry) => ({
              libraryId: entry.libraryId,
              libraryName: entry.libraryName,
              entryId: entry.entry.id,
              name: entry.entry.name,
            })),
          },
        };
      }),
    );
    setUniversalAutoOpen(false);
    showToast({
      message: gpT(
        'gp.uniLib.annotated',
        `已添加 ${picked.length} 个通用引物注释`,
        `${picked.length} universal primer annotation(s) added`,
      ),
    });
  };

  // 切换标注表 / 引物表时清空勾选，避免 id 串到另一类
  useEffect(() => {
    setSelected(new Set());
  }, [mode]);

  const all = useMemo<TableRow[]>(() => {
    if (doc === null) {
      return [];
    }
    if (isPrimers) {
      return doc.primers.map((pr) => ({
        id: pr.id,
        name: pr.name,
        type: 'primer',
        start: pr.bindStart,
        end: pr.bindEnd,
        color: pr.color || gpFeatureColor('primer_bind'),
        primer: pr,
      }));
    }
    return doc.features.map((f) => ({
      id: f.id,
      name: f.name,
      type: f.type,
      start: f.start,
      end: f.end,
      color: f.color || gpFeatureColor(f.type, f.strand === -1 ? -1 : 1),
      feature: f,
    }));
  }, [doc, isPrimers]);

  const q = query.trim().toLowerCase();
  const rows = q.length === 0 ? all : all.filter((r) => r.name.toLowerCase().includes(q));

  // 长按引物箭头进入：直接展示该引物详情（表格仍在，返回即可看到全表）
  const lastFocusRef = useRef<string | null>(null);
  useEffect(() => {
    if (focusId === null || focusId === lastFocusRef.current) {
      return;
    }
    const row = all.find((candidate) => candidate.id === focusId);
    if (row !== undefined) {
      lastFocusRef.current = focusId;
      setDetail(row);
    }
  }, [all, focusId]);

  // ---- 二级结构（同源二聚体 / 单体发夹 / 异源二聚体）----
  const tmOpts = useUiStore((s) => s.settings.tm);
  const [structureView, setStructureView] = useState<PrimerStructureKind | null>(null);
  const structureSeq = detail?.primer?.sequence ?? '';
  const homodimers = useMemo(
    () => (structureSeq.length > 0 ? findHomodimers(structureSeq, tmOpts) : []),
    [structureSeq, tmOpts],
  );
  const hairpins = useMemo(
    () => (structureSeq.length > 0 ? findHairpins(structureSeq, tmOpts) : []),
    [structureSeq, tmOpts],
  );
  // 引物表勾选恰好 2 条时，才给出异源二聚体
  const heteroSeqs = useMemo<[string, string] | null>(() => {
    if (!isPrimers || selected.size !== 2) {
      return null;
    }
    const picked = all.filter((row) => row.primer !== undefined && selected.has(row.id));
    if (picked.length !== 2) {
      return null;
    }
    return [picked[0].primer!.sequence, picked[1].primer!.sequence];
  }, [all, isPrimers, selected]);
  const heterodimers = useMemo(
    () => (heteroSeqs === null ? [] : findHeterodimers(heteroSeqs[0], heteroSeqs[1], tmOpts)),
    [heteroSeqs, tmOpts],
  );

  const onTab = (tab: TableTab): void => {
    if (tab === 'atlas') {
      setTab('map');
      closeOverlay();
    } else if (tab === 'enzymes') {
      goSubPage('enzyme');
      closeOverlay();
    } else if (tab === 'annotations') {
      openOverlay('annotations');
    } else {
      openOverlay('primers');
    }
  };

  const jumpTo = (row: TableRow): void => {
    setFocusBase(row.start);
    setHighlight({ start: row.start, end: row.end }, 'feature');
    setTab('seq');
    closeOverlay();
  };

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const hiddenMapCount = rows.filter(isMapHidden).length;
  const allMapHidden = rows.length > 0 && hiddenMapCount === rows.length;
  /** 图谱上真实可见的数量（28/28 但只画出 16 个的问题：这里只统计图谱可见项） */
  const mapShownCount = all.filter((row) => !isMapHidden(row)).length;

  const toggleAll = (): void => {
    setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)));
  };

  const invertSelection = (): void => {
    setSelected((prev) => {
      const next = new Set<string>();
      for (const row of rows) {
        if (!prev.has(row.id)) {
          next.add(row.id);
        }
      }
      return next;
    });
  };

  const toggleOne = (id: string): void => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  /** 该行当前是否在图谱中隐藏 */
  function isMapHidden(row: TableRow): boolean {
    return row.primer !== undefined
      ? row.primer.hideOnMap === true
      : row.feature?.hideOnMap === true || row.feature?.hidden === true;
  }

  /** 单行切换「在图谱中显示」——只影响图谱，序列页仍显示 */
  const toggleMapVisible = (row: TableRow): void => {
    const hidden = isMapHidden(row);
    if (row.primer !== undefined) {
      useDocStore.getState().updatePrimer(row.id, { hideOnMap: hidden ? undefined : true });
    } else {
      useDocStore.getState().updateFeature(row.id, { hideOnMap: hidden ? undefined : true });
    }
  };

  /** 批量显示 / 隐藏当前列表的图谱可见性（一次提交，可整体撤销） */
  const setAllMapVisible = (hidden: boolean): void => {
    const current = useDocStore.getState().current;
    if (current === null || rows.length === 0) {
      return;
    }
    const ids = new Set(rows.map((row) => row.id));
    if (isPrimers) {
      useDocStore.getState().commit({
        seqStart: 0,
        seqDeleteCount: 0,
        seqInsert: '',
        features: current.features,
        primers: current.primers.map((primer) =>
          ids.has(primer.id) ? { ...primer, hideOnMap: hidden ? true : undefined } : primer,
        ),
        label: 'history.primer.update',
      });
    } else {
      useDocStore.getState().commit({
        seqStart: 0,
        seqDeleteCount: 0,
        seqInsert: '',
        features: current.features.map((feature) =>
          ids.has(feature.id) ? { ...feature, hideOnMap: hidden ? true : undefined } : feature,
        ),
        primers: current.primers,
        label: 'history.feature.update',
      });
    }
  };

  /** 单条删除（标注详情页） */
  const confirmDeleteFeature = (feature: Feature): void => {
    useUiStore.getState().openConfirm({
      title: gpT('gp.feature.deleteTitle', '删除标注', 'Delete feature'),
      body: gpT(
        'gp.feature.deleteBody',
        `删除「${feature.name}」？删除后可用撤销恢复。`,
        `Delete “${feature.name}”? You can undo this.`,
      ),
      confirmLabel: gpT('gp.common.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        useDocStore.getState().deleteFeature(feature.id);
        setDetail(null);
      },
    });
  };

  /** 单条删除（引物详情页） */
  const confirmDeletePrimer = (primer: Primer): void => {
    useUiStore.getState().openConfirm({
      title: gpT('gp.primer.deleteTitle', '删除引物', 'Delete primer'),
      body: gpT(
        'gp.primer.deleteBody',
        `删除「${primer.name}」？删除后可用撤销恢复。`,
        `Delete “${primer.name}”? You can undo this.`,
      ),
      confirmLabel: gpT('gp.common.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        useDocStore.getState().deletePrimer(primer.id);
        setDetail(null);
      },
    });
  };

  /** 批量删除（一次提交，可整体撤销） */
  const confirmBatchDelete = (): void => {
    const current = useDocStore.getState().current;
    if (current === null || selected.size === 0) {
      return;
    }
    const ids = [...selected];
    useUiStore.getState().openConfirm({
      title: isPrimers
        ? gpT('gp.primer.batchDelete', '批量删除引物', 'Delete primers')
        : gpT('gp.map.batchDelete', '批量删除标注', 'Delete features'),
      body: isPrimers
        ? gpT(
            'gp.primer.batchDeleteBody',
            `删除选中的 ${ids.length} 个引物？删除后可用撤销恢复。`,
            `Delete ${ids.length} selected primer(s)? You can undo this.`,
          )
        : gpT(
            'gp.map.batchDeleteBody',
            `删除选中的 ${ids.length} 个标注？删除后可用撤销恢复。`,
            `Delete ${ids.length} selected feature(s)? You can undo this.`,
          ),
      confirmLabel: gpT('gp.common.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        if (isPrimers) {
          useDocStore.getState().deletePrimers(ids);
        } else {
          useDocStore.getState().commit({
            seqStart: 0,
            seqDeleteCount: 0,
            seqInsert: '',
            features: current.features.filter((f) => !ids.includes(f.id)),
            primers: current.primers,
            label: 'history.feature.delete',
          });
        }
        setSelected(new Set());
      },
    });
  };

  /** 批量复制引物名称 + 序列（Tab 分隔，每行一条，可直接粘贴 Excel） */
  const copySelectedPrimers = (): void => {
    const chosen = all.filter((row) => row.primer !== undefined && selected.has(row.id));
    if (chosen.length === 0) {
      return;
    }
    const text = chosen
      .map((row) => `${row.primer!.name}\t${row.primer!.sequence}`)
      .join('\n');
    void writeClipboard(text);
    useUiStore.getState().showToast({
      message: gpT('gp.common.copied', '已复制', 'Copied'),
    });
  };

  // 详情页：不叠 MUI Drawer（会落在浮层遮罩下），直接在同一个 OverlayFrame 内切换
  if (detail !== null) {
    const feature = detail.feature;
    const primer = detail.primer;
    const range = { start: detail.start, end: detail.end };
    const seq =
      doc === null
        ? ''
        : feature !== undefined
          ? sliceRange(doc.sequence, { start: feature.start, end: feature.end }, doc.topology)
          : primer?.sequence ?? '';
    const qualifiers =
      feature === undefined
        ? []
        : Object.entries(feature.qualifiers ?? {}).map(([key, value]) => ({
            key,
            value: Array.isArray(value) ? value.join('; ') : String(value),
          }));
    // 引物错配：排除自身结合位点后，在整条序列上找最相似的位点
    const primerMismatch =
      primer !== undefined && doc !== null
        ? minPrimerMismatch(doc.sequence, primer.sequence, {
            start: primer.bindStart,
            end: primer.bindEnd,
          })
        : null;
    const jumpToPrimerMismatch = (): void => {
      if (primerMismatch === null) {
        return;
      }
      const start = primerMismatch.start;
      const end = primerMismatch.start + primerMismatch.length;
      useUiStore.getState().setSelection({ start, end });
      useUiStore.getState().setHighlight({ start, end }, 'feature');
      useUiStore.getState().setMismatchBases(primerMismatch.mismatches);
      useUiStore.getState().setTab('seq');
      closeOverlay();
    };
    return (
      <OverlayFrame
        kind="full"
        onClose={closeOverlay}
        title={detail.name}
      >
        <Box
          component="button"
          type="button"
          onClick={() => setDetail(null)}
          sx={{
            width: '100%',
            minHeight: 36,
            mb: 1,
            borderRadius: '10px',
            border: 'none',
            bgcolor: p.canvas,
            color: p.blue,
            fontSize: 13,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          {`‹ ${gpT('gp.common.back', '返回列表', 'Back to list')}`}
        </Box>

        <GpSection title={gpT('gp.detail.overview', '基本信息', 'Overview')}>
          <GpFieldGrid
            items={[
              { label: gpT('gp.detail.type', '类型', 'Type'), value: detail.type },
              {
                label: gpT('gp.detail.range', '位置', 'Position'),
                value: doc === null ? '—' : formatRange(range, doc.seqLength, doc.topology),
              },
              { label: gpT('gp.detail.length', '长度', 'Length'), value: formatLength(doc === null ? detail.end - detail.start : rangeLength(range, doc.seqLength, doc.topology)) },
              {
                label: gpT('gp.detail.strand', '链方向', 'Strand'),
                value:
                  feature === undefined
                    ? primer?.strand === -1
                      ? gpT('gp.detail.reverse', '反向', 'Reverse')
                      : gpT('gp.detail.forward', '正向', 'Forward')
                    : feature.strand === -1
                      ? gpT('gp.detail.reverse', '反向', 'Reverse')
                      : feature.strand === 1
                        ? gpT('gp.detail.forward', '正向', 'Forward')
                        : gpT('gp.detail.none', '无方向', 'None'),
              },
              ...(primer !== undefined
                ? [
                    {
                      label: 'Tm',
                      value:
                        primerTmValue(primer) === null
                          ? '—'
                          : `${primerTmValue(primer)!.toFixed(1)} ℃`,
                    },
                    {
                      label: 'GC',
                      value: formatGc(gcContent(primer.sequence)),
                    },
                  ]
                : []),
            ]}
            columns={2}
          />
        </GpSection>

        {primer?.universal !== undefined && (
          <GpSection title={gpT('gp.uniLib.detailTitle', '通用引物', 'Universal primer')}>
            <GpRow
              label={gpT('gp.uniLib.source', '来源库', 'Source library')}
              value={primer.universal.libraryName}
            />
            {(() => {
              const sources =
                primer.universal.sources !== undefined && primer.universal.sources.length > 0
                  ? primer.universal.sources
                  : [
                      {
                        libraryId: primer.universal.libraryId,
                        libraryName: primer.universal.libraryName,
                        entryId: primer.universal.entryId,
                        name: primer.name,
                      },
                    ];
              if (sources.length <= 1) {
                return null;
              }
              return (
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.75 }}>
                  {sources.map((ref) => {
                    const active =
                      ref.libraryId === primer.universal!.libraryId &&
                      ref.entryId === primer.universal!.entryId;
                    return (
                      <ButtonBase
                        key={`${ref.libraryId}|${ref.entryId}`}
                        onClick={() => {
                          const universal = {
                            ...primer.universal!,
                            libraryId: ref.libraryId,
                            libraryName: ref.libraryName,
                            entryId: ref.entryId,
                          };
                          useDocStore.getState().updatePrimer(primer.id, {
                            name: ref.name,
                            universal,
                          });
                          setDetail({
                            ...detail,
                            name: ref.name,
                            primer: { ...primer, name: ref.name, universal },
                          });
                        }}
                        sx={{
                          px: 1,
                          minHeight: 28,
                          borderRadius: '8px',
                          border: `1px solid ${active ? p.blue : p.border}`,
                          color: active ? p.blue : p.sub,
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        {ref.name}
                      </ButtonBase>
                    );
                  })}
                </Box>
              );
            })()}
            <Typography sx={{ fontSize: 11, color: p.sub, mt: 0.5, lineHeight: 1.55 }}>
              {gpT(
                'gp.uniLib.detailHint',
                '通用引物只用于应用内注释，不会写入 GenBank，也不会自动进入引物库；名称与序列请在设置 → 通用引物库中修改。',
                'Universal primers are annotation-only: they are not written to GenBank and are not added to the primer library automatically. Edit names/sequences in Settings → Universal primers.',
              )}
            </Typography>
            {primer.libraryId === undefined ? (
              <GpGhostButton
                onClick={() => {
                  const id = saveUniversalPrimerToLibrary(primer.id);
                  if (id !== null) {
                    showToast({
                      message: gpT(
                        'gp.uniLib.savedToLibrary',
                        '已保存到引物库',
                        'Saved to primer library',
                      ),
                    });
                    setDetail(null);
                  }
                }}
              >
                {gpT('gp.uniLib.saveToLibrary', '保存到引物库', 'Save to primer library')}
              </GpGhostButton>
            ) : (
              <Typography sx={{ fontSize: 11.5, color: p.blue, mt: 0.75 }}>
                {gpT('gp.uniLib.alreadySaved', '已保存到引物库', 'Saved to primer library')}
              </Typography>
            )}
          </GpSection>
        )}

        {primer !== undefined && (
          <GpSection title={gpT('gp.primer.mismatch', '错配检查', 'Mismatch check')}>
            <GpRow
              label={gpT('gp.primer.mismatchMin', '最小错配', 'Min mismatch')}
              value={
                primerMismatch === null
                  ? '—'
                  : `${primerMismatch.distance} ${gpT('gp.unit.bases', '个碱基', 'base(s)')}${
                      primerMismatch.distance === 0
                        ? ` · ${gpT('gp.primer.mismatchPerfect', '其他位置存在完全匹配', 'Exact match elsewhere')}`
                        : ''
                    }`
              }
            />
            <Typography sx={{ fontSize: 11, color: p.sub, mt: 0.5 }}>
              {gpT(
                'gp.primer.mismatchHint',
                '已排除该引物自身结合位点；少选 / 多选各算 1 个错配。',
                'Own binding site excluded; each indel counts as one mismatch.',
              )}
            </Typography>
            {primerMismatch !== null && (
              <ButtonBase
                onClick={jumpToPrimerMismatch}
                sx={{
                  mt: 0.75,
                  minHeight: 34,
                  px: 1.25,
                  borderRadius: '9px',
                  border: `1px solid ${p.blue}`,
                  color: p.blue,
                  fontSize: 12.5,
                  fontWeight: 700,
                }}
              >
                {gpT('gp.primer.mismatchJump', '查看错配位置', 'View mismatch')}
              </ButtonBase>
            )}
          </GpSection>
        )}

        {primer !== undefined && (
          <GpSection title={gpT('gp.primer.structure', '二级结构', 'Secondary structure')}>
            {[
              {
                key: 'homodimer' as PrimerStructureKind,
                label: gpT('gp.structure.homodimer', '同源二聚体最小 ΔG', 'Min ΔG Homodimer'),
                list: homodimers,
              },
              {
                key: 'hairpin' as PrimerStructureKind,
                label: gpT('gp.structure.monomer', '单体发夹最小 ΔG', 'Min ΔG Monomer'),
                list: hairpins,
              },
            ].map((item) => {
              const min = minDeltaG(item.list);
              const empty = item.list.length === 0;
              return (
                <Box
                  key={item.key}
                  sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5 }}
                >
                  <Typography sx={{ flex: '0 0 128px', fontSize: 12.5, color: p.sub }}>
                    {item.label}
                  </Typography>
                  <Typography
                    sx={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, color: p.text }}
                  >
                    {min === null ? '—' : `${min.toFixed(1)} kcal/mol`}
                  </Typography>
                  <ButtonBase
                    disabled={empty}
                    onClick={() => setStructureView(item.key)}
                    sx={{
                      flex: '0 0 auto',
                      minHeight: 30,
                      px: 1,
                      borderRadius: '8px',
                      border: `1px solid ${empty ? p.border : p.blue}`,
                      color: empty ? p.faint : p.blue,
                      fontSize: 11.5,
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {gpT('gp.structure.all', '全部结构', 'All Structures')}
                  </ButtonBase>
                </Box>
              );
            })}
            <Typography sx={{ fontSize: 11, color: p.sub, mt: 0.5, lineHeight: 1.55 }}>
              {gpT(
                'gp.structure.hint',
                'ΔG 按该引物的 Tm 计算；未发现 ≥3 bp 连续互补结构时显示「—」。',
                'ΔG is evaluated at this primer’s Tm; “—” means no ≥3 bp complementary structure was found.',
              )}
            </Typography>
          </GpSection>
        )}

        {qualifiers.length > 0 && (
          <GpSection title={gpT('gp.detail.qualifiers', '限定符 / 注释信息', 'Qualifiers')}>
            {qualifiers.map((item) => (
              <GpRow key={item.key} label={item.key} value={item.value} />
            ))}
          </GpSection>
        )}

        {feature?.note !== undefined && feature.note.length > 0 && (
          <GpSection title={gpT('gp.detail.note', '备注', 'Note')}>
            <Typography sx={{ fontSize: 12.5, color: p.text, lineHeight: 1.7, whiteSpace: 'pre-wrap' }}>
              {feature.note}
            </Typography>
          </GpSection>
        )}

        <GpSection title={gpT('gp.detail.sequence', '序列', 'Sequence')}>
          <Typography
            sx={{
              fontFamily: 'var(--gp-font-mono)',
              fontSize: 12,
              lineHeight: 1.65,
              color: p.text,
              wordBreak: 'break-all',
              whiteSpace: 'pre-wrap',
              maxHeight: 180,
              overflowY: 'auto',
            }}
          >
            {seq.length > 0 ? `${seq.slice(0, 240)}${seq.length > 240 ? '…' : ''}` : '—'}
          </Typography>
        </GpSection>

        <Box sx={{ display: 'flex', gap: 1, mt: 1.5 }}>
          <GpGhostButton onClick={() => jumpTo(detail)}>
            {gpT('gp.detail.viewSeq', '在序列中查看', 'View in sequence')}
          </GpGhostButton>
          {primer !== undefined && primer.universal === undefined && (
            <GpGhostButton
              onClick={() => {
                openOverlay('primerEditor', { primerId: primer.id });
              }}
            >
              {gpT('gp.detail.editPrimer', '编辑引物', 'Edit primer')}
            </GpGhostButton>
          )}
          {feature !== undefined && (
            <GpGhostButton
              onClick={() => {
                openOverlay('featureEditor', { featureId: feature.id });
              }}
            >
              {gpT('gp.detail.edit', '编辑标注', 'Edit feature')}
            </GpGhostButton>
          )}
          {feature !== undefined && (
            <ButtonBase
              onClick={() => confirmDeleteFeature(feature)}
              sx={{
                flex: 1,
                minHeight: 42,
                borderRadius: '10px',
                border: `1px solid ${p.danger}`,
                color: p.danger,
                fontSize: 13.5,
                fontWeight: 700,
              }}
            >
              {gpT('gp.feature.delete', '删除标注', 'Delete feature')}
            </ButtonBase>
          )}
          {primer !== undefined && primer.universal === undefined && (
            <ButtonBase
              onClick={() => confirmDeletePrimer(primer)}
              sx={{
                flex: 1,
                minHeight: 42,
                borderRadius: '10px',
                border: `1px solid ${p.danger}`,
                color: p.danger,
                fontSize: 13.5,
                fontWeight: 700,
              }}
            >
              {gpT('gp.primer.delete', '删除引物', 'Delete primer')}
            </ButtonBase>
          )}
        </Box>

        <PrimerStructureDialog
          open={structureView !== null}
          onClose={() => setStructureView(null)}
          kind={structureView ?? 'homodimer'}
          structures={
            structureView === 'hairpin'
              ? hairpins
              : structureView === 'homodimer'
                ? homodimers
                : []
          }
          seqA={primer?.sequence ?? ''}
        />
      </OverlayFrame>
    );
  }

  return (
    <OverlayFrame
      kind="full"
      onClose={closeOverlay}
      title={isPrimers ? gpT('gp.map.primers', '引物表', 'Primers') : gpT('gp.map.annotations', '标注表', 'Features')}
    >
      <GpSegmented<TableTab>
        fullWidth
        options={[
          { value: 'atlas', label: gpT('gp.map.atlas', '图谱', 'Atlas') },
          { value: 'enzymes', label: gpT('gp.map.enzymes', '限制酶', 'Enzymes') },
          { value: 'annotations', label: gpT('gp.map.annotations', '标注表', 'Features') },
          { value: 'primers', label: gpT('gp.map.primers', '引物表', 'Primers') },
        ]}
        value={isPrimers ? 'primers' : 'annotations'}
        onChange={onTab}
      />

      <TextField
        size="small"
        fullWidth
        sx={{ mt: 1.5 }}
        placeholder={
          isPrimers
            ? gpT('gp.map.searchPrimer', '搜索引物…', 'Search primers…')
            : gpT('gp.map.searchFeature', '搜索标注…', 'Search features…')
        }
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        inputProps={{
          'aria-label': isPrimers
            ? gpT('gp.map.searchPrimer', '搜索引物', 'Search primers')
            : gpT('gp.map.searchFeature', '搜索标注', 'Search features'),
        }}
      />

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, my: 1 }}>
        <Typography sx={{ flex: '1 1 auto', minWidth: 0, fontSize: 11.5, color: p.sub }}>
          {gpT('gp.map.showCount', '图谱显示', 'On map')} {groupThousands(mapShownCount)} /{' '}
          {groupThousands(all.length)}{' '}
          {isPrimers ? gpT('gp.map.itemsPrimer', '个引物', 'primers') : gpT('gp.map.items', '个标注', 'items')}
          {q.length > 0
            ? ` · ${gpT('gp.map.filteredCount', '当前筛选', 'Filtered')} ${groupThousands(rows.length)}`
            : ''}
        </Typography>
        {isPrimers ? (
          <>
            <ButtonBase
              onClick={runPrimerLibraryAnnotate}
              disabled={doc === null || primerLibrary.length === 0}
              sx={{
                flex: '0 0 auto',
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                minHeight: 32,
                px: 0.9,
                borderRadius: '8px',
                border: `1px solid ${p.blue}`,
                color: p.blue,
                fontSize: 11.5,
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
            >
              <AutoAwesomeIcon sx={{ fontSize: 15 }} />
              {gpT('gp.primerLib.auto', '自动注释', 'Auto-annotate')}
            </ButtonBase>
            <ButtonBase
              onClick={runUniversalAnnotate}
              disabled={doc === null || universalLibraries.length === 0}
              sx={{
                flex: '0 0 auto',
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                minHeight: 32,
                px: 0.9,
                borderRadius: '8px',
                border: `1px solid ${p.border}`,
                color: p.text,
                fontSize: 11.5,
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
            >
              {gpT('gp.uniLib.auto', '通用引物', 'Universal')}
            </ButtonBase>
          </>
        ) : (
          <ButtonBase
            onClick={openAutoAnnotatePreview}
            disabled={doc === null}
            sx={{
              flex: '0 0 auto',
              display: 'flex',
              alignItems: 'center',
              gap: 0.5,
              minHeight: 32,
              px: 1,
              borderRadius: '8px',
              border: `1px solid ${p.blue}`,
              color: p.blue,
              fontSize: 12,
              fontWeight: 700,
              whiteSpace: 'nowrap',
            }}
          >
            <AutoAwesomeIcon sx={{ fontSize: 16 }} />
            {gpT('gp.auto.button', '自动注释', 'Auto-annotate')}
          </ButtonBase>
        )}
      </Box>

      {/* 批量管理：全选 / 已选数量 / 批量删除（标注表与引物表通用） */}
      {rows.length > 0 && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
          <ButtonBase
            onClick={toggleAll}
            sx={{
              minHeight: 34,
              px: 1,
              borderRadius: '8px',
              border: `1px solid ${p.border}`,
              color: p.blue,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {allSelected
              ? gpT('gp.map.unselectAll', '取消全选', 'Clear')
              : gpT('gp.map.selectAll', '全选', 'Select all')}
          </ButtonBase>
          <ButtonBase
            onClick={invertSelection}
            sx={{
              minHeight: 34,
              px: 1,
              borderRadius: '8px',
              border: `1px solid ${p.border}`,
              color: p.blue,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {gpT('gp.map.invert', '反选', 'Invert')}
          </ButtonBase>
          <Typography sx={{ fontSize: 11.5, color: p.sub }}>
            {gpT('gp.map.selectedCount', `已选 ${selected.size} 项`, `${selected.size} selected`)}
          </Typography>
          <ButtonBase
            onClick={() => setAllMapVisible(!allMapHidden)}
            sx={{
              minHeight: 34,
              px: 1,
              borderRadius: '8px',
              border: `1px solid ${p.border}`,
              color: p.sub,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {allMapHidden
              ? gpT('gp.map.mapAllVisible', '图谱全显', 'Show all on map')
              : gpT('gp.map.mapAllHidden', '图谱全隐', 'Hide all on map')}
          </ButtonBase>
          <Box sx={{ flex: 1 }} />
          {isPrimers && (
            <ButtonBase
              onClick={copySelectedPrimers}
              disabled={selected.size === 0}
              sx={{
                minHeight: 34,
                px: 1.25,
                borderRadius: '8px',
                border: `1px solid ${selected.size === 0 ? p.border : p.blue}`,
                color: selected.size === 0 ? p.faint : p.blue,
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              {gpT('gp.map.copySelected', '复制所选', 'Copy selected')}
            </ButtonBase>
          )}
          <ButtonBase
            onClick={confirmBatchDelete}
            disabled={selected.size === 0}
            sx={{
              minHeight: 34,
              px: 1.25,
              borderRadius: '8px',
              border: `1px solid ${selected.size === 0 ? p.border : p.danger}`,
              color: selected.size === 0 ? p.faint : p.danger,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {gpT('gp.map.batchDelete', '批量删除', 'Delete selected')}
          </ButtonBase>
        </Box>
      )}

      {/* 勾选恰好 2 条引物：给出这一对的异源二聚体 */}
      {heteroSeqs !== null && (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            mb: 1,
            px: 1.25,
            minHeight: 40,
            borderRadius: '10px',
            border: `1px solid ${p.border}`,
            bgcolor: p.canvas,
          }}
        >
          <Box
            sx={{ flex: '0 0 10px', width: 10, height: 10, borderRadius: '50%', bgcolor: p.pinkBar }}
          />
          <Typography sx={{ flex: 1, minWidth: 0, fontSize: 12.5, color: p.text }} noWrap>
            {`${gpT('gp.structure.heterodimer', '异源二聚体最小 ΔG', 'Min ΔG Heterodimer')} ${
              minDeltaG(heterodimers) === null
                ? '—'
                : `${minDeltaG(heterodimers)!.toFixed(1)} kcal/mol`
            }`}
          </Typography>
          <ButtonBase
            disabled={heterodimers.length === 0}
            onClick={() => setStructureView('heterodimer')}
            sx={{
              flex: '0 0 auto',
              minHeight: 30,
              px: 1,
              borderRadius: '8px',
              border: `1px solid ${heterodimers.length === 0 ? p.border : p.blue}`,
              color: heterodimers.length === 0 ? p.faint : p.blue,
              fontSize: 11.5,
              fontWeight: 700,
              whiteSpace: 'nowrap',
            }}
          >
            {gpT('gp.structure.view', '查看结构', 'View')}
          </ButtonBase>
        </Box>
      )}

      {rows.length === 0 ? (
        <Typography sx={{ fontSize: 12.5, color: p.faint, py: 2, textAlign: 'center' }}>
          {gpT('gp.map.noMatch', '无匹配项', 'No matches')}
        </Typography>
      ) : (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
          {rows.map((r) => (
            <Box
              key={r.id}
              role="button"
              tabIndex={0}
              onClick={() => setDetail(r)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setDetail(r);
                }
              }}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1.25,
                minHeight: 44,
                px: 1.25,
                borderRadius: '10px',
                border: `1px solid ${p.border}`,
                bgcolor: p.surface,
                cursor: 'pointer',
                '&:hover': { bgcolor: p.blueSoft },
              }}
            >
              <Checkbox
                size="small"
                checked={selected.has(r.id)}
                onClick={(event) => event.stopPropagation()}
                onChange={() => toggleOne(r.id)}
                inputProps={{
                  'aria-label': isPrimers
                    ? gpT('gp.map.selectPrimer', '选择该引物', 'Select primer')
                    : gpT('gp.map.selectOne', '选择该标注', 'Select feature'),
                }}
                sx={{ p: 0.25, flex: '0 0 auto' }}
              />
              <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: r.color, flex: '0 0 10px' }} />
              <Typography sx={{ flex: 1, fontSize: 13.5, color: p.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {r.name}
              </Typography>
              {r.primer?.universal !== undefined && (
                <GpChip tone="soft">
                  {gpT('gp.uniLib.badge', '通用', 'Universal')}
                </GpChip>
              )}
              <GpChip tone="soft">
                {r.primer === undefined
                  ? r.type
                  : `${r.primer.strand === -1 ? '←' : '→'} ${
                      primerTmValue(r.primer) === null
                        ? '—'
                        : `${primerTmValue(r.primer)!.toFixed(1)} ℃`
                    }`}
              </GpChip>
              <Box
                component="button"
                type="button"
                aria-label={
                  isMapHidden(r)
                    ? gpT('gp.map.showOnMap', '在图谱中显示', 'Show on map')
                    : gpT('gp.map.hideOnMap', '在图谱中隐藏', 'Hide on map')
                }
                title={
                  isMapHidden(r)
                    ? gpT('gp.map.showOnMap', '在图谱中显示', 'Show on map')
                    : gpT('gp.map.hideOnMap', '在图谱中隐藏', 'Hide on map')
                }
                onClick={(event) => {
                  event.stopPropagation();
                  toggleMapVisible(r);
                }}
                sx={{
                  flex: '0 0 auto',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  width: 24,
                  height: 24,
                  borderRadius: '7px',
                  border: `1px solid ${isMapHidden(r) ? p.border : p.blue}`,
                  bgcolor: p.canvas,
                  color: isMapHidden(r) ? p.faint : p.blue,
                  cursor: 'pointer',
                }}
              >
                {isMapHidden(r) ? (
                  <VisibilityOffOutlinedIcon sx={{ fontSize: 17 }} />
                ) : (
                  <VisibilityOutlinedIcon sx={{ fontSize: 17 }} />
                )}
              </Box>
              <Box
                component="button"
                type="button"
                aria-label={gpT('gp.detail.viewSeq', '在序列中查看', 'View in sequence')}
                onClick={(event) => {
                  event.stopPropagation();
                  jumpTo(r);
                }}
                sx={{
                  flex: '0 0 auto',
                  height: 26,
                  px: 0.9,
                  borderRadius: '7px',
                  border: `1px solid ${p.border}`,
                  bgcolor: p.canvas,
                  color: p.blue,
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                {gpT('gp.detail.viewSeq.short', '序列', 'Seq')}
              </Box>
            </Box>
          ))}
        </Box>
      )}

      <Dialog open={primerAutoOpen} onClose={() => setPrimerAutoOpen(false)} fullWidth maxWidth="sm">
        <DialogTitle>{gpT('gp.primerLib.autoTitle', '引物库自动注释', 'Annotate from primer library')}</DialogTitle>
        <DialogContent>
          {primerCandidates.length > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
              {[
                {
                  label: gpT('gp.auto.selectAll', '全选', 'Select all'),
                  onClick: () =>
                    setPrimerPicked(
                      new Set(
                        primerCandidates.map(
                          (item) => `${item.entry.id}|${item.start}|${item.strand}`,
                        ),
                      ),
                    ),
                },
                {
                  label: gpT('gp.auto.unselectAll', '全不选', 'Clear'),
                  onClick: () => setPrimerPicked(new Set()),
                },
                {
                  label: gpT('gp.auto.invert', '反选', 'Invert'),
                  onClick: () =>
                    setPrimerPicked((prev) => {
                      const next = new Set<string>();
                      for (const item of primerCandidates) {
                        const key = `${item.entry.id}|${item.start}|${item.strand}`;
                        if (!prev.has(key)) {
                          next.add(key);
                        }
                      }
                      return next;
                    }),
                },
              ].map((action) => (
                <ButtonBase
                  key={action.label}
                  onClick={action.onClick}
                  sx={{
                    minHeight: 30,
                    px: 1,
                    borderRadius: '8px',
                    border: `1px solid ${p.border}`,
                    color: p.blue,
                    fontSize: 11.5,
                    fontWeight: 700,
                  }}
                >
                  {action.label}
                </ButtonBase>
              ))}
              <Typography sx={{ fontSize: 11, color: p.sub }}>
                {gpT(
                  'gp.auto.selected',
                  `已选 ${primerPicked.size} 项`,
                  `${primerPicked.size} selected`,
                )}
              </Typography>
            </Box>
          )}
          {primerCandidates.length === 0 ? (
            <Typography sx={{ fontSize: 12.5, color: p.sub, py: 2 }}>
              {gpT(
                'gp.primerLib.autoEmpty',
                '当前序列中没有找到引物库的完全匹配位点。',
                'No exact matches from the primer library were found in this sequence.',
              )}
            </Typography>
          ) : (
            <Box sx={{ maxHeight: '56vh', overflowY: 'auto' }}>
              {primerCandidates.map((item) => {
                const key = `${item.entry.id}|${item.start}|${item.strand}`;
                // 5' 端有接头尾巴时，结合区间只覆盖 3' 端真正配对的部分
                const tail = item.entry.sequence.length - (item.end - item.start);
                return (
                  <Box
                    key={key}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1,
                      py: 0.75,
                      borderBottom: `1px solid ${p.border}`,
                    }}
                  >
                    <Checkbox
                      size="small"
                      checked={primerPicked.has(key)}
                      onChange={() =>
                        setPrimerPicked((prev) => {
                          const next = new Set(prev);
                          if (next.has(key)) {
                            next.delete(key);
                          } else {
                            next.add(key);
                          }
                          return next;
                        })
                      }
                    />
                    <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                      <Typography sx={{ fontSize: 13, fontWeight: 700 }} noWrap>
                        {item.entry.name}
                      </Typography>
                      <Typography sx={{ fontSize: 10.5, color: p.sub }}>
                        {item.start + 1}–{item.end} · {item.strand === -1 ? '←' : '→'} ·{' '}
                        {item.entry.sequence.length} bp
                        {tail > 0
                          ? gpT(
                              'gp.primerLib.tailHint',
                              `（5′ 尾巴 ${tail} bp 未配对）`,
                              ` (5′ tail ${tail} bp not annealed)`,
                            )
                          : ''}
                      </Typography>
                    </Box>
                  </Box>
                );
              })}
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPrimerAutoOpen(false)}>
            {gpT('gp.common.cancel', '取消', 'Cancel')}
          </Button>
          <Button
            variant="contained"
            disabled={primerPicked.size === 0}
            onClick={applyPrimerLibraryAnnotate}
          >
            {gpT('gp.auto.confirm', '添加所选', 'Add selected')}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={universalAutoOpen}
        onClose={() => setUniversalAutoOpen(false)}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle>{gpT('gp.uniLib.autoTitle', '通用引物注释', 'Universal primer annotation')}</DialogTitle>
        <DialogContent>
          {universalCandidates.length > 0 && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
              {[
                {
                  label: gpT('gp.auto.selectAll', '全选', 'Select all'),
                  onClick: () =>
                    setUniversalPicked(new Set(universalCandidates.map(universalKey))),
                },
                {
                  label: gpT('gp.auto.unselectAll', '全不选', 'Clear'),
                  onClick: () => setUniversalPicked(new Set()),
                },
                {
                  label: gpT('gp.auto.invert', '反选', 'Invert'),
                  onClick: () =>
                    setUniversalPicked((prev) => {
                      const next = new Set<string>();
                      for (const item of universalCandidates) {
                        if (!prev.has(universalKey(item))) {
                          next.add(universalKey(item));
                        }
                      }
                      return next;
                    }),
                },
              ].map((action) => (
                <ButtonBase
                  key={action.label}
                  onClick={action.onClick}
                  sx={{
                    minHeight: 30,
                    px: 1,
                    borderRadius: '8px',
                    border: `1px solid ${p.border}`,
                    color: p.blue,
                    fontSize: 11.5,
                    fontWeight: 700,
                  }}
                >
                  {action.label}
                </ButtonBase>
              ))}
              <Typography sx={{ fontSize: 11, color: p.sub }}>
                {gpT(
                  'gp.auto.selected',
                  `已选 ${universalPicked.size} 项`,
                  `${universalPicked.size} selected`,
                )}
              </Typography>
            </Box>
          )}
          {universalCandidates.length === 0 ? (
            <Typography sx={{ fontSize: 12.5, color: p.sub, py: 2 }}>
              {gpT(
                'gp.uniLib.autoEmpty',
                '当前序列中没有找到通用引物库的完全匹配位点。',
                'No exact matches from universal primer libraries were found.',
              )}
            </Typography>
          ) : (
            <Box sx={{ maxHeight: '56vh', overflowY: 'auto' }}>
              {universalCandidates.map((item) => {
                const key = universalKey(item);
                const choice = universalChoice[key] ?? 0;
                const chosen = item.options[choice] ?? item.options[0];
                const names = new Set(item.options.map((option) => option.entry.name));
                return (
                  <Box
                    key={key}
                    sx={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      gap: 1,
                      py: 0.75,
                      borderBottom: `1px solid ${p.border}`,
                    }}
                  >
                    <Checkbox
                      size="small"
                      checked={universalPicked.has(key)}
                      onChange={() =>
                        setUniversalPicked((prev) => {
                          const next = new Set(prev);
                          if (next.has(key)) {
                            next.delete(key);
                          } else {
                            next.add(key);
                          }
                          return next;
                        })
                      }
                      sx={{ p: 0.5 }}
                    />
                    <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                      <Typography sx={{ fontSize: 13, fontWeight: 700 }} noWrap>
                        {chosen.entry.name}
                      </Typography>
                      <Typography sx={{ fontSize: 10.5, color: p.sub }}>
                        {chosen.libraryName} · {item.start + 1}–{item.end} ·{' '}
                        {item.strand === -1 ? '←' : '→'}
                      </Typography>
                      {names.size > 1 && (
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.5 }}>
                          {item.options.map((option, index) => (
                            <ButtonBase
                              key={`${option.libraryId}|${option.entry.id}`}
                              onClick={() =>
                                setUniversalChoice((prev) => ({ ...prev, [key]: index }))
                              }
                              sx={{
                                px: 0.75,
                                minHeight: 24,
                                borderRadius: '6px',
                                border: `1px solid ${
                                  index === choice ? p.blue : p.border
                                }`,
                                color: index === choice ? p.blue : p.sub,
                                fontSize: 10.5,
                                fontWeight: 700,
                              }}
                            >
                              {option.entry.name}
                            </ButtonBase>
                          ))}
                        </Box>
                      )}
                    </Box>
                    <GpChip tone="soft">{gpT('gp.uniLib.badge', '通用', 'Universal')}</GpChip>
                  </Box>
                );
              })}
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setUniversalAutoOpen(false)}>
            {gpT('gp.common.cancel', '取消', 'Cancel')}
          </Button>
          <Button
            variant="contained"
            disabled={universalPicked.size === 0}
            onClick={applyUniversalAnnotate}
          >
            {gpT('gp.auto.confirm', '添加所选', 'Add selected')}
          </Button>
        </DialogActions>
      </Dialog>

      <PrimerStructureDialog
        open={structureView === 'heterodimer'}
        onClose={() => setStructureView(null)}
        kind="heterodimer"
        structures={heterodimers}
        seqA={heteroSeqs?.[0] ?? ''}
        seqB={heteroSeqs?.[1]}
      />
    </OverlayFrame>
  );
}

// ---------------------------------------------------------------------------
// settings：显示 / 应用设置（复用 ViewerSettingsSheet 的设置项）
// ---------------------------------------------------------------------------

/** 设置 */
export function SettingsOverlay(): JSX.Element {
  const p = useGpPalette();
  const seqView = useUiStore((s) => s.settings.seqView);
  const setSeqView = useUiStore((s) => s.setSeqView);
  const settings = useUiStore((s) => s.settings);
  const updateSettings = useUiStore((s) => s.updateSettings);
  const themeMode = useUiStore((s) => s.themeMode);
  const setThemeMode = useUiStore((s) => s.setThemeMode);
  const language = useUiStore((s) => s.language);
  const setLanguage = useUiStore((s) => s.setLanguage);

  const changeFont = (delta: number): void => {
    const next = Math.min(32, Math.max(8, seqView.fontSizePx + delta));
    setSeqView({ fontSizePx: next });
  };

  return (
    <OverlayFrame kind="full" onClose={closeOverlay} title={gpT('gp.settings', '设置', 'Settings')}>
      <GpSection title={gpT('gp.set.fontSize', '字号', 'Font size')}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <GpGhostButton onClick={() => changeFont(-2)} disabled={seqView.fontSizePx <= 8}>−</GpGhostButton>
          <Typography sx={{ flex: 1, textAlign: 'center', fontSize: 14, fontFamily: 'var(--gp-font-mono, monospace)', color: p.text }}>
            {seqView.fontSizePx} px
          </Typography>
          <GpGhostButton onClick={() => changeFont(2)} disabled={seqView.fontSizePx >= 32}>+</GpGhostButton>
        </Box>
      </GpSection>

      <GpSection title={gpT('gp.set.translation', '翻译框 / 轨道', 'Translation & tracks')}>
        <GpSwitchRow
          label={gpT('gp.set.showTranslation', '显示翻译框', 'Show translation')}
          checked={seqView.showTranslation}
          onChange={(v) => setSeqView({ showTranslation: v })}
        />
        <GpSwitchRow
          label={gpT('gp.set.colorBases', '碱基着色', 'Color bases')}
          checked={seqView.colorBases}
          onChange={(v) => setSeqView({ colorBases: v })}
        />
        <GpSwitchRow
          label={gpT('gp.set.showFeatureTrack', '显示标注轨道', 'Show feature track')}
          checked={seqView.showFeatureTrack}
          onChange={(v) => setSeqView({ showFeatureTrack: v })}
        />
        <GpSwitchRow
          label={gpT('gp.set.showEnzymeTrack', '显示酶切轨道', 'Show enzyme track')}
          checked={seqView.showEnzymeTrack}
          onChange={(v) => setSeqView({ showEnzymeTrack: v })}
        />
        <GpSwitchRow
          label={gpT('gp.set.showRuler', '显示刻度尺', 'Show ruler')}
          checked={seqView.showRuler}
          onChange={(v) => setSeqView({ showRuler: v })}
        />
      </GpSection>

      <GpSection title={gpT('gp.set.enzymeSet', '酶库', 'Enzyme set')}>
        <GpSegmented<'common' | 'all'>
          fullWidth
          options={[
            { value: 'common', label: gpT('gp.set.common', '常用酶', 'Common') },
            { value: 'all', label: gpT('gp.set.all', '全部酶', 'All') },
          ]}
          value={settings.enzymeSet}
          onChange={(v) => updateSettings({ enzymeSet: v })}
        />
      </GpSection>

      <GpSection title={gpT('gp.set.theme', '主题', 'Theme')}>
        <GpSegmented<'light' | 'dark' | 'system'>
          fullWidth
          options={[
            { value: 'light', label: gpT('gp.set.light', '浅色', 'Light') },
            { value: 'dark', label: gpT('gp.set.dark', '深色', 'Dark') },
            { value: 'system', label: gpT('gp.set.system', '跟随系统', 'System') },
          ]}
          value={themeMode}
          onChange={setThemeMode}
        />
      </GpSection>

      <GpSection title={gpT('gp.set.language', '语言', 'Language')}>
        <GpSegmented<'zh' | 'en'>
          fullWidth
          options={[
            { value: 'zh', label: language === 'en' ? 'Chinese' : '中文' },
            { value: 'en', label: 'English' },
          ]}
          value={language}
          onChange={setLanguage}
        />
      </GpSection>
    </OverlayFrame>
  );
}
