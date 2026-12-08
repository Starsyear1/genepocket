/**
 * 扫描全序列并打开自动注释预览弹窗。
 *
 * 序列页「更多菜单」与图谱区「自动注释」按钮共用。
 */
import { findAutoAnnotationCandidates } from '../core/autoAnnotate';
import { gpT } from '../i18n/gp';
import { useAutoAnnotatePreviewStore } from '../store/autoAnnotatePreviewStore';
import { useDocStore } from '../store/docStore';
import { activeFeatureEntries, useFeatureLibraryStore } from '../store/featureLibraryStore';
import { useUiStore } from '../store/uiStore';

export function openAutoAnnotatePreview(): void {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    useUiStore
      .getState()
      .showToast({ message: gpT('gp.common.noDoc', '请先打开一个序列文件', 'Open a sequence file first') });
    return;
  }
  const library = useFeatureLibraryStore.getState();
  const entries = activeFeatureEntries({
    custom: library.custom,
    disabledBuiltinIds: library.disabledBuiltinIds,
    builtinOverrides: library.builtinOverrides,
  });
  const candidates = findAutoAnnotationCandidates({
    sequence: doc.sequence,
    topology: doc.topology,
    features: doc.features,
    entries,
  });
  useAutoAnnotatePreviewStore.getState().show(candidates);
}
