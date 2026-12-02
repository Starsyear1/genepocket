/**
 * 统一底部弹层样板（ARCHITECTURE §2 / PRD 6.2）。
 * 硬性：高度 ≤ 85vh、内容区内部滚动、把手可见、关闭不压到底部 Tab。
 * 横屏可选 landscapeDialog：改用居中对话框（四周留白，点空白即可关闭），
 * 避免底部弹层在横屏占满高度、只剩一条很窄的遮罩可点。
 */
import CloseIcon from '@mui/icons-material/Close';
import Box from '@mui/material/Box';
import Dialog from '@mui/material/Dialog';
import Drawer from '@mui/material/Drawer';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import type { ReactNode, Ref } from 'react';

import { useLandscape } from '../hooks/useLandscape';

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  /** 标题（可省略，标题行高度会让内容跳动，所以需要时再传） */
  title?: ReactNode;
  children: ReactNode;
  /** 固定底部操作区（不随内容滚动） */
  actions?: ReactNode;
  /** 最大高度（vh），默认 85；传入值 > 85 会被夹到 85 */
  maxHeightVh?: number;
  /** true 时内容区不加水平内边距（列表类内容自己控制） */
  flush?: boolean;
  /** 内部滚动容器（需要记住滚动位置的页面用） */
  contentRef?: Ref<HTMLDivElement>;
  /** 横屏时改用居中对话框（四周留白，点空白关闭）；默认 false */
  landscapeDialog?: boolean;
}

/** 底部弹层 */
export function BottomSheet(props: BottomSheetProps): JSX.Element {
  const maxHeight = Math.min(85, props.maxHeightVh ?? 85);
  const landscape = useLandscape();

  if (props.landscapeDialog === true && landscape) {
    return (
      <Dialog
        open={props.open}
        onClose={props.onClose}
        maxWidth={false}
        PaperProps={{
          sx: {
            position: 'relative',
            width: 'min(92vw, 560px)',
            maxHeight: `${maxHeight}vh`,
            display: 'flex',
            flexDirection: 'column',
            borderRadius: 'var(--gp-sheet-radius, 16px)',
            backgroundImage: 'none',
          },
        }}
      >
        {/* 居中对话框没有把手，保留一个明确的关闭按钮 */}
        <IconButton
          aria-label="close"
          onClick={props.onClose}
          sx={{ position: 'absolute', right: 4, top: 4, zIndex: 1 }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
        {props.title !== undefined && (
          <Typography variant="h3" sx={{ px: 2, pr: 5, pt: 2, pb: 1 }}>
            {props.title}
          </Typography>
        )}
        <Box
          ref={props.contentRef}
          sx={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            px: props.flush === true ? 0 : 2,
            pt: props.title === undefined ? 2 : 0,
            pb: 2,
          }}
        >
          {props.children}
        </Box>
        {props.actions !== undefined && (
          <Box sx={{ px: 2, pt: 1, pb: 2, borderTop: 1, borderColor: 'divider' }}>
            {props.actions}
          </Box>
        )}
      </Dialog>
    );
  }

  return (
    <Drawer
      anchor="bottom"
      open={props.open}
      onClose={props.onClose}
      ModalProps={{ keepMounted: false }}
      PaperProps={{
        sx: {
          maxHeight: `${maxHeight}vh`,
          display: 'flex',
          flexDirection: 'column',
          borderTopLeftRadius: 'var(--gp-sheet-radius, 16px)',
          borderTopRightRadius: 'var(--gp-sheet-radius, 16px)',
          transition: 'transform 250ms cubic-bezier(.32,.72,0,1)',
          paddingBottom: 'var(--gp-safe-bottom)',
          backgroundImage: 'none',
        },
      }}
    >
      {/* 把手：给用户「可以下拉/关闭」的可供性 */}
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 1 }} aria-hidden>
        <Box sx={{ width: 36, height: 4, borderRadius: 2, bgcolor: 'text.disabled' }} />
      </Box>
      {props.title !== undefined && (
        <Typography variant="h3" sx={{ px: 2, pb: 1 }}>
          {props.title}
        </Typography>
      )}
      <Box
        ref={props.contentRef}
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overscrollBehavior: 'contain',
          px: props.flush === true ? 0 : 2,
          pb: 2,
        }}
      >
        {props.children}
      </Box>
      {props.actions !== undefined && (
        <Box sx={{ px: 2, pt: 1, pb: 2, borderTop: 1, borderColor: 'divider' }}>{props.actions}</Box>
      )}
    </Drawer>
  );
}

export default BottomSheet;
