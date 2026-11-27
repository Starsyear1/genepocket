/**
 * 兼容 wrapper（浮层 worker 改造）。
 * 保留原 props 签名；把长按菜单的打开转交 gpOverlayStore，
 * 实际 UI 由 GpOverlays / ContextMenuOverlay 统一渲染。
 */
import { useEffect } from 'react';

import { useGpOverlayStore } from '../../store/gpOverlayStore';
import { useUiStore } from '../../store/uiStore';

export interface SelectionContextMenuProps {
  open: boolean;
  rangeLabel: string;
  lengthLabel: string;
  onClose: () => void;
  onCopy: () => void;
  onCopyReverse: () => void;
  onAddFeature: () => void;
  onAddPrimer: () => void;
  onReplace: () => void;
  onCut: () => void;
  onDelete: () => void;
}

/** 长按选区菜单（兼容 wrapper） */
export function SelectionContextMenu(props: SelectionContextMenuProps): JSX.Element | null {
  useEffect(() => {
    if (props.open) {
      useGpOverlayStore.getState().open('context', {
        range: useUiStore.getState().selection.range,
      });
    }
  }, [props.open]);
  return null;
}

export default SelectionContextMenu;
