/**
 * 酶切显示设置浮层。
 *
 * 分区（自上而下）：
 *   a) 当前酶池：多选；勾「全部」= 所有内切酶；勾「常用酶」= 五角星名单。
 *      两者都是整池模式，勾选后其余选项灰度不可改；无全选/全不选
 *   b) 筛选方案：多选；勾「所有酶」= 其余选项灰度不可改；无全选/全不选
 *   c) 手动显示：开关（说明收进 i 图标）
 *   d) 酶显示列表：自动模式下为酶池 ∩ 筛选方案的结果，全部灰度只读；
 *      打开手动显示后解除灰度，可逐个勾选 / 全选 / 反选 / 全不选
 *   e) 图谱区 / 序列区显示开关 + 全部显示 / 全部隐藏
 *   f) 限制酶库入口 → 分析页的酶切分析子页
 *
 * 全部状态读写 useEnzymeDisplayStore（localStorage 持久化），图谱页与序列页同步。
 */
import ArrowForwardIosIcon from '@mui/icons-material/ArrowForwardIos';
import BiotechIcon from '@mui/icons-material/Biotech';
import CheckIcon from '@mui/icons-material/Check';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import SearchIcon from '@mui/icons-material/Search';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import InputAdornment from '@mui/material/InputAdornment';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useMemo, useState } from 'react';

import { ENZYMES } from '../../../data/enzymes';
import { gpT } from '../../../i18n/gp';
import { useAnalysisStore } from '../../../store/analysisStore';
import { useDocStore } from '../../../store/docStore';
import { commonEnzymeNames, useEnzymeCommonStore } from '../../../store/enzymeCommonStore';
import { useEnzymeDisplayStore } from '../../../store/enzymeDisplayStore';
import {
  goldenGateEnzymeNames,
  useEnzymeGoldenGateStore,
} from '../../../store/goldenGateStore';
import { useUiStore } from '../../../store/uiStore';
import {
  enzymeFilterOptions,
  enzymeIsVisible,
  enzymeLibOptions,
  libEnzymeCount,
} from '../../map/enzymeDisplay';
import { closeOverlay } from './actions';
import { GpMenuRow, GpSwitchRow, OverlayFrame, useGpPalette } from './ui';

/** 小号快捷按钮 */
function QuickButton(props: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
}): JSX.Element {
  const p = useGpPalette();
  const disabled = props.disabled === true;
  return (
    <ButtonBase
      disabled={disabled}
      onClick={props.onClick}
      sx={{
        flex: 1,
        minHeight: 32,
        borderRadius: '8px',
        border: `1px solid ${p.border}`,
        bgcolor: p.surface,
        color: disabled ? p.faint : p.text,
        fontSize: 12,
        fontWeight: 700,
      }}
    >
      {props.label}
    </ButtonBase>
  );
}

/** 复选行（disabled = 灰度且不可点） */
function CheckRow(props: {
  checked: boolean;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}): JSX.Element {
  const p = useGpPalette();
  const disabled = props.disabled === true;
  return (
    <Box
      component="button"
      type="button"
      disabled={disabled}
      onClick={disabled ? undefined : props.onClick}
      sx={{
        width: '100%',
        minHeight: 42,
        px: 1.25,
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        bgcolor: 'transparent',
        border: 'none',
        borderTop: `1px solid ${p.border}`,
        cursor: disabled ? 'default' : 'pointer',
        opacity: disabled ? 0.45 : 1,
        textAlign: 'left',
      }}
    >
      <Checkbox size="small" checked={props.checked} tabIndex={-1} disabled={disabled} sx={{ p: 0.5 }} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography sx={{ fontSize: 13, fontWeight: 600, color: p.text }}>
          {props.label}
        </Typography>
      </Box>
    </Box>
  );
}

/** 分区标题（说明文字收进 i 图标，点击展开/收起） */
function SectionHeader(props: {
  title: string;
  hint: string;
  right?: JSX.Element;
}): JSX.Element {
  const p = useGpPalette();
  const [open, setOpen] = useState(false);
  return (
    <Box sx={{ mb: 0.75 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.4 }}>
        <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: p.text }}>
          {props.title}
        </Typography>
        <Box
          component="button"
          type="button"
          aria-label={gpT('gp.enzdisp.hint', '说明', 'Help')}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          sx={{
            width: 22,
            height: 22,
            p: 0,
            border: 'none',
            bgcolor: 'transparent',
            color: open ? p.blue : p.faint,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flex: '0 0 auto',
          }}
        >
          <InfoOutlinedIcon sx={{ fontSize: 15 }} />
        </Box>
        {props.right !== undefined && <Box sx={{ ml: 'auto' }}>{props.right}</Box>}
      </Box>
      {open && (
        <Typography sx={{ fontSize: 11, color: p.sub, lineHeight: 1.55, mt: 0.5 }}>
          {props.hint}
        </Typography>
      )}
    </Box>
  );
}

/** 酶切显示设置浮层 */
export function EnzymeSettingsOverlay(): JSX.Element {
  const p = useGpPalette();
  const doc = useDocStore((s) => s.current);
  const libs = useEnzymeDisplayStore((s) => s.libs);
  const filters = useEnzymeDisplayStore((s) => s.filters);
  const priceMax = useEnzymeDisplayStore((s) => s.priceMax);
  const manualMode = useEnzymeDisplayStore((s) => s.manualMode);
  const manualSelected = useEnzymeDisplayStore((s) => s.manualSelected);
  const custom = useEnzymeDisplayStore((s) => s.custom);
  const archived = useEnzymeDisplayStore((s) => s.archived);
  const commonCustom = useEnzymeCommonStore((s) => s.custom);
  const goldenGateCustom = useEnzymeGoldenGateStore((s) => s.custom);
  const resetGoldenGate = useEnzymeGoldenGateStore((s) => s.reset);
  const showOnMap = useEnzymeDisplayStore((s) => s.showOnMap);
  const showOnSeq = useEnzymeDisplayStore((s) => s.showOnSeq);
  const toggleLib = useEnzymeDisplayStore((s) => s.toggleLib);
  const toggleFilter = useEnzymeDisplayStore((s) => s.toggleFilter);
  const setPriceMax = useEnzymeDisplayStore((s) => s.setPriceMax);
  const setManualMode = useEnzymeDisplayStore((s) => s.setManualMode);
  const setManualSelected = useEnzymeDisplayStore((s) => s.setManualSelected);
  const setManualSelection = useEnzymeDisplayStore((s) => s.setManualSelection);
  const setShowOnMap = useEnzymeDisplayStore((s) => s.setShowOnMap);
  const setShowOnSeq = useEnzymeDisplayStore((s) => s.setShowOnSeq);

  const siteTotals = useAnalysisStore((s) => s.siteTotals);
  const ensureSites = useAnalysisStore((s) => s.ensureSites);

  const [query, setQuery] = useState('');
  const [manualHintOpen, setManualHintOpen] = useState(false);
  /** 价格上限输入框文本（允许输入过程中的临时非法值，失焦时再校正） */
  const [priceText, setPriceText] = useState(String(priceMax));

  useEffect(() => {
    // 外部（重置 / 其他入口）改动上限时同步显示；正在输入等值文本时保持原样
    setPriceText((prev) => {
      const value = Number(prev);
      return Number.isFinite(value) && value > 0 && value === priceMax ? prev : String(priceMax);
    });
  }, [priceMax]);

  useEffect(() => {
    if (doc !== null) {
      void ensureSites();
    }
  }, [doc?.id, doc?.updatedAt, ensureSites]);

  const libItems = useMemo(() => enzymeLibOptions(), []);
  const commonNames = useMemo(() => commonEnzymeNames(commonCustom), [commonCustom]);
  const goldenGateNames = useMemo(() => goldenGateEnzymeNames(goldenGateCustom), [goldenGateCustom]);
  const filterItems = useMemo(() => enzymeFilterOptions(priceMax), [priceMax]);

  /** 当前文档中一切有位点的酶（按位点数降序 → 名称） */
  const siteEnzymes = useMemo(() => {
    return ENZYMES.filter((enzyme) => (siteTotals[enzyme.name] ?? 0) > 0)
      .map((enzyme) => ({
        name: enzyme.name,
        site: enzyme.site,
        count: siteTotals[enzyme.name] ?? 0,
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [siteTotals]);

  const prefs = { libs, filters, priceMax, manualMode, manualSelected, custom, archived, commonNames, goldenGateNames };

  /**
   * 酶显示列表 = 「酶池 ∩ 筛选方案」命中的酶（custom 始终命中）。
   * 不符合当前设置且未手动添加的酶直接不列出，而不是灰显 ——
   * 例如勾 NEB + 所有酶时只列这 195 个，而不是全部 314 个有位点的酶。
   */
  const poolEnzymes = useMemo(
    () =>
      siteEnzymes.filter((item) => {
        const enzyme = ENZYMES.find((candidate) => candidate.name === item.name);
        return enzymeIsVisible(item.name, enzyme, item.count, {
          ...prefs,
          manualMode: false,
        });
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [siteEnzymes, libs, filters, priceMax, custom, archived, commonNames, goldenGateNames],
  );

  const autoVisibleNames = useMemo(
    () => poolEnzymes.map((item) => item.name),
    [poolEnzymes],
  );

  const isChecked = (name: string, count: number): boolean => {
    if (manualMode) {
      return manualSelected.includes(name.toUpperCase());
    }
    const enzyme = ENZYMES.find((candidate) => candidate.name === name);
    return enzymeIsVisible(name, enzyme, count, prefs);
  };

  /** 手动勾选后确保图谱的酶切位点层是打开的，否则选了却看不到 */
  const ensureEnzymeLayer = (): void => {
    const ui = useUiStore.getState();
    if (!ui.mapLayers.enzymes) {
      ui.toggleMapLayer('enzymes');
    }
  };

  /** 点勾选：自动模式 → 先把当前可见集合转成手动集合，再增删目标 */
  const toggleManual = (name: string, count: number): void => {
    ensureEnzymeLayer();
    const key = name.toUpperCase();
    if (manualMode) {
      setManualSelected(key, !manualSelected.includes(key));
      return;
    }
    const before = new Set(autoVisibleNames.map((item) => item.toUpperCase()));
    if (before.has(key)) {
      before.delete(key);
    } else {
      before.add(key);
    }
    setManualMode(true);
    setManualSelection([...before]);
  };

  const q = query.trim();
  const filteredEnzymes = useMemo(() => {
    if (q.length === 0) {
      return poolEnzymes;
    }
    if (/^\d+$/.test(q)) {
      const wanted = Number.parseInt(q, 10);
      return poolEnzymes.filter((item) => item.count === wanted);
    }
    const needle = q.toLowerCase();
    return poolEnzymes.filter((item) => item.name.toLowerCase().includes(needle));
  }, [poolEnzymes, q]);

  const allNames = poolEnzymes.map((item) => item.name);
  const checkedCount = manualMode
    ? manualSelected.filter((name) =>
        poolEnzymes.some((item) => item.name.toUpperCase() === name),
      ).length
    : autoVisibleNames.length;

  /** 当前勾选的酶对应的酶切位点总数（= 图谱 / 序列上会画出的位点数） */
  const visibleSiteCount = siteEnzymes.reduce(
    (sum, item) => (isChecked(item.name, item.count) ? sum + item.count : sum),
    0,
  );

  const selectAll = (): void => {
    ensureEnzymeLayer();
    setManualMode(true);
    setManualSelection(allNames);
  };
  const invertSelection = (): void => {
    ensureEnzymeLayer();
    const current = new Set(
      (manualMode ? manualSelected : autoVisibleNames).map((name) => name.toUpperCase()),
    );
    setManualMode(true);
    setManualSelection(
      allNames.filter((name) => !current.has(name.toUpperCase())),
    );
  };
  const clearAll = (): void => {
    setManualMode(true);
    setManualSelection([]);
  };

  const gotoEnzymePage = (): void => {
    const ui = useUiStore.getState();
    ui.setTab('analyze');
    ui.goSubPage('enzyme');
  };

  const libsAll = libs.includes('all');
  /** 「全部」「常用酶」都是整池模式：勾选后其余酶池选项灰度 */
  const exclusiveLib = libsAll ? 'all' : libs.includes('common') ? 'common' : null;
  const filtersAll = filters.includes('all');

  /** 价格上限：>0 的任意数字（允许小数）才写入 store，非法输入不生效 */
  const commitPrice = (raw: string): void => {
    const value = Number(raw.replace(',', '.'));
    if (Number.isFinite(value) && value > 0) {
      setPriceMax(value);
    }
  };
  const normalizePrice = (): void => {
    const value = Number(priceText.replace(',', '.'));
    if (Number.isFinite(value) && value > 0) {
      setPriceMax(value);
      setPriceText(String(value));
    } else {
      setPriceText(String(priceMax));
    }
  };

  return (
    <OverlayFrame
      kind="full"
      title={gpT('gp.enzdisp.title', '酶切显示设置', 'Restriction enzyme display settings')}
      onClose={closeOverlay}
    >
      {/* a) 当前酶池（多选；「全部」= 所有内切酶，「常用酶」= 五角星名单） */}
      <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: p.text, mb: 0.75 }}>
        {gpT('gp.enzdisp.pool', '当前酶池', 'Enzyme pool')}
      </Typography>
      <Box
        sx={{
          bgcolor: p.surface,
          border: `1px solid ${p.border}`,
          borderRadius: '12px',
          overflow: 'hidden',
          mb: 2,
        }}
      >
        {libItems.map((option) => {
          const row = (
            <CheckRow
              checked={libs.includes(option.value)}
              label={`${option.label}（${libEnzymeCount(option.value, commonNames)} ${gpT('gp.enzdisp.countUnit', '个', 'enzymes')}）`}
              disabled={exclusiveLib !== null && option.value !== exclusiveLib}
              onClick={() => toggleLib(option.value)}
            />
          );
          return <Box key={option.value}>{row}</Box>;
        })}
      </Box>

      {/* b) 筛选方案（多选；「所有酶」= 其余灰度） */}
      <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: p.text, mb: 0.75 }}>
        {gpT('gp.enzdisp.filter', '筛选方案', 'Filter scheme')}
      </Typography>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          bgcolor: p.surface,
          border: `1px solid ${p.border}`,
          borderRadius: '12px',
          overflow: 'hidden',
          mb: 2,
        }}
      >
        {filterItems.map((option) => (
          <CheckRow
            key={option.value}
            checked={filters.includes(option.value)}
            label={option.label}
            disabled={filtersAll && option.value !== 'all'}
            onClick={() => toggleFilter(option.value)}
          />
        ))}
      </Box>

      {/* b2) 价格方案上限（勾选「单次反应价」后可改，>0 的任意数字） */}
      {filters.includes('price20') && !filtersAll && (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            mt: -1.25,
            mb: 2,
            px: 1.25,
            py: 0.75,
            bgcolor: p.surface,
            border: `1px solid ${p.border}`,
            borderRadius: '12px',
          }}
        >
          <Typography sx={{ flex: 1, fontSize: 12.5, color: p.text }}>
            {gpT(
              'gp.enzdisp.priceLimit',
              '单次反应价格上限（元）',
              'Price limit (CNY per reaction)',
            )}
          </Typography>
          <TextField
            size="small"
            type="number"
            value={priceText}
            onChange={(event) => {
              const value = event.target.value;
              setPriceText(value);
              commitPrice(value);
            }}
            onBlur={normalizePrice}
            inputProps={{
              inputMode: 'decimal',
              min: 0.01,
              step: 1,
              'aria-label': gpT(
                'gp.enzdisp.priceLimit',
                '单次反应价格上限（元）',
                'Price limit (CNY per reaction)',
              ),
            }}
            sx={{
              width: 104,
              '& .MuiOutlinedInput-root': {
                borderRadius: '9px',
                bgcolor: p.canvas,
                fontSize: 13,
              },
            }}
          />
        </Box>
      )}

      {/* b3) Golden Gate：显示当前标记数量，可恢复内置 9 个 */}
      {filters.includes('goldenGate') && !filtersAll && (
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            mt: -1.25,
            mb: 2,
            px: 1.25,
            py: 0.75,
            bgcolor: p.surface,
            border: `1px solid ${p.border}`,
            borderRadius: '12px',
          }}
        >
          <Typography sx={{ flex: 1, fontSize: 12.5, color: p.text }}>
            {gpT(
              'gp.enzdisp.goldenGateCount',
              `Golden Gate 酶 ${goldenGateNames.length} 个（在「设置 → 酶库数据管理」的酶详情里标记）`,
              `${goldenGateNames.length} Golden Gate enzymes (mark them in Settings → Enzyme data manager)`,
            )}
          </Typography>
          <ButtonBase
            onClick={() => resetGoldenGate()}
            disabled={goldenGateCustom === null}
            sx={{
              px: 1,
              minHeight: 30,
              borderRadius: '8px',
              border: `1px solid ${p.border}`,
              color: goldenGateCustom === null ? p.faint : p.blue,
              fontSize: 12,
              fontWeight: 700,
              opacity: goldenGateCustom === null ? 0.45 : 1,
              flex: '0 0 auto',
            }}
          >
            {gpT('gp.enzdisp.goldenGateReset', '恢复默认', 'Reset')}
          </ButtonBase>
        </Box>
      )}

      {/* c) 手动显示 */}
      <Box
        sx={{
          bgcolor: manualMode ? p.blueSoft : p.surface,
          border: `1px solid ${manualMode ? p.blue : p.border}`,
          borderRadius: '12px',
          overflow: 'hidden',
          px: 1.5,
          mb: 2,
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.4, minHeight: 48 }}>
          <Typography sx={{ fontSize: 13.5, color: p.text }}>
            {gpT('gp.enzdisp.manual', '手动显示', 'Manual display')}
          </Typography>
          <Box
            component="button"
            type="button"
            aria-label={gpT('gp.enzdisp.hint', '说明', 'Help')}
            aria-expanded={manualHintOpen}
            onClick={() => setManualHintOpen((value) => !value)}
            sx={{
              width: 22,
              height: 22,
              p: 0,
              border: 'none',
              bgcolor: 'transparent',
              color: manualHintOpen ? p.blue : p.faint,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flex: '0 0 auto',
            }}
          >
            <InfoOutlinedIcon sx={{ fontSize: 15 }} />
          </Box>
          <Box sx={{ flex: 1 }} />
          <Switch
            checked={manualMode}
            onChange={(event) => {
              const value = event.target.checked;
              if (value) {
                ensureEnzymeLayer();
              }
              setManualMode(value);
            }}
            size="small"
            inputProps={{ 'aria-label': gpT('gp.enzdisp.manual', '手动显示', 'Manual display') }}
          />
        </Box>
        {manualHintOpen && (
          <Typography sx={{ fontSize: 11, color: p.sub, lineHeight: 1.6, pb: 1.25 }}>
            {gpT(
              'gp.enzdisp.manualHintLong',
              '开启后，下方「酶显示列表」中勾选的酶才会显示（酶池与筛选方案不再参与）。列表只包含当前序列中真正有酶切位点的酶。',
              'When on, only enzymes checked in the visibility list below are shown (pool & filter are ignored). The list contains only enzymes that actually cut this sequence.',
            )}
          </Typography>
        )}
      </Box>

      {/* d) 酶显示列表 */}
      <SectionHeader
        title={gpT('gp.enzdisp.visibleList', '酶显示列表', 'Enzyme visibility list')}
        hint={gpT(
          'gp.enzdisp.visibleHint2',
          '只列出「当前酶池 ∩ 筛选方案」命中的酶；自动模式下勾选状态跟随这两个分区且不可修改，打开「手动显示」后可以逐个调整。',
          'Only enzymes matching pool ∩ filter are listed. In auto mode the ticks follow those sections and are read-only; turn on Manual display to edit them.',
        )}
        right={
          <Typography sx={{ fontSize: 10.5, color: p.sub }}>
            {manualMode
              ? gpT(
                  'gp.enzdisp.checkedCount',
                  `已选 ${checkedCount} / ${poolEnzymes.length} 个候选酶`,
                  `${checkedCount} / ${poolEnzymes.length} candidates`,
                )
              : gpT(
                  'gp.enzdisp.candidateCount',
                  `共 ${poolEnzymes.length} 个候选酶`,
                  `${poolEnzymes.length} candidates`,
                )}
          </Typography>
        }
      />
      <Box sx={{ display: 'flex', gap: 0.75, mb: 1 }}>
        <QuickButton
          label={gpT('gp.enzdisp.selectAll', '全选', 'Select all')}
          onClick={selectAll}
          disabled={!manualMode}
        />
        <QuickButton
          label={gpT('gp.enzdisp.invert', '反选', 'Invert')}
          onClick={invertSelection}
          disabled={!manualMode}
        />
        <QuickButton
          label={gpT('gp.enzdisp.clearAll', '全不选', 'Clear all')}
          onClick={clearAll}
          disabled={!manualMode}
        />
      </Box>
      <TextField
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        fullWidth
        size="small"
        placeholder={gpT(
          'gp.enzdisp.searchPlaceholder',
          '搜索酶名（如 eco），或输入位点数（如 2）…',
          'Search enzyme name (e.g. eco) or site count (e.g. 2)…',
        )}
        InputProps={{
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon sx={{ fontSize: 18, color: p.sub }} />
            </InputAdornment>
          ),
        }}
        sx={{
          mb: 1,
          '& .MuiOutlinedInput-root': { borderRadius: '10px', bgcolor: p.canvas, fontSize: 13 },
        }}
      />
      {filteredEnzymes.length === 0 ? (
        <Typography sx={{ fontSize: 12, color: p.faint, py: 2, textAlign: 'center' }}>
          {siteEnzymes.length === 0
            ? gpT('gp.enzdisp.visibleEmpty', '当前序列没有可显示的酶切位点', 'No enzyme sites in this sequence')
            : poolEnzymes.length === 0
              ? gpT(
                  'gp.enzdisp.poolEmpty',
                  '当前酶池 / 筛选方案下没有匹配的酶',
                  'No enzymes match the current pool / filters',
                )
              : gpT('gp.enzdisp.noMatch', '没有匹配的酶', 'No matching enzymes')}
        </Typography>
      ) : (
        <Box
          sx={{
            bgcolor: p.surface,
            border: `1px solid ${p.border}`,
            borderRadius: '12px',
            maxHeight: 330,
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            mb: 2,
          }}
        >
          {filteredEnzymes.map((item) => {
            const checked = isChecked(item.name, item.count);
            const rowDisabled = !manualMode;
            return (
              <Box
                key={item.name}
                component="button"
                type="button"
                disabled={rowDisabled}
                onClick={rowDisabled ? undefined : () => toggleManual(item.name, item.count)}
                sx={{
                  width: '100%',
                  minHeight: 44,
                  px: 1.25,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.75,
                  borderTop: `1px solid ${p.border}`,
                  bgcolor: 'transparent',
                  borderLeft: 'none',
                  borderRight: 'none',
                  borderBottom: 'none',
                  cursor: rowDisabled ? 'default' : 'pointer',
                  opacity: rowDisabled ? 0.5 : 1,
                  textAlign: 'left',
                }}
              >
                <Checkbox
                  size="small"
                  checked={checked}
                  tabIndex={-1}
                  disabled={rowDisabled}
                  sx={{ p: 0.5 }}
                />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography
                    sx={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: checked ? p.text : p.sub,
                      fontFamily: 'var(--gp-font-mono)',
                    }}
                  >
                    {item.name}
                  </Typography>
                  <Typography sx={{ fontSize: 10.5, color: p.faint, fontFamily: 'var(--gp-font-mono)' }}>
                    {item.site.replace(/(.{6})/g, '$1 ').trim()}
                  </Typography>
                </Box>
                <Box
                  sx={{
                    flex: '0 0 auto',
                    px: 0.9,
                    py: 0.25,
                    borderRadius: '999px',
                    bgcolor: item.count === 1 ? `${p.red}18` : p.canvas,
                    color: item.count === 1 ? p.red : p.sub,
                    fontSize: 10.5,
                    fontWeight: 700,
                  }}
                >
                  {`${item.count} ${gpT('gp.enzdisp.sitesUnit', '个位点', 'sites')}`}
                </Box>
                {checked && <CheckIcon sx={{ fontSize: 15, color: p.blue, ml: 0.25 }} />}
              </Box>
            );
          })}
        </Box>
      )}

      {/* e) 图谱区 / 序列区显示 */}
      <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mb: 0.75 }}>
        <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: p.text }}>
          {gpT('gp.enzdisp.areas', '图谱区 / 序列区显示', 'Map / sequence display')}
        </Typography>
        <Typography sx={{ ml: 'auto', fontSize: 11.5, color: p.sub }}>
          {gpT('gp.enzdisp.totalSites', '共', 'Total')} {visibleSiteCount.toLocaleString()}{' '}
          {gpT('gp.enzdisp.totalSitesUnit', '个酶切位点', 'sites')}
        </Typography>
      </Box>
      <Box
        sx={{
          bgcolor: p.surface,
          border: `1px solid ${p.border}`,
          borderRadius: '12px',
          px: 1.5,
          py: 0.5,
          mb: 2,
        }}
      >
        <GpSwitchRow
          label={gpT('gp.enzdisp.showOnMap', '图谱区显示酶切位点', 'Show enzyme sites on map')}
          checked={showOnMap}
          onChange={setShowOnMap}
        />
        <GpSwitchRow
          label={gpT('gp.enzdisp.showOnSeq', '序列区显示酶切位点', 'Show enzyme sites on sequence')}
          checked={showOnSeq}
          onChange={setShowOnSeq}
        />
      </Box>

      {/* f) 限制酶库入口 */}
      <Box
        sx={{
          bgcolor: p.surface,
          border: `1px solid ${p.border}`,
          borderRadius: '12px',
          overflow: 'hidden',
        }}
      >
        <GpMenuRow
          icon={<BiotechIcon sx={{ fontSize: 17 }} />}
          label={gpT('gp.rail.enzyme', '限制酶', 'Restriction enzymes')}
          right={<ArrowForwardIosIcon sx={{ fontSize: 13 }} />}
          onClick={gotoEnzymePage}
        />
      </Box>
    </OverlayFrame>
  );
}

export default EnzymeSettingsOverlay;
