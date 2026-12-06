/**
 * 管理缓存（设置 → 存储）。
 *
 * 只清理应用内的临时数据 / 计算结果 / 编辑记录，不触碰文件库、回收站与文档内容：
 * - 酶切分析：位点缓存 + 酶切显示偏好 + 常用酶自定义 + 归档
 * - 连接计算器：保存的反应体系与选区
 * - 序列编辑记录：撤销 / 重做 / 修改记录
 * - 引物设计历史
 * - ORF 与分析结果
 *
 * 默认全选；点「清除所选缓存」后再弹一次确认窗，明确提示不可恢复。
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import Checkbox from '@mui/material/Checkbox';
import Divider from '@mui/material/Divider';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';

import { gpT } from '../../i18n/gp';
import { useAnalysisStore } from '../../store/analysisStore';
import { useCalcLibraryStore } from '../../store/calcLibraryStore';
import { useDocStore } from '../../store/docStore';
import { useEnzymeCommonStore } from '../../store/enzymeCommonStore';
import { useEnzymeDisplayStore } from '../../store/enzymeDisplayStore';
import { clearAllHistoryCaches } from '../../store/historyCache';
import { useOrfStore } from '../../store/orfStore';
import { usePrimerHistoryStore } from '../../store/primerHistoryStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';

type CacheKey = 'enzyme' | 'calc' | 'history' | 'primer' | 'analysis';

const ALL_KEYS: readonly CacheKey[] = ['enzyme', 'calc', 'history', 'primer', 'analysis'];

function allPicked(): Record<CacheKey, boolean> {
  return { enzyme: true, calc: true, history: true, primer: true, analysis: true };
}

export interface CacheManagerSheetProps {
  open: boolean;
  onClose: () => void;
}

export function CacheManagerSheet(props: CacheManagerSheetProps): JSX.Element {
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);

  const showToast = useUiStore((state) => state.showToast);
  const openConfirm = useUiStore((state) => state.openConfirm);

  const selectionCount = useCalcLibraryStore((state) => state.selections.length);
  const reactionCount = useCalcLibraryStore((state) => state.reactions.length);
  const ensureCalcLoaded = useCalcLibraryStore((state) => state.ensureLoaded);
  const primerCount = usePrimerHistoryStore((state) => state.entries.length);
  const undoCount = useDocStore((state) => state.undoStack.length);
  const redoCount = useDocStore((state) => state.redoStack.length);

  const [picked, setPicked] = useState<Record<CacheKey, boolean>>(allPicked);

  useEffect(() => {
    if (props.open) {
      setPicked(allPicked());
      void ensureCalcLoaded();
    }
  }, [props.open, ensureCalcLoaded]);

  const selectedKeys = ALL_KEYS.filter((key) => picked[key]);
  const toggle = (key: CacheKey): void => {
    setPicked((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const clear = (): void => {
    if (picked.enzyme) {
      useAnalysisStore.getState().clearSitesCache();
      useEnzymeDisplayStore.getState().reset();
      useEnzymeCommonStore.getState().reset();
    }
    if (picked.calc) {
      useCalcLibraryStore.getState().clearAll();
    }
    if (picked.history) {
      useDocStore.getState().clearHistory();
      void clearAllHistoryCaches();
    }
    if (picked.primer) {
      usePrimerHistoryStore.getState().clear();
    }
    if (picked.analysis) {
      useAnalysisStore.getState().clearPrimerResult();
      useAnalysisStore.getState().resetAlign();
      useOrfStore.getState().clear();
    }
    showToast({
      message: T('settings.cache.cleared', '缓存已清除', 'Cache cleared'),
    });
    props.onClose();
  };

  const confirmClear = (): void => {
    if (selectedKeys.length === 0) {
      showToast({
        message: T('settings.cache.none', '请至少选择一类缓存', 'Select at least one cache'),
      });
      return;
    }
    openConfirm({
      title: T('settings.cache.confirmTitle', '清除缓存？', 'Clear cache?'),
      body: T(
        'settings.cache.confirmBody',
        `将清除选中的 ${selectedKeys.length} 类缓存：酶切显示偏好会恢复默认，保存的计算器体系 / 选区、序列修改记录与引物历史将无法恢复。文件库中的序列文件、回收站与已保存的酶切反应记录不受影响。请谨慎操作。`,
        `The selected ${selectedKeys.length} cache categories will be cleared: enzyme display preferences return to defaults; saved calculator reactions/selections, edit history and primer history cannot be recovered. Sequence files, Trash and saved digestion records are unaffected. Proceed with care.`,
      ),
      confirmLabel: T('settings.cache.clear', '清除缓存', 'Clear cache'),
      destructive: true,
      onConfirm: clear,
    });
  };

  const cacheRow = (key: CacheKey, title: string, hint: string): JSX.Element => (
    <ButtonBase
      onClick={() => toggle(key)}
      sx={{ width: '100%', minHeight: 56, display: 'flex', alignItems: 'center', gap: 1 }}
    >
      <Box sx={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <Typography sx={{ fontSize: 14 }}>{title}</Typography>
        <Typography sx={{ fontSize: 11, color: tokens.text.secondary, lineHeight: 1.4 }}>
          {hint}
        </Typography>
      </Box>
      <Checkbox
        size="small"
        checked={picked[key]}
        onChange={() => toggle(key)}
        onClick={(event) => event.stopPropagation()}
        inputProps={{
          'aria-label': title,
        }}
      />
    </ButtonBase>
  );

  return (
    <BottomSheet
      open={props.open}
      onClose={props.onClose}
      title={T('settings.cache.title', '管理缓存', 'Manage cache')}
      maxHeightVh={78}
    >
      <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, lineHeight: 1.6, mb: 1 }}>
        {T(
          'settings.cache.hint',
          '缓存清除后无法恢复，请谨慎操作；不会删除文件库中的序列文件、回收站内容或文档内保存的酶切反应记录。',
          'Cleared cache cannot be recovered. Sequence files, Trash and saved digestion records inside documents are not deleted.',
        )}
      </Typography>

      {cacheRow(
        'enzyme',
        T('settings.cache.enzyme', '酶切分析缓存', 'Enzyme analysis cache'),
        T(
          'settings.cache.enzymeHint',
          '位点计算结果、酶切显示偏好、常用酶自定义与归档',
          'Site results, display preferences, custom common enzymes and archives',
        ),
      )}
      <Divider />
      {cacheRow(
        'calc',
        T('settings.cache.calc', '连接计算器', 'Ligation calculator'),
        T(
          'settings.cache.calcHint',
          `保存的反应体系与选区（${selectionCount + reactionCount} 项）`,
          `Saved reactions and selections (${selectionCount + reactionCount})`,
        ),
      )}
      <Divider />
      {cacheRow(
        'history',
        T('settings.cache.history', '序列编辑记录', 'Sequence edit history'),
        T(
          'settings.cache.historyHint',
          `当前文件撤销 / 重做 ${undoCount + redoCount} 条；同时清除所有文件的修改历史缓存`,
          `Current file: ${undoCount + redoCount} undo/redo entries; also clears cached history of all files`,
        ),
      )}
      <Divider />
      {cacheRow(
        'primer',
        T('settings.cache.primer', '引物设计历史', 'Primer design history'),
        T(
          'settings.cache.primerHint',
          `已保存 ${primerCount} 条`,
          `Saved ${primerCount} record(s)`,
        ),
      )}
      <Divider />
      {cacheRow(
        'analysis',
        T('settings.cache.analysis', 'ORF 与分析结果', 'ORF & analysis results'),
        T(
          'settings.cache.analysisHint',
          '当前 ORF 轨道、引物设计与序列比对结果',
          'Current ORF track, primer design and alignment results',
        ),
      )}

      <Button
        fullWidth
        variant="contained"
        color="error"
        disabled={selectedKeys.length === 0}
        onClick={confirmClear}
        sx={{ mt: 2, minHeight: 44, fontSize: 13 }}
      >
        {T(
          'settings.cache.clearN',
          `清除所选缓存（${selectedKeys.length} 项）`,
          `Clear selected cache (${selectedKeys.length})`,
        )}
      </Button>
    </BottomSheet>
  );
}

export default CacheManagerSheet;
