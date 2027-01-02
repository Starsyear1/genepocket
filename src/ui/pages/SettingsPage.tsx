/**
 * 设置页（PRD §4.1 ⑧ / T17）。
 *
 * 主题三态 / 语言 / Tm 参数 / 酶库范围 / 导出换行 / 复制格式 / 关于 + 数据署名。
 * 所有改动**即时生效并持久化**（走 uiStore.updateSettings → IndexedDB）。
 */
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import FolderIcon from '@mui/icons-material/Folder';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import ButtonBase from '@mui/material/ButtonBase';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import Divider from '@mui/material/Divider';
import IconButton from '@mui/material/IconButton';
import MuiLink from '@mui/material/Link';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { useEffect, useMemo, useRef, useState } from 'react';

import { ENZYME_COUNT } from '../../data/enzymes';
import { CHANGELOG_EN_MD, CHANGELOG_MD, USAGE_EN_MD, USAGE_MD } from '../../content/docs';
import { localizedUpdateMarkdown, RELEASES_PAGE } from '../../core/update';
import { t } from '../../i18n';
import { gpT } from '../../i18n/gp';
import { writeClipboard } from '../../native/clipboard';
import { openAppSettings } from '../../native/fileTools';
import { isOcrInstalled, openOcrDownload } from '../../native/ocr';
import { useUiStore } from '../../store/uiStore';
import { useAiStore } from '../../store/aiStore';
import { createDefaultSettings } from '../../store/persist';
import { useTrashStore, TRASH_RETENTION_DAYS, type TrashEntry } from '../../store/trashStore';
import { useAppUpdateStore, checkAppUpdate as runAppUpdateCheck } from '../../store/appUpdateStore';
import { useEnzymeManualStore } from '../../store/enzymeManualStore';
import { activeFeatureEntries, useFeatureLibraryStore } from '../../store/featureLibraryStore';
import { useGelMarkerStore } from '../../store/gelMarkerStore';
import { usePrimerLibraryStore } from '../../store/primerLibraryStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import BottomSheet from '../components/BottomSheet';
import CacheManagerSheet from '../dialogs/CacheManagerSheet';
import EnzymeDataManagerSheet from '../dialogs/EnzymeDataManagerSheet';
import FeatureLibraryManagerSheet from '../dialogs/FeatureLibraryManagerSheet';
import GelMarkerManagerSheet from '../dialogs/GelMarkerManagerSheet';
import ManualManagerSheet from '../dialogs/ManualManagerSheet';
import PrimerLibraryManagerSheet from '../dialogs/PrimerLibraryManagerSheet';
import UniversalPrimerManagerSheet from '../dialogs/UniversalPrimerManagerSheet';
import { MarkdownDoc, MarkdownPage } from '../components/MarkdownDoc';
import NumberSliderField from '../components/NumberSliderField';
import SegmentedControl from '../components/SegmentedControl';
import LanguageSheet from '../dialogs/LanguageSheet';
import { AiSettingsDialog } from '../ai/AiSettingsDialog';
import { AiUsageDialog } from '../ai/AiUsageDialog';
import TopBar from '../components/TopBar';
import type { Language, ThemeMode } from '../../types';

/** 版本号：vite define 注入（= package.json 的 version） */
function appVersion(): string {
  return typeof __APP_VERSION__ === 'undefined' ? '0.1.0' : __APP_VERSION__;
}

/** 反馈邮箱（开发者 QQ 邮箱） */
const FEEDBACK_EMAIL = '2549672825@qq.com';

/** 回收站剩余天数（0 表示今天到期） */
function daysLeftLabel(entry: TrashEntry): number {
  return Math.max(0, TRASH_RETENTION_DAYS - Math.floor((Date.now() - entry.deletedAt) / 86400000));
}

/** 设置页 */
export function SettingsPage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const T = (key: string, zh: string, en: string): string => gpT(key, zh, en);

  const settings = useUiStore((state) => state.settings);
  const setThemeMode = useUiStore((state) => state.setThemeMode);
  const updateSettings = useUiStore((state) => state.updateSettings);
  const setDialog = useUiStore((state) => state.setDialog);
  const dialog = useUiStore((state) => state.dialog);
  const closeDialog = useUiStore((state) => state.closeDialog);
  const showToast = useUiStore((state) => state.showToast);
  const openConfirm = useUiStore((state) => state.openConfirm);
  const trashItems = useTrashStore((state) => state.items);
  const manuals = useEnzymeManualStore((state) => state.manuals);
  const gelMarkers = useGelMarkerStore((state) => state.markers);
  const gelMarkerSelectedId = useGelMarkerStore((state) => state.selectedId);
  const featureLibraryCustom = useFeatureLibraryStore((state) => state.custom);
  const featureLibraryDisabled = useFeatureLibraryStore((state) => state.disabledBuiltinIds);
  const featureLibraryOverrides = useFeatureLibraryStore((state) => state.builtinOverrides);
  const featureLibraryCount = useMemo(
    () =>
      activeFeatureEntries({
        custom: featureLibraryCustom,
        disabledBuiltinIds: featureLibraryDisabled,
        builtinOverrides: featureLibraryOverrides,
      }).length,
    [featureLibraryCustom, featureLibraryDisabled, featureLibraryOverrides],
  );
  const manualCount = useMemo(
    () => Object.values(manuals).reduce((total, list) => total + list.length, 0),
    [manuals],
  );
  const primerLibraryCount = usePrimerLibraryStore((state) => state.entries.length);
  const universalLibraryCount = usePrimerLibraryStore((state) => state.universal.length);
  const universalPrimerCount = usePrimerLibraryStore((state) =>
    state.universal.reduce((total, library) => total + library.entries.length, 0),
  );
  const [trashOpen, setTrashOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiUsageOpen, setAiUsageOpen] = useState(false);
  const [ocrOpen, setOcrOpen] = useState(false);
  const [ocrInstalled, setOcrInstalled] = useState(false);

  useEffect(() => {
    if (ocrOpen) {
      void isOcrInstalled().then(setOcrInstalled);
    }
  }, [ocrOpen]);
  const aiActive = useAiStore((state) => state.active);
  const aiModel = useAiStore((state) => {
    const provider = state.providers.find((item) => item.id === state.activeProviderId);
    return provider === undefined ? '' : `${provider.name} · ${provider.model}`;
  });
  const noWrap = settings.exportLineWidth === 0;
  const lastWidthRef = useRef(settings.exportLineWidth > 0 ? settings.exportLineWidth : 60);
  const [lineWidthDraft, setLineWidthDraft] = useState(
    String(settings.exportLineWidth > 0 ? settings.exportLineWidth : 60),
  );
  useEffect(() => {
    if (settings.exportLineWidth > 0) {
      lastWidthRef.current = settings.exportLineWidth;
      setLineWidthDraft(String(settings.exportLineWidth));
    }
  }, [settings.exportLineWidth]);
  /** 失焦或回车时把输入限制在 30–120，非法值恢复为当前设置 */
  const commitLineWidth = (): void => {
    const parsed = Number.parseInt(lineWidthDraft, 10);
    if (!Number.isFinite(parsed)) {
      setLineWidthDraft(String(lastWidthRef.current));
      return;
    }
    const next = Math.max(30, Math.min(120, parsed));
    setLineWidthDraft(String(next));
    if (next !== settings.exportLineWidth) {
      updateSettings({ exportLineWidth: next });
    }
  };
  const toggleNoWrap = (checked: boolean): void => {
    if (checked) {
      updateSettings({ exportLineWidth: 0 });
      return;
    }
    const next = Math.max(30, lastWidthRef.current || 60);
    setLineWidthDraft(String(next));
    updateSettings({ exportLineWidth: next });
  };

  const [updateOpen, setUpdateOpen] = useState(false);
  const updateChecking = useAppUpdateStore((state) => state.checking);
  const updateInfo = useAppUpdateStore((state) => state.info);
  /** 当前所在的回收站文件夹条目（null = 根级） */
  const [trashParentId, setTrashParentId] = useState<string | null>(null);
  const trashRootCount = trashItems.filter((entry) => entry.parentId === null).length;
  const trashVisible = useMemo(
    () =>
      trashItems
        .filter((entry) => entry.parentId === trashParentId)
        .sort((a, b) => {
          if (a.kind !== b.kind) {
            return a.kind === 'folder' ? -1 : 1;
          }
          return b.deletedAt - a.deletedAt;
        }),
    [trashItems, trashParentId],
  );
  /** 当前所在回收站文件夹的路径（根 = []），用于面包屑与返回 */
  const trashPath = useMemo(() => {
    const byId = new Map(trashItems.map((entry) => [entry.id, entry]));
    const out: TrashEntry[] = [];
    let cursor = trashParentId === null ? undefined : byId.get(trashParentId);
    let guard = 0;
    while (cursor !== undefined && guard < 100) {
      out.unshift(cursor);
      cursor = cursor.parentId === null ? undefined : byId.get(cursor.parentId);
      guard += 1;
    }
    return out;
  }, [trashItems, trashParentId]);

  // 启动时清理超过 10 天的回收站条目
  useEffect(() => {
    void useTrashStore.getState().purgeExpired();
  }, []);

  // 当前所在文件夹被恢复/永久删除后回到根级，避免停留在已不存在的目录
  useEffect(() => {
    if (trashParentId !== null && !trashItems.some((entry) => entry.id === trashParentId)) {
      setTrashParentId(null);
    }
  }, [trashItems, trashParentId]);

  /** 恢复单条（文件夹会连同其中的文件一起恢复） */
  const restoreTrash = async (entry: TrashEntry): Promise<void> => {
    const ok = await useTrashStore.getState().restore(entry.id);
    if (!ok) {
      showToast({
        message: T('trash.restoreFailed', '恢复失败：回收站内容已丢失', 'Restore failed: trash content missing'),
      });
      return;
    }
    showToast({
      message: T('trash.restored', `已恢复「${entry.name}」到文件库`, `Restored “${entry.name}” to Files`),
    });
  };

  /** 恢复当前层级全部条目 */
  const restoreAllTrash = async (): Promise<void> => {
    const entries = trashVisible.slice();
    if (entries.length === 0) {
      return;
    }
    let restored = 0;
    for (const entry of entries) {
      if (await useTrashStore.getState().restore(entry.id)) {
        restored += 1;
      }
    }
    showToast({
      message:
        restored === entries.length
          ? T('trash.restoredAll', `已恢复全部 ${restored} 项`, `Restored all ${restored} item(s)`)
          : T(
              'trash.restoredPartial',
              `已恢复 ${restored}/${entries.length} 项，其余内容已丢失`,
              `Restored ${restored}/${entries.length} item(s); the rest were unavailable`,
            ),
    });
  };

  /** 永久删除当前层级全部条目（带确认；真实文件一并清理） */
  const purgeAllTrash = (): void => {
    const entries = trashVisible.slice();
    const count = entries.length;
    if (count === 0) {
      return;
    }
    openConfirm({
      title: T('trash.purgeAllTitle', '全部永久删除？', 'Delete all permanently?'),
      body: T(
        'trash.purgeAllBody',
        `回收站中此层级的 ${count} 项将被永久删除，无法恢复。`,
        `All ${count} item(s) at this level in Trash will be permanently deleted.`,
      ),
      confirmLabel: T('trash.purgeAll', '全部永久删除', 'Delete all'),
      destructive: true,
      onConfirm: () => {
        void (async () => {
          for (const entry of entries) {
            await useTrashStore.getState().purge(entry.id);
          }
          showToast({
            message: T(
              'trash.purgedAll',
              `已永久删除 ${count} 项`,
              `Permanently deleted ${count} item(s)`,
            ),
          });
        })();
      },
    });
  };

  /** 回收站行副标题：文件夹显示子项数量，文件显示删除时间与剩余天数 */
  const trashMetaText = (entry: TrashEntry): string => {
    const days = daysLeftLabel(entry);
    const kept =
      days <= 3
        ? T(
            'settings.trash.urgent',
            `仅剩 ${days} 天，即将永久删除`,
            `Only ${days} day(s) left before permanent deletion`,
          )
        : T('settings.trash.kept', `剩余 ${days} 天`, `${days} day(s) left`);
    const when = new Date(entry.deletedAt).toLocaleString();
    if (entry.kind === 'folder') {
      const count = trashItems.filter((item) => item.parentId === entry.id).length;
      return `${count} ${T('trash.itemsUnit', '项', 'item(s)')} · ${when} · ${kept}`;
    }
    return `${when} · ${kept}`;
  };

  const [aboutOpen, setAboutOpen] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [docView, setDocView] = useState<'help' | 'changelog' | null>(null);
  // 关闭动画期间保持当前文档，避免 docView 归空后内容切回使用说明造成闪现
  const [docOpen, setDocOpen] = useState(false);
  const [enzymeMgrOpen, setEnzymeMgrOpen] = useState(false);
  const [manualsOpen, setManualsOpen] = useState(false);
  const [markerOpen, setMarkerOpen] = useState(false);
  const [featureLibOpen, setFeatureLibOpen] = useState(false);
  const [primerLibOpen, setPrimerLibOpen] = useState(false);
  const [universalLibOpen, setUniversalLibOpen] = useState(false);
  const [cacheOpen, setCacheOpen] = useState(false);
  const [tmOpen, setTmOpen] = useState(false);
  /** 邮箱长按复制计时器 / 长按已触发（吞掉随后的 click） */
  const emailPressRef = useRef(0);
  const emailLongFiredRef = useRef(false);

  const copyEmail = (): void => {
    void writeClipboard(FEEDBACK_EMAIL).then((ok) => {
      showToast({
        message: ok
          ? T('settings.feedback.emailCopied', '邮箱已复制', 'Email copied')
          : T('settings.feedback.emailCopyFailed', '复制失败，请手动记录邮箱', 'Copy failed'),
      });
    });
  };

  const section = (title: string, children: ReactNode): JSX.Element => (
    <Box sx={{ mt: 2 }}>
      <Typography sx={{ fontSize: 12, color: tokens.text.secondary, px: 0.5, mb: 0.75 }}>
        {title}
      </Typography>
      <Box
        sx={{
          borderRadius: 2,
          bgcolor: tokens.bg.surface,
          border: `1px solid ${tokens.border}`,
          px: 1.5,
          py: 0.5,
        }}
      >
        {children}
      </Box>
    </Box>
  );

  const row = (label: string, right: ReactNode): JSX.Element => (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minHeight: 52 }}>
      <Typography sx={{ fontSize: 14, flex: '1 1 auto' }}>{label}</Typography>
      {right}
    </Box>
  );

  const linkRow = (label: string, value: string, onClick: () => void): JSX.Element => (
    <ButtonBase
      onClick={onClick}
      sx={{ width: '100%', minHeight: 52, display: 'flex', alignItems: 'center', gap: 1 }}
    >
      <Typography sx={{ fontSize: 14, flex: '1 1 auto', textAlign: 'left' }}>{label}</Typography>
      <Typography sx={{ fontSize: 13, color: tokens.text.secondary }} noWrap>
        {value}
      </Typography>
      <ChevronRightIcon fontSize="small" sx={{ color: tokens.text.secondary }} />
    </ButtonBase>
  );

  const languageLabel = (lang: Language): string =>
    lang === 'zh' ? T('settings.language.zh', '中文', 'Chinese') : 'English';

  /** 检查更新：已有检查结果时直接打开弹窗，否则发起一次手动检查 */
  const handleCheckUpdate = async (): Promise<void> => {
    if (updateChecking) {
      return;
    }
    const store = useAppUpdateStore.getState();
    if (store.info !== null) {
      store.markSeen();
      setUpdateOpen(true);
      return;
    }
    const result = await runAppUpdateCheck('manual', appVersion());
    if (result.kind === 'update') {
      useAppUpdateStore.getState().markSeen();
      setUpdateOpen(true);
    } else if (result.kind === 'latest') {
      showToast({
        message: T(
          'settings.update.latest',
          `已是最新版本 v${appVersion()}`,
          `Already up to date (v${appVersion()})`,
        ),
      });
    } else if (result.kind === 'error') {
      showToast({
        message: T('settings.update.failed', '检查失败，请检查网络', 'Check failed. Please check your network'),
        actionLabel: T('settings.update.openReleases', '打开 Releases', 'Open Releases'),
        onAction: () => window.open(RELEASES_PAGE, '_blank', 'noopener'),
      });
    }
  };

  /** 下载最新 APK；没有匹配附件时回退到 Release 页面 */
  const handleDownloadUpdate = (): void => {
    if (updateInfo === null) {
      return;
    }
    window.open(updateInfo.apkUrl ?? updateInfo.latest.htmlUrl, '_blank', 'noopener');
    setUpdateOpen(false);
  };

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
      <TopBar title={t('settings.title')} subtitle={t('app.subtitle')} />

      <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', px: 1.5, pb: 3 }}>
        {section(
          t('settings.appearance'),
          <>
            {row(
              t('settings.theme'),
              <SegmentedControl<ThemeMode>
                compact
                options={[
                  { value: 'light', label: t('settings.theme.light') },
                  { value: 'dark', label: t('settings.theme.dark') },
                  { value: 'system', label: t('settings.theme.system') },
                ]}
                value={settings.themeMode}
                onChange={setThemeMode}
                ariaLabel={t('settings.theme')}
              />,
            )}
            <Divider />
            {linkRow(t('settings.language'), languageLabel(settings.language), () => setDialog('language'))}
            <Divider />
            {row(
              t('settings.lineWidth'),
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <TextField
                  size="small"
                  type="number"
                  disabled={noWrap}
                  value={noWrap ? String(lastWidthRef.current) : lineWidthDraft}
                  onChange={(event) =>
                    setLineWidthDraft(event.target.value.replace(/[^\d]/g, ''))
                  }
                  onBlur={commitLineWidth}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      event.currentTarget.blur();
                    }
                  }}
                  inputProps={{ min: 30, max: 120, inputMode: 'numeric' }}
                  helperText={noWrap ? T('settings.lineWidth.none', '不换行', 'No wrap') : '30–120'}
                  sx={{ width: 96 }}
                />
                <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <Switch
                    size="small"
                    checked={noWrap}
                    onChange={(event) => toggleNoWrap(event.target.checked)}
                    inputProps={{
                      'aria-label': T('settings.lineWidth.none', '不换行', 'No wrap'),
                    }}
                  />
                  <Typography sx={{ fontSize: 9, color: 'text.secondary', lineHeight: 1 }}>
                    {T('settings.lineWidth.none', '不换行', 'No wrap')}
                  </Typography>
                </Box>
              </Box>,
            )}
            <Divider />
            {row(
              t('settings.copyBreaks'),
              <Switch
                checked={settings.copyWithLineBreaks}
                onChange={(event) => updateSettings({ copyWithLineBreaks: event.target.checked })}
                inputProps={{ 'aria-label': t('settings.copyBreaks') }}
              />,
            )}
            <Divider />
            {linkRow(
              t('settings.tmOptions'),
              `${settings.tm.primerConc} µM · ${settings.tm.naConc} mM`,
              () => setTmOpen(true),
            )}
          </>,
        )}

        {section(
          T('gp.enzmgr.section', '分子生物学', 'Molecular biology'),
          <>
            {linkRow(
              T('gp.enzmgr.title', '酶库数据管理', 'Enzyme data manager'),
              `${ENZYME_COUNT} ${T('gp.enzmgr.countUnit', '种酶', 'enzymes')}`,
              () => setEnzymeMgrOpen(true),
            )}
            <Divider />
            {linkRow(
              T('gp.autoLib.title', '自动注释标签管理', 'Auto-annotation tags'),
              T(
                'gp.autoLib.count',
                `${featureLibraryCount} 个标签`,
                `${featureLibraryCount} tag(s)`,
              ),
              () => setFeatureLibOpen(true),
            )}
            <Divider />
            {linkRow(
              T('gp.primerLib.title', '引物库', 'Primer library'),
              T(
                'gp.primerLib.count',
                `${primerLibraryCount} 条`,
                `${primerLibraryCount} primer(s)`,
              ),
              () => setPrimerLibOpen(true),
            )}
            <Divider />
            {linkRow(
              T('gp.uniLib.title', '通用引物库', 'Universal primers'),
              T(
                'gp.uniLib.summary',
                `${universalLibraryCount} 个库 · ${universalPrimerCount} 条`,
                `${universalLibraryCount} library(ies) · ${universalPrimerCount} primer(s)`,
              ),
              () => setUniversalLibOpen(true),
            )}
            <Divider />
            {linkRow(
              T('gp.manuals.title', '已下载的说明书', 'Downloaded manuals'),
              T(
                'gp.manuals.count',
                `${manualCount} 份`,
                `${manualCount} file(s)`,
              ),
              () => setManualsOpen(true),
            )}
            <Divider />
            {linkRow(
              T('gp.marker.title', '电泳 Marker', 'Gel markers'),
              T(
                'gp.marker.summary',
                `${gelMarkers.length} 个 · ${
                  gelMarkers.find((marker) => marker.id === gelMarkerSelectedId)?.name ??
                  gelMarkers[0]?.name ??
                  ''
                }`,
                `${gelMarkers.length} preset(s) · ${
                  gelMarkers.find((marker) => marker.id === gelMarkerSelectedId)?.name ??
                  gelMarkers[0]?.name ??
                  ''
                }`,
              ),
              () => setMarkerOpen(true),
            )}
          </>,
        )}

        {section(
          T('settings.files', '文件', 'Files'),
          <>
            {linkRow(
              T('settings.defaultOpen', '默认打开方式', 'Default app'),
              '.gb / .gbk / .gbff / .fa / .fasta / .dna',
              () => {
                openConfirm({
                  title: T('settings.defaultOpen', '默认打开方式', 'Default app'),
                  body: T(
                    'settings.defaultOpen.body',
                    'Android 的默认打开方式由系统管理。若 .gb / .gbk / .gbff / .genbank / .fa / .fasta / .fna / .fas / .dna 被文本编辑器打开，请点「去设置」，在应用详情里进入「默认打开方式」（或「打开支持的链接」），选择 GenePocket（口袋基因）并设为默认；也可以长按文件 → 打开方式 → 使用其他应用打开 → 选本应用。',
                    'Android manages default apps. If .gb / .gbk / .gbff / .genbank / .fa / .fasta / .fna / .fas / .dna opens in a text editor, tap Settings and choose GenePocket under “Open by default” (or long-press the file → Open with → GenePocket).',
                  ),
                  confirmLabel: T('settings.defaultOpen.go', '去设置', 'Open settings'),
                  destructive: false,
                  onConfirm: () => {
                    void openAppSettings();
                  },
                });
              },
            )}
            <Divider />
            {linkRow(
              T('settings.trash', '回收站', 'Trash'),
              T(
                'settings.trash.count',
                `${trashRootCount} 项 · 保留 10 天`,
                `${trashRootCount} item(s) · kept 10 days`,
              ),
              () => {
                setTrashParentId(null);
                setTrashOpen(true);
              },
            )}
          </>,
        )}

        {section(
          T('settings.storage', '存储', 'Storage'),
          <>
            {linkRow(
              T('settings.cache.title', '管理缓存', 'Manage cache'),
              T('settings.cache.value', '清除临时数据', 'Clear temporary data'),
              () => setCacheOpen(true),
            )}
          </>,
        )}

        {section(
          T('settings.aiSection', 'AI 助手', 'AI Assistant'),
          <>
            {linkRow(
              T('settings.ai', 'AI 助手设置', 'AI assistant settings'),
              aiActive
                ? T('settings.ai.active', `已激活 · ${aiModel}`, `Active · ${aiModel}`)
                : T('settings.ai.inactive', '未配置', 'Not configured'),
              () => setAiOpen(true),
            )}
            <Divider />
            {linkRow(
              T('settings.aiUsage', '用量统计', 'Token usage'),
              T(
                'settings.aiUsage.value',
                '按服务商 / 模型查看 token 消耗与时间',
                'Tokens and time by provider / model',
              ),
              () => setAiUsageOpen(true),
            )}
            <Divider />
            {linkRow(
              T('settings.ocr', 'OCR 扩展', 'OCR extension'),
              ocrInstalled
                ? T('settings.ocr.installed', '已安装 · 图片先本机识别', 'Installed · images OCR’d locally')
                : T(
                    'settings.ocr.missing',
                    '未安装 · 约 20 MB，纯文本模型也能看图',
                    'Not installed · ~20 MB, lets text-only models read images',
                  ),
              () => setOcrOpen(true),
            )}
          </>,
        )}

        {section(
          T('settings.helpSection', '帮助与关于', 'Help & About'),
          <>
            {linkRow(
              T('settings.help', '使用说明', 'User guide'),
              '',
              () => {
                setDocView('help');
                setDocOpen(true);
              },
            )}
            <Divider />
            {linkRow(T('settings.changelog', '更新日志', 'Changelog'), '', () => {
              setDocView('changelog');
              setDocOpen(true);
            })}
            <Divider />
            <ButtonBase
              onClick={() => void handleCheckUpdate()}
              disabled={updateChecking}
              sx={{ width: '100%', minHeight: 52, display: 'flex', alignItems: 'center', gap: 1 }}
            >
              <Typography sx={{ fontSize: 14, flex: '1 1 auto', textAlign: 'left' }}>
                {T('settings.update.check', '检查更新', 'Check for updates')}
              </Typography>
              {updateChecking ? (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                  <CircularProgress size={13} thickness={5} />
                  <Typography sx={{ fontSize: 13, color: tokens.text.secondary }}>
                    {T('settings.update.checking', '检查中…', 'Checking…')}
                  </Typography>
                </Box>
              ) : updateInfo !== null ? (
                <Typography sx={{ fontSize: 13, fontWeight: 600, color: tokens.primary }} noWrap>
                  {T(
                    'settings.update.available',
                    `有新版本 v${updateInfo.latest.version}`,
                    `v${updateInfo.latest.version} available`,
                  )}
                </Typography>
              ) : (
                <Typography sx={{ fontSize: 13, color: tokens.text.secondary }}>
                  {`v${appVersion()}`}
                </Typography>
              )}
              <ChevronRightIcon fontSize="small" sx={{ color: tokens.text.secondary }} />
            </ButtonBase>
            <Divider />
            {linkRow(t('about.title'), '', () => setAboutOpen(true))}
            <Divider />
            {linkRow(t('settings.feedback'), '', () => setFeedbackOpen(true))}
          </>,
        )}

        {/* 底部标语：保留文字，不显示版本号 */}
        <Typography sx={{ fontSize: 11, color: tokens.text.secondary, textAlign: 'center', mt: 2 }}>
          {`GenePocket · ${t('about.tagline')}`}
        </Typography>
      </Box>

      <LanguageSheet open={dialog === 'language'} onClose={closeDialog} />
      <AiSettingsDialog open={aiOpen} onClose={() => setAiOpen(false)} />
      <AiUsageDialog open={aiUsageOpen} onClose={() => setAiUsageOpen(false)} />

      {/* OCR 扩展：主包不带引擎，按需下载安装 */}
      <Dialog open={ocrOpen} onClose={() => setOcrOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle sx={{ fontSize: 15, fontWeight: 700 }}>
          {gpT('settings.ocr', 'OCR 扩展', 'OCR extension')}
        </DialogTitle>
        <DialogContent>
          <Typography sx={{ fontSize: 12, color: 'text.secondary', lineHeight: 1.6 }}>
            {gpT(
              'settings.ocr.body',
              '主包不内置 OCR 引擎（省约 19 MB）。装上扩展后，纯文本模型收到图片会先在本机识别成文字再回答；扩展约 20 MB，来自 GitHub Release，离线可用、图片不出设备。',
              'The app ships without an OCR engine (saves ~19 MB). With the extension, images are OCR’d on-device and sent as text. ~20 MB from GitHub Releases, offline, images never leave the device.',
            )}
          </Typography>
          <Typography sx={{ fontSize: 12, mt: 1 }}>
            {ocrInstalled
              ? gpT('settings.ocr.stateOn', '状态：已安装，发图会自动识别', 'Status: installed, images are OCR’d automatically')
              : gpT('settings.ocr.stateOff', '状态：未安装', 'Status: not installed')}
          </Typography>
        </DialogContent>
        <DialogActions>
          {!ocrInstalled && (
            <Button onClick={openOcrDownload}>{gpT('settings.ocr.download', '下载', 'Download')}</Button>
          )}
          <Button
            onClick={() => {
              void isOcrInstalled().then(setOcrInstalled);
            }}
          >
            {gpT('settings.ocr.check', '检测安装状态', 'Check status')}
          </Button>
          <Button onClick={() => setOcrOpen(false)}>{gpT('settings.ocr.close', '关闭', 'Close')}</Button>
        </DialogActions>
      </Dialog>
      <EnzymeDataManagerSheet open={enzymeMgrOpen} onClose={() => setEnzymeMgrOpen(false)} />
      <FeatureLibraryManagerSheet open={featureLibOpen} onClose={() => setFeatureLibOpen(false)} />
      <PrimerLibraryManagerSheet open={primerLibOpen} onClose={() => setPrimerLibOpen(false)} />
      <UniversalPrimerManagerSheet
        open={universalLibOpen}
        onClose={() => setUniversalLibOpen(false)}
      />
      <ManualManagerSheet open={manualsOpen} onClose={() => setManualsOpen(false)} />
      <GelMarkerManagerSheet open={markerOpen} onClose={() => setMarkerOpen(false)} />
      <CacheManagerSheet open={cacheOpen} onClose={() => setCacheOpen(false)} />

      {/* 使用说明 / 更新日志（内置 Markdown 全屏阅读） */}
      <MarkdownPage
        open={docOpen}
        title={
          docView === 'changelog'
            ? T('settings.changelog', '更新日志', 'Changelog')
            : T('settings.help', '使用说明', 'User guide')
        }
        subtitle={docView === 'changelog' ? T('settings.changelog.subtitle', `v${appVersion()} 起`, `from v${appVersion()}`) : `GenePocket v${appVersion()}`}
        markdown={
          docView === 'changelog'
            ? settings.language === 'en'
              ? CHANGELOG_EN_MD
              : CHANGELOG_MD
            : settings.language === 'en'
              ? USAGE_EN_MD
              : USAGE_MD
        }
        searchable
        searchPlaceholder={
          docView === 'changelog'
            ? T('gp.changelog.search', '搜索更新日志', 'Search changelog')
            : T('gp.usage.search', '搜索使用说明', 'Search user guide')
        }
        onClose={() => setDocOpen(false)}
      />

      {/* 检查更新：跨版本更新说明 */}
      <Dialog
        open={updateOpen && updateInfo !== null}
        onClose={() => setUpdateOpen(false)}
        maxWidth="sm"
        fullWidth
        PaperProps={{ sx: { borderRadius: 3, bgcolor: tokens.bg.surface, backgroundImage: 'none' } }}
      >
        {updateInfo !== null && (
          <Box sx={{ display: 'flex', flexDirection: 'column', maxHeight: '82vh' }}>
            <Box sx={{ px: 2.5, pt: 2.25, pb: 1.25 }}>
              <Typography sx={{ fontSize: 18, fontWeight: 700 }}>
                {T(
                  'settings.update.title',
                  `发现新版本 v${updateInfo.latest.version}`,
                  `New version v${updateInfo.latest.version}`,
                )}
              </Typography>
              <Typography sx={{ fontSize: 12, color: tokens.text.secondary, mt: 0.5 }}>
                {T(
                  'settings.update.subtitle',
                  `当前 v${appVersion()} · 横跨 ${updateInfo.versions.length} 个版本`,
                  `Current v${appVersion()} · ${updateInfo.versions.length} version(s)`,
                )}
              </Typography>
            </Box>
            <Box sx={{ px: 2.5, pb: 1.25, overflowY: 'auto', minHeight: 0 }}>
              {localizedUpdateMarkdown(updateInfo, settings.language).trim().length > 0 ? (
                <MarkdownDoc
                  markdown={localizedUpdateMarkdown(updateInfo, settings.language)}
                />
              ) : (
                <Typography sx={{ fontSize: 13, color: tokens.text.secondary, py: 2 }}>
                  {T('settings.update.empty', '该版本暂无更新说明', 'No release notes for this version')}
                </Typography>
              )}
            </Box>
            <Box
              sx={{
                display: 'flex',
                justifyContent: 'flex-end',
                gap: 1,
                px: 2.5,
                py: 1.75,
                borderTop: `1px solid ${tokens.border}`,
              }}
            >
              <Button onClick={() => setUpdateOpen(false)}>
                {T('settings.update.later', '稍后', 'Later')}
              </Button>
              <Button variant="contained" onClick={handleDownloadUpdate}>
                {T('settings.update.download', '下载 APK', 'Download APK')}
              </Button>
            </Box>
          </Box>
        )}
      </Dialog>

      {/* Tm 计算参数（弹窗） */}
      <BottomSheet open={tmOpen} onClose={() => setTmOpen(false)} title={t('settings.tmOptions')}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, pb: 2 }}>
          <NumberSliderField
            label={t('settings.primerConc')}
            value={settings.tm.primerConc}
            min={0.05}
            max={5}
            step={0.05}
            unit="µM"
            format={(value) => value.toFixed(2)}
            onChange={(value) => updateSettings({ tm: { ...settings.tm, primerConc: value } })}
          />
          <NumberSliderField
            label={t('settings.naConc')}
            value={settings.tm.naConc}
            min={1}
            max={1000}
            step={1}
            unit="mM"
            onChange={(value) => updateSettings({ tm: { ...settings.tm, naConc: value } })}
          />
          <NumberSliderField
            label={t('settings.mgConc')}
            value={settings.tm.mgConc}
            min={0}
            max={20}
            step={0.5}
            unit="mM"
            onChange={(value) => updateSettings({ tm: { ...settings.tm, mgConc: value } })}
          />
          <NumberSliderField
            label={t('settings.dntpConc')}
            value={settings.tm.dntpConc}
            min={0}
            max={5}
            step={0.1}
            unit="mM"
            format={(value) => value.toFixed(1)}
            onChange={(value) => updateSettings({ tm: { ...settings.tm, dntpConc: value } })}
          />
          <Typography sx={{ fontSize: 11, color: tokens.text.secondary, lineHeight: 1.6 }}>
            {t('settings.tmHint')}
          </Typography>
          <Button
            size="small"
            onClick={() => {
              // 只重置 Tm 参数，不能调用全局 resetSettings（那会把主题/语言一并重置）
              updateSettings({ tm: createDefaultSettings().tm });
              showToast({ message: t('settings.resetDone') });
            }}
            sx={{ minHeight: 44, fontSize: 12, alignSelf: 'flex-start' }}
          >
            {t('settings.resetDefaults')}
          </Button>
        </Box>
      </BottomSheet>

      {/* 回收站：删除的文件/文件夹保留 10 天，可恢复；文件夹可进入查看 */}
      <BottomSheet
        open={trashOpen}
        onClose={() => setTrashOpen(false)}
        title={T('settings.trash', '回收站', 'Trash')}
      >
        {trashParentId === null ? (
          <Typography sx={{ fontSize: 12, color: tokens.text.secondary, mb: 1 }}>
            {T(
              'settings.trash.hint',
              '删除的文件与文件夹会在这里保留 10 天，过期自动永久删除。文件夹可以点进去查看内容，恢复时会回到原来的位置。',
              'Deleted files and folders stay here for 10 days, then are removed permanently. Tap a folder to browse it; restoring puts items back to their original location.',
            )}
          </Typography>
        ) : (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 1, minWidth: 0 }}>
            <IconButton
              size="small"
              aria-label={T('trash.back', '返回上级', 'Back')}
              onClick={() => {
                const parent = trashPath.length >= 2 ? trashPath[trashPath.length - 2] : null;
                setTrashParentId(parent === null ? null : parent.id);
              }}
            >
              <ArrowBackIcon fontSize="small" />
            </IconButton>
            <Typography
              sx={{
                fontSize: 12,
                color: tokens.text.secondary,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {`${T('settings.trash', '回收站', 'Trash')} / ${trashPath
                .map((item) => item.name)
                .join(' / ')}`}
            </Typography>
          </Box>
        )}
        {trashVisible.length === 0 ? (
          <Typography sx={{ fontSize: 13, py: 3, textAlign: 'center', color: tokens.text.secondary }}>
            {trashParentId === null
              ? T('settings.trash.empty', '回收站是空的', 'Trash is empty')
              : T('settings.trash.emptyFolder', '此文件夹是空的', 'This folder is empty')}
          </Typography>
        ) : (
          <>
            <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
              <Button
                size="small"
                variant="outlined"
                fullWidth
                onClick={() => void restoreAllTrash()}
              >
                {T('trash.restoreAll', '恢复全部', 'Restore all')}
              </Button>
              <Button
                size="small"
                variant="outlined"
                color="error"
                fullWidth
                onClick={purgeAllTrash}
              >
                {T('trash.purgeAll', '全部永久删除', 'Delete all')}
              </Button>
            </Box>
            {trashVisible.map((entry) => (
              <Box
                key={entry.id}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 0.5,
                  py: 1,
                  borderBottom: `1px solid ${tokens.border}`,
                }}
              >
                {entry.kind === 'folder' ? (
                  <ButtonBase
                    onClick={() => setTrashParentId(entry.id)}
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1,
                      justifyContent: 'flex-start',
                      textAlign: 'left',
                      borderRadius: 1,
                      py: 0.25,
                    }}
                  >
                    <FolderIcon sx={{ fontSize: 20, color: tokens.text.secondary }} />
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography
                        sx={{
                          fontSize: 13,
                          fontWeight: 600,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {entry.name}
                      </Typography>
                      <Typography sx={{ fontSize: 11, color: tokens.text.secondary }}>
                        {trashMetaText(entry)}
                      </Typography>
                    </Box>
                    <ChevronRightIcon sx={{ fontSize: 18, color: tokens.text.secondary }} />
                  </ButtonBase>
                ) : (
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography
                      sx={{
                        fontSize: 13,
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {entry.name}
                    </Typography>
                    <Typography
                      sx={{
                        fontSize: 11,
                        color: daysLeftLabel(entry) <= 3 ? '#D93025' : tokens.text.secondary,
                        fontWeight: daysLeftLabel(entry) <= 3 ? 700 : 400,
                      }}
                    >
                      {trashMetaText(entry)}
                    </Typography>
                  </Box>
                )}
                <Button size="small" onClick={() => void restoreTrash(entry)}>
                  {T('settings.trash.restore', '恢复', 'Restore')}
                </Button>
                <Button
                  size="small"
                  color="error"
                  onClick={() => {
                    const childCount = trashItems.filter((item) => item.parentId === entry.id).length;
                    openConfirm({
                      title: T('settings.trash.purgeTitle', '永久删除？', 'Delete permanently?'),
                      body:
                        entry.kind === 'folder'
                          ? T(
                              'settings.trash.purgeFolderBody',
                              `文件夹「${entry.name}」及其中的 ${childCount} 项将被永久删除，无法恢复。`,
                              `Folder “${entry.name}” and its ${childCount} item(s) will be permanently deleted.`,
                            )
                          : T(
                              'settings.trash.purgeBody',
                              `「${entry.name}」将被永久删除，无法恢复。`,
                              `“${entry.name}” will be permanently deleted.`,
                            ),
                      confirmLabel: T('settings.trash.purge', '永久删除', 'Delete forever'),
                      destructive: true,
                      onConfirm: () => {
                        void useTrashStore.getState().purge(entry.id);
                      },
                    });
                  }}
                >
                  {T('settings.trash.purge', '永久删除', 'Delete forever')}
                </Button>
              </Box>
            ))}
          </>
        )}
      </BottomSheet>

      {/* 关于 */}
      <BottomSheet open={aboutOpen} onClose={() => setAboutOpen(false)} title={t('about.title')}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
          <InfoOutlinedIcon sx={{ color: tokens.primary }} />
          <Typography sx={{ fontSize: 16, fontWeight: 700 }}>GenePocket</Typography>
        </Box>
        <Typography sx={{ fontSize: 13 }}>{t('about.version', { version: appVersion() })}</Typography>
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary, mt: 0.5 }}>
          {t('about.tagline')}
        </Typography>
        <Divider sx={{ my: 1.5 }} />
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
          {t('about.dataSource')}
        </Typography>
        <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary, mt: 1 }}>
          {T(
            'about.aiData',
            '部分酶数据由 AI 辅助整理，基于 DeepSeek-V4.1-Flash 生成。',
            'Some enzyme data was compiled with AI assistance (DeepSeek-V4.1-Flash).',
          )}
        </Typography>
        <Divider sx={{ my: 1.5 }} />
        <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
          {t('about.reference')}
        </Typography>
        <Box sx={{ mt: 0.5 }}>
          <MuiLink rel="noopener noreferrer" sx={{ fontSize: 11.5, wordBreak: 'break-all' }}>
            {t('about.reference.methyl')}
          </MuiLink>
        </Box>
      </BottomSheet>

      {/* 反馈：发到开发者 QQ 邮箱，长按邮箱复制 */}
      <BottomSheet open={feedbackOpen} onClose={() => setFeedbackOpen(false)} title={t('settings.feedback')}>
        <Typography sx={{ fontSize: 13, lineHeight: 1.6 }}>{t('settings.feedback.body')}</Typography>
        <Typography sx={{ fontSize: 13, fontWeight: 700, mt: 1.5 }}>
          Starsyear1
        </Typography>
        <Box
          component="button"
          type="button"
          onPointerDown={() => {
            emailLongFiredRef.current = false;
            if (emailPressRef.current !== 0) {
              window.clearTimeout(emailPressRef.current);
            }
            emailPressRef.current = window.setTimeout(() => {
              emailPressRef.current = 0;
              emailLongFiredRef.current = true;
              copyEmail();
            }, 500);
          }}
          onPointerUp={() => {
            if (emailPressRef.current !== 0) {
              window.clearTimeout(emailPressRef.current);
              emailPressRef.current = 0;
            }
          }}
          onPointerLeave={() => {
            if (emailPressRef.current !== 0) {
              window.clearTimeout(emailPressRef.current);
              emailPressRef.current = 0;
            }
          }}
          onClick={() => {
            if (emailLongFiredRef.current) {
              emailLongFiredRef.current = false;
              return;
            }
            // 点击写邮件：交给系统处理 mailto（无邮件应用时保留长按复制）
            window.location.href = `mailto:${FEEDBACK_EMAIL}`;
          }}
          sx={{
            display: 'inline-block',
            mt: 1,
            px: 1.25,
            py: 0.75,
            border: `1px solid ${tokens.border}`,
            borderRadius: '10px',
            bgcolor: tokens.bg.surface,
            color: tokens.primary,
            fontSize: 15,
            fontWeight: 700,
            fontFamily: 'var(--gp-font-mono)',
            letterSpacing: 0.2,
            cursor: 'pointer',
            wordBreak: 'break-all',
            textAlign: 'left',
          }}
        >
          {FEEDBACK_EMAIL}
        </Box>
      </BottomSheet>
    </Box>
  );
}

export default SettingsPage;
