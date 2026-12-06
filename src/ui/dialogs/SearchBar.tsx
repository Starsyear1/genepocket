/**
 * 顶部下拉搜索行（PRD §5.1 第 6 条：不弹全屏）。
 *
 * 三种模式（分段控件）：
 * - DNA    ：IUPAC 简并碱基匹配（R/Y/S/W/K/M/B/D/H/V/N），大小写不敏感；
 * - 氨基酸 ：单字母 AA 序列，6 读框（正 3 + 反 3）翻译查找，显示帧与命中数；
 * - 标签   ：特征名 / label / gene / product / 类型名子串匹配，结果列表可跳转。
 *
 * 输入即时高亮全部命中，显示 `3/17`，↑↓ 循环跳转，× 关闭并清除高亮。
 * 布局分两行：上一行是模式 / 错配数（手动输入）/ 搜索方向（正向 / 反向 / 双向）/
 * 计数 / 跳转，下一行输入框独占整行。
 * 打开搜索时若已有选区，搜索范围限定在选区内，输入框提示显示选区坐标（如 101~200）。
 * 模式切换与标签命中直接走 uiStore（本组件受控 props 与 store 同源，行为一致）。
 */
import CloseIcon from '@mui/icons-material/Close';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import IconButton from '@mui/material/IconButton';
import InputBase from '@mui/material/InputBase';
import Menu from '@mui/material/Menu';
import MenuItem from '@mui/material/MenuItem';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';

import { formatRange } from '../../core/format';
import type { SearchMode } from '../../core/search';
import { t } from '../../i18n';
import { gpT } from '../../i18n/gp';
import { useDocStore } from '../../store/docStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';

export interface SearchBarProps {
  query: string;
  hitCount: number;
  /** 精确命中总数（> hitCount 表示被上限截断） */
  totalCount?: number;
  activeIndex: number;
  onQueryChange: (query: string) => void;
  onPrev: () => void;
  onNext: () => void;
  onClose: () => void;
}

const MODE_OPTIONS: ReadonlyArray<{ value: SearchMode; label: string }> = [
  { value: 'dna', label: 'DNA' },
  { value: 'aa', label: 'AA' },
  { value: 'label', label: '标签' },
];

const MODE_LABEL_EN: Readonly<Record<SearchMode, string>> = {
  dna: 'DNA',
  aa: 'AA',
  label: 'Tags',
};

/** 搜索行 */
export function SearchBar(props: SearchBarProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const hasHits = props.hitCount > 0;
  const totalCount = props.totalCount ?? props.hitCount;
  // 命中过多时显示 500+，不让人误以为「正好 500 处」
  const countText = totalCount > props.hitCount ? `${props.hitCount}+` : String(totalCount);

  const mode = useUiStore((s) => s.search.mode);
  const maxMismatch = useUiStore((s) => s.search.maxMismatch);
  const direction = useUiStore((s) => s.search.direction);
  const scope = useUiStore((s) => s.search.scope);
  const frames = useUiStore((s) => s.search.frames);
  const labelHits = useUiStore((s) => s.search.labelHits);
  const setSearchMode = useUiStore((s) => s.setSearchMode);
  const setSearchMaxMismatch = useUiStore((s) => s.setSearchMaxMismatch);
  const setSearchDirection = useUiStore((s) => s.setSearchDirection);
  const doc = useDocStore((s) => s.current);

  const isLabel = mode === 'label';
  const isAa = mode === 'aa';
  const activeFrame = isAa ? frames[props.activeIndex] ?? null : null;
  /** 错配数输入草稿（允许短暂为空，失焦时回填实际值） */
  const [mismatchText, setMismatchText] = useState(() => String(maxMismatch));
  /** 搜索方向菜单锚点 */
  const [directionAnchor, setDirectionAnchor] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setMismatchText(String(maxMismatch));
  }, [maxMismatch]);

  const directionLabel =
    direction === 'forward'
      ? gpT('gp.search.dir.forward', '仅正向', 'Forward')
      : direction === 'reverse'
        ? gpT('gp.search.dir.reverse', '仅反向', 'Reverse')
        : gpT('gp.search.dir.both', '双向搜索', 'Both strands');

  // 有框选时：占位符显示选区坐标（如 101~200），表示只在该范围内搜索
  const placeholder =
    scope !== null && !isLabel
      ? `${scope.start + 1}~${scope.end}`
      : isAa
        ? gpT('gp.search.aaPlaceholder', '氨基酸序列，如 MKT…', 'Amino acids, e.g. MKT…')
        : isLabel
          ? gpT('gp.search.labelPlaceholder', '特征名 / 类型 / 限定符…', 'Feature name / type / qualifier…')
          : t('seq.search.placeholder');

  /** 跳转到标签命中：关闭搜索行 + 聚焦起点 + 高亮与选中该特征范围 */
  const jumpToLabelHit = (hit: { start: number; end: number }): void => {
    const ui = useUiStore.getState();
    ui.closeSearch();
    ui.setFocusBase(hit.start);
    ui.setHighlight({ start: hit.start, end: hit.end }, 'search');
    ui.setSelection({ start: hit.start, end: hit.end });
  };

  return (
    <Box
      sx={{
        flex: '0 0 auto',
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        bgcolor: tokens.bg.surface,
        borderBottom: `1px solid ${tokens.border}`,
      }}
    >
      {/* 第一行：模式 / 错配数 / 命中数 / 跳转与关闭 */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1, pt: 0.75, height: 44 }}>
        {/* 模式分段控件：DNA / AA / 标签 */}
        <Box
          role="tablist"
          aria-label={gpT('gp.search.mode', '搜索模式', 'Search mode')}
          sx={{
            flex: '0 0 auto',
            display: 'flex',
            p: '2px',
            borderRadius: 1.5,
            bgcolor: tokens.bg.surfaceAlt,
            gap: 0.25,
          }}
        >
          {MODE_OPTIONS.map((o) => {
            const active = o.value === mode;
            return (
              <ButtonBase
                key={o.value}
                role="tab"
                aria-selected={active}
                onClick={() => setSearchMode(o.value)}
                sx={{
                  minHeight: 30,
                  px: 1,
                  borderRadius: 1.2,
                  fontSize: 12,
                  fontWeight: active ? 700 : 500,
                  whiteSpace: 'nowrap',
                  color: active ? '#FFFFFF' : tokens.text.secondary,
                  bgcolor: active ? tokens.primary : 'transparent',
                }}
              >
                {gpT(`gp.search.mode.${o.value}`, o.label, MODE_LABEL_EN[o.value])}
              </ButtonBase>
            );
          })}
        </Box>

        <Box sx={{ flex: '1 1 auto', minWidth: 0 }} />

        {/* 错配数：直接输入（任意非负整数） */}
        {!isLabel && (
          <Box
            title={gpT(
              'gp.search.mismatchHint',
              '输入允许的错配数（0 = 精确匹配，少选 / 多选各算 1 个）',
              'Type allowed mismatches (0 = exact; each indel counts as 1)',
            )}
            sx={{
              flex: '0 0 auto',
              display: 'flex',
              alignItems: 'center',
              gap: 0.5,
              height: 30,
              px: 0.75,
              borderRadius: 1.5,
              border: `1px solid ${maxMismatch > 0 ? tokens.primary : tokens.border}`,
              color: maxMismatch > 0 ? tokens.primary : tokens.text.secondary,
              bgcolor: maxMismatch > 0 ? tokens.bg.surfaceAlt : 'transparent',
            }}
          >
            <Typography sx={{ fontSize: 11, whiteSpace: 'nowrap' }}>
              {gpT('gp.search.mismatchShort', '错配', 'Mis')}
            </Typography>
            <InputBase
              value={mismatchText}
              onChange={(event) => {
                const digits = event.target.value.replace(/[^0-9]/g, '');
                setMismatchText(digits);
                if (digits.length > 0) {
                  setSearchMaxMismatch(Number.parseInt(digits, 10));
                }
              }}
              onBlur={() => setMismatchText(String(maxMismatch))}
              inputProps={{
                inputMode: 'numeric',
                pattern: '[0-9]*',
                'aria-label': gpT('gp.search.mismatch', '允许错配数', 'Allowed mismatches'),
                style: { textAlign: 'center', padding: 0, width: 24 },
              }}
              sx={{
                width: 24,
                fontSize: 12,
                fontWeight: 700,
                fontVariantNumeric: 'tabular-nums',
                color: 'inherit',
              }}
            />
          </Box>
        )}
        {!isLabel && (
          <>
            {/* 搜索方向：正向 / 反向 / 双向（点按弹三选一） */}
            <ButtonBase
              onClick={(event) => setDirectionAnchor(event.currentTarget)}
              title={gpT(
                'gp.search.directionHint',
                `搜索方向：${directionLabel}（点击选择）`,
                `Search strand: ${directionLabel} (tap to change)`,
              )}
              aria-label={gpT('gp.search.direction', '搜索方向', 'Search strand')}
              sx={{
                flex: '0 0 auto',
                width: 30,
                height: 30,
                borderRadius: 1.5,
                border: `1px solid ${direction !== 'both' ? tokens.primary : tokens.border}`,
                bgcolor: direction !== 'both' ? tokens.bg.surfaceAlt : 'transparent',
                color: direction !== 'both' ? tokens.primary : tokens.text.secondary,
                fontSize: 16,
                fontWeight: 700,
                lineHeight: 1,
              }}
            >
              {direction === 'forward' ? '→' : direction === 'reverse' ? '←' : '↔'}
            </ButtonBase>
            <Menu
              anchorEl={directionAnchor}
              open={directionAnchor !== null}
              onClose={() => setDirectionAnchor(null)}
            >
              <MenuItem
                selected={direction === 'both'}
                onClick={() => {
                  setDirectionAnchor(null);
                  setSearchDirection('both');
                }}
                sx={{ fontSize: 13 }}
              >
                {gpT('gp.search.dir.both', '双向搜索', 'Both strands')}
              </MenuItem>
              <MenuItem
                selected={direction === 'forward'}
                onClick={() => {
                  setDirectionAnchor(null);
                  setSearchDirection('forward');
                }}
                sx={{ fontSize: 13 }}
              >
                {gpT('gp.search.dir.forwardOnly', '仅搜索正向', 'Forward strand only')}
              </MenuItem>
              <MenuItem
                selected={direction === 'reverse'}
                onClick={() => {
                  setDirectionAnchor(null);
                  setSearchDirection('reverse');
                }}
                sx={{ fontSize: 13 }}
              >
                {gpT('gp.search.dir.reverseOnly', '仅搜索反向', 'Reverse strand only')}
              </MenuItem>
            </Menu>
            <Typography
              sx={{
                flex: '0 0 auto',
                fontSize: 12,
                color: hasHits ? tokens.text.secondary : tokens.warning,
                minWidth: 40,
                textAlign: 'center',
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {props.query.trim().length === 0
                ? ''
                : hasHits
                  ? t('seq.search.count', { i: props.activeIndex + 1, n: countText })
                  : t('seq.search.noHit')}
            </Typography>
            {activeFrame !== null && (
              <Typography
                sx={{
                  flex: '0 0 auto',
                  fontSize: 11,
                  fontWeight: 700,
                  color: tokens.primary,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {gpT('gp.search.frame', '帧', 'Frame')} {activeFrame}
              </Typography>
            )}
            <IconButton size="small" aria-label={t('seq.search.prev')} onClick={props.onPrev} disabled={!hasHits}>
              <KeyboardArrowUpIcon />
            </IconButton>
            <IconButton size="small" aria-label={t('seq.search.next')} onClick={props.onNext} disabled={!hasHits}>
              <KeyboardArrowDownIcon />
            </IconButton>
          </>
        )}
        {isLabel && (
          <Typography
            sx={{
              flex: '0 0 auto',
              fontSize: 12,
              color: labelHits.length > 0 ? tokens.text.secondary : tokens.warning,
              minWidth: 46,
              textAlign: 'center',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {props.query.trim().length === 0
              ? ''
              : labelHits.length > 0
                ? gpT('gp.search.labelCount', '{{n}} 条', '{{n}} hits').replace('{{n}}', String(labelHits.length))
                : t('seq.search.noHit')}
          </Typography>
        )}
        <IconButton size="small" aria-label={t('common.close')} onClick={props.onClose}>
          <CloseIcon />
        </IconButton>
      </Box>

      {/* 第二行：输入框独占整行，避免与按钮挤在一起 */}
      <Box sx={{ px: 1, pt: 0.25, pb: 1 }}>
        <InputBase
          autoFocus
          fullWidth
          value={props.query}
          onChange={(event) => props.onQueryChange(event.target.value)}
          placeholder={placeholder}
          inputProps={{ 'aria-label': t('seq.search') }}
          sx={{
            px: 1.5,
            py: 0.75,
            fontSize: 14,
            borderRadius: 2,
            bgcolor: tokens.bg.surfaceAlt,
            fontFamily: 'var(--gp-font-mono)',
          }}
        />
      </Box>

      {/* 标签模式：特征命中下拉列表（类型色点 + 名称 + 坐标范围，点击跳转） */}
      {isLabel && props.query.trim().length > 0 && labelHits.length > 0 && (
        <Box
          sx={{
            maxHeight: 260,
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            borderTop: `1px solid ${tokens.border}`,
            bgcolor: tokens.bg.surface,
            py: 0.5,
          }}
        >
          {labelHits.map((hit) => (
            <ButtonBase
              key={hit.id}
              onClick={() => jumpToLabelHit(hit)}
              sx={{
                width: '100%',
                minHeight: 40,
                px: 1.5,
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                justifyContent: 'flex-start',
                textAlign: 'left',
                '&:hover': { bgcolor: tokens.bg.surfaceAlt },
              }}
            >
              <Box
                aria-hidden
                sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: hit.color, flex: '0 0 10px' }}
              />
              <Typography sx={{ flex: '1 1 auto', fontSize: 13, color: tokens.text.primary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {hit.name}
              </Typography>
              <Typography sx={{ flex: '0 0 auto', fontSize: 12, color: tokens.text.secondary, fontVariantNumeric: 'tabular-nums' }}>
                {formatRange({ start: hit.start, end: hit.end }, doc?.seqLength ?? hit.end, doc?.topology ?? 'linear')}
              </Typography>
            </ButtonBase>
          ))}
        </Box>
      )}
    </Box>
  );
}

export default SearchBar;
