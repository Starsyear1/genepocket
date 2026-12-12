/**
 * 计算器底部操作栏：新建 / 保存 / 另存为。
 *
 * - 保存：有历史记录时覆盖当前记录，没有则新建一条；
 * - 另存为：仅当当前内容来自一条历史记录时可用（全新体系置灰）；
 * - 新建：由页面负责「从未保存过历史记录时二次确认」。
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';

import { gpT } from '../../i18n/gp';

export interface CalcActionBarProps {
  canSave: boolean;
  canSaveAs: boolean;
  onNew: () => void;
  onSave: () => void;
  onSaveAs: () => void;
}

export function CalcActionBar(props: CalcActionBarProps): JSX.Element {
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);
  const buttonSx = {
    flex: '1 1 0',
    height: 42,
    borderRadius: '10px',
    fontWeight: 700,
    fontSize: 13,
  } as const;
  return (
    <Box sx={{ display: 'flex', gap: 1 }}>
      <Button variant="outlined" sx={buttonSx} onClick={props.onNew}>
        {T('gp.calc.new', '新建', 'New')}
      </Button>
      <Button
        variant="contained"
        disableElevation
        sx={buttonSx}
        disabled={!props.canSave}
        onClick={props.onSave}
      >
        {T('gp.calc.save', '保存', 'Save')}
      </Button>
      <Button
        variant="outlined"
        sx={buttonSx}
        disabled={!props.canSaveAs}
        onClick={props.onSaveAs}
      >
        {T('gp.calc.saveAs', '另存为', 'Save as')}
      </Button>
    </Box>
  );
}
