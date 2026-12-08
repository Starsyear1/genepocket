/**
 * 引物设计页（v1.6.4 重做）。
 *
 * 流程：
 * 1. 顶部输入/粘贴需要扩增的序列（留空 = 当前文档全序列 / 选区）；
 * 2. 引物参数：长度、Tm、GC%（滑块 + 数字双通道，GC 支持 0–100 极端设定）；
 * 3. 扩增模式二选一：扩增全长（两端设计）/ 内部固定长度片段；
 * 4. 「设计引物」→ 候选严格满足长度 / Tm / GC，无结果时提示并支持一键放宽；
 * 5. 结果可命名保存为历史记录，按「名称 + 序列」Tab 分隔复制，可直接粘贴 Excel。
 */
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import DesignServicesIcon from '@mui/icons-material/DesignServices';
import HistoryIcon from '@mui/icons-material/History';
import SaveIcon from '@mui/icons-material/Save';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useRef, useState } from 'react';

import { linearize, rangeLength } from '../../core/coords';
import { minPrimerMismatch, type PrimerMismatch } from '../../core/approxMatch';
import { formatLength, formatRange } from '../../core/format';
import {
  designAmplicon,
  type AmpliconDesignResult,
  type AmpliconMode,
} from '../../core/primers';
import { t } from '../../i18n';
import { gpT } from '../../i18n/gp';
import { writeClipboard } from '../../native/clipboard';
import { useAnalysisStore } from '../../store/analysisStore';
import { useDocStore } from '../../store/docStore';
import { usePrimerHistoryStore, type PrimerHistoryEntry } from '../../store/primerHistoryStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import RangeSliderField from '../components/RangeSliderField';
import TopBar from '../components/TopBar';
import type { PrimerPair, PrimerWarning, Range } from '../../types';

const WARNING_KEYS: Record<PrimerWarning, string> = {
  homopolymer: 'primer.warn.homopolymer',
  gcClampWeak: 'primer.warn.gcClampWeak',
  gcClampHeavy: 'primer.warn.gcClampHeavy',
  hairpin: 'primer.warn.hairpin',
  selfDimer: 'primer.warn.selfDimer',
  endDimer: 'primer.warn.endDimer',
};

interface TargetInfo {
  seq: string;
  /** 本地坐标 → 文档坐标；null = 该序列不在当前文档中（不能写入注释） */
  toDoc: ((index: number) => number) | null;
  kind: 'pasted' | 'region' | 'doc';
  range: Range | null;
}

/** 引物设计页 */
export function PrimerPage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);

  const doc = useDocStore((state) => state.current);
  const addPrimers = useDocStore((state) => state.addPrimers);
  const back = useUiStore((state) => state.back);
  const setTab = useUiStore((state) => state.setTab);
  const setSelection = useUiStore((state) => state.setSelection);
  const setHighlight = useUiStore((state) => state.setHighlight);
  const setMismatchBases = useUiStore((state) => state.setMismatchBases);
  const showToast = useUiStore((state) => state.showToast);
  const tmOpts = useUiStore((state) => state.settings.tm);
  const updateSettings = useUiStore((state) => state.updateSettings);

  const params = useAnalysisStore((state) => state.primerParams);
  const setPrimerParams = useAnalysisStore((state) => state.setPrimerParams);
  const resetPrimerParams = useAnalysisStore((state) => state.resetPrimerParams);
  const primerRegion = useAnalysisStore((state) => state.primerRegion);

  const historyEntries = usePrimerHistoryStore((state) => state.entries);
  const addHistory = usePrimerHistoryStore((state) => state.add);
  const removeHistory = usePrimerHistoryStore((state) => state.remove);
  const removeManyHistory = usePrimerHistoryStore((state) => state.removeMany);

  /** 历史记录长按多选 */
  const [historySelectMode, setHistorySelectMode] = useState(false);
  const [historySelected, setHistorySelected] = useState<string[]>([]);
  const pressTimerRef = useRef(0);
  const pressLongFiredRef = useRef(false);
  /** 按下位置：移动超过 10px 视为滚动，取消长按 */
  const pressStartRef = useRef<{ x: number; y: number } | null>(null);

  const [rawPasted, setRawPasted] = useState('');
  const [mode, setMode] = useState<AmpliconMode>('full');
  const [productText, setProductText] = useState('');
  const [result, setResult] = useState<AmpliconDesignResult | null>(null);
  const [saveTarget, setSaveTarget] = useState<PrimerPair | null>(null);
  const [fName, setFName] = useState('');
  const [rName, setRName] = useState('');

  const pasted = useMemo(() => rawPasted.replace(/[^A-Za-z]/g, '').toUpperCase(), [rawPasted]);

  const target = useMemo<TargetInfo>(() => {
    if (pasted.length > 0) {
      const idx = doc === null ? -1 : doc.sequence.toUpperCase().indexOf(pasted);
      return {
        seq: pasted,
        toDoc: idx >= 0 ? (index: number) => index + idx : null,
        kind: 'pasted',
        range: idx >= 0 ? { start: idx, end: idx + pasted.length } : null,
      };
    }
    if (doc !== null && primerRegion !== null) {
      const len = rangeLength(primerRegion, doc.seqLength, doc.topology);
      if (len > 0 && len <= doc.sequence.length) {
        const window = linearize(doc.sequence, primerRegion.start, len, doc.topology);
        return {
          seq: window.seq,
          toDoc: (index: number) => window.toDoc(index),
          kind: 'region',
          range: primerRegion,
        };
      }
    }
    if (doc !== null) {
      return { seq: doc.sequence, toDoc: (index: number) => index, kind: 'doc', range: null };
    }
    return { seq: '', toDoc: null, kind: 'pasted', range: null };
  }, [pasted, doc, primerRegion]);

  // 参数写回设置（与旧版一致：默认参数持久化）
  useEffect(() => {
    updateSettings({ primerParams: params });
  }, [params, updateSettings]);

  // 目标序列或模式变化后，旧结果失效，避免写入错误坐标
  useEffect(() => {
    setResult(null);
  }, [target.seq, mode]);

  const targetLabel =
    target.kind === 'doc'
      ? t('primer.targetDoc')
      : target.kind === 'region'
        ? t('primer.targetRegion')
        : t('primer.targetPasted');

  const defaultProduct = Math.min(800, target.seq.length);
  const parsedProduct = Number.parseInt(productText.replace(/[^0-9]/g, ''), 10);

  const runDesign = (override?: Partial<typeof params>, overrideProduct?: number): void => {
    const seq = target.seq;
    if (seq.length === 0) {
      showToast({ message: t('primer.needSeq') });
      return;
    }
    const nextParams = { ...params, ...(override ?? {}) };
    let productLength = seq.length;
    if (mode === 'internal') {
      const wanted = overrideProduct ?? (Number.isFinite(parsedProduct) ? parsedProduct : defaultProduct);
      // 内部片段：最小 40 bp，最大为待扩增序列总长
      const minProduct = 40;
      if (wanted < minProduct || wanted > seq.length) {
        showToast({
          message: t('primer.invalidProduct', { min: minProduct, max: seq.length }),
        });
        return;
      }
      productLength = wanted;
    }
    const next = designAmplicon({
      seq,
      params: nextParams,
      tmOpts,
      mode,
      productLength,
    });
    setResult(next);
  };

  const relax = (): void => {
    const hint = result?.relaxedHints[0];
    if (hint === undefined) {
      return;
    }
    if (hint.param === 'region') {
      showToast({ message: t('primer.regionTooShort') });
      return;
    }
    if (hint.param === 'product') {
      setProductText(String(hint.suggested.min));
      runDesign(undefined, hint.suggested.min);
      showToast({ message: t('primer.relaxed') });
      return;
    }
    const patch =
      hint.param === 'tm'
        ? { tmMin: hint.suggested.min, tmMax: hint.suggested.max }
        : hint.param === 'gc'
          ? { gcMin: hint.suggested.min, gcMax: hint.suggested.max }
          : { lenMin: hint.suggested.min, lenMax: hint.suggested.max };
    setPrimerParams(patch);
    runDesign(patch);
    showToast({ message: t('primer.relaxed') });
  };

  const pairNames = (pair: PrimerPair): [string, string] => [
    `F-${pair.productStart + 1}`,
    `R-${pair.productEnd}`,
  ];

  const copyPair = (pair: PrimerPair): void => {
    const [forward, reverse] = pairNames(pair);
    void writeClipboard(`${forward}\t${pair.forward.sequence}\n${reverse}\t${pair.reverse.sequence}`);
    showToast({ message: t('toast.copied') });
  };

  const copyEntry = (entry: PrimerHistoryEntry): void => {
    void writeClipboard(
      `${entry.forwardName}\t${entry.forward.sequence}\n${entry.reverseName}\t${entry.reverse.sequence}`,
    );
    showToast({ message: t('toast.copied') });
  };

  const historySheet = (list: PrimerHistoryEntry[]): string => {
    const header = [
      t('common.name'),
      t('primer.hist.seq'),
      t('primer.hist.len'),
      t('primer.hist.tm'),
      t('primer.hist.gc'),
      t('common.strand'),
      t('primer.hist.product'),
    ].join('\t');
    const rows: string[] = [];
    for (const entry of list) {
      rows.push(
        [
          entry.forwardName,
          entry.forward.sequence,
          String(entry.forward.len),
          String(entry.forward.tm),
          String(entry.forward.gc),
          'F',
          String(entry.productSize),
        ].join('\t'),
      );
      rows.push(
        [
          entry.reverseName,
          entry.reverse.sequence,
          String(entry.reverse.len),
          String(entry.reverse.tm),
          String(entry.reverse.gc),
          'R',
          String(entry.productSize),
        ].join('\t'),
      );
    }
    return [header, ...rows].join('\n');
  };

  const copyAll = (): void => {
    void writeClipboard(historySheet(historyEntries));
    showToast({ message: t('toast.copied') });
  };

  // ---- 历史记录长按多选 ----

  const clearPressTimer = (): void => {
    if (pressTimerRef.current !== 0) {
      window.clearTimeout(pressTimerRef.current);
      pressTimerRef.current = 0;
    }
    pressStartRef.current = null;
  };

  const exitHistorySelect = (): void => {
    setHistorySelectMode(false);
    setHistorySelected([]);
  };

  const beginHistorySelect = (id: string): void => {
    setHistorySelectMode(true);
    setHistorySelected((prev) => (prev.includes(id) ? prev : [id]));
  };

  const toggleHistorySelected = (id: string): void => {
    setHistorySelected((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const historyAllSelected =
    historyEntries.length > 0 && historyEntries.every((entry) => historySelected.includes(entry.id));

  const toggleHistoryAll = (): void => {
    setHistorySelected(historyAllSelected ? [] : historyEntries.map((entry) => entry.id));
  };

  const invertHistorySelection = (): void => {
    setHistorySelected(
      historyEntries
        .filter((entry) => !historySelected.includes(entry.id))
        .map((entry) => entry.id),
    );
  };

  const copySelectedHistory = (): void => {
    const chosen = historyEntries.filter((entry) => historySelected.includes(entry.id));
    if (chosen.length === 0) {
      return;
    }
    void writeClipboard(historySheet(chosen));
    showToast({ message: t('toast.copied') });
  };

  const deleteSelectedHistory = (): void => {
    if (historySelected.length === 0) {
      return;
    }
    const ids = [...historySelected];
    useUiStore.getState().openConfirm({
      title: t('primer.history'),
      body: t('primer.deleteBody', { n: ids.length }),
      confirmLabel: t('common.delete'),
      destructive: true,
      onConfirm: () => {
        removeManyHistory(ids);
        exitHistorySelect();
        showToast({ message: t('common.delete') });
      },
    });
  };

  // 多选模式下接管 Android 返回键：先退出多选
  useEffect(() => {
    if (!historySelectMode) {
      return undefined;
    }
    useUiStore.getState().setBackAction(() => {
      exitHistorySelect();
      return true;
    });
    return () => {
      useUiStore.getState().setBackAction(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [historySelectMode]);

  const writePair = (pair: PrimerPair): void => {
    if (target.toDoc === null) {
      showToast({ message: t('primer.noDocMap') });
      return;
    }
    const [forwardName, reverseName] = pairNames(pair);
    const fStart = target.toDoc(pair.forward.start);
    const rEnd = target.toDoc(pair.reverse.end - 1) + 1;
    const rStart = target.toDoc(pair.reverse.start);
    addPrimers([
      {
        name: forwardName,
        sequence: pair.forward.sequence,
        bindStart: fStart,
        bindEnd: target.toDoc(pair.forward.end - 1) + 1,
        strand: 1,
        tm: pair.forward.tm,
        color: tokens.primerMark,
      },
      {
        name: reverseName,
        sequence: pair.reverse.sequence,
        bindStart: rStart,
        bindEnd: rEnd,
        strand: -1,
        tm: pair.reverse.tm,
        color: tokens.primerMark,
      },
    ]);
    showToast({ message: t('primer.wrote') });
  };

  const jumpTo = (pair: PrimerPair): void => {
    if (target.toDoc === null) {
      showToast({ message: t('primer.noDocMap') });
      return;
    }
    const start = target.toDoc(pair.productStart);
    const end = target.toDoc(pair.productEnd - 1) + 1;
    setSelection({ start, end });
    setHighlight({ start, end }, 'feature');
    setTab('seq');
  };

  const openSave = (pair: PrimerPair): void => {
    const [forwardName, reverseName] = pairNames(pair);
    setFName(forwardName);
    setRName(reverseName);
    setSaveTarget(pair);
  };

  const confirmSave = (): void => {
    if (saveTarget === null) {
      return;
    }
    addHistory({
      mode,
      forwardName: fName.trim() === '' ? pairNames(saveTarget)[0] : fName.trim(),
      reverseName: rName.trim() === '' ? pairNames(saveTarget)[1] : rName.trim(),
      forward: saveTarget.forward,
      reverse: saveTarget.reverse,
      productStart: saveTarget.productStart,
      productEnd: saveTarget.productEnd,
      productSize: saveTarget.productSize,
      score: saveTarget.score,
      tmDelta: saveTarget.tmDelta,
      warnings: saveTarget.warnings,
      targetLength: target.seq.length,
      params: { ...params },
    });
    setSaveTarget(null);
    showToast({ message: t('primer.saved') });
  };

  const fillSelection = (): void => {
    if (doc === null || primerRegion === null) {
      showToast({ message: t('primer.needRegion') });
      return;
    }
    const len = rangeLength(primerRegion, doc.seqLength, doc.topology);
    if (len <= 0) {
      showToast({ message: t('primer.needRegion') });
      return;
    }
    const window = linearize(doc.sequence, primerRegion.start, len, doc.topology);
    setRawPasted(window.seq);
  };

  const pairs = result?.pairs ?? [];
  const noResult = result !== null && pairs.length === 0;

  /** 错配评估模板：能映射回文档时用整条文档序列，便于发现其他位置的结合 */
  const mismatchTemplate = doc !== null && target.toDoc !== null ? doc.sequence : target.seq;
  /** 命中坐标是否已是文档坐标（用整条文档做模板时为 true） */
  const mismatchInDocCoords = doc !== null && target.toDoc !== null;

  const pairMismatches = useMemo(() => {
    const map = new Map<string, { forward: PrimerMismatch | null; reverse: PrimerMismatch | null }>();
    if (result === null || mismatchTemplate.length === 0) {
      return map;
    }
    for (const pair of result.pairs) {
      const exclude = (start: number, end: number): { start: number; end: number } =>
        mismatchInDocCoords
          ? { start: target.toDoc!(start), end: target.toDoc!(end - 1) + 1 }
          : { start, end };
      map.set(pair.id, {
        forward: minPrimerMismatch(
          mismatchTemplate,
          pair.forward.sequence,
          exclude(pair.forward.start, pair.forward.end),
        ),
        reverse: minPrimerMismatch(
          mismatchTemplate,
          pair.reverse.sequence,
          exclude(pair.reverse.start, pair.reverse.end),
        ),
      });
    }
    return map;
  }, [result, mismatchTemplate, mismatchInDocCoords, target.toDoc]);

  /** 跳转到错配位置：整段高亮 + 错配碱基用不同底色标出 */
  const jumpToMismatch = (hit: PrimerMismatch | null): void => {
    if (hit === null) {
      return;
    }
    if (mismatchInDocCoords) {
      const start = hit.start;
      const end = hit.start + hit.length;
      setSelection({ start, end });
      setHighlight({ start, end }, 'feature');
      setMismatchBases(hit.mismatches);
      setTab('seq');
      return;
    }
    if (target.toDoc === null) {
      showToast({ message: t('primer.noDocMap') });
      return;
    }
    const start = target.toDoc(hit.start);
    const end = target.toDoc(hit.start + hit.length - 1) + 1;
    setSelection({ start, end });
    setHighlight({ start, end }, 'feature');
    setMismatchBases(hit.mismatches.map((p) => target.toDoc!(p)));
    setTab('seq');
  };

  const cardSx = {
    p: 1.5,
    borderRadius: 2,
    bgcolor: tokens.bg.surface,
    border: `1px solid ${tokens.border}`,
  } as const;

  const modeCard = (value: AmpliconMode, title: string, desc: string): JSX.Element => {
    const active = mode === value;
    return (
      <Box
        key={value}
        onClick={() => setMode(value)}
        sx={{
          flex: '1 1 0',
          minWidth: 0,
          p: 1.25,
          borderRadius: 2,
          cursor: 'pointer',
          border: `1.5px solid ${active ? tokens.primary : tokens.border}`,
          bgcolor: active ? tokens.bg.surfaceAlt : tokens.bg.surface,
        }}
      >
        <Typography sx={{ fontSize: 13, fontWeight: 700, color: active ? tokens.primary : tokens.text.primary }}>
          {title}
        </Typography>
        <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 0.25 }}>{desc}</Typography>
      </Box>
    );
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
      <TopBar title={t('primer.title')} onBack={() => void back()} />

      <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', px: 2, pb: 3 }}>
        {/* 1. 待扩增序列 */}
        <Box sx={{ ...cardSx, mt: 1.5 }}>
          <Typography sx={{ fontSize: 13, fontWeight: 600, mb: 0.75 }}>{t('primer.targetTitle')}</Typography>
          <TextField
            fullWidth
            multiline
            minRows={3}
            maxRows={6}
            value={rawPasted}
            onChange={(event) => setRawPasted(event.target.value)}
            placeholder={t('primer.targetPlaceholder')}
            inputProps={{ spellCheck: false }}
            sx={{ '& textarea': { fontFamily: 'var(--gp-font-mono)', fontSize: 12, lineHeight: 1.5 } }}
          />
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1, flexWrap: 'wrap' }}>
            <Chip
              size="small"
              label={`${pasted.length > 0 ? t('primer.targetPasted') : targetLabel} · ${formatLength(target.seq.length)}`}
              sx={{ height: 24, fontSize: 11 }}
            />
            {pasted.length > 0 && (
              <Button size="small" onClick={() => setRawPasted('')} sx={{ minHeight: 32, fontSize: 12 }}>
                {t('primer.clearPaste')}
              </Button>
            )}
            {doc !== null && primerRegion !== null && (
              <Button size="small" onClick={fillSelection} sx={{ minHeight: 32, fontSize: 12 }}>
                {t('primer.fillSelection')}
              </Button>
            )}
          </Box>
        </Box>

        {/* 2. 引物参数 */}
        <Box sx={{ ...cardSx, mt: 1.5 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{t('settings.primerParams')}</Typography>
            <Box sx={{ flex: '1 1 auto' }} />
            <Button
              size="small"
              onClick={resetPrimerParams}
              sx={{ minHeight: 32, fontSize: 12, color: tokens.text.secondary }}
            >
              {t('primer.paramsReset')}
            </Button>
          </Box>
          <RangeSliderField
            label={t('primer.len')}
            value={[params.lenMin, params.lenMax]}
            min={6}
            max={60}
            unit="bp"
            hint={`${params.lenMin}–${params.lenMax} bp`}
            onChange={([lenMin, lenMax]) => setPrimerParams({ lenMin, lenMax })}
          />
          <RangeSliderField
            label={t('primer.tm')}
            value={[params.tmMin, params.tmMax]}
            min={20}
            max={100}
            unit="℃"
            hint={`${params.tmMin}–${params.tmMax} ℃`}
            onChange={([tmMin, tmMax]) => setPrimerParams({ tmMin, tmMax })}
          />
          <RangeSliderField
            label={t('primer.gc')}
            value={[params.gcMin, params.gcMax]}
            min={0}
            max={100}
            unit="%"
            hint={`${params.gcMin}–${params.gcMax} %`}
            onChange={([gcMin, gcMax]) => setPrimerParams({ gcMin, gcMax })}
          />
          <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 0.5 }}>
            {t('primer.strict')}
          </Typography>
        </Box>

        {/* 3. 扩增模式 */}
        <Box sx={{ ...cardSx, mt: 1.5 }}>
          <Typography sx={{ fontSize: 13, fontWeight: 600, mb: 0.75 }}>{t('primer.modeTitle')}</Typography>
          <Box sx={{ display: 'flex', gap: 1 }}>
            {modeCard('full', t('primer.modeFull'), t('primer.modeFullDesc'))}
            {modeCard('internal', t('primer.modeInternal'), t('primer.modeInternalDesc'))}
          </Box>
          {mode === 'internal' && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 1.25 }}>
              <Typography sx={{ fontSize: 13, color: tokens.text.secondary, flex: '0 0 auto' }}>
                {t('primer.internalLen')}
              </Typography>
              <TextField
                size="small"
                value={productText}
                onChange={(event) => setProductText(event.target.value)}
                placeholder={String(defaultProduct)}
                inputProps={{ inputMode: 'numeric' }}
                sx={{ width: 110, '& input': { fontSize: 13, py: 0.75 } }}
              />
              <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>bp</Typography>
              <Typography sx={{ fontSize: 11, color: tokens.text.secondary, ml: 'auto' }}>
                {t('primer.internalLenHint', { min: 40, max: target.seq.length })}
              </Typography>
            </Box>
          )}
        </Box>

        {/* 4. 设计按钮 */}
        <Button
          variant="contained"
          fullWidth
          startIcon={<DesignServicesIcon />}
          onClick={() => runDesign()}
          sx={{ mt: 1.5, minHeight: 48, fontSize: 14 }}
        >
          {t('primer.design')}
        </Button>

        {/* 5. 结果 */}
        {result !== null && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 2, mb: 0.5 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
              {t('primer.candidates', { n: pairs.length })}
            </Typography>
            <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
              {`${result.elapsedMs.toFixed(0)} ms · ${t(
                mode === 'full' ? 'primer.modeFull' : 'primer.modeInternal',
              )} · ${t('primer.productSize', { n: result.productLength })}`}
            </Typography>
          </Box>
        )}

        {noResult && (
          <Box sx={{ ...cardSx, mt: 1 }}>
            <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{t('primer.none')}</Typography>
            <Typography sx={{ fontSize: 12, color: tokens.text.secondary, mt: 0.5 }}>
              {t('primer.relaxHint')}
            </Typography>
            <Button variant="contained" sx={{ mt: 1.5, minHeight: 44 }} onClick={relax}>
              {t('primer.relax')}
            </Button>
          </Box>
        )}

        {pairs.map((pair, index) => (
          <Box key={pair.id} sx={{ ...cardSx, mt: 1.5 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography sx={{ fontSize: 13, fontWeight: 700 }}>
                {`${index + 1}. ${t('primer.score')} ${pair.score}`}
              </Typography>
              <Box sx={{ flex: '1 1 auto' }} />
              <Chip
                size="small"
                label={t('primer.productSize', { n: pair.productSize })}
                sx={{ height: 24, fontSize: 11 }}
              />
            </Box>

            <Box sx={{ mt: 1 }}>
              <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
                {`${pairNames(pair)[0]} · ${pair.forward.len} bp · ${t('primer.tmF')} ${pair.forward.tm} ℃ · GC ${pair.forward.gc}%`}
              </Typography>
              <Typography
                sx={{
                  fontSize: 12,
                  fontFamily: 'var(--gp-font-mono)',
                  wordBreak: 'break-all',
                  color: tokens.primerMark,
                }}
              >
                {pair.forward.sequence}
              </Typography>
            </Box>

            <Box sx={{ mt: 1 }}>
              <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
                {`${pairNames(pair)[1]} · ${pair.reverse.len} bp · ${t('primer.tmR')} ${pair.reverse.tm} ℃ · GC ${pair.reverse.gc}%`}
              </Typography>
              <Typography
                sx={{
                  fontSize: 12,
                  fontFamily: 'var(--gp-font-mono)',
                  wordBreak: 'break-all',
                  color: tokens.primerMark,
                }}
              >
                {pair.reverse.sequence}
              </Typography>
            </Box>

            <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 0.5 }}>
              {target.toDoc === null
                ? `${t('common.position')} ${pair.productStart + 1}–${pair.productEnd} · ${formatLength(pair.productSize)} · ${t('primer.tmDelta')} ${pair.tmDelta} ℃`
                : `${formatRange(
                    {
                      start: target.toDoc(pair.productStart),
                      end: target.toDoc(pair.productEnd - 1) + 1,
                    },
                    doc?.seqLength ?? target.seq.length,
                    doc?.topology ?? 'linear',
                  )} · ${formatLength(pair.productSize)} · ${t('primer.tmDelta')} ${pair.tmDelta} ℃`}
            </Typography>

            {(() => {
              const mismatch = pairMismatches.get(pair.id);
              if (mismatch === undefined) {
                return null;
              }
              const forward = mismatch.forward;
              const reverse = mismatch.reverse;
              const best =
                forward === null ? reverse : reverse === null ? forward : reverse.distance < forward.distance ? reverse : forward;
              return (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mt: 0.5, flexWrap: 'wrap' }}>
                  <Typography
                    sx={{
                      fontSize: 11,
                      color: best !== null && best.distance === 0 ? tokens.warning : tokens.text.secondary,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {`${gpT('gp.primer.mismatch', '最小错配', 'Min mismatch')} · F ${forward?.distance ?? '—'} / R ${reverse?.distance ?? '—'}`}
                  </Typography>
                  {best !== null && (
                    <ButtonBase
                      onClick={() => jumpToMismatch(best)}
                      sx={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: tokens.primary,
                        px: 0.75,
                        py: 0.25,
                        borderRadius: 1,
                        border: `1px solid ${tokens.primary}`,
                      }}
                    >
                      {gpT('gp.primer.mismatchJump', '查看错配位置', 'View mismatch')}
                    </ButtonBase>
                  )}
                </Box>
              );
            })()}

            {pair.warnings.length > 0 && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.75 }}>
                {Array.from(new Set(pair.warnings)).map((warning) => (
                  <Chip
                    key={warning}
                    size="small"
                    label={t(WARNING_KEYS[warning])}
                    sx={{ height: 22, fontSize: 10 }}
                  />
                ))}
              </Box>
            )}

            <Box sx={{ display: 'flex', gap: 1, mt: 1.25, flexWrap: 'wrap' }}>
              <Button
                variant="contained"
                startIcon={<SaveIcon fontSize="small" />}
                onClick={() => openSave(pair)}
                sx={{ minHeight: 44, fontSize: 13, flex: '1 1 100px' }}
              >
                {t('primer.saveHistory')}
              </Button>
              <Button
                variant="outlined"
                startIcon={<ContentCopyIcon fontSize="small" />}
                onClick={() => copyPair(pair)}
                sx={{ minHeight: 44, fontSize: 13, flex: '0 1 auto' }}
              >
                {t('common.copy')}
              </Button>
              {target.toDoc !== null && (
                <>
                  <Button
                    variant="outlined"
                    onClick={() => writePair(pair)}
                    sx={{ minHeight: 44, fontSize: 12, flex: '0 1 auto' }}
                  >
                    {t('primer.write')}
                  </Button>
                  <Button
                    variant="outlined"
                    onClick={() => jumpTo(pair)}
                    sx={{ minHeight: 44, fontSize: 12, flex: '0 1 auto' }}
                  >
                    {t('primer.jump')}
                  </Button>
                </>
              )}
            </Box>
          </Box>
        ))}

        {/* 6. 历史记录 */}
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mt: 2.5, mb: 0.75, flexWrap: 'wrap' }}>
          <HistoryIcon
            sx={{ fontSize: 18, color: historyEntries.length > 0 ? tokens.primary : tokens.text.secondary }}
          />
          <Typography sx={{ fontSize: 13, fontWeight: 600 }}>
            {t('primer.history')}
          </Typography>
          <Chip size="small" label={historyEntries.length} sx={{ height: 20, fontSize: 11 }} />
          <Box sx={{ flex: '1 1 auto' }} />
          {historyEntries.length > 0 && !historySelectMode && (
            <Button size="small" onClick={copyAll} sx={{ minHeight: 32, fontSize: 12 }}>
              {t('primer.copyAll')}
            </Button>
          )}
          {historySelectMode && (
            <>
              <Button size="small" onClick={toggleHistoryAll} sx={{ minHeight: 32, fontSize: 12 }}>
                {historyAllSelected ? t('primer.unselectAll') : t('primer.selectAll')}
              </Button>
              <Button
                size="small"
                onClick={invertHistorySelection}
                sx={{ minHeight: 32, fontSize: 12 }}
              >
                {gpT('gp.map.invert', '反选', 'Invert')}
              </Button>
              <Button
                size="small"
                onClick={copySelectedHistory}
                disabled={historySelected.length === 0}
                sx={{ minHeight: 32, fontSize: 12 }}
              >
                {t('primer.copySelected')}
              </Button>
              <Button
                size="small"
                color="error"
                onClick={deleteSelectedHistory}
                disabled={historySelected.length === 0}
                sx={{ minHeight: 32, fontSize: 12 }}
              >
                {t('primer.deleteSelected')}
              </Button>
              <Button size="small" onClick={exitHistorySelect} sx={{ minHeight: 32, fontSize: 12 }}>
                {t('common.done')}
              </Button>
            </>
          )}
        </Box>

        {historySelectMode && (
          <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mb: 0.5 }}>
            {t('primer.selectedCount', { n: historySelected.length })}
          </Typography>
        )}
        {!historySelectMode && historyEntries.length > 0 && (
          <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary, mb: 0.5 }}>
            {t('primer.selectHint')}
          </Typography>
        )}

        {historyEntries.length === 0 && (
          <Typography sx={{ fontSize: 12, color: tokens.text.secondary, py: 1 }}>
            {t('primer.historyEmpty')}
          </Typography>
        )}

        {historyEntries.map((entry) => {
          const picked = historySelected.includes(entry.id);
          return (
          <Box
            key={entry.id}
            onPointerDown={(event) => {
              if (event.pointerType === 'mouse' && event.button !== 0) {
                return;
              }
              pressLongFiredRef.current = false;
              clearPressTimer();
              pressStartRef.current = { x: event.clientX, y: event.clientY };
              pressTimerRef.current = window.setTimeout(() => {
                pressTimerRef.current = 0;
                pressLongFiredRef.current = true;
                beginHistorySelect(entry.id);
              }, 500);
            }}
            onPointerMove={(event) => {
              const start = pressStartRef.current;
              if (start === null) {
                return;
              }
              if (Math.abs(event.clientX - start.x) > 10 || Math.abs(event.clientY - start.y) > 10) {
                clearPressTimer();
              }
            }}
            onPointerUp={clearPressTimer}
            onPointerLeave={clearPressTimer}
            onPointerCancel={clearPressTimer}
            onContextMenu={(event) => {
              event.preventDefault();
              beginHistorySelect(entry.id);
            }}
            onClick={() => {
              if (pressLongFiredRef.current) {
                pressLongFiredRef.current = false;
                return;
              }
              if (historySelectMode) {
                toggleHistorySelected(entry.id);
              }
            }}
            sx={{
              ...cardSx,
              mt: 1,
              bgcolor: picked ? `${tokens.primary}14` : tokens.bg.surface,
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              {historySelectMode && (
                <Checkbox
                  size="small"
                  checked={picked}
                  onClick={(event) => event.stopPropagation()}
                  onPointerDown={(event) => event.stopPropagation()}
                  onChange={() => toggleHistorySelected(entry.id)}
                  sx={{ p: 0.25, ml: -0.75 }}
                />
              )}
              <Typography sx={{ fontSize: 13, fontWeight: 700 }}>
                {`${entry.forwardName} / ${entry.reverseName}`}
              </Typography>
              <Box sx={{ flex: '1 1 auto' }} />
              <Chip
                size="small"
                label={entry.mode === 'full' ? t('primer.modeFull') : t('primer.modeInternal')}
                sx={{ height: 22, fontSize: 10 }}
              />
            </Box>

            <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 0.5 }}>
              {`${new Date(entry.createdAt).toLocaleString()} · ${t('primer.score')} ${entry.score} · ${t(
                'primer.productSize',
                { n: entry.productSize },
              )} · ${t('primer.tmDelta')} ${entry.tmDelta} ℃`}
            </Typography>
            <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
              {`${t('primer.hist.params')} ${entry.params.lenMin}–${entry.params.lenMax} bp · ${entry.params.tmMin}–${entry.params.tmMax} ℃ · GC ${entry.params.gcMin}–${entry.params.gcMax}%`}
            </Typography>

            <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 0.75 }}>
              {`${entry.forwardName} · ${entry.forward.len} bp · Tm ${entry.forward.tm} ℃ · GC ${entry.forward.gc}% · ${t('common.position')} ${entry.forward.start + 1}–${entry.forward.end}`}
            </Typography>
            <Typography sx={{ fontSize: 12, fontFamily: 'var(--gp-font-mono)', wordBreak: 'break-all', color: tokens.primerMark }}>
              {entry.forward.sequence}
            </Typography>

            <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mt: 0.75 }}>
              {`${entry.reverseName} · ${entry.reverse.len} bp · Tm ${entry.reverse.tm} ℃ · GC ${entry.reverse.gc}% · ${t('common.position')} ${entry.reverse.start + 1}–${entry.reverse.end}`}
            </Typography>
            <Typography sx={{ fontSize: 12, fontFamily: 'var(--gp-font-mono)', wordBreak: 'break-all', color: tokens.primerMark }}>
              {entry.reverse.sequence}
            </Typography>

            {entry.warnings.length > 0 && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mt: 0.75 }}>
                {Array.from(new Set(entry.warnings)).map((warning) => (
                  <Chip
                    key={warning}
                    size="small"
                    label={t(WARNING_KEYS[warning])}
                    sx={{ height: 22, fontSize: 10 }}
                  />
                ))}
              </Box>
            )}

            {!historySelectMode && (
              <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
                <Button
                  variant="outlined"
                  fullWidth
                  startIcon={<ContentCopyIcon fontSize="small" />}
                  onClick={() => copyEntry(entry)}
                  sx={{ minHeight: 40, fontSize: 12 }}
                >
                  {t('common.copy')}
                </Button>
                <Button
                  variant="outlined"
                  color="error"
                  startIcon={<DeleteOutlineIcon fontSize="small" />}
                  onClick={() => {
                    removeHistory(entry.id);
                    showToast({ message: t('common.delete') });
                  }}
                  sx={{ minHeight: 40, fontSize: 12, flex: '0 0 auto' }}
                >
                  {t('common.delete')}
                </Button>
              </Box>
            )}
          </Box>
          );
        })}
      </Box>

      <Dialog open={saveTarget !== null} onClose={() => setSaveTarget(null)} fullWidth maxWidth="xs">
        <DialogTitle>{t('primer.saveTitle')}</DialogTitle>
        <DialogContent>
          <TextField
            fullWidth
            size="small"
            label={t('primer.fwdName')}
            value={fName}
            onChange={(event) => setFName(event.target.value)}
            sx={{ mt: 1 }}
          />
          <TextField
            fullWidth
            size="small"
            label={t('primer.revName')}
            value={rName}
            onChange={(event) => setRName(event.target.value)}
            sx={{ mt: 1.5 }}
          />
          {saveTarget !== null && (
            <Box sx={{ mt: 1.5 }}>
              <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
                {`${saveTarget.forward.len + saveTarget.reverse.len} bp · ${t('primer.productSize', { n: saveTarget.productSize })} · ${t('primer.score')} ${saveTarget.score}`}
              </Typography>
              <Typography
                sx={{ fontSize: 11, fontFamily: 'var(--gp-font-mono)', wordBreak: 'break-all', color: tokens.primerMark }}
              >
                {saveTarget.forward.sequence}
              </Typography>
              <Typography
                sx={{ fontSize: 11, fontFamily: 'var(--gp-font-mono)', wordBreak: 'break-all', color: tokens.primerMark }}
              >
                {saveTarget.reverse.sequence}
              </Typography>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setSaveTarget(null)}>{t('common.cancel')}</Button>
          <Button variant="contained" onClick={confirmSave}>
            {t('common.save')}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

export default PrimerPage;
