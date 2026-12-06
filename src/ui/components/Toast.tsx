/**
 * Snackbar 封装（ARCHITECTURE §12.4：Toast 统一 2 s，可撤销时 4 s）。
 * 不阻塞交互，出现时只占底部一条。
 */
import Alert from '@mui/material/Alert';
import Snackbar from '@mui/material/Snackbar';
import type { ReactNode } from 'react';

import { t } from '../../i18n';

export type ToastSeverity = 'info' | 'success' | 'warning' | 'error';

export interface ToastProps {
  open: boolean;
  message: ReactNode;
  /** 默认 2000 ms；有 action 时建议传 4000 */
  duration?: number;
  severity?: ToastSeverity;
  actionLabel?: string;
  onAction?: () => void;
  onClose: () => void;
}

/** 统一 Toast */
export function Toast(props: ToastProps): JSX.Element {
  const duration = props.duration ?? (props.actionLabel !== undefined ? 4000 : 2000);
  const handleClose = (_ev: unknown, reason?: string): void => {
    // 有撤销动作时不允许点别处就消失，否则用户来不及撤销
    if (reason === 'clickaway' && props.actionLabel !== undefined) {
      return;
    }
    props.onClose();
  };
  return (
    <Snackbar
      open={props.open}
      autoHideDuration={duration}
      onClose={handleClose}
      message={props.message}
      action={
        props.actionLabel !== undefined && props.onAction !== undefined ? (
          <button
            type="button"
            onClick={props.onAction}
            style={{
              background: 'transparent',
              border: 'none',
              color: 'inherit',
              fontWeight: 600,
              padding: '8px 12px',
              cursor: 'pointer',
            }}
          >
            {props.actionLabel}
          </button>
        ) : undefined
      }
      anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      sx={{
        // 不压底部 Tab：TabBar 56dp + 安全区 + 8dp 间距
        bottom: 'calc(var(--gp-tabbar-height, 56px) + var(--gp-safe-bottom, 0px) + 8px)',
        mb: 0,
      }}
    >
      {props.severity !== undefined ? (
        <Alert severity={props.severity} variant="filled" onClose={props.onClose} sx={{ width: '100%' }}>
          {props.message}
        </Alert>
      ) : undefined}
    </Snackbar>
  );
}

/** 便捷构造：纯文本成功提示 */
export function successToast(message: string): { message: string; severity: ToastSeverity } {
  return { message, severity: 'success' };
}

/** 通用错误 Toast 文案（禁止直接展示 err.message） */
export function errorToast(key: string): { message: string; severity: ToastSeverity } {
  return { message: t(key), severity: 'error' };
}

export default Toast;
