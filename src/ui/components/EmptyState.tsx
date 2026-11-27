/**
 * 空态引导：图标 + 一句说明 + 可选主操作（PRD 各页面空态的统一表现）。
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

export interface EmptyStateProps {
  /** 建议传 MUI SvgIcon，尺寸由组件统一控制 */
  icon?: ReactNode;
  title: string;
  message?: string;
  actionLabel?: string;
  onAction?: () => void;
}

/** 空态 */
export function EmptyState(props: EmptyStateProps): JSX.Element {
  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        textAlign: 'center',
        gap: 1.5,
        py: 6,
        px: 3,
        color: 'text.secondary',
      }}
    >
      {props.icon !== undefined && (
        <Box sx={{ opacity: 0.6, display: 'flex', '& svg': { fontSize: 44 } }}>{props.icon}</Box>
      )}
      <Typography variant="h3" color="text.primary">
        {props.title}
      </Typography>
      {props.message !== undefined && (
        <Typography variant="body2" sx={{ maxWidth: 280 }}>
          {props.message}
        </Typography>
      )}
      {props.actionLabel !== undefined && props.onAction !== undefined && (
        <Button variant="contained" onClick={props.onAction} sx={{ mt: 1 }}>
          {props.actionLabel}
        </Button>
      )}
    </Box>
  );
}

export default EmptyState;
