/**
 * 序列页。
 *
 * 结构（自上而下）：
 *   TopBar（保留） → 可选 SearchBar（保留） → 常驻线性概览轨 GpOverviewTrack
 *   → 序列虚拟列表（8 层块状布局 / 橙黄选区 + 蓝竖线）
 *   → 选区信息泡 SelectionBubble（就近浮动） → 编辑弹层（Goto/Edit/Feature/More/Settings）
 *
 * 纪律：本组件不做算法；Tm/GC 在 SelectionBubble 里调 core，酶切位点来自 analysisStore。
 * 取色一律 gpPalette(resolvedMode)。顶栏 / 底部 5 Tab / CSS 保持原样。
 */
import EditNoteIcon from '@mui/icons-material/EditNote';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import { sliceRange } from '../../core/coords';
import { applyDelete, applyInsert, applyReplace } from '../../core/edits';
import { collectEnzymeMarks } from '../map/enzymeDisplay';
import { computeSeqLayout } from '../../core/geometry';
import { formatLength } from '../../core/format';
import { translate } from '../../core/geneticCode';
import { buildFeatureCodonMap } from '../../core/codonUsage';
import {
  applyBaseCaseMode,
  applyEditCase,
  reverseComplementKeepCase,
} from '../../core/seq';
import { t } from '../../i18n';
import { gpT } from '../../i18n/gp';
import { formatCopyText, writeClipboard } from '../../native/clipboard';
import { copySequenceToClipboard, exportAndShare } from '../../native/share';
import { scanMethylation } from '../../core/methylation';
import { useAnalysisStore } from '../../store/analysisStore';
import { useDocStore } from '../../store/docStore';
import { useOrfStore } from '../../store/orfStore';
import { commonEnzymeNames, useEnzymeCommonStore } from '../../store/enzymeCommonStore';
import { goldenGateEnzymeNames, useEnzymeGoldenGateStore } from '../../store/goldenGateStore';
import { useEnzymeDisplayStore } from '../../store/enzymeDisplayStore';
import { useMethylStore } from '../../store/methylationStore';
import { useGpOverlayStore } from '../../store/gpOverlayStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import type { EnzymeSite, Feature, Primer, Range } from '../../types';
import { getEnzymeMeta } from '../../data/enzymeMeta';
import BottomSheet from '../components/BottomSheet';
import EmptyState from '../components/EmptyState';
import TopBar from '../components/TopBar';
import EditDialog from '../dialogs/EditDialog';
import EditHistorySheet from '../dialogs/EditHistorySheet';
import FeatureEditor, { type FeatureDraft } from '../dialogs/FeatureEditor';
import GotoDialog from '../dialogs/GotoDialog';
import MoreMenu from '../dialogs/MoreMenu';
import PeptideAnalysisDialog from '../dialogs/PeptideAnalysisDialog';
import SearchBar from '../dialogs/SearchBar';
import ViewerSettingsSheet from '../dialogs/ViewerSettingsSheet';
import { gpPalette } from '../gp/gp';
import { useLandscape } from '../hooks/useLandscape';
import GpOverviewTrack from '../seq/GpOverviewTrack';
import { layoutOrfLanes } from '../seq/orfLanes';
import { layoutPrimerLanes } from '../seq/primerLanes';
import SelectionBubble from '../seq/SelectionBubble';
import SeqVirtualList, { type SeqVirtualListHandle } from '../seq/SeqVirtualList';
import {
  GP_FEATURE_LANES,
  gpLaneMetrics,
  makeSeqMetrics,
  stepFontSize,
  type SeqLaneMetrics,
} from '../seq/seqMetrics';
import type { ActiveEnzymeMark, CodonAaMap, GpEnzymeMark, InlineEnzymeSite } from '../seq/SeqLine';

/** 序列区左右各留 8px；底部额外留白由 --gp-safe-bottom-extra 保证（TabBar 还在） */
const H_PADDING = 8;

/** 外部 BLAST 服务（浏览器打开，序列已复制到剪贴板） */
const NCBI_BLAST_URL =
  'https://blast.ncbi.nlm.nih.gov/Blast.cgi?PROGRAM=blastn&PAGE_TYPE=BlastSearch&LINK_LOC=blasthome';
const CNCB_BLAST_URL = 'https://blast.cncb.ac.cn/';

export function SequencePage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const palette = gpPalette(resolvedMode);
  const dark = resolvedMode === 'dark';

  const doc = useDocStore((state) => state.current);
  const status = useDocStore((state) => state.status);
  const commit = useDocStore((state) => state.commit);
  const undo = useDocStore((state) => state.undo);
  const revertTo = useDocStore((state) => state.revertTo);
  const undoStack = useDocStore((state) => state.undoStack);
  const addFeature = useDocStore((state) => state.addFeature);
  const updateFeature = useDocStore((state) => state.updateFeature);
  const deleteFeature = useDocStore((state) => state.deleteFeature);
  const restoreOriginal = useDocStore((state) => state.restoreOriginal);
  const removeDoc = useDocStore((state) => state.remove);

  const settings = useUiStore((state) => state.settings);
  const setSeqView = useUiStore((state) => state.setSeqView);
  const selection = useUiStore((state) => state.selection);
  const setSelection = useUiStore((state) => state.setSelection);
  const setSelectionDragging = useUiStore((state) => state.setSelectionDragging);
  const search = useUiStore((state) => state.search);
  const openSearch = useUiStore((state) => state.openSearch);
  const closeSearch = useUiStore((state) => state.closeSearch);
  const setSearchQuery = useUiStore((state) => state.setSearchQuery);
  const stepSearch = useUiStore((state) => state.stepSearch);
  const dialog = useUiStore((state) => state.dialog);
  const setDialog = useUiStore((state) => state.setDialog);
  const closeDialog = useUiStore((state) => state.closeDialog);
  const peptideRange = useUiStore((state) => state.peptideRange);
  const closePeptide = useUiStore((state) => state.closePeptide);
  const highlightRange = useUiStore((state) => state.highlightRange);
  const highlightSource = useUiStore((state) => state.highlightSource);
  const mismatchBases = useUiStore((state) => state.mismatchBases);
  const setMismatchBases = useUiStore((state) => state.setMismatchBases);
  const enzymeEmphasis = useUiStore((state) => state.enzymeEmphasis);
  const setHighlight = useUiStore((state) => state.setHighlight);
  const setTab = useUiStore((state) => state.setTab);
  const showToast = useUiStore((state) => state.showToast);
  const openConfirm = useUiStore((state) => state.openConfirm);
  const editingFeatureId = useUiStore((state) => state.editingFeatureId);
  const setEditingFeature = useUiStore((state) => state.setEditingFeature);
  const focusBase = useUiStore((state) => state.focusBase);
  const setFocusBase = useUiStore((state) => state.setFocusBase);
  // 长按菜单与信息泡锚定同一点，菜单打开期间隐藏信息泡避免叠放
  const gpOverlayId = useGpOverlayStore((s) => s.id);
  // 竖屏：信息卡固定在底部 TabBar 上方；横屏：放进顶栏文件名右侧
  const landscape = useLandscape();

  const sitesByEnzyme = useAnalysisStore((state) => state.sitesByEnzyme);
  const siteTotals = useAnalysisStore((state) => state.siteTotals);
  const ensureSites = useAnalysisStore((state) => state.ensureSites);

  /** 酶切显示设置（酶池 / 筛选方案 / 自定义酶 / 序列区开关） */
  const enzymeDisplay = useEnzymeDisplayStore();
  const commonCustom = useEnzymeCommonStore((s) => s.custom);
  const commonNames = useMemo(() => commonEnzymeNames(commonCustom), [commonCustom]);
  const goldenGateCustom = useEnzymeGoldenGateStore((s) => s.custom);
  const goldenGateNames = useMemo(
    () => goldenGateEnzymeNames(goldenGateCustom),
    [goldenGateCustom],
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<SeqVirtualListHandle>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [size, setSize] = useState({ w: 360, h: 480 });
  /** 滚动容器实测内容宽（SeqVirtualList ResizeObserver 上报，供 layout 计算防右侧裁切） */
  const [scrollW, setScrollW] = useState(0);
  /** 当前可视碱基窗口（概览轨蓝色视口窗用） */
  const [windowRange, setWindowRange] = useState<{ start: number; end: number }>({ start: 0, end: 0 });
  /** 选区锚点（viewport 坐标），由 usePointerSelect 上报，供 SelectionBubble 定位 */
  const [selectionAnchor, setSelectionAnchor] = useState<{ x: number; y: number } | null>(null);
  /** 当前点击的酶位点：在序列上画识别序列高亮 + 切口痕迹 */
  const [activeEnzyme, setActiveEnzyme] = useState<ActiveEnzymeMark | null>(null);
  /** 复制序列弹窗（6 种序列 + BLAST） */
  const [copyMenuOpen, setCopyMenuOpen] = useState(false);
  /** 修改记录弹层（顶栏 ⌕ 左侧） */
  const [historyOpen, setHistoryOpen] = useState(false);
  /** 顶栏碱基大小写三选一菜单 */
  const [caseMenuAnchor, setCaseMenuAnchor] = useState<HTMLElement | null>(null);
  const pinchRef = useRef<{ distance: number; startFont: number } | null>(null);
  /** 滚动 → 概览轨视口窗更新的 rAF 节流 */
  const windowRafRef = useRef(0);
  /** windowRange 计算所用的 metrics（rAF 回调里读最新值） */
  const metricsRef = useRef<ReturnType<typeof makeSeqMetrics> | null>(null);
  /** 最新 scrollTop（rAF 回调 / 布局变化时读，避免把 scrollTop 拉进 effect 依赖） */
  const scrollTopRef = useRef(0);

  const seqView = settings.seqView;
  const seqLength = doc?.seqLength ?? 0;
  const orfDisplayDocId = useOrfStore((s) => s.docId);
  const orfDisplayRanges = useOrfStore((s) => s.orfs);
  const orfDisplayOn = useOrfStore((s) => s.showInSequence);
  const orfs = useMemo(
    () => (doc !== null && orfDisplayOn && orfDisplayDocId === doc.id ? orfDisplayRanges : []),
    [doc, orfDisplayOn, orfDisplayDocId, orfDisplayRanges],
  );

  // 甲基化碱基加粗（工具页勾选的系统 + 「在序列中显示」）
  const methylSelections = useMethylStore((s) => s.selections);
  const methylShowInSequence = useMethylStore((s) => s.showInSequence);
  const methylatedBases = useMemo(() => {
    if (
      doc === null ||
      !methylShowInSequence ||
      !Object.values(methylSelections).some(Boolean)
    ) {
      return null;
    }
    const scan = scanMethylation(doc.sequence, doc.topology, methylSelections);
    return scan.sites.length === 0
      ? null
      : { top: scan.topBases, bottom: scan.bottomBases };
  }, [doc?.id, doc?.sequence, doc?.topology, methylSelections, methylShowInSequence]);

  // 视口尺寸：首帧就按真实尺寸排版（useLayoutEffect 在绘制前执行），
  // 否则会先按 360×480 画一帧窄序列，再被 ResizeObserver 撑开。
  useLayoutEffect(() => {
    const el = areaRef.current;
    if (el === null || typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const apply = (): void => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    const observer = new ResizeObserver(apply);
    observer.observe(el);
    apply();
    return () => observer.disconnect();
  }, []);

  // 位点缓存（幂等）：8 层酶标注常驻，故始终确保位点可用
  useEffect(() => {
    if (doc !== null) {
      void ensureSites();
    }
  }, [doc?.id, doc?.updatedAt, ensureSites]);

  const layout = useMemo(
    () =>
      computeSeqLayout({
        // 优先用滚动容器实测宽（不含滚动条），未上报前退回父容器宽减左右 padding
        containerWidth: Math.max(200, scrollW > 0 ? scrollW : size.w - H_PADDING * 2),
        viewportHeight: Math.max(120, size.h),
        fontSizePx: seqView.fontSizePx,
        seqLength: Math.max(1, seqLength),
        mode: seqView.mode,
      }),
    [scrollW, size.w, size.h, seqView.fontSizePx, seqView.mode, seqLength],
  );

  const showTranslation = seqView.showTranslation;

  /**
   * CDS 翻译密码子表（页面层预计算一次，虚拟列表各行共享）：
   * 判定口径与 core/codonUsage.ts 的 isCodingFeature 一致 —— type === 'cds'，
   * 或 type === 'tag' 且 qualifier 有非空 /translation（大小写不敏感）。
   * 每条 CDS 按自身读框：正链以 start（或 segments 顺序）为帧起点，
   * 负链按碱基逆序读；环状跨原点用取模折回。键 = 密码子最左碱基。
   */
  const codonAa = useMemo<CodonAaMap>(() => {
    if (!showTranslation || doc === null) {
      return new Map<number, string>();
    }
    return buildFeatureCodonMap(doc);
  }, [doc, showTranslation]);

  /** 滚动 → rAF 节流刷新概览轨视口窗 */
  const handleScrollTop = useCallback((top: number): void => {
    setScrollTop(top);
    scrollTopRef.current = top;
    if (windowRafRef.current !== 0) {
      return;
    }
    windowRafRef.current = requestAnimationFrame(() => {
      windowRafRef.current = 0;
      const metrics = metricsRef.current;
      if (metrics !== null) {
        setWindowRange(metrics.windowRange(top, Math.max(120, size.h)));
      }
    });
  }, [size.h]);

  const activeHit = search.hits.length > 0 ? search.hits[search.activeIndex] ?? null : null;

  // 搜索：命中变化 → 高亮 + 滚动
  useEffect(() => {
    if (activeHit === null || search.query.trim().length === 0) {
      return;
    }
    // AA 模式命中长度 = 3×AA ≠ query.length，优先用 search.hitLen（impl-ui 搜索增强契约）
    const len = search.hitLen || search.query.trim().length;
    const range = { start: activeHit, end: Math.min(seqLength, activeHit + len) };
    setHighlight(range, 'search');
    listRef.current?.scrollToBase(activeHit);
  }, [activeHit, search.query, seqLength, setHighlight]);

  // 搜索：把当前命中的错配位点同步给序列染色（仅搜索打开时生效，
  // 避免覆盖引物错配跳转设置的位点）
  useEffect(() => {
    if (!search.open) {
      return;
    }
    setMismatchBases(search.hitMismatches[search.activeIndex] ?? []);
  }, [search.open, search.activeIndex, search.hits, search.hitMismatches, setMismatchBases]);

  // 搜索：少选 / 多选提示（缺失位点给出坐标；多选按最佳位置定位）
  const activeIndel = search.hitIndels[search.activeIndex] ?? null;
  useEffect(() => {
    if (!search.open || activeIndel === null) {
      return;
    }
    const at = (activeIndel.at ?? activeHit ?? 0) + 1;
    if (activeIndel.missing > 0) {
      showToast({
        message: gpT(
          'gp.search.missingToast',
          `第 ${at} 位起，查询少选 ${activeIndel.missing} 个碱基`,
          `${activeIndel.missing} base(s) missing in the query near position ${at}`,
        ),
      });
    } else if (activeIndel.extra > 0) {
      showToast({
        message: gpT(
          'gp.search.extraToast',
          `第 ${at} 位起，查询多选 ${activeIndel.extra} 个碱基，已按最佳位置定位`,
          `${activeIndel.extra} extra base(s) in the query near position ${at}; aligned to the best site`,
        ),
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.open, activeHit, activeIndel?.missing, activeIndel?.extra, activeIndel?.at]);

  const mismatchSet = useMemo(() => new Set(mismatchBases), [mismatchBases]);

  // 外部高亮（酶切 / 比对 / 图谱点击）→ 滚动。
  // 等下一帧再定位：首次挂载时 ResizeObserver 会先上报真实宽度，basesPerLine
  // 从默认值修正后，本 effect 会随依赖重跑；否则按旧行宽滚动会把目标留在视口上方。
  useEffect(() => {
    if (highlightRange === null || highlightSource === 'search') {
      return undefined;
    }
    const frame = requestAnimationFrame(() => {
      listRef.current?.scrollToBase(highlightRange.start);
    });
    return () => cancelAnimationFrame(frame);
  }, [highlightRange, highlightSource, layout.basesPerLine]);

  /** 概览轨可用宽度 */
  const trackWidth = Math.max(120, size.w - H_PADDING * 2);

  /**
   * 常用酶位点（序列侧，接 enzymeDisplay store）：
   * - showOnSeq === false → 全部隐藏（行内酶标注；注释条 / 翻译行不受影响）
   * - 判定口径与图谱 / 序列导出共用 collectEnzymeMarks：手动模式只看勾选；
   *   自动模式 = 酶池（任一）∩ 方案（任一），custom 始终显示。
   * - 数量控制：手动勾选 / custom 全保留（不占名额）；其余只取**当前视图窗口内**有
   *   位点的酶，按单次反应价格从低到高最多 24 个（同价位再按位点从左到右）。
   *   这样 MCS 这类位点密集区域会优先显示便宜、常用的酶。
   */
  /** 酶名取样窗口（按 200bp 量化，滚动时不会每帧触发重算） */
  const enzymeWindow = useMemo(() => {
    const measured = windowRange.end > windowRange.start;
    return {
      start: measured ? Math.floor(windowRange.start / 200) * 200 : 0,
      end: measured ? Math.ceil(windowRange.end / 200) * 200 : seqLength,
    };
  }, [windowRange.start, windowRange.end, seqLength]);

  const enzymeMarks = useMemo<GpEnzymeMark[]>(
    () =>
      collectEnzymeMarks({
        sitesByEnzyme,
        siteTotals,
        prefs: {
          libs: enzymeDisplay.libs,
          filters: enzymeDisplay.filters,
          priceMax: enzymeDisplay.priceMax,
          manualMode: enzymeDisplay.manualMode,
          manualSelected: enzymeDisplay.manualSelected,
          custom: enzymeDisplay.custom,
          archived: enzymeDisplay.archived,
          commonNames,
          goldenGateNames,
        },
        showOnSeq: enzymeDisplay.showOnSeq,
        // 酶切反应表跳转过来的酶：即使被显示设置隐藏，也要强制显示并加粗
        emphasis: new Set(enzymeEmphasis),
        window: enzymeWindow,
      }),
    [enzymeDisplay, sitesByEnzyme, siteTotals, enzymeWindow, enzymeEmphasis, commonNames, goldenGateNames],
  );

  /** 行内酶切标签：同一位点多个酶聚合为一组（保留完整位点信息） */
  const inlineEnzymeSites = useMemo<InlineEnzymeSite[]>(() => {
    const byBase = new Map<number, InlineEnzymeSite>();
    for (const mark of enzymeMarks) {
      const existing = byBase.get(mark.base);
      if (existing === undefined) {
        byBase.set(mark.base, { base: mark.base, names: [mark.name], marks: [mark] });
      } else if (!existing.names.includes(mark.name)) {
        existing.names.push(mark.name);
        existing.marks.push(mark);
      }
    }
    return [...byBase.values()];
  }, [enzymeMarks]);

  /**
   * 动态层高（逐行）：字号放大不裁切；某行没有酶切 / 注释 / 翻译 / 引物时，
   * 对应轨道直接收起，分界线紧贴最后一条有内容的轨道，消除大片留白。
   */
  const rowLanes = useMemo<SeqLaneMetrics[]>(() => {
    const total = Math.max(1, layout.totalLines);
    const bpl = Math.max(1, layout.basesPerLine);
    const featureList = doc?.features ?? [];
    const primerList = doc?.primers ?? [];
    const enzymeBases = inlineEnzymeSites.map((site) => site.base);
    const codonRows = new Set<number>();
    for (const key of codonAa.keys()) {
      // 密码子可能跨行：3 个碱基覆盖到的每一行都要保留翻译层高度，
      // 否则行尾 1~2 个碱基的氨基酸片段会被裁掉（Benchling 式拆分显示）。
      for (let offset = 0; offset < 3; offset += 1) {
        const base = key + offset;
        if (base < seqLength) {
          codonRows.add(Math.floor(base / bpl));
        }
      }
    }
    const fixedFlags = {
      showEnzymes: seqView.showEnzymeTrack && inlineEnzymeSites.length > 0,
      showFeatures: seqView.showFeatureTrack && featureList.length > 0,
      showOrfs: orfs.length > 0,
      showTranslation: showTranslation && codonAa.size > 0,
      showPrimers: primerList.length > 0,
    };
    const maxOrfLanes = orfs.length === 0
      ? 0
      : layoutOrfLanes(orfs, 0, Math.max(1, seqLength), seqLength).laneCount;
    // 超大文档不做逐行扫描（避免 800k 行 × 100 特征的乘方级开销）
    if (total > 20_000) {
      // 引物分层：整条序列一次分完，取最坏情况的行高（引物数量很少，成本可忽略）
      const whole = primerList.length === 0
        ? { fwdLanes: 1, revLanes: 1 }
        : layoutPrimerLanes(primerList, 0, Math.max(1, seqLength), layout.charWidth);
      const lane = gpLaneMetrics(
        seqView.fontSizePx,
        fixedFlags,
        GP_FEATURE_LANES,
        maxOrfLanes,
        whole.fwdLanes,
        whole.revLanes,
      );
      return new Array(total).fill(lane);
    }
    const out: SeqLaneMetrics[] = new Array(total);
    for (let row = 0; row < total; row += 1) {
      const start = row * bpl;
      const end = start + bpl;
      const hasFeature = featureList.some(
        (feature) => feature.end > start && feature.start < end,
      );
      const hasEnzyme = enzymeBases.some((base) => base >= start && base < end);
      const hasPrimer = primerList.some(
        (primer) => primer.bindEnd > start && primer.bindStart < end,
      );
      const orfLanes = orfs.length === 0 ? 0 : layoutOrfLanes(orfs, start, end, seqLength).laneCount;
      // 重叠引物一层叠一层：本行需要几条正向 / 反向子泳道
      const primerLaneLayout = hasPrimer
        ? layoutPrimerLanes(primerList, start, end, layout.charWidth)
        : null;
      out[row] = gpLaneMetrics(
        seqView.fontSizePx,
        {
          showEnzymes: seqView.showEnzymeTrack && hasEnzyme,
          showFeatures: seqView.showFeatureTrack && hasFeature,
          showOrfs: orfLanes > 0,
          showTranslation: showTranslation && codonRows.has(row),
          showPrimers: hasPrimer,
        },
        GP_FEATURE_LANES,
        orfLanes,
        primerLaneLayout?.fwdLanes ?? 1,
        primerLaneLayout?.revLanes ?? 1,
      );
    }
    return out;
  }, [
    layout.totalLines,
    layout.basesPerLine,
    layout.charWidth,
    doc?.features,
    doc?.primers,
    inlineEnzymeSites,
    codonAa,
    orfs,
    seqLength,
    seqView.fontSizePx,
    seqView.showEnzymeTrack,
    seqView.showFeatureTrack,
    showTranslation,
  ]);

  const rowOffsets = useMemo(() => {
    const out = new Array<number>(rowLanes.length + 1);
    out[0] = 0;
    for (let index = 0; index < rowLanes.length; index += 1) {
      out[index + 1] = out[index] + Math.max(1, rowLanes[index].rowHeight);
    }
    return out;
  }, [rowLanes]);

  const rowHeight = useMemo(
    () => rowLanes.reduce((max, lane) => Math.max(max, lane.rowHeight), 1),
    [rowLanes],
  );

  /** 窗口换算器：滚动 → 可视碱基区间（概览轨视口窗用） */
  const seqMetrics = useMemo(
    () => makeSeqMetrics(layout, Math.max(1, seqLength), rowHeight, rowOffsets),
    [layout, seqLength, rowHeight, rowOffsets],
  );
  metricsRef.current = seqMetrics;

  // 布局 / 文档变化时同步一次视口窗（挂载时首屏也要有正确的蓝色窗口）
  useEffect(() => {
    const metrics = metricsRef.current;
    if (metrics !== null) {
      setWindowRange(metrics.windowRange(scrollTopRef.current, Math.max(120, size.h)));
    }
  }, [seqMetrics, size.h]);

  const selectedFeature = useMemo(() => {
    if (doc === null || editingFeatureId === null) {
      return null;
    }
    return doc.features.find((f) => f.id === editingFeatureId) ?? null;
  }, [doc, editingFeatureId]);

  /** 区间内酶名（信息泡右上角灰字） */
  const selectionEnzymeName = useMemo(() => {
    if (selection.range === null) {
      return null;
    }
    const hit = enzymeMarks.find(
      (m) => m.base >= selection.range!.start && m.base < selection.range!.end,
    );
    return hit?.name ?? null;
  }, [selection.range, enzymeMarks]);

  /** 删除选区（>100 bp 二次确认）；EditDialog 与长按菜单共用 */
  const handleDeleteRange = useCallback(
    (range: Range): void => {
      if (doc === null) {
        return;
      }
      const len = range.end - range.start;
      const doDelete = (): void => {
        commit(applyDelete(doc, range));
        setSelection(null);
        showToast({
          message: t('toast.deleted'),
          actionLabel: t('common.undo'),
          onAction: undo,
        });
      };
      if (len > 100) {
        openConfirm({
          title: t('seq.edit.delete'),
          body: t('seq.edit.confirmDelete', { n: len }),
          confirmLabel: t('common.delete'),
          destructive: true,
          onConfirm: doDelete,
        });
        return;
      }
      doDelete();
    },
    [commit, doc, openConfirm, setSelection, showToast, undo],
  );

  const handleCopy = useCallback(async (): Promise<void> => {
    if (doc === null) {
      return;
    }
    const text = await copySequenceToClipboard(doc, {
      withLineBreaks: settings.copyWithLineBreaks,
      range: selection.range,
      baseCase: seqView.baseCase,
    });
    showToast({ message: text.length > 0 ? t('toast.copied') : t('err.clipboard.failed') });
  }, [doc, selection.range, seqView.baseCase, settings.copyWithLineBreaks, showToast]);

  const handleExport = useCallback(
    async (format: 'genbank' | 'fasta'): Promise<void> => {
      if (doc === null) {
        return;
      }
      try {
        const result = await exportAndShare(doc, format, {
          lineWidth: settings.exportLineWidth,
          baseCase: seqView.baseCase,
        });
        showToast({ message: t('toast.exported', { name: result.fileName }) });
      } catch (err) {
        console.error('[gp:SequencePage] export failed', err);
        showToast({ message: t('err.export.failed') });
      }
    },
    [doc, seqView.baseCase, settings.exportLineWidth, showToast],
  );

  const handleSaveFeature = useCallback(
    (draft: FeatureDraft): void => {
      if (draft.name.trim().length === 0) {
        return;
      }
      if (selectedFeature === null) {
        addFeature({
          name: draft.name,
          type: draft.type,
          start: draft.start,
          end: draft.end,
          strand: draft.strand,
          color: draft.color,
          colorSource: 'user',
          note: draft.note.length > 0 ? draft.note : undefined,
          qualifiers: {},
          fromFile: false,
        });
        showToast({ message: t('toast.featureAdded') });
      } else {
        updateFeature(selectedFeature.id, {
          name: draft.name,
          type: draft.type,
          start: draft.start,
          end: draft.end,
          strand: draft.strand,
          color: draft.color,
          colorSource: 'user',
          note: draft.note,
        });
        showToast({ message: t('toast.featureUpdated') });
      }
      closeDialog();
    },
    [addFeature, closeDialog, selectedFeature, showToast, updateFeature],
  );

  /** 行内酶名 / 概览轨酶名双击 → open('enzyme', {...}) */
  const handleEnzymeOpen = useCallback(
    (mark: GpEnzymeMark, anchor: { x: number; y: number }): void => {
      useGpOverlayStore.getState().open('enzyme', {
        enzymeName: mark.name,
        enzymeSite: { start: mark.siteStart, end: mark.siteEnd, strand: mark.strand },
        anchor,
      });
    },
    [],
  );

  /** 行内酶名单击 → 快速框选识别序列 + 就近信息卡：
   * 橙黄选区高亮 + 信息泡照常出现；enzymeQuick 卡与信息泡同锚点时信息泡让位。
   */
  const handleEnzymeQuick = useCallback(
    (mark: GpEnzymeMark, anchor: { x: number; y: number }): void => {
      setSelection({ start: mark.siteStart, end: mark.siteEnd });
      const site: EnzymeSite | undefined = (sitesByEnzyme[mark.name] ?? []).find(
        (candidate) => candidate.siteStart === mark.siteStart && candidate.strand === mark.strand,
      );
      if (site !== undefined) {
        const meta = getEnzymeMeta(mark.name);
        setActiveEnzyme({ site, overhang: meta.overhang, overhangSeq: meta.overhangSeq });
      } else {
        setActiveEnzyme(null);
      }
      useGpOverlayStore.getState().open('enzymeQuick', {
        anchor,
        enzymeName: mark.name,
        enzymeSite: { start: mark.siteStart, end: mark.siteEnd, strand: mark.strand },
      });
    },
    [setSelection, sitesByEnzyme],
  );

  // 快速信息卡关闭后，清除序列上的切口痕迹
  useEffect(() => {
    if (gpOverlayId !== 'enzymeQuick') {
      setActiveEnzyme(null);
    }
  }, [gpOverlayId]);

  /** 单击特征条 → 框选该特征范围 + 信息泡（不打开编辑器，用户第 3a 条） */
  const handleFeatureTap = useCallback(
    (feature: Feature, anchor: { x: number; y: number }): void => {
      setSelection({ start: feature.start, end: feature.end });
      setSelectionAnchor(anchor);
    },
    [setSelection],
  );

  /** 单击引物箭头 → 只框选该引物结合的一条链序列（引物自身 5′→3′ 用长按菜单「复制引物」） */
  const handlePrimerTap = useCallback(
    (primer: Primer, anchor: { x: number; y: number }): void => {
      setSelection({ start: primer.bindStart, end: primer.bindEnd });
      setSelectionAnchor(anchor);
    },
    [setSelection],
  );

  /** 长按引物箭头 500ms → 引物表并直接打开该引物详情（与图谱一致，可删除） */
  const handlePrimerLongPress = useCallback(
    (primer: Primer, anchor: { x: number; y: number }): void => {
      useGpOverlayStore.getState().open('primers', { primerId: primer.id, anchor });
    },
    [],
  );

  /** 长按特征条 500ms → featureEditor（范围 = 特征范围；GP overlay 流） */
  const handleFeatureLongPress = useCallback((feature: Feature, anchor: { x: number; y: number }): void => {
    useGpOverlayStore.getState().open('featureEditor', {
      range: { start: feature.start, end: feature.end },
      featureId: feature.id,
      anchor,
    });
  }, []);

  /** 单击 AA chip → 框选对应密码子 3bp + 信息泡 */
  const handleCodonTap = useCallback(
    (range: Range, anchor: { x: number; y: number }): void => {
      setSelection(range);
      setSelectionAnchor(anchor);
    },
    [setSelection],
  );

  const selectionRange = selection.range;

  /** 当前选区的 DNA 序列（按视图实际显示的大小写） */
  const selectedSequence = useMemo(() => {
    if (doc === null || selectionRange === null) {
      return '';
    }
    return applyBaseCaseMode(
      sliceRange(doc.sequence, selectionRange, doc.topology),
      seqView.baseCase,
    );
  }, [doc, selectionRange, seqView.baseCase]);

  /** 碱基一律小写黑色（colorBases 打开时也不上彩色） */
  const baseColors = useMemo(
    () => ({ A: palette.text, T: palette.text, G: palette.text, C: palette.text, N: palette.sub }),
    [palette.text, palette.sub],
  );

  // 双指缩放字号
  const onTouchStart = (event: React.TouchEvent<HTMLDivElement>): void => {
    if (event.touches.length !== 2) {
      return;
    }
    const [a, b] = [event.touches[0], event.touches[1]];
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    pinchRef.current = { distance, startFont: seqView.fontSizePx };
  };

  const onTouchMove = (event: React.TouchEvent<HTMLDivElement>): void => {
    const pinch = pinchRef.current;
    if (pinch === null || event.touches.length !== 2) {
      return;
    }
    const [a, b] = [event.touches[0], event.touches[1]];
    const distance = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const ratio = distance / Math.max(1, pinch.distance);
    const wanted = pinch.startFont * ratio;
    const snapped = stepFontSize(wanted, wanted >= pinch.startFont ? 1 : -1);
    if (snapped !== seqView.fontSizePx) {
      setSeqView({ fontSizePx: snapped });
    }
  };

  if (doc === null) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: palette.canvas }}>
        <TopBar title={t('seq.title')} />
        <Box sx={{ flex: '1 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <EmptyState
            icon={<EditNoteIcon />}
            title={t('seq.empty.title')}
            message={t('seq.empty.body')}
            actionLabel={t('seq.openFile')}
            onAction={() => setTab('files')}
          />
        </Box>
      </Box>
    );
  }

  const highlightForList = highlightRange;

  const copyVariant = async (kind: 'dna' | 'dnaRev' | 'rna' | 'rnaRev' | 'aa' | 'aaRev'): Promise<void> => {
    if (selectedSequence.length === 0) {
      return;
    }
    const toRna = (value: string): string =>
      value.replace(/[Tt]/g, (ch) => (ch === 'T' ? 'U' : 'u'));
    let text = selectedSequence;
    if (kind === 'dnaRev') {
      text = reverseComplementKeepCase(selectedSequence);
    } else if (kind === 'rna') {
      text = toRna(selectedSequence);
    } else if (kind === 'rnaRev') {
      text = toRna(reverseComplementKeepCase(selectedSequence));
    } else if (kind === 'aa') {
      text = translate(selectedSequence);
    } else if (kind === 'aaRev') {
      text = translate(reverseComplementKeepCase(selectedSequence));
    }
    await writeClipboard(formatCopyText(text, settings.copyWithLineBreaks));
    setCopyMenuOpen(false);
    showToast({ message: t('seq.copy.done', { n: text.length }) });
  };

  const blast = async (url: string): Promise<void> => {
    if (selectedSequence.length === 0) {
      return;
    }
    await writeClipboard(selectedSequence);
    setCopyMenuOpen(false);
    window.open(url, '_blank', 'noopener');
    showToast({ message: t('seq.copy.blastHint') });
  };

  const selectionBubble =
    selectionRange !== null && gpOverlayId === null ? (
      <SelectionBubble
        range={selectionRange}
        sequence={doc.sequence}
        seqLength={seqLength}
        topology={doc.topology}
        tmOpts={settings.tm}
        anchor={landscape ? null : selectionAnchor}
        placement={landscape ? 'topbar' : 'bottom'}
        palette={palette}
        onCopy={() => {
          setCopyMenuOpen(true);
        }}
        enzymeName={selectionEnzymeName}
        onEnzyme={
          selectionEnzymeName !== null
            ? () => {
                const mark = enzymeMarks.find((m) => m.name === selectionEnzymeName);
                if (mark !== undefined && selectionAnchor !== null) {
                  handleEnzymeOpen(mark, selectionAnchor);
                }
              }
            : undefined
        }
      />
    ) : null;

  return (
    <Box
      sx={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        bgcolor: palette.canvas,
      }}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={() => {
        pinchRef.current = null;
      }}
    >
      {/* TopBar 保留原样 */}
      <TopBar
        title={doc.name}
        dirty={doc.dirty}
        subtitle={formatLength(doc.seqLength)}
        actionAccessory={landscape && selectionBubble !== null ? selectionBubble : undefined}
        onTitleClick={() => setTab('files')}
        caseControl={(
          <Button
            aria-label={t('seq.baseCase.menu')}
            onClick={(event) => setCaseMenuAnchor(event.currentTarget)}
            sx={{
              minWidth: 34,
              px: 0.5,
              py: 0.25,
              color: 'text.primary',
              fontSize: 13,
              fontWeight: 700,
              lineHeight: 1.2,
              letterSpacing: 0,
              textTransform: 'none',
            }}
          >
            {seqView.baseCase === 'upper'
              ? 'AA'
              : seqView.baseCase === 'lower'
                ? 'aa'
                : 'Aa'}
          </Button>
        )}
        onHistory={() => setHistoryOpen(true)}
        historyActive={undoStack.length > 0}
        onSearch={openSearch}
        onMore={() => setDialog('more')}
      />

      {/* 顶栏「Aa」：碱基大小写三选一（与显示设置同一份状态） */}
      <Menu
        open={caseMenuAnchor !== null}
        anchorEl={caseMenuAnchor}
        onClose={() => setCaseMenuAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        {([
          ['upper', 'seq.baseCase.allUpper'],
          ['lower', 'seq.baseCase.allLower'],
          ['original', 'seq.baseCase.followOriginal'],
        ] as const).map(([mode, label]) => (
          <MenuItem
            key={mode}
            selected={seqView.baseCase === mode}
            onClick={() => {
              setSeqView({ baseCase: mode });
              setCaseMenuAnchor(null);
            }}
          >
            {t(label)}
          </MenuItem>
        ))}
      </Menu>

      {/* 搜索栏保留原样 */}
      {search.open && (
        <SearchBar
          query={search.query}
          hitCount={search.hits.length}
          totalCount={search.total}
          activeIndex={search.activeIndex}
          onQueryChange={setSearchQuery}
          onPrev={() => stepSearch(-1)}
          onNext={() => stepSearch(1)}
          onClose={() => {
            closeSearch();
            setHighlight(null, 'none');
          }}
        />
      )}

      {/* 常驻线性概览轨（全序列比例映射 + 蓝色视口窗，sticky 在内容区顶部） */}
      <Box sx={{ flex: '0 0 auto', px: `${H_PADDING}px`, bgcolor: palette.surface }}>
        <GpOverviewTrack
          seqLength={seqLength}
          width={trackWidth}
          features={doc.features}
          focusBase={focusBase}
          selection={selectionRange}
          windowStart={windowRange.start}
          windowBases={Math.max(1, windowRange.end - windowRange.start)}
          palette={palette}
          dark={dark}
          onSeek={(base) => {
            setFocusBase(base);
            // scrollToBase 会把目标行垂直居中 → 视口窗中心即该碱基
            listRef.current?.scrollToBase(base);
          }}
        />
      </Box>

      {/* 序列区（8 层块状布局） */}
      <Box
        ref={areaRef}
        sx={{
          flex: '1 1 auto',
          minHeight: 0,
          display: 'flex',
          px: `${H_PADDING}px`,
          pb: 'var(--gp-safe-bottom-extra)',
        }}
      >
        <SeqVirtualList
          ref={listRef}
          sequence={doc.sequence}
          seqLength={seqLength}
          layout={layout}
          rowHeight={rowHeight}
          mode={seqView.mode}
          colorBases={seqView.colorBases}
          baseCase={seqView.baseCase}
          baseColors={baseColors}
          selection={selectionRange}
          highlight={highlightForList}
          hits={search.hits}
          activeHit={activeHit}
          mismatches={mismatchSet}
          codonAa={codonAa}
          containerRef={scrollRef}
          onScrollTop={handleScrollTop}
          onViewportWidth={setScrollW}
          onSelect={(range) => {
            setSelection(range);
            // 开始新的点选/框选时，清掉从标注表、引物表、图谱跳转带来的整段高亮
            setHighlight(null, 'none');
            setMismatchBases([]);
          }}
          onDraggingChange={(dragging) => setSelectionDragging(dragging, null)}
          selectionEnabled={!search.open}
          palette={palette}
          dark={dark}
          featureLanes={GP_FEATURE_LANES}
          lanes={rowLanes}
          showTranslation={showTranslation}
          primers={doc.primers}
          features={doc.features}
          orfs={orfs}
          activeEnzyme={activeEnzyme}
          paint={doc.paint}
          methylated={methylatedBases}
          enzymeSites={inlineEnzymeSites}
          selectedFeatureId={editingFeatureId}
          selectionFill={palette.selection}
          onFeatureTap={handleFeatureTap}
          onFeatureLongPress={handleFeatureLongPress}
          onPrimerTap={handlePrimerTap}
          onPrimerLongPress={handlePrimerLongPress}
          onCodonTap={handleCodonTap}
          onEnzymeOpen={handleEnzymeOpen}
          onEnzymeQuick={handleEnzymeQuick}
          onSelectionAnchor={(point) => setSelectionAnchor(point)}
          onCaret={(base) => {
            setSelection(null);
            setFocusBase(base);
            setHighlight(null, 'none');
          }}
          onBlankTap={() => setHighlight(null, 'none')}
          caretBase={selectionRange === null ? focusBase : null}
          onLongPress={(range, point) => {
            setSelection(range);
            setSelectionAnchor(point);
            useGpOverlayStore.getState().open('context', { anchor: point, range });
          }}
          onLongPressCancel={() => {
            // 手指没松、继续拖：关掉长按菜单，接着边滚边延长选区
            if (useGpOverlayStore.getState().id === 'context') {
              useGpOverlayStore.getState().close();
            }
          }}
          colors={{
            gutter: palette.sub,
            text: palette.text,
            selection: palette.selection,
            highlight: `${palette.yellowBar}66`,
            hit: palette.blueSoft,
            handle: palette.blue,
          }}
        />
      </Box>

      {/* 选区信息卡：竖屏固定在底部 TabBar 上方的白色留白条内；横屏在顶栏 Aa 左侧（actionAccessory）。
          任何浮层（长按菜单 / 编辑标注 / 更多菜单等）打开期间都让位，
          避免 Tm/GC 小窗盖在弹窗之上挡住操作。 */}
      {!landscape && selectionBubble !== null ? selectionBubble : null}

      <GotoDialog
        open={dialog === 'goto'}
        seqLength={seqLength}
        initialBase0={selectionRange !== null ? selectionRange.start : null}
        onClose={closeDialog}
        onConfirm={(base0) => {
          closeDialog();
          setHighlight({ start: base0, end: Math.min(seqLength, base0 + 1) }, 'goto');
          listRef.current?.scrollToBase(base0);
        }}
      />

      <EditDialog
        open={dialog === 'edit'}
        seqLength={seqLength}
        selection={selectionRange}
        onClose={closeDialog}
        onInsert={(at, text) => {
          const styled = applyEditCase(doc.sequence, at, text, seqView.baseCase);
          commit(applyInsert(doc, at, styled));
          closeDialog();
          showToast({
            message: t('toast.saved'),
            actionLabel: t('common.undo'),
            onAction: undo,
          });
        }}
        onReplace={(range, text) => {
          const styled = applyEditCase(doc.sequence, range.start, text, seqView.baseCase);
          commit(applyReplace(doc, range, styled));
          closeDialog();
          setSelection(null);
          showToast({
            message: t('toast.saved'),
            actionLabel: t('common.undo'),
            onAction: undo,
          });
        }}
        onDelete={handleDeleteRange}
      />

      <FeatureEditor
        open={dialog === 'feature'}
        seqLength={seqLength}
        feature={selectedFeature}
        presetRange={selectionRange}
        onClose={closeDialog}
        onSave={handleSaveFeature}
        onDelete={(id) => {
          deleteFeature(id);
          closeDialog();
          showToast({
            message: t('toast.featureRemoved', { n: 1 }),
            actionLabel: t('common.undo'),
            onAction: undo,
          });
        }}
      />

      <MoreMenu
        open={dialog === 'more'}
        onClose={closeDialog}
        dirty={doc.dirty}
        onExportGenBank={() => {
          void handleExport('genbank');
        }}
        onExportFasta={() => {
          void handleExport('fasta');
        }}
        onCopySequence={() => {
          void handleCopy();
        }}
        onShare={() => {
          void handleExport('genbank');
        }}
        onAddFeature={() => {
          setEditingFeature(null);
          setDialog('feature');
        }}
        onViewerSettings={() => setDialog('viewerSettings')}
        onGoto={() => setDialog('goto')}
        onRestore={() => {
          openConfirm({
            title: t('seq.menu.restore'),
            body: t('warn.longSeq'),
            confirmLabel: t('common.confirm'),
            destructive: true,
            onConfirm: () => {
              void restoreOriginal().then(() => showToast({ message: t('toast.restored') }));
            },
          });
        }}
        onDeleteFile={() => {
          openConfirm({
            title: t('files.delete.title'),
            body: t('files.delete.body', { name: doc.name }),
            confirmLabel: t('common.delete'),
            destructive: true,
            onConfirm: () => {
              void removeDoc(doc.id).then(() => {
                showToast({ message: t('toast.deleted') });
                setTab('files');
              });
            },
          });
        }}
      />

      <PeptideAnalysisDialog
        open={peptideRange !== null}
        doc={doc}
        range={peptideRange}
        onClose={closePeptide}
      />

      <ViewerSettingsSheet
        open={dialog === 'viewerSettings'}
        seqLength={seqLength}
        onClose={closeDialog}
        onNotify={(message) => showToast({ message })}
      />

      <EditHistorySheet
        open={historyOpen}
        entries={undoStack}
        onClose={() => setHistoryOpen(false)}
        onRevert={(keep) => {
          const target = keep === 0 ? null : undoStack[keep - 1];
          revertTo(keep);
          setHistoryOpen(false);
          showToast({
            message:
              target === null
                ? t('seq.history.revertedOriginal')
                : t('seq.history.reverted', { label: t(target.label) }),
          });
        }}
      />

      {/* 复制序列（6 种） + BLAST 弹窗；横屏改为居中对话框，四周可直接点空白关闭 */}
      <BottomSheet
        open={copyMenuOpen}
        onClose={() => setCopyMenuOpen(false)}
        title={t('seq.copy.title')}
        landscapeDialog
      >
        <Typography sx={{ fontSize: 12, color: palette.sub, mb: 1.25 }}>
          {t('seq.copy.range', { n: selectedSequence.length })}
        </Typography>
        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
          {(
            [
              ['dna', 'seq.copy.dna', 'seq.copy.dna.desc'],
              ['dnaRev', 'seq.copy.dnaRev', 'seq.copy.dnaRev.desc'],
              ['rna', 'seq.copy.rna', 'seq.copy.rna.desc'],
              ['rnaRev', 'seq.copy.rnaRev', 'seq.copy.rnaRev.desc'],
              ['aa', 'seq.copy.aa', 'seq.copy.aa.desc'],
              ['aaRev', 'seq.copy.aaRev', 'seq.copy.aaRev.desc'],
            ] as const
          ).map(([kind, labelKey, descKey]) => (
            <Button
              key={kind}
              variant="outlined"
              onClick={() => {
                void copyVariant(kind);
              }}
              sx={{
                flexDirection: 'column',
                alignItems: 'flex-start',
                py: 1,
                px: 1.25,
                textTransform: 'none',
                borderColor: palette.border,
                color: palette.text,
                '&:active': { bgcolor: palette.blueSoft },
              }}
            >
              <Box component="span" sx={{ fontSize: 13, fontWeight: 600, lineHeight: 1.4 }}>
                {t(labelKey)}
              </Box>
              <Box component="span" sx={{ fontSize: 10.5, color: palette.sub, lineHeight: 1.4 }}>
                {t(descKey)}
              </Box>
            </Button>
          ))}
        </Box>

        <Typography sx={{ fontSize: 12, fontWeight: 600, color: palette.sub, mt: 2, mb: 1 }}>
          {t('seq.copy.blast')}
        </Typography>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button
            fullWidth
            variant="contained"
            disableElevation
            onClick={() => {
              void blast(NCBI_BLAST_URL);
            }}
            sx={{ textTransform: 'none', fontSize: 13 }}
          >
            NCBI BLAST
          </Button>
          <Button
            fullWidth
            variant="contained"
            disableElevation
            onClick={() => {
              void blast(CNCB_BLAST_URL);
            }}
            sx={{ textTransform: 'none', fontSize: 13 }}
          >
            CNCB BLAST
          </Button>
        </Box>
        <Typography sx={{ fontSize: 10.5, color: palette.sub, mt: 1, lineHeight: 1.5 }}>
          {t('seq.copy.blast.note')}
        </Typography>
      </BottomSheet>

      {status === 'loading' && (
        <Box
          sx={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: palette.scrim,
            color: '#FFFFFF',
            fontSize: 13,
          }}
        >
          <Typography sx={{ fontSize: 13, color: '#FFFFFF' }}>{t('seq.loading')}</Typography>
        </Box>
      )}
    </Box>
  );
}

export default SequencePage;
