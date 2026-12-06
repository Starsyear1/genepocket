/**
 * 酶切分析页（PRD §5.3 线框图 / T14）。
 *
 * - 全部按单酶显示：按位点数排序，0 位点可隐藏，搜索不区分大小写；
 *   搜索框输入纯数字（如 2）则按位点数筛选（与「酶切显示」搜索一致）。
 * - 点击酶 → 位点详情；长按酶 → 酶切反应表（片段 / 切酶 / 突出端）。
 * - 「管理」进入多选，勾选多个酶后同样是酶切反应表（组合酶切）。
 * - 底物坐标 → 序列页定位；反应表每行 → 框选片段并强制显示 / 加粗切酶。
 * - 反应表可保存到当前序列文档，顶栏「酶切记录」随时查看 / 删除。
 */
import HistoryIcon from '@mui/icons-material/History';
import SearchIcon from '@mui/icons-material/Search';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Chip from '@mui/material/Chip';
import InputAdornment from '@mui/material/InputAdornment';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';

import { cutSiteText } from '../../core/cutSiteText';
import { vendorsForLibs } from '../../core/enzymeFilter';
import { formatLength } from '../../core/format';
import { getEnzymeSet, searchEnzymes } from '../../data/enzymes';
import { vendorReactionPrices } from '../../data/enzymeVendors';
import { t } from '../../i18n';
import { gpT } from '../../i18n/gp';
import { useAnalysisStore } from '../../store/analysisStore';
import { useDocStore } from '../../store/docStore';
import { commonEnzymeNames, useEnzymeCommonStore } from '../../store/enzymeCommonStore';
import { useEnzymeDisplayStore } from '../../store/enzymeDisplayStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import EmptyState from '../components/EmptyState';
import SegmentedControl from '../components/SegmentedControl';
import TopBar from '../components/TopBar';
import VirtualList from '../components/VirtualList';
import EnzymeSiteSheet from '../dialogs/EnzymeSiteSheet';
import EnzymeDigestSheet, {
  EnzymeDigestRecordsSheet,
} from '../dialogs/EnzymeDigestSheet';
import type { Enzyme, EnzymeSite, Range, SavedDigest } from '../../types';

interface SingleRow {
  enzyme: Enzyme;
  sites: EnzymeSite[];
}

/** 供应商短名（价格标注用） */
function vendorShortName(vendor: 'NEB' | 'Thermo' | 'Takara' | 'Yugong'): string {
  return vendor === 'Yugong' ? gpT('gp.vendor.yugongShort', '愚公', 'Yugong') : vendor;
}

/** 单次反应价格：最多两位小数并去掉多余的 0（¥29 / ¥4.01） */
function formatReactionPrice(value: number): string {
  return `¥${Number(value.toFixed(2))}`;
}

/** 长按阈值（ms） */
const LONG_PRESS_MS = 480;
/** 移动超过该距离视为滚动，取消长按 */
const LONG_PRESS_SLOP = 9;

interface RowLongPress {
  begin: (name: string, event: ReactPointerEvent<HTMLElement>) => void;
  move: (event: ReactPointerEvent<HTMLElement>) => void;
  end: () => void;
  cancel: () => void;
  /** 长按已触发时吞掉随后的 click */
  consume: (name: string) => boolean;
}

/** 酶列表行长按识别（与图谱标签长按同一套阈值） */
function useEnzymeRowLongPress(onLongPress: (name: string) => void): RowLongPress {
  const pressRef = useRef<{ name: string; x: number; y: number; fired: boolean } | null>(null);
  const timerRef = useRef<number | null>(null);
  const suppressRef = useRef<string | null>(null);
  const callbackRef = useRef(onLongPress);
  callbackRef.current = onLongPress;

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => clearTimer, [clearTimer]);

  const begin = useCallback(
    (name: string, event: ReactPointerEvent<HTMLElement>): void => {
      if (event.pointerType === 'mouse' && event.button !== 0) {
        return;
      }
      clearTimer();
      pressRef.current = { name, x: event.clientX, y: event.clientY, fired: false };
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const press = pressRef.current;
        if (press === null) {
          return;
        }
        press.fired = true;
        suppressRef.current = press.name;
        callbackRef.current(press.name);
      }, LONG_PRESS_MS);
    },
    [clearTimer],
  );

  const move = useCallback(
    (event: ReactPointerEvent<HTMLElement>): void => {
      const press = pressRef.current;
      if (press === null || press.fired) {
        return;
      }
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) >= LONG_PRESS_SLOP) {
        clearTimer();
        pressRef.current = null;
      }
    },
    [clearTimer],
  );

  const end = useCallback((): void => {
    const press = pressRef.current;
    clearTimer();
    pressRef.current = null;
    if (press?.fired === true) {
      // click 在 pointerup 之后同步触发，下一轮事件循环再解除抑制
      window.setTimeout(() => {
        suppressRef.current = null;
      }, 0);
    }
  }, [clearTimer]);

  const cancel = useCallback((): void => {
    clearTimer();
    pressRef.current = null;
    suppressRef.current = null;
  }, [clearTimer]);

  const consume = useCallback((name: string): boolean => {
    if (suppressRef.current === name) {
      suppressRef.current = null;
      return true;
    }
    return false;
  }, []);

  return { begin, move, end, cancel, consume };
}

/** 两个酶组合是否相同（忽略顺序 / 大小写） */
function sameEnzymeSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  const left = a.map((name) => name.toUpperCase()).sort();
  const right = b.map((name) => name.toUpperCase()).sort();
  return left.every((name, index) => name === right[index]);
}

/** 酶切分析页 */
export function EnzymePage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);

  const doc = useDocStore((state) => state.current);
  const addDigest = useDocStore((state) => state.addDigest);
  const removeDigest = useDocStore((state) => state.removeDigest);
  const back = useUiStore((state) => state.back);
  const setTab = useUiStore((state) => state.setTab);
  const setSelection = useUiStore((state) => state.setSelection);
  const setHighlight = useUiStore((state) => state.setHighlight);
  const focusEnzymes = useUiStore((state) => state.focusEnzymes);
  const setSeqView = useUiStore((state) => state.setSeqView);
  const showToast = useUiStore((state) => state.showToast);

  const enzymeSet = useAnalysisStore((state) => state.enzymeSet);
  const myEnzymes = useAnalysisStore((state) => state.myEnzymes);
  const enzymeQuery = useAnalysisStore((state) => state.enzymeQuery);
  const hideZeroSites = useAnalysisStore((state) => state.hideZeroSites);
  const selectedEnzymes = useAnalysisStore((state) => state.selectedEnzymes);
  const sitesByEnzyme = useAnalysisStore((state) => state.sitesByEnzyme);
  const siteTotals = useAnalysisStore((state) => state.siteTotals);
  const ensureSites = useAnalysisStore((state) => state.ensureSites);
  const setEnzymeQuery = useAnalysisStore((state) => state.setEnzymeQuery);
  const setEnzymeSet = useAnalysisStore((state) => state.setEnzymeSet);
  const setHideZeroSites = useAnalysisStore((state) => state.setHideZeroSites);
  const toggleSelectedEnzyme = useAnalysisStore((state) => state.toggleSelectedEnzyme);

  /** 常用酶（可在 设置 → 酶库数据管理 用五角星增删） */
  const commonCustom = useEnzymeCommonStore((state) => state.custom);
  const commonNames = useMemo(() => commonEnzymeNames(commonCustom), [commonCustom]);

  const [sheetName, setSheetName] = useState<string | null>(null);
  const [manageMode, setManageMode] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  /** 反应表里参与的酶；null = 关闭 */
  const [digestNames, setDigestNames] = useState<string[] | null>(null);
  const [recordsOpen, setRecordsOpen] = useState(false);

  const longPress = useEnzymeRowLongPress((name) => setDigestNames([name]));

  useEffect(() => {
    if (doc !== null) {
      void ensureSites();
    }
  }, [doc?.id, doc?.updatedAt, ensureSites]);

  /** 已归档（隐藏）的酶：列表里不出现，可在 设置 → 酶库数据管理 恢复 */
  const archivedEnzymes = useEnzymeDisplayStore((state) => state.archived);
  /** 当前酶池勾选的供应商：未勾选的品牌不显示、也不参与最低价 */
  const libs = useEnzymeDisplayStore((state) => state.libs);
  const allowedVendors = useMemo(() => vendorsForLibs(libs), [libs]);

  const pool = useMemo(
    () =>
      getEnzymeSet(enzymeSet, myEnzymes, enzymeSet === 'common' ? commonNames : undefined).filter(
        (enzyme) => !archivedEnzymes.includes(enzyme.name.toUpperCase()),
      ),
    [enzymeSet, myEnzymes, archivedEnzymes, commonNames],
  );

  /** 纯数字搜索 = 按位点数筛选（与酶切显示设置一致） */
  const queryText = enzymeQuery.trim();
  const countFilter = /^\d+$/.test(queryText) ? Number(queryText) : null;

  const matched = useMemo(() => {
    if (countFilter !== null) {
      return pool.filter((enzyme) => (siteTotals[enzyme.name] ?? 0) === countFilter);
    }
    return searchEnzymes(enzymeQuery, pool);
  }, [enzymeQuery, pool, countFilter, siteTotals]);

  const singleRows = useMemo<SingleRow[]>(() => {
    const rows = matched.map((enzyme) => ({
      enzyme,
      sites: sitesByEnzyme[enzyme.name] ?? [],
    }));
    return rows
      .filter((row) => (hideZeroSites ? row.sites.length > 0 : true))
      .sort(
        (a, b) => b.sites.length - a.sites.length || a.enzyme.name.localeCompare(b.enzyme.name),
      );
  }, [matched, sitesByEnzyme, hideZeroSites]);

  if (doc === null) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
        <TopBar title={t('enzyme.title')} onBack={() => void back()} />
        <Box sx={{ flex: '1 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <EmptyState
            icon={<SearchIcon />}
            title={t('enzyme.empty.title')}
            message={t('enzyme.empty.body')}
            actionLabel={t('seq.openFile')}
            onAction={() => setTab('files')}
          />
        </Box>
      </Box>
    );
  }

  const jumpTo = (base: number): void => {
    setSelection({ start: base, end: Math.min(doc.seqLength, base + 1) });
    setHighlight({ start: base, end: Math.min(doc.seqLength, base + 1) }, 'enzyme');
    setTab('seq');
  };

  const togglePick = (name: string): void => {
    setPicked((current) =>
      current.includes(name) ? current.filter((item) => item !== name) : [...current, name],
    );
  };

  const toggleManage = (): void => {
    setManageMode((current) => {
      if (current) {
        setPicked([]);
      }
      return !current;
    });
  };

  const sheetSites = sheetName === null ? [] : sitesByEnzyme[sheetName] ?? [];
  const digests = doc.digests ?? [];
  const digestSaved =
    digestNames !== null && digests.some((digest) => sameEnzymeSet(digest.enzymes, digestNames));

  const saveDigest = (): void => {
    if (digestNames === null) {
      return;
    }
    addDigest(digestNames);
    showToast({ message: t('enzyme.digestSaveDone') });
  };

  /** 反应表「跳到序列」：框选片段，并强制显示 / 加粗参与反应的酶 */
  const jumpDigest = (range: Range, names: readonly string[]): void => {
    setDigestNames(null);
    setRecordsOpen(false);
    if (!useUiStore.getState().settings.seqView.showEnzymeTrack) {
      setSeqView({ showEnzymeTrack: true });
    }
    setTab('seq');
    focusEnzymes(range, names);
  };

  const confirmDeleteDigest = (digest: SavedDigest): void => {
    useUiStore.getState().openConfirm({
      title: t('enzyme.recordsDelete'),
      body: t('enzyme.recordsDeleteBody', { names: digest.enzymes.join(' + ') }),
      confirmLabel: t('common.delete'),
      destructive: true,
      onConfirm: () => {
        removeDigest(digest.id);
        showToast({ message: t('enzyme.recordsDeleted') });
      },
    });
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
      <TopBar
        title={t('enzyme.title')}
        subtitle={formatLength(doc.seqLength)}
        onBack={() => void back()}
        center={
          <Button
            size="small"
            variant="outlined"
            startIcon={<HistoryIcon sx={{ fontSize: 16 }} />}
            onClick={() => setRecordsOpen(true)}
            sx={{ minHeight: 32, px: 1, fontSize: 12, whiteSpace: 'nowrap' }}
          >
            {digests.length > 0 ? `${t('enzyme.records')} ${digests.length}` : t('enzyme.records')}
          </Button>
        }
      />

      {/* 筛选行 */}
      <Box
        sx={{
          flex: '0 0 auto',
          px: 1.5,
          pt: 1,
          pb: 0.5,
          bgcolor: tokens.bg.surface,
          borderBottom: `1px solid ${tokens.border}`,
        }}
      >
        <TextField
          fullWidth
          size="small"
          value={enzymeQuery}
          placeholder={t('enzyme.searchPlaceholder')}
          onChange={(event) => setEnzymeQuery(event.target.value)}
          inputProps={{ 'aria-label': t('enzyme.searchPlaceholder') }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <SearchIcon fontSize="small" />
              </InputAdornment>
            ),
          }}
        />
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 1, flexWrap: 'wrap' }}>
          <SegmentedControl<'common' | 'all'>
            compact
            options={[
              {
                value: 'common',
                label: t('enzyme.set.common', { n: getEnzymeSet('common', [], commonNames).length }),
              },
              { value: 'all', label: t('enzyme.set.all', { n: getEnzymeSet('all').length }) },
            ]}
            value={enzymeSet}
            onChange={(next) => {
              setEnzymeSet(next);
              useUiStore.getState().updateSettings({ enzymeSet: next });
            }}
            ariaLabel={t('settings.enzymeSet')}
          />
          <Chip
            size="small"
            label={t('enzyme.hideZero')}
            onClick={() => setHideZeroSites(!hideZeroSites)}
            color={hideZeroSites ? 'primary' : 'default'}
            variant={hideZeroSites ? 'filled' : 'outlined'}
            sx={{ height: 32, fontSize: 12 }}
          />
          <Box sx={{ flex: '1 1 auto' }} />
          <ButtonBase
            onClick={toggleManage}
            aria-pressed={manageMode}
            sx={{
              px: 1,
              minHeight: 30,
              borderRadius: '8px',
              color: manageMode ? tokens.primary : tokens.text.secondary,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {manageMode ? t('enzyme.manageDone') : t('enzyme.manage')}
          </ButtonBase>
        </Box>
        {manageMode && (
          <Typography sx={{ fontSize: 11, color: tokens.text.secondary, pb: 0.75 }}>
            {t('enzyme.selectedN', { n: picked.length })}
          </Typography>
        )}
      </Box>

      {/* 列表 */}
      <Box sx={{ flex: '1 1 auto', minHeight: 0 }}>
        {singleRows.length === 0 ? (
          <Typography sx={{ p: 3, textAlign: 'center', fontSize: 13, color: tokens.text.secondary }}>
            {t('enzyme.noResult')}
          </Typography>
        ) : (
          <VirtualList
            items={singleRows}
            rowHeight={64}
            keyOf={(row) => row.enzyme.name}
            renderRow={(row) => {
              const count = row.sites.length;
              const total = siteTotals[row.enzyme.name] ?? count;
              // 被上限截断时显示 500+，避免用户把「很多」误读成「正好 500」
              const countLabel = total > count ? `${count}+` : String(count);
              const checked = picked.includes(row.enzyme.name);
              return (
                <ButtonBase
                  onPointerDown={(event) => longPress.begin(row.enzyme.name, event)}
                  onPointerMove={longPress.move}
                  onPointerUp={longPress.end}
                  onPointerCancel={longPress.cancel}
                  onContextMenu={(event) => event.preventDefault()}
                  onClick={() => {
                    if (longPress.consume(row.enzyme.name)) {
                      return;
                    }
                    if (manageMode) {
                      togglePick(row.enzyme.name);
                      return;
                    }
                    setSheetName(row.enzyme.name);
                  }}
                  sx={{
                    width: '100%',
                    height: '100%',
                    px: 1.5,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                    borderBottom: `1px solid ${tokens.border}`,
                    opacity: count === 0 ? 0.45 : 1,
                    justifyContent: 'flex-start',
                    bgcolor: manageMode && checked ? tokens.bg.surfaceAlt : 'transparent',
                  }}
                >
                  {manageMode && (
                    <Checkbox
                      size="small"
                      checked={checked}
                      tabIndex={-1}
                      onClick={(event) => event.stopPropagation()}
                      onChange={() => togglePick(row.enzyme.name)}
                      sx={{ p: 0.5, ml: -0.5 }}
                    />
                  )}
                  <Box sx={{ flex: '0 0 88px', textAlign: 'center' }}>
                    <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{row.enzyme.name}</Typography>
                  </Box>
                  <Box sx={{ flex: '0 0 44px', textAlign: 'center' }}>
                    <Typography sx={{ fontSize: 15, fontWeight: 700 }}>{countLabel}</Typography>
                    <Typography sx={{ fontSize: 10, color: tokens.text.secondary }}>
                      {t('enzyme.sites')}
                    </Typography>
                  </Box>
                  {/* 双链切割位点：上链 ↓ / 下链 ↑，一律左对齐；IIS 酶用 N 标出序列外切口 */}
                  <Box sx={{ flex: '1 1 auto', minWidth: 0, pl: 0.5, textAlign: 'left' }}>
                    {(() => {
                      const lines = cutSiteText(row.enzyme);
                      return (
                        <>
                          <Typography
                            noWrap
                            sx={{
                              fontSize: 10.5,
                              lineHeight: 1.35,
                              color: tokens.text.secondary,
                              fontFamily: 'var(--gp-font-mono)',
                            }}
                          >
                            {lines.top}
                          </Typography>
                          <Typography
                            noWrap
                            sx={{
                              fontSize: 10.5,
                              lineHeight: 1.35,
                              color: tokens.text.secondary,
                              fontFamily: 'var(--gp-font-mono)',
                            }}
                          >
                            {lines.bottom}
                          </Typography>
                        </>
                      );
                    })()}
                  </Box>
                  {/* 右侧：各供应商最低单次反应价（低价在前） */}
                  <Box sx={{ flex: '0 0 auto', textAlign: 'center', pl: 0.75 }}>
                    {vendorReactionPrices(row.enzyme.name)
                      .filter(
                        (item) =>
                          allowedVendors === null || allowedVendors.includes(item.vendor),
                      )
                      .slice(0, 4)
                      .map((item) => (
                        <Typography
                          key={item.vendor}
                          noWrap
                          sx={{ fontSize: 9.5, lineHeight: 1.45, color: tokens.text.secondary }}
                        >
                          <Box component="span" sx={{ fontWeight: 700 }}>
                            {vendorShortName(item.vendor)}
                          </Box>
                          <Box
                            component="span"
                            sx={{
                              ml: 0.4,
                              fontFamily: 'var(--gp-font-mono)',
                              color: tokens.text.primary,
                            }}
                          >
                            {formatReactionPrice(item.price)}
                          </Box>
                        </Typography>
                      ))}
                  </Box>
                </ButtonBase>
              );
            }}
          />
        )}
      </Box>

      {manageMode && (
        <Box
          sx={{
            flex: '0 0 auto',
            px: 1.5,
            py: 0.75,
            bgcolor: tokens.bg.surface,
            borderTop: `1px solid ${tokens.border}`,
          }}
        >
          <Button
            fullWidth
            variant="contained"
            disabled={picked.length === 0}
            onClick={() => {
              setDigestNames([...picked]);
              setManageMode(false);
              setPicked([]);
            }}
            sx={{ minHeight: 44 }}
          >
            {t('enzyme.digestAction', { n: picked.length })}
          </Button>
        </Box>
      )}

      <EnzymeSiteSheet
        open={sheetName !== null}
        enzymeName={sheetName}
        sites={sheetSites}
        seqLength={doc.seqLength}
        showOnTrack={sheetName !== null && selectedEnzymes.includes(sheetName)}
        onToggleTrack={() => {
          if (sheetName !== null) {
            toggleSelectedEnzyme(sheetName);
          }
        }}
        onClose={() => setSheetName(null)}
        onJump={(base) => {
          setSheetName(null);
          jumpTo(base);
        }}
      />

      <EnzymeDigestSheet
        open={digestNames !== null}
        enzymeNames={digestNames ?? []}
        doc={doc}
        sitesByEnzyme={sitesByEnzyme}
        saved={digestSaved}
        onClose={() => setDigestNames(null)}
        onSave={saveDigest}
        onJump={jumpDigest}
      />

      <EnzymeDigestRecordsSheet
        open={recordsOpen}
        digests={digests}
        doc={doc}
        sitesByEnzyme={sitesByEnzyme}
        onClose={() => setRecordsOpen(false)}
        onOpen={(digest) => {
          setRecordsOpen(false);
          setDigestNames(digest.enzymes);
        }}
        onDelete={confirmDeleteDigest}
      />
    </Box>
  );
}

export default EnzymePage;
