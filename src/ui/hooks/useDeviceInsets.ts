/**
 * 设备安全区与键盘高度（ARCHITECTURE §9.5 / §2 hooks）。
 *
 * 通过一个隐藏探针元素的 `env(safe-area-inset-*)` 实测安全区（Chrome/WebView 都会
 * 把 env() 解析成真实像素），不依赖 UA 判断，也不写死机型。
 */
import { useEffect, useState } from 'react';

export interface DeviceInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** 软键盘高度（0 = 收起） */
  keyboard: number;
}

/** 用探针测一个 env() 值 */
function measureEnv(expression: string): number {
  if (typeof document === 'undefined') {
    return 0;
  }
  const probe = document.createElement('div');
  probe.style.cssText = `position:fixed;left:-100px;top:-100px;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:${expression};`;
  document.body.appendChild(probe);
  const value = Number.parseFloat(getComputedStyle(probe).paddingTop) || 0;
  probe.remove();
  return value;
}

function measureInsets(): Omit<DeviceInsets, 'keyboard'> {
  return {
    top: measureEnv('env(safe-area-inset-top, 0px)'),
    bottom: measureEnv('env(safe-area-inset-bottom, 0px)'),
    left: measureEnv('env(safe-area-inset-left, 0px)'),
    right: measureEnv('env(safe-area-inset-right, 0px)'),
  };
}

function keyboardHeight(): number {
  if (typeof window === 'undefined' || window.visualViewport === null) {
    return 0;
  }
  const gap = window.innerHeight - window.visualViewport.height;
  return gap > 80 ? Math.round(gap) : 0;
}

/** 安全区 + 键盘高度（随旋转/键盘弹出实时更新） */
export function useDeviceInsets(): DeviceInsets {
  const [insets, setInsets] = useState<DeviceInsets>(() => ({
    top: 0,
    bottom: 0,
    left: 0,
    right: 0,
    keyboard: 0,
  }));

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }
    let frame = 0;
    const update = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const base = measureInsets();
        setInsets({ ...base, keyboard: keyboardHeight() });
      });
    };
    update();
    window.addEventListener('resize', update);
    window.addEventListener('orientationchange', update);
    window.visualViewport?.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
      window.visualViewport?.removeEventListener('resize', update);
    };
  }, []);

  return insets;
}

export default useDeviceInsets;
