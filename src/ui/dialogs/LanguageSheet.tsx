/**
 * 语言选择弹层（PRD §4.1 弹层清单）。
 * 切换立即生效：`uiStore.setLanguage` → i18n.setLanguage + 持久化。
 */
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';

import { t } from '../../i18n';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';
import type { Language } from '../../types';

export interface LanguageSheetProps {
  open: boolean;
  onClose: () => void;
}

const OPTIONS: ReadonlyArray<{ value: Language; label: string }> = Object.freeze([
  { value: 'zh', label: '中文' },
  { value: 'en', label: 'English' },
]);

/** 语言选择 */
export function LanguageSheet(props: LanguageSheetProps): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const language = useUiStore((state) => state.language);
  const setLanguage = useUiStore((state) => state.setLanguage);

  return (
    <BottomSheet open={props.open} onClose={props.onClose} title={t('settings.language')} flush>
      <Box sx={{ pb: 2 }}>
        {OPTIONS.map((option) => (
          <ButtonBase
            key={option.value}
            onClick={() => {
              setLanguage(option.value);
              props.onClose();
            }}
            sx={{
              width: '100%',
              minHeight: 56,
              px: 2,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              borderBottom: `1px solid ${tokens.border}`,
            }}
          >
            <Typography sx={{ fontSize: 15 }}>
              {option.value === 'zh' ? (language === 'en' ? 'Chinese' : '中文') : option.label}
            </Typography>
            {language === option.value && (
              <Typography sx={{ fontSize: 13, color: tokens.primary }}>✓</Typography>
            )}
          </ButtonBase>
        ))}
      </Box>
    </BottomSheet>
  );
}

export default LanguageSheet;
