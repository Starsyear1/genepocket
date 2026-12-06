/**
 * 工具页 / 底部 Tab 的定制图标。
 *
 * 全部用 24×24 线性 SVG，颜色跟随 currentColor，尺寸由 MUI SvgIcon 控制。
 * 形状按用户确认的方案：工具箱、剪刀、引物箭头+模板、柱状图、
 * 连接件（按用户提供的图）、EP 管、DpnI 字样。
 */
import SvgIcon, { type SvgIconProps } from '@mui/material/SvgIcon';

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.7,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

/**
 * 甲基化（化学键 + CH3）：一根短横线右侧接 CH3 字样 */
export function MethylIcon(props: SvgIconProps): JSX.Element {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path {...stroke} d="M2.5 12h5.5" />
      <text
        x="8.5"
        y="14.6"
        fontFamily="Arial, Helvetica, sans-serif"
        fontSize="7.5"
        fontWeight="700"
        fill="currentColor"
        stroke="none"
      >
        CH3
      </text>
    </SvgIcon>
  );
}

/**
 * 工具箱（底部「工具」Tab） */
export function ToolboxIcon(props: SvgIconProps): JSX.Element {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path {...stroke} d="M3.5 9.2h17v8.6a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2V9.2Z" />
      <path {...stroke} d="M8.6 9V6.7a2 2 0 0 1 2-2h2.8a2 2 0 0 1 2 2V9" />
      <path {...stroke} d="M3.5 12.7h17" />
      <path {...stroke} d="M10.1 12.7v1.8h3.8v-1.8" />
    </SvgIcon>
  );
}

/** 引物箭头 + 模板（引物设计） */
export function PrimerIcon(props: SvgIconProps): JSX.Element {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path {...stroke} d="M3 16.8h18" />
      <path {...stroke} d="M6.2 16.8v2.4" />
      <path {...stroke} d="M10.4 16.8v2.4" />
      <path {...stroke} d="M14.6 16.8v2.4" />
      <path {...stroke} d="M18.8 16.8v2.4" />
      <path {...stroke} d="M4.4 8.2h8.8" />
      <path {...stroke} d="M10.8 5.7 13.6 8.2 10.8 10.7" />
      <path {...stroke} d="M6.4 12.4v2.6" />
      <path {...stroke} d="M12.4 12.4v2.6" />
    </SvgIcon>
  );
}

/** 向右半箭头（引物表入口）：横杆 + 上方斜边收尖的三角箭头 */
export function PrimerHalfArrowIcon(props: SvgIconProps): JSX.Element {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <path d="M2.5 14.2h10.9V7.4L22 16.6H2.5Z" fill="currentColor" />
    </SvgIcon>
  );
}

/** 柱状图（密码子使用频率表） */
export function CodonBarIcon(props: SvgIconProps): JSX.Element {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <rect x="4" y="13.2" width="3.4" height="7.2" rx="0.8" fill="currentColor" />
      <rect x="10.3" y="8.6" width="3.4" height="11.8" rx="0.8" fill="currentColor" />
      <rect x="16.6" y="11" width="3.4" height="9.4" rx="0.8" fill="currentColor" />
      <path {...stroke} d="M2.6 20.9h18.8" />
    </SvgIcon>
  );
}

/** 连接件（连接反应计算器，按用户手绘图：双圆环 + 折弯杆 + 半圆卡口 + 箭头） */
export function LigationIcon(props: SvgIconProps): JSX.Element {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <circle {...stroke} cx="5.4" cy="6.2" r="2.55" />
      <path {...stroke} d="M7.95 6.2h5.1l2.55 2.6" />
      <circle {...stroke} cx="5.4" cy="17.6" r="2.55" />
      <path {...stroke} d="M7.95 17.6h3.5l7.2-9.1" />
      <path {...stroke} d="M19.4 4.5a2.9 2.9 0 0 1 0 5.2z" />
      <path {...stroke} d="M19.7 13.2 16.7 15.6l3 2.4" />
      <path {...stroke} d="M19.9 13a2.9 2.9 0 0 1 0 5.2z" />
    </SvgIcon>
  );
}

/** EP 管（酶切反应计算器） */
export function EpTubeIcon(props: SvgIconProps): JSX.Element {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <rect {...stroke} x="7.4" y="3.3" width="9.2" height="3.3" rx="1.2" />
      <path {...stroke} d="M8.5 6.9h7l-.5 8.3a3.05 3.05 0 0 1-6.1 0z" />
      <path {...stroke} d="M9.05 12.4h5.9" />
    </SvgIcon>
  );
}

/** DpnI 字样（DpnI 酶量计算器） */
export function DpniIcon(props: SvgIconProps): JSX.Element {
  return (
    <SvgIcon {...props} viewBox="0 0 24 24">
      <text
        x="12"
        y="14.9"
        textAnchor="middle"
        fontSize="7.2"
        fontWeight="700"
        letterSpacing="-0.3"
        fontFamily="Arial, Helvetica, sans-serif"
        fill="currentColor"
        stroke="none"
      >
        DpnI
      </text>
    </SvgIcon>
  );
}
