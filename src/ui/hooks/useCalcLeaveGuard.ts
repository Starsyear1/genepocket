import { useEffect } from 'react';

import { gpT } from '../../i18n/gp';
import { useUiStore } from '../../store/uiStore';

/**
 * 计算器页面的未保存离开守卫。
 * dirty 为 true 时，切换底部栏目、点返回或按 Android 返回键都会先弹二次确认，
 * 用户在确认框里点「离开」后才真正执行导航。
 */
export function useCalcLeaveGuard(dirty: boolean): void {
  const setLeaveGuard = useUiStore((state) => state.setLeaveGuard);

  useEffect(() => {
    if (!dirty) {
      return undefined;
    }
    setLeaveGuard((proceed) => {
      useUiStore.getState().openConfirm({
        title: gpT('gp.calc.leaveTitle', '有未保存的设置', 'Unsaved settings'),
        body: gpT(
          'gp.calc.leaveBody',
          '离开后当前填写的内容会丢失，确定要离开吗？',
          'Your current inputs will be lost. Leave anyway?',
        ),
        confirmLabel: gpT('gp.calc.leaveConfirm', '离开', 'Leave'),
        destructive: true,
        onConfirm: proceed,
      });
      return true;
    });
    return () => {
      if (useUiStore.getState().leaveGuard !== null) {
        setLeaveGuard(null);
      }
    };
  }, [dirty, setLeaveGuard]);
}
