/**
 * GenePad 图谱控制面板（浮动圆角卡，竖屏底部单行 / 横屏右侧单列）。
 *
 * 单行：旋转/平移（逆时针 / 顺时针）→ 复位视图 → 「⇄ 切换成线性/环形显示」宽按钮
 * → 「⬇ 下载」圆按钮（点开统一导出菜单：PNG / 矢量 PDF / SVG ZIP）。
 * 横屏：右侧单列 4 个圆形按钮 + 底部「图标 + 切换」，宽度收窄避免遮挡序列。
 * 图层显示开关已移除，标注 / 引物 / 酶切始终展示。
 *
 * 酶池 / 筛选方案等酶显示设置统一在顶部「限制酶」入口操作。
 * 本组件不含业务状态：全部由 MapPage 通过 props 注入。
 */
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import RotateLeftIcon from '@mui/icons-material/RotateLeft';
import RotateRightIcon from '@mui/icons-material/RotateRight';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import Box from '@mui/material/Box';
import { useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';

import { gpT } from '../../i18n/gp';
import type { Topology } from '../../types';
import type { GpPalette } from '../genepad/gp';

export interface GpMapControlsProps {
  palette: GpPalette;
  topology: Topology;
  /** 横屏：右侧竖排一列（文字竖排）；默认横向单行 */
  vertical?: boolean;
  /** 恢复默认视图（缩放 / 平移 / 旋转清零） */
  onResetView: () => void;
  /** 环形 = 按住旋转；线性 = 按住左右平移。按下触发一步，长按由页面侧连发 */
  onRotateCw: () => void;
  onRotateCcw: () => void;
  /** 松开旋转 / 平移按钮 */
  onRotateStop: () => void;
  onSwitchTopology: () => void;
  /** 打开导出菜单（PNG / PDF / PPT / SVG ZIP），anchor 为按钮元素 */
  onDownload: (anchor: HTMLElement) => void;
}

interface SquareButtonProps {
  pal: GpPalette;
  active: boolean;
  icon: ReactNode;
  ariaLabel: string;
  /** 竖排布局：固定 40×40，不参与横向伸缩 */
  vertical?: boolean;
  onClick: (event: ReactMouseEvent<HTMLButtonElement>) => void;
  onLongPress: (label: string, anchor: { x: number; y: number }) => void;
  /** 按下立即执行（旋转类按钮）；设置后 onClick 不再生效 */
  onPress?: () => void;
  /** 松开 / 移出（结束连发） */
  onPressEnd?: () => void;
}

/** 40×40 圆角方按钮，选中蓝底；可选红色圆形角标（真实计数）；长按气泡说明 */
function SquareButton(props: SquareButtonProps): JSX.Element {
  const { pal } = props;
  const timer = useRef(0);
  const longFired = useRef(false);

  const clearTimer = (): void => {
    if (timer.current !== 0) {
      window.clearTimeout(timer.current);
      timer.current = 0;
    }
  };

  return (
    <Box
      component="button"
      type="button"
      aria-label={props.ariaLabel}
      aria-pressed={props.active}
      onPointerDown={(event) => {
        longFired.current = false;
        const rect = event.currentTarget.getBoundingClientRect();
        const anchor = { x: rect.left + rect.width / 2, y: rect.top };
        clearTimer();
        timer.current = window.setTimeout(() => {
          timer.current = 0;
          longFired.current = true;
          props.onLongPress(props.ariaLabel, anchor);
        }, 420);
        // 旋转类按钮：按下先转一步，长按连发由页面侧定时器接管
        props.onPress?.();
      }}
      onPointerUp={() => {
        clearTimer();
        props.onPressEnd?.();
      }}
      onPointerLeave={() => {
        clearTimer();
        props.onPressEnd?.();
      }}
      onPointerCancel={() => {
        clearTimer();
        props.onPressEnd?.();
      }}
      onClick={(event) => {
        if (props.onPress !== undefined) {
          // 按下时已经执行过，避免一次点击转两格
          return;
        }
        if (longFired.current) {
          longFired.current = false;
          return;
        }
        props.onClick(event);
      }}
      onContextMenu={(event) => event.preventDefault()}
      sx={{
        position: 'relative',
        height: 40,
        // 竖排：固定 40×40；横排：多按钮时允许等比收窄，避免窄屏溢出
        flex: props.vertical === true ? '0 0 auto' : '1 1 0',
        width: props.vertical === true ? 40 : undefined,
        minWidth: 0,
        maxWidth: props.vertical === true ? 40 : 44,
        p: 0,
        border: 'none',
        borderRadius: '50%',
        bgcolor: props.active ? pal.blue : 'transparent',
        color: props.active ? '#FFFFFF' : pal.text,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        cursor: 'pointer',
        transition: 'background-color 120ms ease, transform 120ms ease',
        '&:hover': { bgcolor: props.active ? pal.blue : pal.canvas },
        '&:active': {
          bgcolor: props.active ? pal.blue : pal.border,
          transform: 'scale(0.94)',
        },
      }}
    >
      {props.icon}
    </Box>
  );
}

/** GenePad 图谱底部控制面板 */
export function GpMapControls(props: GpMapControlsProps): JSX.Element {
  const pal = props.palette;
  const vertical = props.vertical === true;
  const iconSx = { fontSize: 20 } as const;

  const [tip, setTip] = useState<{ label: string; x: number; y: number } | null>(null);
  const tipTimer = useRef(0);

  const showTip = (label: string, anchor: { x: number; y: number }): void => {
    setTip({ label, x: anchor.x, y: anchor.y });
    if (tipTimer.current !== 0) {
      window.clearTimeout(tipTimer.current);
    }
    tipTimer.current = window.setTimeout(() => {
      tipTimer.current = 0;
      setTip(null);
    }, 1600);
  };

  /** 线性模式：两个旋转按钮换成左右平移箭头 */
  const linear = props.topology === 'linear';

  const switchLabel = vertical
    ? gpT('gp.map.switchShort', '切换', 'Switch')
    : props.topology === 'circular'
      ? gpT('gp.map.switchLinear', '切换成线性显示', 'Switch to Linear View')
      : gpT('gp.map.switchCircular', '切换成环形显示', 'Switch to Circular View');

  /** 横屏单列：4 个圆形按钮 + 底部「图标 + 切换」，宽度收窄避免遮挡序列 */
  const rotateCcw = (
    <SquareButton
      pal={pal}
      vertical={vertical}
      active={false}
      icon={linear ? <ArrowBackIcon sx={iconSx} /> : <RotateLeftIcon sx={iconSx} />}
      ariaLabel={
        linear
          ? gpT('gp.map.panLeft', '向左平移（长按连续）', 'Pan left (hold)')
          : gpT('gp.map.rotateCcw', '逆时针旋转（长按连续）', 'Rotate counter-clockwise (hold)')
      }
      onClick={() => undefined}
      onPress={props.onRotateCcw}
      onPressEnd={props.onRotateStop}
      onLongPress={showTip}
    />
  );
  const rotateCw = (
    <SquareButton
      pal={pal}
      vertical={vertical}
      active={false}
      icon={linear ? <ArrowForwardIcon sx={iconSx} /> : <RotateRightIcon sx={iconSx} />}
      ariaLabel={
        linear
          ? gpT('gp.map.panRight', '向右平移（长按连续）', 'Pan right (hold)')
          : gpT('gp.map.rotateCw', '顺时针旋转（长按连续）', 'Rotate clockwise (hold)')
      }
      onClick={() => undefined}
      onPress={props.onRotateCw}
      onPressEnd={props.onRotateStop}
      onLongPress={showTip}
    />
  );
  const resetButton = (
    <SquareButton
      pal={pal}
      vertical={vertical}
      active={false}
      icon={<RestartAltIcon sx={iconSx} />}
      ariaLabel={gpT('gp.map.resetView', '恢复默认视图', 'Reset view')}
      onClick={props.onResetView}
      onLongPress={showTip}
    />
  );
  const downloadButton = (
    <SquareButton
      pal={pal}
      vertical={vertical}
      active={false}
      icon={<FileDownloadIcon sx={iconSx} />}
      ariaLabel={gpT('gp.map.download', '导出图谱（PNG / PDF / PPT / SVG）', 'Export map (PNG / PDF / PPT / SVG)')}
      onClick={(event) => props.onDownload(event.currentTarget)}
      onLongPress={showTip}
    />
  );
  const switchButton = (
    <Box
      component="button"
      type="button"
      aria-label={switchLabel}
      onClick={props.onSwitchTopology}
      sx={{
        flex: vertical ? '0 0 auto' : '1 1 auto',
        width: vertical ? '100%' : undefined,
        minWidth: 0,
        height: vertical ? 46 : undefined,
        minHeight: vertical ? 46 : 40,
        px: vertical ? 0 : 1,
        py: 0,
        border: 'none',
        borderRadius: vertical ? '14px' : 2,
        bgcolor: pal.canvas,
        color: pal.text,
        fontSize: vertical ? 11 : 12.5,
        fontWeight: 600,
        display: 'flex',
        flexDirection: vertical ? 'column' : 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: vertical ? 0.125 : 0.5,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        transition: 'background-color 120ms ease, transform 120ms ease',
        '&:hover': { bgcolor: vertical ? pal.border : pal.canvas },
        '&:active': { transform: 'scale(0.95)' },
      }}
    >
      {vertical ? (
        <SwapVertIcon sx={{ fontSize: 18 }} />
      ) : (
        <SwapHorizIcon sx={{ fontSize: 18 }} />
      )}
      <Box component="span" sx={{ lineHeight: 1.1 }}>
        {switchLabel}
      </Box>
    </Box>
  );

  return (
    <Box
      sx={{
        position: 'relative',
        bgcolor: pal.surface,
        border: vertical ? 'none' : `1px solid ${pal.border}`,
        borderRadius: vertical ? '28px' : 3,
        boxShadow: vertical
          ? '0 2px 10px rgba(16, 24, 40, 0.10)'
          : '0 6px 24px rgba(16, 24, 40, 0.12)',
        px: 0.75,
        py: vertical ? 1 : 1.25,
        display: 'flex',
        flexDirection: 'column',
        alignItems: vertical ? 'center' : undefined,
        gap: vertical ? 0.5 : 1.25,
        width: '100%',
        boxSizing: 'border-box',
      }}
    >
      {/* 长按说明气泡（相对卡片定位；竖排时显示在左侧） */}
      {tip !== null && (
        <Box
          sx={{
            position: 'absolute',
            ...(vertical
              ? {
                  right: 'calc(100% + 8px)',
                  top: '50%',
                  transform: 'translateY(-50%)',
                }
              : {
                  left: '50%',
                  top: -42,
                  transform: 'translateX(-50%)',
                }),
            px: 1.25,
            py: 0.75,
            borderRadius: '8px',
            bgcolor: pal.text,
            color: pal.surface,
            fontSize: 12,
            fontWeight: 600,
            whiteSpace: 'nowrap',
            pointerEvents: 'none',
            boxShadow: '0 4px 14px rgba(0,0,0,0.22)',
            zIndex: 8,
          }}
        >
          {tip.label}
        </Box>
      )}

      {vertical ? (
        /* 横屏：单列 —— 旋转/平移、复位、下载 4 个圆按钮，底部「图标 + 切换」 */
        <>
          {rotateCcw}
          {rotateCw}
          {resetButton}
          {downloadButton}
          {switchButton}
        </>
      ) : (
        /* 竖屏：横向单行 —— 旋转/平移 → 复位 → 切换拓扑 → 下载 */
        <Box sx={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 0.75 }}>
          {rotateCcw}
          {rotateCw}
          {resetButton}
          {switchButton}
          {downloadButton}
        </Box>
      )}
    </Box>
  );
}

export default GpMapControls;
