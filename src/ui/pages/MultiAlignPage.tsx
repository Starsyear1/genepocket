/**
 * 多序列比对页（分析模块独立栏目）。
 *
 * 只导入 FASTA：当前打开的文件（或手动输入的序列）作为模板，导入的每条序列
 * 分别与模板比对，保留原有的并排对齐视图与差异窗口。
 * 历史记录放在右上角，一条记录 = 一次比对（包含本次导入的全部序列）。
 */
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import Box from '@mui/material/Box';
import { useState } from 'react';

import { gpT } from '../../i18n/gp';
import { useDocStore } from '../../store/docStore';
import { useMultiAlignHistoryStore } from '../../store/multiAlignHistoryStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import MultiAlignHistorySheet from '../align/MultiAlignHistorySheet';
import MultiAlignPanel from '../align/MultiAlignPanel';
import EmptyState from '../components/EmptyState';
import TopBar from '../components/TopBar';

export function MultiAlignPage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const doc = useDocStore((state) => state.current);
  const back = useUiStore((state) => state.back);
  const setTab = useUiStore((state) => state.setTab);
  const showToast = useUiStore((state) => state.showToast);
  const historyEntries = useMultiAlignHistoryStore((state) => state.entries);
  const [historyOpen, setHistoryOpen] = useState(false);

  if (doc === null) {
    return (
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
        <TopBar
          title={gpT('gp.multi.title', '多序列比对', 'Multi-sequence alignment')}
          onBack={() => void back()}
          onHistory={() => setHistoryOpen(true)}
          historyActive={historyEntries.length > 0}
        />
        <Box sx={{ flex: '1 1 auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <EmptyState
            icon={<CompareArrowsIcon />}
            title={gpT('gp.multi.noDoc', '先打开一个模板文件', 'Open a template file first')}
            message={gpT(
              'gp.multi.noDocBody',
              '多序列比对以当前文件为模板，再导入多条 FASTA 序列分别比对。',
              'Multi-sequence alignment uses the current file as the template, then aligns each imported FASTA sequence to it.',
            )}
            actionLabel={gpT('gp.common.openFile', '打开文件', 'Open file')}
            onAction={() => setTab('files')}
          />
        </Box>
        <MultiAlignHistorySheet open={historyOpen} onClose={() => setHistoryOpen(false)} />
      </Box>
    );
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
      <TopBar
        title={gpT('gp.multi.title', '多序列比对', 'Multi-sequence alignment')}
        subtitle={doc.name}
        onBack={() => void back()}
        onHistory={() => setHistoryOpen(true)}
        historyActive={historyEntries.length > 0}
      />
      <MultiAlignPanel doc={doc} onToast={(message) => showToast({ message })} />
      <MultiAlignHistorySheet open={historyOpen} onClose={() => setHistoryOpen(false)} />
    </Box>
  );
}

export default MultiAlignPage;
