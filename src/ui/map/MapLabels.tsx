/**
 * 环形贴弧标签层（GenePad 1:1 复刻）。
 *
 * 取代旧的「左右两列 + 横跨画布的长折线引线」：标签紧贴各自的特征弧，
 * 引线只有几像素，文字带一层 `surface` 色描边，保证在黄色 / 粉色等
 * 浅特征色下依旧清晰。标签颜色直接取 `gpFeatureColor()` 的结果。
 *
 * 布局（锚点 / 拐点 / 文字坐标）由 CircularMap 用几何函数算好，
 * 本组件只按给定坐标画，不做任何避让计算。
 */
import {
  useCallback,
  useEffect,
  useRef,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

/** 标注标签长按手势：移动/捏合时取消，触发后吞掉随后的普通 click。 */
export function useFeatureLabelLongPress(onLongPress?: (featureId: string) => void) {
  const pressRef = useRef<{ id: string; x: number; y: number; fired: boolean } | null>(null);
  const timerRef = useRef<number | null>(null);
  const suppressClickRef = useRef<string | null>(null);
  const callbackRef = useRef(onLongPress);
  callbackRef.current = onLongPress;

  const clearTimer = useCallback((): void => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const cancel = useCallback((): void => {
    clearTimer();
    pressRef.current = null;
    suppressClickRef.current = null;
  }, [clearTimer]);

  useEffect(() => cancel, [cancel]);

  const begin = useCallback(
    (event: ReactPointerEvent<Element>): boolean => {
      cancel();
      const target = event.target as Element | null;
      const featureId = target?.closest?.('[data-gp-feature]')?.getAttribute('data-gp-feature') ?? null;
      if (featureId === null || callbackRef.current === undefined) {
        return false;
      }
      pressRef.current = { id: featureId, x: event.clientX, y: event.clientY, fired: false };
      timerRef.current = window.setTimeout(() => {
        const press = pressRef.current;
        if (press === null) {
          return;
        }
        press.fired = true;
        suppressClickRef.current = press.id;
        timerRef.current = null;
        callbackRef.current?.(press.id);
      }, 480);
      return true;
    },
    [cancel],
  );

  /** 返回 true 表示长按已触发，图谱应停止平移并忽略本次抬手点选。 */
  const move = useCallback(
    (event: ReactPointerEvent<Element>): boolean => {
      const press = pressRef.current;
      if (press === null) {
        return false;
      }
      if (press.fired) {
        return true;
      }
      if (Math.abs(event.clientX - press.x) + Math.abs(event.clientY - press.y) >= 9) {
        clearTimer();
        pressRef.current = null;
      }
      return false;
    },
    [clearTimer],
  );

  const end = useCallback((): boolean => {
    const press = pressRef.current;
    clearTimer();
    pressRef.current = null;
    if (press === null || !press.fired) {
      return false;
    }
    const id = press.id;
    // click 会在 pointerup 后、下一个计时器任务前派发；没有 click 时也及时解除抑制。
    window.setTimeout(() => {
      if (suppressClickRef.current === id) {
        suppressClickRef.current = null;
      }
    }, 0);
    return true;
  }, [clearTimer]);

  /** 返回 true 表示这是长按后的残余 click，已阻止。 */
  const click = useCallback((event: ReactMouseEvent<Element>, featureId: string): boolean => {
    if (suppressClickRef.current !== featureId) {
      return false;
    }
    event.preventDefault();
    event.stopPropagation();
    suppressClickRef.current = null;
    return true;
  }, []);

  return { begin, move, end, cancel, click };
}

export interface GpArcLabel {
  id: string;
  text: string;
  /** 弧上锚点 */
  anchorX: number;
  anchorY: number;
  /** 引线拐点（径向外侧一小段） */
  elbowX: number;
  elbowY: number;
  /** 文字基线位置 */
  textX: number;
  textY: number;
  textAnchor: 'start' | 'end';
  /** 特征色（gpFeatureColor 结果） */
  color: string;
}

export interface MapLabelsProps {
  labels: readonly GpArcLabel[];
  onSelect: (id: string) => void;
  /** 文字描边底色（palette.surface），保证浅色文字可读 */
  haloColor: string;
  fontSize?: number;
  /** 字重（用户「标签窄一点」：默认收紧到 500） */
  fontWeight?: number;
}

/** 环形贴弧标签层 */
export function MapLabels(props: MapLabelsProps): JSX.Element {
  const fontSize = props.fontSize ?? 8.5;
  const fontWeight = props.fontWeight ?? 500;

  return (
    <g>
      {props.labels.map((label) => (
        <g key={label.id} onClick={() => props.onSelect(label.id)} style={{ cursor: 'pointer' }}>
          {/* 短引线：弧上锚点 → 文字旁拐点，不再是长折线 */}
          <polyline
            points={`${label.anchorX},${label.anchorY} ${label.elbowX},${label.elbowY}`}
            fill="none"
            stroke={label.color}
            strokeWidth={1}
            opacity={0.85}
            vectorEffect="non-scaling-stroke"
          />
          <text
            x={label.textX}
            y={label.textY}
            fill={label.color}
            stroke={props.haloColor}
            strokeWidth={2.6}
            style={{ paintOrder: 'stroke' }}
            fontSize={fontSize}
            fontWeight={fontWeight}
            textAnchor={label.textAnchor}
            dominantBaseline="middle"
          >
            {label.text}
          </text>
        </g>
      ))}
    </g>
  );
}

export default MapLabels;
