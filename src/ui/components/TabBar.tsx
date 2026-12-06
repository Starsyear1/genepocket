/**
 * 底部 5 项 Tab（PRD §4.1 / 移动端约束）。
 *
 * 56dp + `env(safe-area-inset-bottom)`；当前项图标与文字同为主色，未选中为次级色。
 * 触控目标高度 ≥ 48dp（整块可点）。
 */
import DonutLargeIcon from '@mui/icons-material/DonutLarge';
import FolderIcon from '@mui/icons-material/Folder';
import SettingsIcon from '@mui/icons-material/Settings';
import SubjectIcon from '@mui/icons-material/Subject';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

import { t, type I18nKey } from '../../i18n';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import type { TabId } from '../../store/uiStore';
import { ToolboxIcon } from './ToolIcons';

interface TabDef {
  id: TabId;
  icon: ReactNode;
  labelKey: I18nKey;
}

const TABS: readonly TabDef[] = Object.freeze([
  { id: 'files', icon: <FolderIcon />, labelKey: 'nav.files' },
  { id: 'seq', icon: <SubjectIcon />, labelKey: 'nav.seq' },
  { id: 'map', icon: <DonutLargeIcon />, labelKey: 'nav.map' },
  { id: 'analyze', icon: <ToolboxIcon />, labelKey: 'nav.analyze' },
  { id: 'more', icon: <SettingsIcon />, labelKey: 'settings.title' },
]);

export interface TabBarProps {
  value: TabId;
  onChange: (tab: TabId) => void;
  /** 需要显示未读红点的 Tab（如发现新版本时的「设置」） */
  dots?: Partial<Record<TabId, boolean>>;
}

/** 底部 Tab 栏 */
export function TabBar(props: TabBarProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);

  return (
    <Box
      component="nav"
      sx={{
        flex: '0 0 auto',
        display: 'flex',
        bgcolor: tokens.bg.surface,
        borderTop: `1px solid ${tokens.border}`,
        paddingBottom: 'var(--gp-safe-bottom)',
        zIndex: 4,
      }}
    >
      {TABS.map((tab) => {
        const active = tab.id === props.value;
        const color = active ? tokens.primary : tokens.text.secondary;
        return (
          <ButtonBase
            key={tab.id}
            onClick={() => props.onChange(tab.id)}
            aria-current={active ? 'page' : undefined}
            sx={{
              flex: '1 1 0',
              minWidth: 0,
              height: 'var(--gp-tabbar-height)',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'center',
              gap: '2px',
              color,
              '& svg': { fontSize: 22 },
            }}
          >
            <Box component="span" sx={{ position: 'relative', display: 'inline-flex' }}>
              {tab.icon}
              {props.dots?.[tab.id] === true && (
                <Box
                  component="span"
                  aria-label="new"
                  sx={{
                    position: 'absolute',
                    top: -1,
                    right: -4,
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    bgcolor: '#F04438',
                    border: `1px solid ${tokens.bg.surface}`,
                  }}
                />
              )}
            </Box>
            <Typography
              component="span"
              sx={{
                fontSize: 11,
                lineHeight: 1.2,
                fontWeight: active ? 600 : 400,
                color,
                whiteSpace: 'nowrap',
              }}
            >
              {t(tab.labelKey)}
            </Typography>
          </ButtonBase>
        );
      })}
    </Box>
  );
}

export default TabBar;
