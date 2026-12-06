/**
 * 二次确认对话框：破坏性操作（删除文件/删除 >100 bp/恢复原始）必须走这里。
 */
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import type { ReactNode } from 'react';

import { t } from '../../i18n';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** true → 确认按钮用 error 色（删除类） */
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** 二次确认 */
export function ConfirmDialog(props: ConfirmDialogProps): JSX.Element {
  return (
    <Dialog open={props.open} onClose={props.onCancel} maxWidth="xs" fullWidth>
      <DialogTitle>{props.title}</DialogTitle>
      {props.message !== undefined && (
        <DialogContent>
          <DialogContentText component="div">{props.message}</DialogContentText>
        </DialogContent>
      )}
      <DialogActions sx={{ px: 2, pb: 2 }}>
        <Button onClick={props.onCancel} color="inherit">
          {props.cancelLabel ?? t('common.cancel')}
        </Button>
        <Button
          onClick={props.onConfirm}
          variant="contained"
          color={props.destructive === true ? 'error' : 'primary'}
          autoFocus
        >
          {props.confirmLabel ?? t('common.confirm')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default ConfirmDialog;
