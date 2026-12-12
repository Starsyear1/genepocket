/**
 * 图谱页。
 *
 * 外壳（TopBar / 底部 5 Tab）按要求保留；页面内部使用双环图谱样式：
 * - 内容区顶部一排 3 个 pill：限制酶 → open('enzymeSettings') /
 *   标注表 / 引物表 → open('annotations' | 'primers')。原右上角两个 chips 并入这排。
 * - 底部浮动控制面板：两个下拉读写 useEnzymeDisplayStore（与酶切显示设置浮层完全
 *   同步，真实过滤环上酶切位点）、6 个图标按钮（真实计数角标）、切换环/线、
 *   导出 PNG / 矢量 PDF / SVG ZIP。
 * - 酶位点集合 = custom 酶位点 ∪（ENZYMES 全库位点，先 enzymeInLib 再
 *   enzymePassesFilter，siteCount 用精确总数 siteTotals）；showOnMap=false → 空集合
 *   （环上刻度与角标 ④ 同步清零）。
 * - 环/线拓扑统一由 `mapTopology ?? doc.topology` 驱动。
 * - 标注表 / 引物表不挂 uiStore.dialog（setTab 会清空、back 会优先关掉）。
 *
 * 保留：单指旋转 / 双指缩放 / 双击复位、线性图谱、特征/引物点击选中、
 * 点击特征跳序列、mapLayers 开关、selectedMapId。
 */
import ContentCutIcon from '@mui/icons-material/ContentCut';
import LayersIcon from '@mui/icons-material/Layers';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ListItemText from '@mui/material/ListItemText';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { rangeLength } from '../../core/coords';
import { formatLength, formatRange } from '../../core/format';
import { zipStore } from '../../core/zip';
import { scanMethylation } from '../../core/methylation';
import { ENZYME_BY_NAME } from '../../data/enzymes';
import { t } from '../../i18n';
import { gpT } from '../../i18n/gp';
import { shareBinaryFile } from '../../native/share';
import { printSvgPdfNative } from '../../native/printPdf';
import { useAnalysisStore } from '../../store/analysisStore';
import { useDocStore } from '../../store/docStore';
import { commonEnzymeNames, useEnzymeCommonStore } from '../../store/enzymeCommonStore';
import { useEnzymeDisplayStore } from '../../store/enzymeDisplayStore';
import { goldenGateEnzymeNames, useEnzymeGoldenGateStore } from '../../store/goldenGateStore';
import { useGpOverlayStore } from '../../store/gpOverlayStore';
import { useMethylStore } from '../../store/methylationStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { gpPalette } from '../gp/gp';
import { enzymeIsVisible, type MapEnzymeSite } from '../map/enzymeDisplay';
import BottomSheet from '../components/BottomSheet';
import EmptyState from '../components/EmptyState';
import { PrimerHalfArrowIcon } from '../components/ToolIcons';
import TopBar from '../components/TopBar';
import CircularMap from '../map/CircularMap';
import GpMapControls from '../map/GpMapControls';
import LinearMap from '../map/LinearMap';
import { buildPdfFromSvg } from '../map/svgToPdf';
import { buildMapPptx } from '../map/svgToPptx';
import { buildMapPdfHtml } from '../map/mapPdfHtml';
import { addXlinkFallback, flattenTextPaths, stripTextHalo } from '../map/svgExportCompat';
import { rasterizeSvg } from '../map/svgRaster';
import { svgContentBounds, type SvgContentBounds } from '../map/svgExportBounds';
import type { EnzymeSite, Range, Topology } from '../../types';

/**
 * 是否横屏：优先用物理屏幕方向（window.screen），
 * 避免软键盘弹出（adjustResize）导致 innerHeight 收缩而被误判成横屏。
 */
function detectLandscape(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const type: string | undefined = window.screen?.orientation?.type;
  if (type !== undefined && type !== '') {
    return type.startsWith('landscape');
  }
  const sw = window.screen?.width ?? window.innerWidth;
  const sh = window.screen?.height ?? window.innerHeight;
  return sw > sh;
}

/** 图谱导出菜单可选的格式 */
type MapImageFormat = 'png' | 'pdf' | 'ppt';

/** 导出统一字体：PPT 模板（pET-28a）就是 Arial，PDF / SVG 同步保持一致 */
const EXPORT_FONT = 'Arial, Helvetica, sans-serif';

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (value) => {
        if (value === null) {
          reject(new Error('encode failed'));
        } else {
          resolve(value);
        }
      },
      type,
      quality,
    );
  });
}

/** 图谱页 */
export function MapPage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const pal = gpPalette(resolvedMode);
  // 订阅语言：切换语言时重渲染，让 gpT() 取到新字典
  useUiStore((state) => state.language);

  const doc = useDocStore((state) => state.current);
  const setTab = useUiStore((state) => state.setTab);
  const setSelection = useUiStore((state) => state.setSelection);
  const setFocusBase = useUiStore((state) => state.setFocusBase);
  const setHighlight = useUiStore((state) => state.setHighlight);
  const showToast = useUiStore((state) => state.showToast);
  const highlightRange = useUiStore((state) => state.highlightRange);
  const highlightSource = useUiStore((state) => state.highlightSource);
  const selectedMapId = useUiStore((state) => state.selectedMapId);
  const setSelectedMapId = useUiStore((state) => state.setSelectedMapId);
  const mapTopology = useUiStore((state) => state.mapTopology);
  const setMapTopology = useUiStore((state) => state.setMapTopology);

  // 酶切显示偏好（与酶切显示设置浮层完全同步的唯一数据源）
  const libs = useEnzymeDisplayStore((state) => state.libs);
  const filters = useEnzymeDisplayStore((state) => state.filters);
  const priceMax = useEnzymeDisplayStore((state) => state.priceMax);
  const customEnzymes = useEnzymeDisplayStore((state) => state.custom);
  const manualMode = useEnzymeDisplayStore((state) => state.manualMode);
  const manualSelected = useEnzymeDisplayStore((state) => state.manualSelected);
  const archivedEnzymes = useEnzymeDisplayStore((state) => state.archived);
  const showOnMap = useEnzymeDisplayStore((state) => state.showOnMap);
  const commonCustom = useEnzymeCommonStore((state) => state.custom);
  const commonNames = useMemo(() => commonEnzymeNames(commonCustom), [commonCustom]);
  const goldenGateCustom = useEnzymeGoldenGateStore((state) => state.custom);
  const goldenGateNames = useMemo(
    () => goldenGateEnzymeNames(goldenGateCustom),
    [goldenGateCustom],
  );

  const siteTotals = useAnalysisStore((state) => state.siteTotals);
  const sitesByEnzyme = useAnalysisStore((state) => state.sitesByEnzyme);
  const ensureSites = useAnalysisStore((state) => state.ensureSites);

  // 折叠标签弹层（顶部 ⋮ 已移除，图层开关统一在底部面板）
  const [overflowIds, setOverflowIds] = useState<string[] | null>(null);
  const [resetTick, setResetTick] = useState(0);
  const [rotateSeq, setRotateSeq] = useState(0);
  const [rotateDir, setRotateDir] = useState<1 | -1>(1);
  const [panSeq, setPanSeq] = useState(0);
  const [panDir, setPanDir] = useState<1 | -1>(1);
  /** 图片导出菜单的锚点（PNG / PDF / PPT / SVG） */
  const [exportAnchor, setExportAnchor] = useState<HTMLElement | null>(null);
  /**
   * 导出模式：图谱强制回到「重置缩放」后的默认视图（不跟随用户放大 / 平移 / 旋转），
   * 导出期间同时隐藏光标、框选与选中态，保证每次导出的都是同一张标准视图。
   */
  const [exportMode, setExportMode] = useState(false);
  /** 长按连续旋转：先转一小步，按住 360ms 后每 70ms 再转一步 */
  const rotateHoldRef = useRef<{ delay: number | null; repeat: number | null }>({
    delay: null,
    repeat: null,
  });
  /** 停掉长按旋转定时器（抬起 / 滑出 / 卸载都要停） */
  const stopRotateHold = useCallback((): void => {
    const hold = rotateHoldRef.current;
    if (hold.delay !== null) {
      window.clearTimeout(hold.delay);
      hold.delay = null;
    }
    if (hold.repeat !== null) {
      window.clearInterval(hold.repeat);
      hold.repeat = null;
    }
  }, []);

  useEffect(() => stopRotateHold, [stopRotateHold]);

  /** 点一下转一小步；按住 360ms 后每 70ms 连续转 */
  const startRotateHold = useCallback(
    (dir: 1 | -1): void => {
      stopRotateHold();
      setRotateDir(dir);
      setRotateSeq((value) => value + 1);
      const hold = rotateHoldRef.current;
      hold.delay = window.setTimeout(() => {
        hold.delay = null;
        hold.repeat = window.setInterval(() => setRotateSeq((value) => value + 1), 70);
      }, 360);
    },
    [stopRotateHold],
  );

  /** 线性模式 ←/→：点一下平移一段，按住 360ms 后每 150ms 连续平移 */
  const startPanHold = useCallback(
    (dir: 1 | -1): void => {
      stopRotateHold();
      setPanDir(dir);
      setPanSeq((value) => value + 1);
      const hold = rotateHoldRef.current;
      hold.delay = window.setTimeout(() => {
        hold.delay = null;
        hold.repeat = window.setInterval(() => setPanSeq((value) => value + 1), 150);
      }, 360);
    },
    [stopRotateHold],
  );
  const svgRef = useRef<SVGSVGElement | null>(null);

  /** chips 行 / 底部控制面板实测高度（环/线图横屏高度约束的预留带） */
  const chipsRef = useRef<HTMLDivElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [chipsHeight, setChipsHeight] = useState(0);
  const [chipsWidth, setChipsWidth] = useState(0);
  const [panelHeight, setPanelHeight] = useState(0);
  /**
   * 横屏：控制面板移到右侧竖排，避免把环形图谱压成一条。
   * 用物理屏幕方向判断，不用 innerWidth/innerHeight —— 软键盘弹出时
   * adjustResize 会把高度压小，竖屏会被误判为横屏、整页布局突然变样。
   */
  const [landscape, setLandscape] = useState(() => detectLandscape());

  useEffect(() => {
    const update = (): void => setLandscape(detectLandscape());
    window.addEventListener('orientationchange', update);
    const screenOrientation = window.screen?.orientation;
    screenOrientation?.addEventListener('change', update);
    return () => {
      window.removeEventListener('orientationchange', update);
      screenOrientation?.removeEventListener('change', update);
    };
  }, []);

  // chips / 控制面板高度：用 useLayoutEffect 在首帧绘制前量好，
  // 否则图谱会先按“没有预留空间”画一帧，再被挤小。
  useLayoutEffect(() => {
    const chipsEl = chipsRef.current;
    const panelEl = panelRef.current;
    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    const update = (): void => {
      setChipsHeight(chipsEl?.offsetHeight ?? 0);
      setChipsWidth(chipsEl?.offsetWidth ?? 0);
      setPanelHeight(panelEl?.offsetHeight ?? 0);
    };
    const observer = new ResizeObserver(update);
    if (chipsEl !== null) {
      observer.observe(chipsEl);
    }
    if (panelEl !== null) {
      observer.observe(panelEl);
    }
    update();
    return () => observer.disconnect();
  }, [doc === null]);

  useEffect(() => {
    if (doc !== null) {
      void ensureSites();
    }
  }, [doc?.id, doc?.updatedAt, ensureSites]);

  /** 与环/线分支同一份拓扑数据源 */
  const topology: Topology = mapTopology ?? doc?.topology ?? 'circular';

  /**
   * 环上酶切位点集合（唯一口径 enzymeIsVisible）：
   *   - 手动显示：只显示 manualSelected 里勾选的酶；
   *   - 自动模式：custom 始终显示；其余 = 酶池（多选任一）∩ 筛选方案（多选任一）。
   * showOnMap=false → 空集合（环上刻度与角标 ④ 同步清零）。
   */
  const enzymeSites = useMemo<MapEnzymeSite[]>(() => {
    // 角标始终显示「按当前酶池/方案可显示的位点数」；是否绘制由 CircularMap 的 layers.enzymes 决定
    if (!showOnMap) {
      return [];
    }
    const prefs = {
      libs,
      filters,
      priceMax,
      manualMode,
      manualSelected,
      custom: customEnzymes,
      archived: archivedEnzymes,
      commonNames,
      goldenGateNames,
    };
    const out: MapEnzymeSite[] = [];
    const seen = new Set<string>();
    const pushSites = (name: string, sites: readonly EnzymeSite[] | undefined): void => {
      if (sites === undefined) {
        return;
      }
      for (const site of sites) {
        const key = `${name}@${site.siteStart}`;
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        out.push({
          name,
          base: site.siteStart,
          count: siteTotals[name] ?? sites.length,
        });
      }
    };
    const names = new Set<string>([
      ...Object.keys(sitesByEnzyme),
      ...customEnzymes.map((name) => name.toUpperCase()),
    ]);
    for (const name of names) {
      const sites = sitesByEnzyme[name];
      if (sites === undefined || sites.length === 0) {
        continue;
      }
      const enzyme = ENZYME_BY_NAME.get(name);
      const count = siteTotals[name] ?? sites.length;
      if (enzymeIsVisible(name, enzyme, count, prefs)) {
        pushSites(name, sites);
      }
    }
    out.sort((a, b) => a.base - b.base);
    return out;
  }, [
    showOnMap,
    sitesByEnzyme,
    siteTotals,
    libs,
    filters,
    priceMax,
    manualMode,
    manualSelected,
    customEnzymes,
    archivedEnzymes,
    commonNames,
    goldenGateNames,
  ]);

  /**
   * 在「导出模式」下取一份标准视图快照（PNG / PDF / PPT / SVG 共用）：
   * - 打开 exportMode：图谱强制回到重置缩放后的默认视图，隐藏光标 / 框选 / 选中态；
   * - 等两帧，确保 React 已提交、图谱尺寸与文字排布稳定；
   * - 导出统一使用 Arial（与 pET-28a 模板一致），弧线文字拆成逐字普通文本；
   * - 返回 live SVG、展示用 clone 与内容外框；无论成功失败都会恢复现场。
   */
  const withExportSnapshot = useCallback(
    async <T,>(
      work: (snapshot: {
        live: SVGSVGElement;
        clone: SVGSVGElement;
        bounds: SvgContentBounds;
      }) => Promise<T> | T,
    ): Promise<T> => {
      const el = svgRef.current;
      if (el === null) {
        throw new Error('map not ready');
      }
      flushSync(() => setExportMode(true));
      let previousFont: string | null = null;
      try {
        await new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
        const live = svgRef.current;
        if (live === null) {
          throw new Error('map not ready');
        }
        previousFont = live.getAttribute('font-family');
        live.setAttribute('font-family', EXPORT_FONT);
        const bounds = svgContentBounds(live);
        const clone = live.cloneNode(true) as SVGSVGElement;
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        // 弧线标签在 Office / 看图工具里会因不支持 textPath 而丢字：
        // 导出前拆成逐字普通文本，并补 xlink 兼容属性。
        // PDF 打印保留白描边光晕（Chromium 支持 paint-order，与屏幕一致）；
        // SVG 导出在 handleDownload 里再去掉光晕。
        flattenTextPaths(live, clone, EXPORT_FONT, true);
        addXlinkFallback(clone);
        clone.setAttribute('width', String(Math.round(bounds.width)));
        clone.setAttribute('height', String(Math.round(bounds.height)));
        clone.setAttribute(
          'viewBox',
          `${bounds.x.toFixed(2)} ${bounds.y.toFixed(2)} ${bounds.width.toFixed(2)} ${bounds.height.toFixed(2)}`,
        );
        clone.setAttribute('preserveAspectRatio', 'xMidYMid meet');
        return await work({ live, clone, bounds });
      } finally {
        if (previousFont === null) {
          el.removeAttribute('font-family');
        } else {
          el.setAttribute('font-family', previousFont);
        }
        flushSync(() => setExportMode(false));
      }
    },
    [],
  );

  /**
   * 下载 SVG：把默认视图的 <svg> 序列化后打包成 .zip。
   * 单独发 .svg 时微信 / 手机文件管理器常无法识别，ZIP 可稳定转发与解压。
   */
  const handleDownload = useCallback(async () => {
    try {
      const base = (doc?.name ?? 'map').replace(/\.[^.]+$/, '');
      const data = await withExportSnapshot(
        ({ clone }) => {
          // SVG 查看器 / Office 不支持 paint-order：白描边会盖住字形，导出前去掉
          stripTextHalo(clone);
          return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(clone)}`;
        },
      );
      const zip = zipStore([
        { name: `${base}_map.svg`, data: new TextEncoder().encode(data) },
      ]);
      const blob = new Blob([zip], { type: 'application/zip' });
      const result = await shareBinaryFile(blob, `${base}_map.svg.zip`, { text: `${base} · SVG` });
      showToast({
        message: result.canceled
          ? gpT('gp.ctrl.shareCanceled', '已取消分享', 'Share canceled')
          : gpT('gp.ctrl.exportedSvg', '已导出 SVG（ZIP 压缩包）', 'SVG exported (.zip)'),
      });
    } catch {
      showToast({
        message: gpT('gp.ctrl.exportFailed', '导出失败，请重试', 'Export failed, please retry'),
      });
    }
  }, [doc?.name, showToast, withExportSnapshot]);

  /**
   * 导出图片：PNG 栅格化；PDF 在原生平台走系统 WebView 打印（A4、全矢量、
   * 与屏幕同一排版引擎），Web 调试回退本地矢量 PDF；PPT 为原生矢量形状。
   */
  const handleExportImage = useCallback(
    async (format: MapImageFormat) => {
      try {
        const base = (doc?.name ?? 'map').replace(/\.[^.]+$/, '');
        if (format === 'png') {
          const blob = await withExportSnapshot(async ({ live, bounds }) => {
            const { canvas } = await rasterizeSvg(live, pal.canvas, bounds);
            return canvasToBlob(canvas, 'image/png');
          });
          const result = await shareBinaryFile(blob, `${base}_map.png`, {
            text: `${base} · ${formatLength(doc?.seqLength ?? 0)}`,
          });
          showToast({
            message: result.canceled
              ? gpT('gp.ctrl.shareCanceled', '已取消分享', 'Share canceled')
              : gpT('gp.ctrl.exportedImage', '已导出图片图谱', 'Map image exported'),
          });
          return;
        }

        if (format === 'pdf') {
          const pdf = await withExportSnapshot(async ({ live, clone, bounds }) => {
            const html = buildMapPdfHtml(clone, bounds);
            let native: 'system' | null = null;
            try {
              native = await printSvgPdfNative(html, `${base}_map`);
            } catch {
              // 原生打印不可用（旧 ROM / 插件异常）：回退本地矢量 PDF
              native = null;
            }
            if (native === 'system') {
              return 'system' as const;
            }
            return buildPdfFromSvg(live, bounds);
          });
          if (pdf === 'system') {
            showToast({
              message: gpT(
                'gp.ctrl.printPdf',
                '已打开系统打印，请选择「另存为 PDF」（A4 · 全矢量）',
                'Print dialog opened — choose “Save as PDF” (A4, vector)',
              ),
            });
            return;
          }
          const result = await shareBinaryFile(new Blob([pdf], { type: 'application/pdf' }), `${base}_map.pdf`, {
            text: `${base} · ${formatLength(doc?.seqLength ?? 0)}`,
          });
          showToast({
            message: result.canceled
              ? gpT('gp.ctrl.shareCanceled', '已取消分享', 'Share canceled')
              : gpT('gp.ctrl.exportedPdf', '已导出 PDF 图谱', 'PDF map exported'),
          });
          return;
        }

        if (format === 'ppt') {
          const pptx = await withExportSnapshot(({ live, bounds }) => buildMapPptx(live, bounds));
          const result = await shareBinaryFile(
            new Blob([pptx], {
              type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
            }),
            `${base}_map.pptx`,
            { text: `${base} · PPT` },
          );
          showToast({
            message: result.canceled
              ? gpT('gp.ctrl.shareCanceled', '已取消分享', 'Share canceled')
              : gpT('gp.ctrl.exportedPpt', '已导出 PPT 图谱', 'PPT map exported'),
          });
        }
      } catch {
        showToast({
          message: gpT('gp.ctrl.exportFailed', '导出失败，请重试', 'Export failed, please retry'),
        });
      }
    },
    [doc?.name, doc?.seqLength, pal.canvas, showToast, withExportSnapshot],
  );

  

  if (doc === null) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: pal.canvas }}>
        <TopBar title={t('map.title')} />
        <Box sx={{ flex: '1 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <EmptyState
            icon={<LayersIcon />}
            title={t('map.empty.title')}
            message={t('map.empty.body')}
            actionLabel={t('seq.openFile')}
            onAction={() => setTab('files')}
          />
        </Box>
      </Box>
    );
  }

  const selectedFeature = doc.features.find((f) => f.id === selectedMapId) ?? null;
  const selectedPrimer = doc.primers.find((p) => p.id === selectedMapId) ?? null;
  const coverage = highlightSource === 'align' ? highlightRange : null;

  const overflowItems =
    overflowIds === null
      ? []
      : overflowIds
          .map((id) => {
            const feature = doc.features.find(
              (item) => item.id === id && item.hidden !== true && item.hideOnMap !== true,
            );
            if (feature !== undefined) {
              return {
                id,
                name: feature.name,
                color: feature.color,
                start: feature.start,
                end: feature.end,
              };
            }
            const primer = doc.primers.find((item) => item.id === id && item.hideOnMap !== true);
            if (primer !== undefined) {
              return {
                id,
                name: primer.name,
                color: primer.color,
                start: primer.bindStart,
                end: primer.bindEnd,
              };
            }
            return null;
          })
          .filter((item): item is NonNullable<typeof item> => item !== null);

  /** 内容区顶部 3 个 pill（原右上角两个 chips 已并入这排） */
  const chips: Array<{
    key: string;
    label: string;
    icon: JSX.Element;
    active: boolean;
    onClick?: () => void;
  }> = [
    {
      key: 'enzymeSettings',
      label: gpT('gp.map.enzymes', '限制酶', 'Restriction enzymes'),
      icon: <ContentCutIcon sx={{ fontSize: 15 }} />,
      active: false,
      onClick: () => useGpOverlayStore.getState().open('enzymeSettings'),
    },
    {
      key: 'annotations',
      label: gpT('gp.map.annotations', '标注表', 'Features'),
      icon: <LayersIcon sx={{ fontSize: 15 }} />,
      active: false,
      onClick: () => useGpOverlayStore.getState().open('annotations'),
    },
    {
      key: 'primers',
      label: gpT('gp.map.primers', '引物表', 'Primers'),
      icon: <PrimerHalfArrowIcon sx={{ fontSize: 15 }} />,
      active: false,
      onClick: () => useGpOverlayStore.getState().open('primers'),
    },
  ];

  const methylSelections = useMethylStore((state) => state.selections);
  // 甲基化标记只进线性视图；环形视图不画
  const methylSites = useMemo(() => {
    if (!Object.values(methylSelections).some(Boolean)) {
      return [];
    }
    return scanMethylation(doc.sequence, doc.topology, methylSelections).sites.map((site) => ({
      start: site.start,
      enzyme: site.enzyme,
    }));
  }, [doc.sequence, doc.topology, methylSelections]);

  const commonMapProps = {
    doc,
    // 底部图层开关已移除：标注 / 引物 / 酶切始终显示
    layers: { labels: true, features: true, primers: true, enzymes: true },
    enzymeSites,
    // 导出：不带选中高亮 / 比对覆盖等临时状态，保证每次都是默认视图
    selectedId: exportMode ? null : selectedMapId,
    coverage: exportMode ? null : coverage,
    mode: resolvedMode,
    palette: pal,
    // 酶切位点显隐由 layers.enzymes 统一控制（剪刀按钮）
    showEnzymeTicks: true,
    resetSignal: resetTick,
    svgRef,
    exportMode,
    // 竖屏：底部面板预留高度；横屏：面板移到右侧，预留右侧宽度
    reservedTopPx: chipsHeight > 0 ? chipsHeight + 12 : 0,
    reservedBottomPx: landscape ? 0 : panelHeight > 0 ? panelHeight + 18 : 0,
    reservedRightPx: landscape ? 72 : 0,
    // 横屏：图谱放大后顶部标签会碰到 chips 行，交给 CircularMap 做避让
    chipsPx: landscape && chipsWidth > 0 ? { w: chipsWidth, h: chipsHeight } : undefined,
    onSelect: (id: string | null) => {
      setSelectedMapId(id);
      // 点图谱空白：连同测序比对「在图谱中定位」留下的覆盖高亮一起清掉
      if (id === null) {
        setHighlight(null, 'none');
      }
    },
    onRangeSelect: (range: Range) => {
      if (range.end <= range.start) {
        return;
      }
      // 环状 / 线性框选后都停留在图谱并保留蓝色范围。
      // 同时写入选区与高亮：手动切到序列页时会像「查看标注」一样滚动到该段。
      setSelection(range);
      setFocusBase(range.start);
      setHighlight(range, 'feature');
    },
    onFeatureLongPress: (featureId: string) => {
      const feature = doc.features.find((item) => item.id === featureId);
      if (feature === undefined) {
        return;
      }
      // 与序列页长按特征条一致：直接打开该标注的编辑弹层。
      useGpOverlayStore.getState().open('featureEditor', {
        featureId,
        range: { start: feature.start, end: feature.end },
      });
    },
    onOverflow: (ids: string[]) => setOverflowIds(ids),
  };

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        position: 'relative',
        bgcolor: pal.canvas,
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
      }}
    >
      {/* 外壳 TopBar 保留；环/线切换已移到底部控制面板 */}
      <TopBar
        title={doc.name}
        dirty={doc.dirty}
        subtitle={formatLength(doc.seqLength)}
        onTitleClick={() => setTab('files')}
      />

      <Box
        sx={{
          flex: '1 1 auto',
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
        }}
      >
        {topology === 'circular' ? (
          <CircularMap
            {...commonMapProps}
            topology={topology}
            rotateCommand={{ dir: rotateDir, seq: rotateSeq }}
          />
        ) : (
          /* 横屏：右侧给控制面板留出空间，避免面板压住序列末端 */
          <Box
            sx={{
              flex: '1 1 auto',
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
              pr: landscape ? '64px' : 0,
              transition: 'padding-right 160ms ease',
            }}
          >
            <LinearMap
              {...commonMapProps}
              methylSites={methylSites}
              panCommand={{ dir: panDir, seq: panSeq }}
            />
          </Box>
        )}

        {doc.features.filter((f) => f.hidden !== true && f.hideOnMap !== true).length === 0 && (
          <Box
            sx={{
              position: 'absolute',
              left: 0,
              right: 0,
              top: '58%',
              textAlign: 'center',
              pointerEvents: 'none',
            }}
          >
            <Typography sx={{ fontSize: 12, color: pal.sub }}>{t('map.noFeatures')}</Typography>
          </Box>
        )}

        {/* 内容区顶部 chips 行：限制酶 / 标注表 / 引物表 */}
        <Box
          ref={chipsRef}
          sx={{
            position: 'absolute',
            top: 8,
            left: 8,
            zIndex: 2,
            display: 'flex',
            gap: 0.75,
            flexWrap: 'wrap',
          }}
        >
          {chips.map((chip) => (
            <Box
              key={chip.key}
              component="button"
              type="button"
              onClick={chip.onClick}
              sx={{
                height: 30,
                px: 1.25,
                display: 'flex',
                alignItems: 'center',
                gap: 0.6,
                bgcolor: chip.active ? pal.blue : pal.surface,
                color: chip.active ? '#FFFFFF' : pal.text,
                border: `1px solid ${chip.active ? pal.blue : pal.border}`,
                borderRadius: '999px',
                boxShadow: '0 2px 8px rgba(16, 24, 40, 0.10)',
                fontSize: 12,
                fontWeight: 600,
                cursor: chip.onClick !== undefined ? 'pointer' : 'default',
                whiteSpace: 'nowrap',
              }}
            >
              {chip.icon}
              {chip.label}
            </Box>
          ))}
        </Box>

        {/* F) 底部浮动控制面板（常驻搜索栏之上） */}
        {landscape && topology === 'linear' && (
          /* 横屏线性：序列右端渐隐，与控制面板之间形成柔和过渡 */
          <Box
            aria-hidden
            sx={{
              position: 'absolute',
              top: 8,
              bottom: 8,
              right: 64,
              width: 24,
              zIndex: 2,
              pointerEvents: 'none',
              background: `linear-gradient(to right, transparent, ${pal.canvas})`,
            }}
          />
        )}
        <Box
          sx={{
            position: 'absolute',
            zIndex: 3,
            display: 'flex',
            pointerEvents: 'none',
            ...(landscape
              ? {
                  right: 8,
                  top: 8,
                  bottom: 8,
                  width: 56,
                  alignItems: 'center',
                  justifyContent: 'center',
                }
              : {
                  left: 0,
                  right: 0,
                  bottom: 12,
                  justifyContent: 'center',
                  px: 1.5,
                }),
          }}
        >
          <Box
            ref={panelRef}
            sx={{
              width: landscape ? 56 : '100%',
              maxWidth: landscape ? 56 : 420,
              maxHeight: '100%',
              overflowY: landscape ? 'auto' : undefined,
              scrollbarWidth: 'none',
              pointerEvents: 'auto',
            }}
          >
            <GpMapControls
              palette={pal}
              topology={topology}
              vertical={landscape}
              onResetView={() => setResetTick((value) => value + 1)}
              onRotateCw={() => (topology === 'circular' ? startRotateHold(1) : startPanHold(1))}
              onRotateCcw={() => (topology === 'circular' ? startRotateHold(-1) : startPanHold(-1))}
              onRotateStop={stopRotateHold}
              onSwitchTopology={() =>
                setMapTopology(topology === 'circular' ? 'linear' : 'circular')
              }
              onDownload={(anchor) => setExportAnchor(anchor)}
            />
          </Box>
        </Box>
      </Box>

      {/* 选中信息条：点击特征跳序列。
          横屏时改为浮在图谱左下角的浮层，不占高度 —— 否则弹出来会把图谱压小。 */}
      {(selectedFeature !== null || selectedPrimer !== null) && (
        <Box
          sx={{
            ...(landscape
              ? {
                  position: 'absolute',
                  left: 8,
                  right: 72,
                  bottom: 8,
                  zIndex: 4,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  px: 1.25,
                  py: 0.75,
                  borderRadius: 1.5,
                  border: `1px solid ${pal.border}`,
                  bgcolor: pal.surface,
                  boxShadow: '0 6px 18px rgba(16, 24, 40, 0.16)',
                }
              : {
                  flex: '0 0 auto',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  px: 1.5,
                  py: 1,
                  bgcolor: pal.surface,
                  borderTop: `1px solid ${pal.border}`,
                }),
          }}
        >
          <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
            <Typography
              sx={{ fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
            >
              {selectedFeature?.name ?? selectedPrimer?.name ?? ''}
            </Typography>
            <Typography sx={{ fontSize: 12, color: pal.sub }}>
              {(() => {
                const range = {
                  start: selectedFeature?.start ?? selectedPrimer?.bindStart ?? 0,
                  end: selectedFeature?.end ?? selectedPrimer?.bindEnd ?? 1,
                };
                const len = rangeLength(range, doc.seqLength, doc.topology);
                const strand =
                  selectedFeature !== null && selectedFeature.strand !== 0
                    ? selectedFeature.strand === 1
                      ? ' (+)'
                      : ' (−)'
                    : '';
                return `${formatRange(range, doc.seqLength, doc.topology)} · ${formatLength(len)}${strand}`;
              })()}
            </Typography>
          </Box>
          {selectedPrimer !== null && (
            <Button
              variant="outlined"
              size="small"
              sx={{ minHeight: landscape ? 34 : 44, flex: '0 0 auto' }}
              onClick={() => useGpOverlayStore.getState().open('primers')}
            >
              {gpT('gp.detail.info', '详情', 'Details')}
            </Button>
          )}
          {selectedPrimer !== null && (
            <Button
              variant="outlined"
              color="error"
              size="small"
              sx={{ minHeight: landscape ? 34 : 44, flex: '0 0 auto' }}
              onClick={() => {
                const primer = selectedPrimer;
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
                    setSelectedMapId(null);
                  },
                });
              }}
            >
              {gpT('gp.common.delete', '删除', 'Delete')}
            </Button>
          )}
          <Button
            variant="contained"
            size="small"
            sx={{ minHeight: landscape ? 34 : 44, flex: '0 0 auto' }}
            onClick={() => {
              const range = {
                start: selectedFeature?.start ?? selectedPrimer?.bindStart ?? 0,
                end: selectedFeature?.end ?? selectedPrimer?.bindEnd ?? 1,
              };
              setSelection(range);
              setHighlight(range, 'feature');
              setTab('seq');
            }}
          >
            {t('map.viewSeq')}
          </Button>
        </Box>
      )}

      {/* 折叠标签列表 */}
      <BottomSheet
        open={overflowIds !== null}
        onClose={() => setOverflowIds(null)}
        title={t('map.overflowTitle', { n: overflowItems.length })}
        flush
      >
        <Box sx={{ px: 1, pb: 2 }}>
          {overflowItems.map((item) => (
            <MenuItem
              key={item.id}
              onClick={() => {
                setSelectedMapId(item.id);
                setOverflowIds(null);
              }}
              sx={{ minHeight: 48 }}
            >
              <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: item.color, mr: 1 }} />
              <ListItemText
                primary={item.name}
                secondary={formatRange({ start: item.start, end: item.end }, doc.seqLength, doc.topology)}
                primaryTypographyProps={{ fontSize: 14 }}
                secondaryTypographyProps={{ fontSize: 11 }}
              />
            </MenuItem>
          ))}
        </Box>
      </BottomSheet>

      <Menu
        anchorEl={exportAnchor}
        open={exportAnchor !== null}
        onClose={() => setExportAnchor(null)}
        anchorOrigin={{ vertical: 'top', horizontal: 'center' }}
        transformOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <MenuItem
          sx={{ fontSize: 14, minHeight: 44 }}
          onClick={() => {
            setExportAnchor(null);
            void handleExportImage('png');
          }}
        >
          PNG
        </MenuItem>
        <MenuItem
          sx={{ fontSize: 14, minHeight: 44 }}
          onClick={() => {
            setExportAnchor(null);
            void handleExportImage('pdf');
          }}
        >
          PDF
        </MenuItem>
        <MenuItem
          sx={{ fontSize: 14, minHeight: 44 }}
          onClick={() => {
            setExportAnchor(null);
            void handleExportImage('ppt');
          }}
        >
          PPT
        </MenuItem>
        <MenuItem
          sx={{ fontSize: 14, minHeight: 44 }}
          onClick={() => {
            setExportAnchor(null);
            void handleDownload();
          }}
        >
          {gpT('gp.map.exportSvgZip', 'SVG（.zip 压缩包）', 'SVG (.zip archive)')}
        </MenuItem>
      </Menu>
    </Box>
  );
}

export default MapPage;
