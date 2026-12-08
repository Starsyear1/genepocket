/**
 * 顶部 56dp 栏（PRD §5 线框图 / 移动端约束）。
 *
 * 只放导航与低频操作：← / 文件名（可点开切换）/ ⌕ / ⋮。
 * 文件名一律单行 + 中间省略（保留扩展名），**绝不换行撑高**。
 */
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import HistoryIcon from '@mui/icons-material/History';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import SearchIcon from '@mui/icons-material/Search';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';

export interface TopBarProps {
  title: string;
  /** 次要行（例如长度 / 拓扑） */
  subtitle?: string;
  /** 顶部 `*` 修改标记 */
  dirty?: boolean;
  onBack?: () => void;
  onTitleClick?: () => void;
  onSearch?: () => void;
  onMore?: () => void;
  /** 修改记录（渲染在 ⌕ 左侧） */
  onHistory?: () => void;
  /** 历史记录图标是否有内容：无记录灰色，有记录蓝色 */
  historyActive?: boolean;
  /** 历史记录左侧的额外控件（序列页的碱基大小写切换） */
  caseControl?: ReactNode;
  /** 中间插槽（图谱页的环/线切换等） */
  center?: ReactNode;
  /** 右侧操作区最左侧的附加信息（序列页横屏时的选区信息卡，显示在 Aa 左边） */
  actionAccessory?: ReactNode;
  /** 右侧自定义按钮（覆盖默认的 ⌕ / ⋮） */
  actions?: ReactNode;
}

/** 中间省略：保留头尾，扩展名永远可见 */
export function middleEllipsis(text: string, max = 22): string {
  if (text.length <= max) {
    return text;
  }
  const head = Math.max(6, max - 10);
  const tail = 8;
  return `${text.slice(0, head)}…${text.slice(text.length - tail)}`;
}

/** 顶栏 */
export function TopBar(props: TopBarProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);

  return (
    <Box
      component="header"
      sx={{
        flex: '0 0 auto',
        paddingTop: 'var(--gp-safe-top)',
        bgcolor: tokens.bg.surface,
        borderBottom: `1px solid ${tokens.border}`,
        position: 'relative',
        zIndex: 3,
      }}
    >
      <Box
        sx={{
          height: 'var(--gp-topbar-height)',
          display: 'flex',
          alignItems: 'center',
          gap: 0.5,
          px: 0.5,
          minWidth: 0,
        }}
      >
        {props.onBack !== undefined && (
          <IconButton aria-label="back" onClick={props.onBack} sx={{ flex: '0 0 auto' }}>
            <ArrowBackIcon />
          </IconButton>
        )}

        <Box
          onClick={props.onTitleClick}
          role={props.onTitleClick !== undefined ? 'button' : undefined}
          tabIndex={props.onTitleClick !== undefined ? 0 : undefined}
          sx={{
            flex: '1 1 auto',
            minWidth: 0,
            px: props.onBack !== undefined ? 0 : 1.5,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            cursor: props.onTitleClick !== undefined ? 'pointer' : 'default',
            height: '100%',
          }}
        >
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minWidth: 0 }}>
            <Typography
              component="span"
              sx={{
                fontSize: 16,
                fontWeight: 600,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                minWidth: 0,
              }}
            >
              {middleEllipsis(props.title)}
            </Typography>
            {props.dirty === true && (
              <Box component="span" sx={{ color: tokens.primary, fontWeight: 700, flex: '0 0 auto' }}>
                *
              </Box>
            )}
            {props.onTitleClick !== undefined && (
              <Box component="span" sx={{ color: tokens.text.secondary, fontSize: 11, flex: '0 0 auto' }}>
                ▾
              </Box>
            )}
          </Box>
          {props.subtitle !== undefined && (
            <Typography
              component="span"
              sx={{
                fontSize: 11,
                color: tokens.text.secondary,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {props.subtitle}
            </Typography>
          )}
        </Box>

        {props.center !== undefined && <Box sx={{ flex: '0 0 auto' }}>{props.center}</Box>}

        {props.actions !== undefined ? (
          <Box sx={{ display: 'flex', alignItems: 'center', flex: '0 0 auto' }}>{props.actions}</Box>
        ) : (
          <Box sx={{ display: 'flex', alignItems: 'center', flex: '0 0 auto', minWidth: 0 }}>
            {props.actionAccessory}
            {props.caseControl}
            {props.onHistory !== undefined && (
              <IconButton aria-label="history" onClick={props.onHistory}>
                <HistoryIcon
                  sx={{ color: props.historyActive === true ? tokens.primary : tokens.text.secondary }}
                />
              </IconButton>
            )}
            {props.onSearch !== undefined && (
              <IconButton aria-label="search" onClick={props.onSearch}>
                <SearchIcon />
              </IconButton>
            )}
            {props.onMore !== undefined && (
              <IconButton aria-label="more" onClick={props.onMore}>
                <MoreVertIcon />
              </IconButton>
            )}
          </Box>
        )}
      </Box>
    </Box>
  );
}

export default TopBar;
