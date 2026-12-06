/**
 * 兼容 wrapper（浮层 worker 改造）。
 *
 * 旧页面（SequencePage 等）仍按原 props 签名 import 本组件；这里只把
 * 「open」转交 gpOverlayStore，实际 UI 由 AppShell 挂载的 GpOverlays /
 * MoreMenuOverlay 统一渲染，避免重复 UI。
 */
import { useEffect, useRef } from 'react';

import { useGpOverlayStore } from '../../store/gpOverlayStore';

export interface MoreMenuProps {
  open: boolean;
  onClose: () => void;
  dirty: boolean;
  onExportGenBank: () => void;
  onExportFasta: () => void;
  onCopySequence: () => void;
  onShare: () => void;
  onAddFeature: () => void;
  onViewerSettings: () => void;
  onGoto: () => void;
  onRestore: () => void;
  onDeleteFile: () => void;
}

/** 更多菜单（兼容 wrapper） */
export function MoreMenu(props: MoreMenuProps): JSX.Element | null {
  const overlayId = useGpOverlayStore((s) => s.id);
  const prevOverlayId = useRef(overlayId);

  useEffect(() => {
    if (props.open) {
      useGpOverlayStore.getState().open('more');
    }
  }, [props.open]);

  useEffect(() => {
    // 只有「原本是 more、随后变为 null」才是用户关掉了菜单；
    // 首次打开时 prev 为 null，不能被误判成关闭。
    const prev = prevOverlayId.current;
    prevOverlayId.current = overlayId;
    if (props.open && prev === 'more' && overlayId === null) {
      props.onClose();
    }
  }, [overlayId, props.open]);

  return null;
}

export default MoreMenu;
