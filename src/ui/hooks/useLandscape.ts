/**
 * 物理屏幕横竖屏判定。
 *
 * 不用 innerWidth / innerHeight 直接比较：软键盘弹出时 adjustResize 会把
 * 竖屏的可视高度压到比宽度小，会误判成横屏。优先 screen.orientation.type，
 * 读不到时退回 screen.width / screen.height。
 */
import { useEffect, useState } from 'react';

/** 读一次当前是否横屏（无副作用，可在事件回调里调用） */
export function detectLandscape(): boolean {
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

/** 横竖屏切换时重新渲染组件 */
export function useLandscape(): boolean {
  const [landscape, setLandscape] = useState(detectLandscape);
  useEffect(() => {
    const update = (): void => setLandscape(detectLandscape());
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    const screenOrientation = window.screen?.orientation;
    screenOrientation?.addEventListener('change', update);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      screenOrientation?.removeEventListener('change', update);
    };
  }, []);
  return landscape;
}

export default useLandscape;
