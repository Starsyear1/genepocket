/**
 * GenePad 浮层共享 UI 原语（浮层 worker 独占）。
 *
 * 取色一律来自 `gpPalette(resolvedMode)`，文案一律来自 `gpT()`；
 * 这里不持有任何业务状态，只提供三类容器与小组件，供各浮层拼装。
 */
import CloseIcon from '@mui/icons-material/Close';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import Switch from '@mui/material/Switch';
import Typography from '@mui/material/Typography';
import type { SxProps, Theme } from '@mui/material/styles';
import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { gpT } from '../../../i18n/gp';
import { gpPalette, type GpPalette } from '../gp';
import { useThemeMode } from '../../../theme/ThemeProvider';

/** 当前主题调色板 */
export function useGpPalette(): GpPalette {
  const { resolvedMode } = useThemeMode();
  return gpPalette(resolvedMode);
}

/** 白卡 / 描边统一样式 */
export function cardSx(p: GpPalette): SxProps<Theme> {
  return {
    bgcolor: p.surface,
    border: `1px solid ${p.border}`,
    borderRadius: '12px',
    boxShadow: '0 1px 2px rgba(16, 24, 40, 0.04)',
  };
}

/** 次级灰底块（字段卡 / 只读值） */
export function softSx(p: GpPalette): SxProps<Theme> {
  return {
    bgcolor: p.canvas,
    border: `1px solid ${p.border}`,
    borderRadius: '10px',
  };
}

// ---------------------------------------------------------------------------
// 容器
// ---------------------------------------------------------------------------

export type OverlayKind = 'anchor' | 'full' | 'drawer';

export interface OverlayFrameProps {
  kind: OverlayKind;
  onClose: () => void;
  children: ReactNode;
  /** 锚定型：触发点 viewport 坐标 */
  anchor?: { x: number; y: number } | null;
  /** 锚定型卡片宽度 */
  width?: number;
  /** 标题（full / drawer 默认渲染标题栏；anchor 传入也渲染） */
  title?: ReactNode;
  /** 标题居中（酶详情） */
  centerTitle?: boolean;
  /** 副标题（居中标题下） */
  subtitle?: ReactNode;
  /** 标题栏右侧额外内容 */
  headerRight?: ReactNode;
  /** 可见暗遮罩（full / drawer 默认 true，anchor 默认 false） */
  dim?: boolean;
  /** 最大高度 vh（anchor / drawer），默认 70 / 80 */
  maxHeightVh?: number;
  /** 内容区水平内边距，默认 16 */
  bodyPx?: number;
  /**
   * 遮罩是否拦截触摸，默认 true。
   * 传 false（仅锚定卡有意义）时遮罩不拦截：手指可以直接操作下层序列，
   * 同时卡片会在外部按下时自动关闭 —— 用于「点酶名弹出的就近信息卡」，
   * 保证弹出的同时仍能拖蓝色分界线。
   */
  blocking?: boolean;
}

const Z = 1300;

/** 三类浮层的统一外框：遮罩 + 卡片 + 标题栏 + 可滚动内容区 */
export function OverlayFrame(props: OverlayFrameProps): JSX.Element {
  const p = useGpPalette();
  const kind = props.kind;
  const dim = props.dim ?? (kind !== 'anchor');
  const hasHeader = kind !== 'anchor' || props.title !== undefined;
  const closeLabel = gpT('gp.common.close', '关闭', 'Close');

  const vw = typeof window !== 'undefined' ? window.innerWidth : 420;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 820;
  const w = props.width ?? 272;
  const estH = Math.min(vh * (props.maxHeightVh ?? 70) / 100, 600);
  const blocking = props.blocking ?? true;

  // 锚定卡按真实高度定位：先用估算值首绘，挂载后实测并随内容（如子菜单展开）重算，
  // 避免固定 estH 把矮菜单整体推到视口顶部。
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [realH, setRealH] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (kind !== 'anchor') {
      return;
    }
    const update = (): void => setRealH(cardRef.current?.offsetHeight ?? null);
    update();
    const ro = new ResizeObserver(update);
    if (cardRef.current !== null) {
      ro.observe(cardRef.current);
    }
    return () => ro.disconnect();
  }, [kind]);

  // 不拦截触摸的锚定卡：遮罩不吃事件，改为在「卡片外部」按下时关闭自己，
  // 让这一次按下照常落到下层（序列拖选 / 拖分界线）。
  useEffect(() => {
    if (blocking || kind !== 'anchor') {
      return;
    }
    const onDown = (event: PointerEvent): void => {
      const target = event.target;
      if (cardRef.current !== null && target instanceof Node && cardRef.current.contains(target)) {
        return;
      }
      props.onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [blocking, kind, props.onClose]);

  const h = kind === 'anchor' ? (realH ?? estH) : estH;

  let left = props.anchor?.x ?? vw - w - 16;
  let top = props.anchor?.y ?? 56;
  if (left + w > vw - 8) left = vw - w - 8;
  if (left < 8) left = 8;
  if (top + h > vh - 8) top = Math.max(8, (props.anchor?.y ?? vh) - h - 8);
  if (top < 8) top = 8;

  const scrimSx: SxProps<Theme> = {
    position: 'fixed',
    top: 0,
    bottom: 0,
    // 横屏避开系统导航栏（fixed 层不受外壳 inset 影响）
    left: 'var(--gp-app-inset-left, 0px)',
    right: 'var(--gp-app-inset-right, 0px)',
    zIndex: Z,
    bgcolor: dim ? p.scrim : 'transparent',
    // blocking=false：遮罩完全不吃触摸（连滚动也放行），关闭交给外部 pointerdown 监听
    pointerEvents: blocking ? 'auto' : 'none',
    display: 'flex',
    justifyContent: 'center',
    alignItems: kind === 'drawer' ? 'flex-end' : kind === 'full' ? 'flex-start' : 'flex-start',
  };

  let cardBase: SxProps<Theme>;
  if (kind === 'anchor') {
    cardBase = {
      position: 'absolute',
      left,
      top,
      width: w,
      maxHeight: `${props.maxHeightVh ?? 70}vh`,
      // 单一滚动容器：卡片本身 flex column + 裁切，内容区才是唯一可滚动区。
      // 之前卡片 overflowY:auto、内容区也 overflowY:auto（且父级不是 flex），
      // 内层无法滚动又吞掉手势，导致菜单下半部分滑不出来。
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      bgcolor: p.surface,
      border: `1px solid ${p.border}`,
      borderRadius: '12px',
      boxShadow: '0 12px 32px rgba(16, 24, 40, 0.22)',
    };
  } else if (kind === 'full') {
    cardBase = {
      position: 'absolute',
      top: 24,
      left: 16,
      right: 16,
      bottom: 'calc(var(--gp-tabbar-height, 56px) + 12px)',
      bgcolor: p.surface,
      border: `1px solid ${p.border}`,
      borderRadius: '16px',
      boxShadow: '0 12px 40px rgba(16, 24, 40, 0.28)',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
    };
  } else {
    cardBase = {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: 0,
      maxHeight: `${props.maxHeightVh ?? 80}vh`,
      bgcolor: p.surface,
      borderTopLeftRadius: '16px',
      borderTopRightRadius: '16px',
      boxShadow: '0 -8px 32px rgba(16, 24, 40, 0.24)',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
    };
  }

  return (
    <Box sx={scrimSx} onClick={blocking ? props.onClose : undefined}>
      <Box
        ref={cardRef}
        data-gp-overlay="true"
        sx={{ ...cardBase, pointerEvents: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        {hasHeader && (
          <Box
            sx={{
              flex: '0 0 auto',
              display: 'flex',
              alignItems: props.centerTitle === true ? 'flex-start' : 'center',
              gap: 1,
              px: props.bodyPx ?? 2,
              pt: 1.5,
              pb: 1.25,
              borderBottom: `1px solid ${p.border}`,
              position: 'relative',
              minHeight: 48,
            }}
          >
            {props.centerTitle === true ? (
              <Box sx={{ flex: 1, textAlign: 'center' }}>
                <Typography sx={{ fontSize: 18, fontWeight: 700, lineHeight: 1.3 }}>{props.title}</Typography>
                {props.subtitle !== undefined && (
                  <Typography sx={{ fontSize: 12, color: p.sub, mt: 0.25 }}>{props.subtitle}</Typography>
                )}
              </Box>
            ) : (
              <Typography sx={{ flex: 1, fontSize: 16, fontWeight: 700, color: p.text }}>
                {props.title}
              </Typography>
            )}
            {props.headerRight}
            <IconButton
              aria-label={closeLabel}
              onClick={props.onClose}
              size="small"
              sx={{ color: p.sub, position: props.centerTitle === true ? 'absolute' : 'static', right: 8, top: 8 }}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </Box>
        )}
        <Box
          sx={{
            flex: '1 1 auto',
            minHeight: 0,
            overflowY: 'auto',
            overflowX: 'hidden',
            overscrollBehavior: 'contain',
            // 手指在内容区直接上下滑（Android WebView 需要显式 pan-y）
            touchAction: 'pan-y',
            WebkitOverflowScrolling: 'touch',
            px: props.bodyPx ?? 2,
            py: 1.5,
          }}
        >
          {props.children}
        </Box>
      </Box>
    </Box>
  );
}

// ---------------------------------------------------------------------------
// 小组件
// ---------------------------------------------------------------------------

/** 分区标题（+ 可选白卡容器） */
export function GpSection({
  title,
  children,
  card = true,
  right,
}: {
  title: ReactNode;
  children: ReactNode;
  card?: boolean;
  right?: ReactNode;
}): JSX.Element {
  const p = useGpPalette();
  return (
    <Box sx={{ mb: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
        <Typography sx={{ fontSize: 13.5, fontWeight: 700, color: p.text }}>{title}</Typography>
        {right}
      </Box>
      {card === true ? (
        <Box
          sx={{
            bgcolor: p.surface,
            border: `1px solid ${p.border}`,
            borderRadius: '12px',
            boxShadow: '0 1px 2px rgba(16, 24, 40, 0.04)',
            p: 1.5,
          }}
        >
          {children}
        </Box>
      ) : (
        children
      )}
    </Box>
  );
}

/** 单块白卡 */
export function GpCard({ children }: { children: ReactNode }): JSX.Element {
  const p = useGpPalette();
  return (
    <Box
      sx={{
        bgcolor: p.surface,
        border: `1px solid ${p.border}`,
        borderRadius: '12px',
        boxShadow: '0 1px 2px rgba(16, 24, 40, 0.04)',
        p: 1.5,
      }}
    >
      {children}
    </Box>
  );
}

/** 2×2（或多列）字段卡：label 小字 + value 大字 */
export function GpFieldGrid({
  items,
  columns = 2,
}: {
  items: ReadonlyArray<{ label: string; value: ReactNode }>;
  columns?: number;
}): JSX.Element {
  const p = useGpPalette();
  return (
    <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: 1 }}>
      {items.map((it, i) => (
        <Box
          key={`${it.label}-${i}`}
          sx={{
            bgcolor: p.canvas,
            border: `1px solid ${p.border}`,
            borderRadius: '10px',
            px: 1.25,
            py: 1,
          }}
        >
          <Typography sx={{ fontSize: 11, color: p.sub, mb: 0.25 }}>{it.label}</Typography>
          <Typography sx={{ fontSize: 13.5, fontWeight: 600, color: p.text, wordBreak: 'break-word' }}>
            {it.value}
          </Typography>
        </Box>
      ))}
    </Box>
  );
}

/** 分段控件（自绘，gpPalette 取色） */
export function GpSegmented<T extends string>({
  options,
  value,
  onChange,
  fullWidth = false,
}: {
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (v: T) => void;
  fullWidth?: boolean;
}): JSX.Element {
  const p = useGpPalette();
  return (
    <Box
      sx={{
        display: fullWidth ? 'flex' : 'inline-flex',
        p: '3px',
        borderRadius: '10px',
        bgcolor: p.canvas,
        border: `1px solid ${p.border}`,
        gap: 0.25,
      }}
    >
      {options.map((o) => {
        const active = o.value === value;
        return (
          <ButtonBase
            key={o.value}
            onClick={() => onChange(o.value)}
            sx={{
              flex: fullWidth ? 1 : '0 0 auto',
              minHeight: 32,
              px: 1.5,
              borderRadius: '8px',
              fontSize: 12.5,
              fontWeight: active ? 700 : 500,
              whiteSpace: 'nowrap',
              color: active ? '#FFFFFF' : p.sub,
              bgcolor: active ? p.blue : 'transparent',
            }}
          >
            {o.label}
          </ButtonBase>
        );
      })}
    </Box>
  );
}

export interface GpMenuRowProps {
  icon?: ReactNode;
  label: ReactNode;
  right?: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  danger?: boolean;
  /** 浅灰高亮底（长按菜单「复制序列」行） */
  highlight?: boolean;
  dense?: boolean;
}

/** 菜单行：左图标 + 文字 + 右侧（如 > ） */
export function GpMenuRow(props: GpMenuRowProps): JSX.Element {
  const p = useGpPalette();
  const color = props.disabled === true ? p.faint : props.danger === true ? p.danger : p.text;
  return (
    <ButtonBase
      disabled={props.disabled === true}
      onClick={props.onClick}
      sx={{
        width: '100%',
        minHeight: props.dense === true ? 36 : 42,
        px: 1.25,
        borderRadius: '9px',
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        justifyContent: 'flex-start',
        textAlign: 'left',
        bgcolor: props.highlight === true ? p.canvas : 'transparent',
        '&:hover': { bgcolor: props.disabled === true ? 'transparent' : p.blueSoft },
      }}
    >
      <Box
        sx={{
          width: 22,
          flex: '0 0 22px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color,
          fontSize: 15,
        }}
      >
        {props.icon}
      </Box>
      <Typography sx={{ flex: 1, fontSize: 13.5, color, fontWeight: 500 }}>{props.label}</Typography>
      {props.right !== undefined && (
        <Box sx={{ color: p.sub, fontSize: 14, display: 'flex', alignItems: 'center' }}>{props.right}</Box>
      )}
    </ButtonBase>
  );
}

/** 菜单组标题（编辑 / 注释） */
export function GpGroupTitle({ children }: { children: ReactNode }): JSX.Element {
  const p = useGpPalette();
  return (
    <Typography sx={{ fontSize: 11, fontWeight: 700, color: p.sub, px: 1.25, pt: 1, pb: 0.5, letterSpacing: 0.5 }}>
      {children}
    </Typography>
  );
}

/** 分隔线 */
export function GpDivider(): JSX.Element {
  const p = useGpPalette();
  return <Divider sx={{ my: 0.75, borderColor: p.border }} />;
}

/** 蓝色链接；href 为 — 或空时渲染灰字 */
export function GpLink({ href, children }: { href: string; children?: ReactNode }): JSX.Element {
  const p = useGpPalette();
  const valid = href !== '' && href !== '—' && /^https?:\/\//i.test(href);
  if (!valid) {
    return <Typography component="span" sx={{ fontSize: 12.5, color: p.faint }}>{children ?? href}</Typography>;
  }
  return (
    <Box
      component="a"
      href={href}
      target="_blank"
      rel="noreferrer"
      sx={{ fontSize: 12.5, color: p.blue, textDecoration: 'none', wordBreak: 'break-all', '&:hover': { textDecoration: 'underline' } }}
    >
      {children ?? href}
    </Box>
  );
}

/** 小 chip */
export function GpChip({
  children,
  tone = 'soft',
  onClick,
}: {
  children: ReactNode;
  tone?: 'soft' | 'outline' | 'red';
  onClick?: () => void;
}): JSX.Element {
  const p = useGpPalette();
  const sx: Record<string, unknown> = {
    display: 'inline-flex',
    alignItems: 'center',
    height: 26,
    px: 1.25,
    borderRadius: '999px',
    fontSize: 11.5,
    fontWeight: 600,
    border: '1px solid transparent',
    cursor: onClick !== undefined ? 'pointer' : 'default',
    bgcolor: p.surface,
    color: p.text,
  };
  if (tone === 'outline') {
    sx.borderColor = p.border;
  } else if (tone === 'red') {
    sx.borderColor = p.red;
    sx.color = p.red;
  } else {
    sx.color = p.sub;
    sx.bgcolor = p.canvas;
    sx.borderColor = p.border;
  }
  return (
    <Box component="span" onClick={onClick} sx={sx as SxProps<Theme>}>
      {children}
    </Box>
  );
}

/** label / value 行（甲基化、数据库标识、属性表） */
export function GpRow({
  label,
  value,
  labelWidth,
}: {
  label: ReactNode;
  value: ReactNode;
  labelWidth?: number;
}): JSX.Element {
  const p = useGpPalette();
  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, py: 0.5 }}>
      <Box sx={{ flex: `0 0 ${labelWidth ?? 132}px`, fontSize: 12.5, color: p.sub }}>{label}</Box>
      <Box sx={{ flex: 1, fontSize: 12.5, color: p.text, wordBreak: 'break-word' }}>{value}</Box>
    </Box>
  );
}

/** 主按钮 */
export function GpPrimaryButton({
  children,
  onClick,
  disabled = false,
  danger = false,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}): JSX.Element {
  const p = useGpPalette();
  return (
    <ButtonBase
      disabled={disabled}
      onClick={onClick}
      sx={{
        width: '100%',
        minHeight: 44,
        borderRadius: '10px',
        bgcolor: disabled ? p.canvas : danger ? p.danger : p.blue,
        color: disabled ? p.faint : '#FFFFFF',
        fontSize: 14,
        fontWeight: 700,
        '&:hover': { opacity: disabled ? 1 : 0.92 },
      }}
    >
      {children}
    </ButtonBase>
  );
}

/** 次按钮（幽灵） */
export function GpGhostButton({
  children,
  onClick,
  disabled = false,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
}): JSX.Element {
  const p = useGpPalette();
  return (
    <ButtonBase
      disabled={disabled}
      onClick={onClick}
      sx={{
        flex: 1,
        minHeight: 42,
        borderRadius: '10px',
        border: `1px solid ${p.border}`,
        bgcolor: p.surface,
        color: disabled ? p.faint : p.text,
        fontSize: 13.5,
        fontWeight: 600,
      }}
    >
      {children}
    </ButtonBase>
  );
}

/** 开关行 */
export function GpSwitchRow({
  label,
  checked,
  onChange,
  hint,
}: {
  label: ReactNode;
  checked: boolean;
  onChange: (next: boolean) => void;
  hint?: ReactNode;
}): JSX.Element {
  const p = useGpPalette();
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, minHeight: 44 }}>
      <Box>
        <Typography sx={{ fontSize: 13.5, color: p.text }}>{label}</Typography>
        {hint !== undefined && <Typography sx={{ fontSize: 11, color: p.sub }}>{hint}</Typography>}
      </Box>
      <Switch
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        size="small"
        inputProps={{ 'aria-label': typeof label === 'string' ? label : 'switch' }}
      />
    </Box>
  );
}
