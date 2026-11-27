/**
 * 选区拖动（ARCHITECTURE §6.4 / V-07）。
 *
 * 规则：
 * - 左右各 24 dp 死区（让给 Android 系统返回手势）
 * - 按下起选、拖动扩展；两端手柄可独立拖（`startHandleDrag`）
 * - **拖动期间在 pointermove 里立即算 base 并 commit**，不依赖 rAF —— rAF 只负责
 *   边缘自动滚动，这样后台标签页 / 低电量节流 / 指针捕获异常都不会让拖选失效
 * - pointerup 再用事件坐标兜底提交一次（防止最后一次 move 丢失）
 * - 选区最小 1 bp；反向拖过头自动交换
 * - 容器必须 `touch-action: pan-y`（上下滑=滚动，左右滑=框选）
 * - 例外：按在「选区内拖拽热区」（SelectionOverlay bandRects，touch-action:none）上时，
 *   上下滑 = 延长选区（可以一路框选到下方行里的引物），不再退化成纯滚动
 * - 滚动模型同 Android 拖选文本：手指在列表中部只延长选区；手指进入距上下边约
 *   1/5 屏的热区后列表开始滚动（跟手 + 持续加速，越贴边越快），手指回到中部立即停，
 *   选区端点始终停在手指下的碱基
 */
import { useCallback, useEffect, useRef } from 'react';

import type { Range } from '../../types';
import type { SeqMetrics } from '../seq/seqMetrics';

export interface PointerSelectApi {
  /** 容器 pointerdown；`fromBand` = 事件来自选区内拖拽热区 */
  handlePointerDown: (event: React.PointerEvent<HTMLDivElement>, fromBand?: boolean) => void;
  handlePointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
  handlePointerUp: (event: React.PointerEvent<HTMLDivElement>) => void;
  /** 指针被浏览器取消：框选途中不要结束（交给 touchmove 兜底继续） */
  handlePointerCancel: () => void;
  /** 手柄按下：固定另一端，只拖这一端 */
  startHandleDrag: (handle: 'start' | 'end', event: React.PointerEvent<HTMLDivElement>) => void;
  hitTest: (clientX: number, clientY: number) => number | null;
}

export interface PointerSelectOptions {
  containerRef: React.RefObject<HTMLDivElement>;
  metrics: SeqMetrics;
  seqLength: number;
  /** false 时不响应（例如搜索行打开、无文档） */
  enabled: boolean;
  /** 当前选区（拖手柄时用它固定另一端） */
  range: Range | null;
  onChange: (range: Range) => void;
  onDraggingChange?: (dragging: boolean) => void;
  /** 长按 500ms 未移动：1bp 选区 + viewport 坐标（GenePad 式上下文菜单 / 信息泡锚点） */
  onLongPress?: (range: Range, point: { x: number; y: number }) => void;
  /** 长按菜单已弹出后又继续拖动（想接着延长选区）：先关掉菜单再继续框选 */
  onLongPressCancel?: () => void;
  /** 选区锚点（viewport 坐标）：按下 / 抬手 / 长按时上报，供 SelectionBubble 定位 */
  onSelectionAnchor?: (point: { x: number; y: number }) => void;
  /** 轻点空白（未命中任何碱基、且没有拖动/滚动）→ 用于清除特征/引物高亮 */
  onBlankTap?: () => void;
  /**
   * 轻点（未拖动、未长按）→ 放置光标（不选中碱基）。
   * 传了它就不会再生成 1bp 选区；不传则保留旧的 1bp 选区行为。
   */
  onCaret?: (base: number) => void;
}

/** 左右死区（PRD 6.1） */
const DEAD_ZONE_PX = 24;

/**
 * 框选时的自动滚动（同 Android 拖选文本）：
 * 手指在列表中间只延长选区；进入距上下边 EDGE_ZONE 的热区后开始滚动，
 * 越贴近边缘越快，一直停在边缘就一直滚；手指离开热区立即停止。
 * 拖到列表外（如果手势没被系统接管）按满速处理。
 */
const AUTO_SCROLL_MIN = 3;
const AUTO_SCROLL_MAX = 34;
const EDGE_ZONE_MIN = 80;
const EDGE_ZONE_MAX = 144;
const EDGE_ZONE_RATIO = 0.2;

function edgeZoneOf(viewportHeight: number): number {
  return Math.min(EDGE_ZONE_MAX, Math.max(EDGE_ZONE_MIN, viewportHeight * EDGE_ZONE_RATIO));
}

/** 拖动起点与终点 → 规范化选区（0-based 半开，至少 1 bp，反向自动交换） */
export function selectionRangeBetween(a: number, b: number, seqLength: number): Range | null {
  const lo = Math.max(0, Math.min(a, b));
  const hi = Math.min(seqLength - 1, Math.max(a, b));
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) {
    return null;
  }
  const start = Math.min(lo, Math.max(0, seqLength - 1));
  const end = Math.min(seqLength, hi + 1);
  return end > start ? { start, end } : null;
}

export function usePointerSelect(options: PointerSelectOptions): PointerSelectApi {
  const { containerRef, metrics, seqLength, enabled, onChange, onDraggingChange } = options;

  const fixedRef = useRef(0);
  const movingRef = useRef(0);
  const activeRef = useRef(false);
  /** 是否已经真的移动过（用于区分「滚动起手」与「点一下选中一个碱基」） */
  const movedRef = useRef(false);
  const startPointRef = useRef<{ x: number; y: number } | null>(null);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);
  const longPressRef = useRef(0);
  /** 是否已捕获指针（首次移动后才捕获） */
  const capturedRef = useRef(false);
  const rafRef = useRef(0);
  /** 选区内按下等待长按时的起点（移动超阈值取消长按，视为滚动意图） */
  const longPressPointRef = useRef<{ x: number; y: number } | null>(null);
  /** 选区内轻点（未长按/未拖动）→ 抬起时收成 1bp 光标 */
  const pendingTapRef = useRef<{ base: number; point: { x: number; y: number } } | null>(null);
  /** 本次手势意图：未定 / 框选 / 滚动（一旦判定为框选就保持，避免手指抖动中断实时选区） */
  const dragModeRef = useRef<'none' | 'select' | 'scroll'>('none');
  /** 按下时未命中碱基：抬手若仍是轻点，就通知页面清除高亮 */
  const blankTapRef = useRef<{ x: number; y: number } | null>(null);
  /** 按在选区内拖拽热区上的状态（按下点 + 按下时选区）：拖过阈值后转为「延长选区」 */
  const bandStartRef = useRef<{ range: Range; point: { x: number; y: number } } | null>(null);
  /** 拖拽期间碱基的下/上限（选区内拖拽只允许把选区变长，不允许缩掉） */
  const clampRef = useRef<{ lo: number; hi: number }>({ lo: 0, hi: Number.MAX_SAFE_INTEGER });
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const hitTest = useCallback(
    (clientX: number, clientY: number): number | null => {
      const el = containerRef.current;
      if (el === null) {
        return null;
      }
      const rect = el.getBoundingClientRect();
      // 多行内容盒在滚动容器内水平居中（margin auto），命中测试必须用内容盒左缘，
      // 否则会整体偏移一段居中留白（表现为框选碱基错位）。
      const content = el.firstElementChild as HTMLElement | null;
      const contentLeft = content?.getBoundingClientRect().left ?? rect.left;
      const x = clientX - contentLeft;
      const y = clientY - rect.top;
      const base = metrics.baseAt(x, y, el.scrollTop);
      if (base === null || base >= seqLength) {
        return null;
      }
      return base;
    },
    [containerRef, metrics, seqLength],
  );

  const commit = useCallback(() => {
    const { onChange, seqLength: length } = optionsRef.current;
    const range = selectionRangeBetween(fixedRef.current, movingRef.current, length);
    if (range !== null) {
      onChange(range);
    }
  }, []);

  /** 拖拽夹取：选区内拖拽只允许延长（lo/hi 由手势方向决定） */
  const clampBase = useCallback((base: number): number => {
    const limit = clampRef.current;
    return Math.min(limit.hi, Math.max(limit.lo, base));
  }, []);

  /**
   * 手指拖出列表上下边界时，把命中点夹在视口内：
   * 选区端点停在最近可见碱基（不跳到屏幕外很远的行），剩下的交给 tick() 自动滚动接力，
   * 滚动一帧、端点前进一行 → 可以一直下拉、边滚边把选区延长下去。
   */
  const clampY = useCallback(
    (clientY: number): number => {
      const el = containerRef.current;
      if (el === null) {
        return clientY;
      }
      const rect = el.getBoundingClientRect();
      return Math.min(rect.bottom - 4, Math.max(rect.top + 4, clientY));
    },
    [containerRef],
  );

  /**
   * 手指在上下边缘热区内拖动时，让列表跟着手指滚（与 tick() 的匀速自动滚动叠加，
   * 保证手指一进入热区视图立刻有位移）。只跟随「远离中心」的方向，
   * 手指往回拉时不再反向拉视图，避免和 tick() 对冲。
   */
  const followEdgeScroll = useCallback(
    (clientY: number): void => {
      const el = containerRef.current;
      const prev = lastPointRef.current;
      if (el === null || prev === null) {
        return;
      }
      const dy = clientY - prev.y;
      if (dy === 0) {
        return;
      }
      const rect = el.getBoundingClientRect();
      const zone = edgeZoneOf(rect.height);
      const inBottom = clientY >= rect.bottom - zone;
      const inTop = clientY <= rect.top + zone;
      if ((inBottom && dy > 0) || (inTop && dy < 0)) {
        el.scrollTop += dy;
      }
    },
    [containerRef],
  );

  /** 指针坐标 → 立即落库（不等 rAF） */
  const applyPoint = useCallback(
    (clientX: number, clientY: number): number | null => {
      const hit = hitTest(clientX, clampY(clientY));
      if (hit === null) {
        return null;
      }
      const base = clampBase(hit);
      if (base !== movingRef.current) {
        movingRef.current = base;
        commit();
      }
      return base;
    },
    [clampBase, clampY, commit, hitTest],
  );

  const stopLongPress = useCallback(() => {
    if (longPressRef.current !== 0) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = 0;
    }
  }, []);

  const stopLoop = useCallback(() => {
    if (rafRef.current !== 0) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
  }, []);

  const tick = useCallback(() => {
    const el = containerRef.current;
    const point = lastPointRef.current;
    if (!activeRef.current || el === null || point === null) {
      rafRef.current = 0;
      return;
    }
    // 只是按在列表边缘、还没开始拖选：不要自动滚（否则一按下内容就自己跑）
    if (dragModeRef.current === 'none') {
      rafRef.current = requestAnimationFrame(tick);
      return;
    }
    const rect = el.getBoundingClientRect();
    // 手指在列表中部 → 列表不动，只延长选区；进入上下边缘热区 → 自动滚动，
    // 越贴近边缘越快；手指回到中部立即停止（同 Android 拖选文本，也兼容拖出列表）。
    const zone = edgeZoneOf(rect.height);
    const fromEdge = (distance: number): number =>
      AUTO_SCROLL_MIN + (AUTO_SCROLL_MAX - AUTO_SCROLL_MIN) * (1 - Math.max(0, distance) / zone);
    let delta = 0;
    if (point.y >= rect.bottom) {
      delta = AUTO_SCROLL_MAX;
    } else if (point.y <= rect.top) {
      delta = -AUTO_SCROLL_MAX;
    } else if (rect.bottom - point.y < zone) {
      delta = fromEdge(rect.bottom - point.y);
    } else if (point.y - rect.top < zone) {
      delta = -fromEdge(point.y - rect.top);
    }
    if (delta !== 0) {
      el.scrollTop += delta;
      // 滚动后指针下的碱基变了，补一次提交（拖动本身的落库在 pointermove 里同步做）。
      // 命中点用 clampY 夹在视口内：手指拖到列表外面时，端点停在边缘行，随滚动逐行前进。
      const content = el.firstElementChild as HTMLElement | null;
      const contentLeft = content?.getBoundingClientRect().left ?? rect.left;
      const hit = optionsRef.current.metrics.baseAt(
        point.x - contentLeft,
        clampY(point.y) - rect.top,
        el.scrollTop,
      );
      if (hit !== null && hit < optionsRef.current.seqLength) {
        const base = clampBase(hit);
        if (base !== movingRef.current) {
          movingRef.current = base;
          commit();
        }
      }
    }
    rafRef.current = requestAnimationFrame(tick);
  }, [clampBase, clampY, commit, containerRef]);

  const begin = useCallback(
    (fixedBase: number, movingBase: number, commitNow: boolean) => {
      fixedRef.current = fixedBase;
      movingRef.current = movingBase;
      activeRef.current = true;
      movedRef.current = commitNow;
      dragModeRef.current = commitNow ? 'select' : 'none';
      onDraggingChange?.(true);
      if (commitNow) {
        commit();
      }
      stopLoop();
      rafRef.current = requestAnimationFrame(tick);
    },
    [commit, onDraggingChange, stopLoop, tick],
  );

  /**
   * 选区内拖拽热区越过阈值：固定远端，只把手指所在那一端向外延长（只增不减），
   * 边缘自动滚动由 tick() 负责 → 可以一路下拉、边滚动边把选区延长到下方行的引物。
   */
  const startBandDrag = useCallback(
    (
      band: { range: Range; point: { x: number; y: number } },
      clientX: number,
      clientY: number,
      dy: number,
      pointerId: number,
    ) => {
      const hit = hitTest(clientX, clientY);
      if (hit === null) {
        return;
      }
      const { range } = band;
      const lastBase = Math.max(range.start, range.end - 1);
      // 手指已越出选区 → 朝该方向延长；仍在选区内 → 由上下方向决定（下拉延长终点）
      const growStart = hit <= range.start || (hit < range.end && dy < 0);
      if (growStart) {
        clampRef.current = { lo: 0, hi: range.start };
        begin(lastBase, Math.min(range.start, hit), true);
      } else {
        clampRef.current = { lo: lastBase, hi: seqLength - 1 };
        begin(range.start, Math.max(lastBase, hit), true);
      }
      lastPointRef.current = { x: clientX, y: clientY };
      startPointRef.current = null;
      capturedRef.current = true;
      try {
        containerRef.current?.setPointerCapture?.(pointerId);
      } catch {
        // 忽略：捕获失败时同容器内的 move 仍会冒泡到这里
      }
    },
    [begin, containerRef, hitTest, seqLength],
  );

  const end = useCallback(() => {
    stopLongPress();
    pendingTapRef.current = null;
    bandStartRef.current = null;
    longPressPointRef.current = null;
    blankTapRef.current = null;
    clampRef.current = { lo: 0, hi: Number.MAX_SAFE_INTEGER };
    // 没有移动过 = 点选：放光标（不选中碱基）；未提供 onCaret 时保留旧 1bp 选区
    if (activeRef.current && !movedRef.current) {
      if (optionsRef.current.onCaret !== undefined) {
        optionsRef.current.onCaret(movingRef.current);
      } else {
        commit();
      }
    }
    activeRef.current = false;
    movedRef.current = false;
    capturedRef.current = false;
    dragModeRef.current = 'none';
    startPointRef.current = null;
    lastPointRef.current = null;
    stopLoop();
    optionsRef.current.onDraggingChange?.(false);
  }, [commit, stopLoop]);

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLDivElement>, fromBand = false) => {
      blankTapRef.current = null;
      if (!enabled) {
        return;
      }
      const el = containerRef.current;
      if (el === null) {
        return;
      }
      const rect = el.getBoundingClientRect();
      // 死区：交给系统返回手势
      if (event.clientX - rect.left < DEAD_ZONE_PX || rect.right - event.clientX < DEAD_ZONE_PX) {
        return;
      }
      const base = hitTest(event.clientX, event.clientY);
      if (base === null) {
        // 点在空白处：先记下起点，抬手时若没移动再清除高亮
        blankTapRef.current = { x: event.clientX, y: event.clientY };
        return;
      }
      const downPoint = { x: event.clientX, y: event.clientY };
      lastPointRef.current = downPoint;
      // 按下点落在当前选区内：不 begin（begin 会把已框选范围重置成 1bp），
      // 选区保持不变，只启动长按定时器 —— 长按触发 → onLongPress(完整选区, point)，
      // 未长按就抬起 → 选区原样保留（菜单/编辑器因此能拿到完整范围）
      const existing = optionsRef.current.range;
      if (existing !== null && base >= existing.start && base < existing.end) {
        clampRef.current = { lo: 0, hi: Number.MAX_SAFE_INTEGER };
        // 按在选区里（含碱基/刻度之间的空隙）就记下，拖过阈值后转为「边滚动边延长选区」；
        // 不只热区：视觉上整条橙黄都像是可以抓住的
        bandStartRef.current = { range: existing, point: downPoint };
        if (fromBand) {
          // 按下就捕获指针：后续 move 始终回到列表容器，
          // 即使长按菜单弹出、手指继续拖动也收得到（用户「长按后再拖」的路径）
          capturedRef.current = true;
          try {
            containerRef.current?.setPointerCapture?.(event.pointerId);
          } catch {
            // 忽略：捕获失败时同容器内的 move 仍会冒泡到这里
          }
        }
        longPressPointRef.current = downPoint;
        // 轻点选区内部 = 收成单碱基光标；长按仍沿用完整选区弹菜单
        pendingTapRef.current = { base, point: downPoint };
        if (optionsRef.current.onLongPress !== undefined) {
          stopLongPress();
          longPressRef.current = window.setTimeout(() => {
            longPressRef.current = 0;
            longPressPointRef.current = null;
            pendingTapRef.current = null;
            // 保留 bandStartRef：菜单弹出后手指通常还按在屏幕上，
            // 若继续拖动就关掉菜单、接着延长选区（用户「稍微长按后再拖」的路径）
            optionsRef.current.onSelectionAnchor?.(downPoint);
            optionsRef.current.onLongPress?.(existing, downPoint);
          }, 500);
        }
        return;
      }
      bandStartRef.current = null;
      clampRef.current = { lo: 0, hi: Number.MAX_SAFE_INTEGER };
      longPressPointRef.current = null;
      pendingTapRef.current = null;
      const optionsAtDown = optionsRef.current;
      lastPointRef.current = downPoint;
      startPointRef.current = downPoint;
      begin(base, base, false);
      // 选区锚点：按下即上报（点选 1bp 也能让信息泡就近定位）
      optionsAtDown.onSelectionAnchor?.(downPoint);
      // 长按 500ms 未移动 → 1bp 选区 + 上下文菜单（GenePad 式），带上 viewport 坐标
      if (optionsAtDown.onLongPress !== undefined) {
        stopLongPress();
        longPressRef.current = window.setTimeout(() => {
          longPressRef.current = 0;
          activeRef.current = false;
          movedRef.current = true; // 之后的 pointerup 不再重复 commit
          stopLoop();
          optionsAtDown.onSelectionAnchor?.(downPoint);
          optionsAtDown.onLongPress?.({ start: base, end: base + 1 }, downPoint);
        }, 500);
      }
    },
    [begin, containerRef, enabled, hitTest, stopLongPress, stopLoop],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      // 空白处的按下：移动超过阈值即视为滚动，不再当作轻点
      const blankDown = blankTapRef.current;
      if (blankDown !== null) {
        const dx = event.clientX - blankDown.x;
        const dy = event.clientY - blankDown.y;
        if (dx * dx + dy * dy > 144) {
          blankTapRef.current = null;
        }
      }
      // 选区内按下等待长按：移动超过阈值（12px）视为滚动/拖动意图，取消长按
      // 注意 gate 只看 longPressPointRef：选区热区拖拽在没配 onLongPress 时也要能延长选区
      if (longPressPointRef.current !== null) {
        const origin = longPressPointRef.current;
        const dx = event.clientX - origin.x;
        const dy = event.clientY - origin.y;
        if (dx * dx + dy * dy > 144) {
          stopLongPress();
          longPressPointRef.current = null;
          pendingTapRef.current = null;
          // 按在选区内拖拽热区上：转为延长选区（边拖边自动滚动），而不是纯滚动
          const band = bandStartRef.current;
          bandStartRef.current = null;
          if (band !== null) {
            startBandDrag(band, event.clientX, event.clientY, dy, event.pointerId);
          }
        }
        return;
      }
      // 长按菜单已弹出、手指仍按在选区热区上并继续拖动：关掉菜单，接着「边滚边延长选区」
      const pendingBand = bandStartRef.current;
      if (!activeRef.current && pendingBand !== null) {
        const dx = event.clientX - pendingBand.point.x;
        const dy = event.clientY - pendingBand.point.y;
        if (dx * dx + dy * dy > 144) {
          bandStartRef.current = null;
          optionsRef.current.onLongPressCancel?.();
          startBandDrag(pendingBand, event.clientX, event.clientY, dy, event.pointerId);
        }
        return;
      }
      if (!activeRef.current) {
        return;
      }
      const start = startPointRef.current;
      if (start !== null) {
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        if (dx * dx + dy * dy > 36 && dragModeRef.current === 'none') {
          movedRef.current = true;
          // 移动超过死区即视为拖选/滚动意图：取消长按判定，
          // 否则慢速拖选（>500ms）会在拖动中途弹出长按菜单
          stopLongPress();
          if (Math.abs(dx) >= Math.abs(dy) * 0.8) {
            // 判定为框选后保持住：手指轻微上下抖动不能中断实时选区
            dragModeRef.current = 'select';
            if (!capturedRef.current) {
              capturedRef.current = true;
              try {
                containerRef.current?.setPointerCapture?.(event.pointerId);
              } catch {
                // 捕获失败不影响后续 move 事件（在同容器内仍会冒泡到这里）
              }
            }
          } else if (Math.abs(dy) > Math.abs(dx) * 1.2) {
            // 明显纵向 → 交还给原生滚动，不产生选区
            dragModeRef.current = 'scroll';
            activeRef.current = false;
            stopLoop();
            optionsRef.current.onDraggingChange?.(false);
            return;
          }
        }
      }
      // 边缘热区里列表跟手滚，再按滚动后的坐标落库（先滚再算，端点才停在手指下的碱基）
      if (dragModeRef.current === 'select' && activeRef.current) {
        followEdgeScroll(event.clientY);
      }
      lastPointRef.current = { x: event.clientX, y: event.clientY };
      // 关键：实时落库（每帧 pointermove 立即提交），松手前就能看到选区
      if (dragModeRef.current === 'select') {
        applyPoint(event.clientX, event.clientY);
      }
    },
    [applyPoint, containerRef, followEdgeScroll, startBandDrag, stopLongPress, stopLoop],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      // 空白处轻点（未拖动/未滚动）→ 清除特征、引物等高亮
      const blankDown = blankTapRef.current;
      blankTapRef.current = null;
      if (blankDown !== null) {
        const dx = event.clientX - blankDown.x;
        const dy = event.clientY - blankDown.y;
        if (dx * dx + dy * dy <= 144) {
          optionsRef.current.onBlankTap?.();
        }
        return;
      }
      // 选区内按下（未 begin）：轻点 → 收成 1bp 光标；长按已触发 → 保持选区
      if (!activeRef.current) {
        stopLongPress();
        longPressPointRef.current = null;
        bandStartRef.current = null;
        const tap = pendingTapRef.current;
        pendingTapRef.current = null;
        if (tap !== null) {
          if (optionsRef.current.onCaret !== undefined) {
            // 轻点选区内部 → 只放光标，取消选区（不选中碱基）
            optionsRef.current.onCaret(tap.base);
          } else {
            const caret = { start: tap.base, end: Math.min(seqLength, tap.base + 1) };
            onChange(caret);
          }
          optionsRef.current.onSelectionAnchor?.(tap.point);
        }
        return;
      }
      // 兜底：用抬手位置再算一次（最后一次 move 可能没到，或被 pointercancel 吃掉）
      if (movedRef.current) {
        applyPoint(event.clientX, event.clientY);
        // 拖选完成：上报抬手点，信息泡就近浮在选区松手处
        optionsRef.current.onSelectionAnchor?.({ x: event.clientX, y: event.clientY });
      }
      if (capturedRef.current) {
        capturedRef.current = false;
        try {
          containerRef.current?.releasePointerCapture?.(event.pointerId);
        } catch {
          // 忽略：指针可能已失效
        }
      }
      end();
    },
    [applyPoint, containerRef, end],
  );

  /**
   * 框选途中被 pointercancel 打断时（WebView 试图接管手势滚动），不要直接结束：
   * 保持 activeRef，后续 touchmove 会继续把选区延长到手指下，touchend 再收尾。
   */
  const handlePointerCancel = useCallback((): void => {
    blankTapRef.current = null;
    if (dragModeRef.current === 'select') {
      capturedRef.current = false;
      return;
    }
    end();
  }, [end]);

  const startHandleDrag = useCallback(
    (handle: 'start' | 'end', event: React.PointerEvent<HTMLDivElement>) => {
      if (!enabled) {
        return;
      }
      event.stopPropagation();
      event.preventDefault();
      const el = containerRef.current;
      if (el === null) {
        return;
      }
      const base = hitTest(event.clientX, event.clientY);
      const existing = optionsRef.current.range;
      clampRef.current = { lo: 0, hi: Number.MAX_SAFE_INTEGER };
      bandStartRef.current = null;
      if (handle === 'start') {
        // 手指按在内容左侧外（x 越界）时 hitTest 为 null：保持原起点，不要塌成 1bp
        const fixed = existing !== null ? existing.end - 1 : (base ?? 0);
        begin(fixed, base ?? existing?.start ?? fixed, true);
      } else {
        const fixed = existing !== null ? existing.start : (base ?? 0);
        begin(fixed, base ?? (existing !== null ? existing.end - 1 : fixed), true);
      }
      lastPointRef.current = { x: event.clientX, y: event.clientY };
      capturedRef.current = true;
      try {
        containerRef.current?.setPointerCapture?.(event.pointerId);
      } catch {
        // 忽略
      }
    },
    [begin, containerRef, enabled, hitTest],
  );

  // 指针在容器外抬起也要结束拖拽
  useEffect(() => {
    const onUp = (): void => {
      if (activeRef.current) {
        end();
      }
    };
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', handlePointerCancel);
    return () => {
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
    };
  }, [end, handlePointerCancel]);

  // 只有卸载时才停止自动滚动循环。注意不能放进上面那个 effect 的 cleanup：
  // 选区每次提交都会让父组件重渲染，effect 一旦重跑就会把 rAF 循环清掉，
  // 表现为「拖一下能滚、按住不放就不滚了」。
  useEffect(() => stopLoop, [stopLoop]);

  /**
   * 已判定为框选后，拦住原生纵向滚动（touch-action: pan-y 会在手指上下移动时接管手势，
   * 触发 pointercancel，框选就断在半路）。非 passive 监听才能 preventDefault；
   * 判为滚动意图（dragMode='scroll'）时不拦，正常滑动列表。
   *
   * 同时用 touchmove 做「兜底延长」：万一 WebView 已经收走手势（pointer 事件被 cancel），
   * 只要还在框选模式，就继续按触摸坐标延长选区，不必等下一次 pointermove。
   */
  useEffect(() => {
    const el = containerRef.current;
    if (el === null) {
      return;
    }
    const onTouchMove = (event: TouchEvent): void => {
      if (dragModeRef.current !== 'select') {
        return;
      }
      if (event.cancelable) {
        event.preventDefault();
      }
      const touch = event.touches[0];
      if (touch === undefined || !activeRef.current) {
        return;
      }
      // 与 pointermove 同样：热区内跟手滚动 + 落库（pointer 被 cancel 后只剩这条路）；
      // 停在边缘不动时由 tick() 持续滚
      followEdgeScroll(touch.clientY);
      lastPointRef.current = { x: touch.clientX, y: touch.clientY };
      applyPoint(touch.clientX, touch.clientY);
    };
    const onTouchEnd = (): void => {
      // pointercancel 之后可能收不到 pointerup：抬手时兜底收尾
      if (activeRef.current && dragModeRef.current === 'select') {
        end();
      }
    };
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd);
    window.addEventListener('touchcancel', onTouchEnd);
    return () => {
      el.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [applyPoint, containerRef, end, followEdgeScroll]);

  return {
    handlePointerDown,
    handlePointerMove,
    handlePointerUp,
    handlePointerCancel,
    startHandleDrag,
    hitTest,
  };
}

export default usePointerSelect;
