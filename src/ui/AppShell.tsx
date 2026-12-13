/**
 * 应用外壳（ARCHITECTURE §2 / §7.2）。
 *
 * 职责：
 * - 安全区、内容区、底部 Tab、二级页栈
 * - Android 返回键 → uiStore.back()，无处可退时提示「再按一次退出」
 * - 启动引导（设置 / 最近文件 / 酶库同步）+ 系统分享进来的文件导入
 * - 全局弹层挂载：Toast / ConfirmDialog / 多记录 FASTA 选择
 */
import Box from '@mui/material/Box';
import { useEffect, useRef, useState } from 'react';

import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';

import { t } from '../i18n';
import { gpT } from '../i18n/gp';
import { currentAppVersion } from '../core/update';
import {
  deleteSourceFile,
  ensurePublicFile,
  getStorageRoot,
  isNativeFileTools,
  toRelativePath,
} from '../native/fileTools';
import { consumePendingImport } from '../native/intentFile';
import { useAnalysisStore } from '../store/analysisStore';
import { maybeAutoCheckAppUpdate, useAppUpdateStore } from '../store/appUpdateStore';
import { useDocStore } from '../store/docStore';
import { useCalcLibraryStore } from '../store/calcLibraryStore';
import { flushHistory } from '../store/historyCache';
import { useFolderStore } from '../store/folderStore';
import { usePrimerLibraryStore } from '../store/primerLibraryStore';
import { loadDocument } from '../store/persist';
import { useUiStore, type SubPageId } from '../store/uiStore';
import { AiAssistant } from './ai/AiAssistant';
import { useThemeMode } from '../theme/ThemeProvider';
import { tokensFor } from '../theme/tokens';
import ConfirmDialog from './components/ConfirmDialog';
import { AutoAnnotatePreviewHost } from './dialogs/AutoAnnotateDialog';
import FastaRecordPicker from './dialogs/FastaRecordPicker';
import StoragePermissionPrompt from './components/StoragePermissionPrompt';
import Toast from './components/Toast';
import TabBar from './components/TabBar';
import GpOverlays from './gp/GpOverlays';
import AlignPage from './pages/AlignPage';
import MultiAlignPage from './pages/MultiAlignPage';
import AnalyzePage from './pages/AnalyzePage';
import EnzymePage from './pages/EnzymePage';
import FilesPage from './pages/FilesPage';
import MapPage from './pages/MapPage';
import PrimerPage from './pages/PrimerPage';
import SequencePage from './pages/SequencePage';
import OrfPage from './pages/OrfPage';
import CodonUsagePage from './pages/CodonUsagePage';
import AminoAcidTablePage from './pages/AminoAcidTablePage';
import GibsonPage from './pages/GibsonPage';
import DpniPage from './pages/DpniPage';
import DigestReactionPage from './pages/DigestReactionPage';
import MethylationPage from './pages/MethylationPage';
import PlannotatePage from './pages/PlannotatePage';
import SettingsPage from './pages/SettingsPage';
import { maybeAutoCheckEnzymeDataUpdate } from '../store/enzymeDataUpdateStore';

/** 全局 Toast 自动消失时长（PRD 12.4：可撤销时 4 s） */
const TOAST_MS = 2200;
const TOAST_ACTION_MS = 4000;
/** 双击退出：两次返回键的最大间隔 */
const EXIT_PRESS_MS = 2000;

/** 启动后后台扫描所有已保存序列，把引物自动收录到引物库 */
async function scanPrimerLibraries(): Promise<void> {
  const docs = [];
  for (const item of useDocStore.getState().recent) {
    const doc = await loadDocument(item.docId);
    if (doc !== null) {
      docs.push(doc);
    }
  }
  usePrimerLibraryStore.getState().scanDocs(docs);
}

/**
 * 按物理屏幕方向写入 html[data-orientation]。
 * 不用 CSS orientation 媒体查询：软键盘弹出时 adjustResize 会把竖屏高度压到比宽度小，
 * 媒体查询会误判成横屏。从后台切回时 WebView 的方向事件可能不触发，需要主动重算。
 */
function applyOrientation(): void {
  const type: string | undefined = window.screen?.orientation?.type;
  const landscape =
    type !== undefined && type !== ''
      ? type.startsWith('landscape')
      : (window.screen?.width ?? window.innerWidth) > (window.screen?.height ?? window.innerHeight);
  document.documentElement.dataset.orientation = landscape ? 'landscape' : 'portrait';
}

/** 应用外壳 */
export function AppShell(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);

  // —— 启动遮罩 ——
  // 设置与文档都恢复后再揭开：避免先渲染系统主题（夜间→黑）、再变浅色，
  // 以及文件页先空列表、随后才冒出文件的闪动。
  const uiBooted = useUiStore((s) => s.booted);
  const docsBooted = useDocStore((s) => s.booted);
  const [minDelayPassed, setMinDelayPassed] = useState(false);
  const [coverPhase, setCoverPhase] = useState<'shown' | 'fading' | 'gone'>('shown');
  const [coverTimeout, setCoverTimeout] = useState(false);

  useEffect(() => {
    // 至少显示 240ms（避免快设备上一帧闪没）；最多 6s（存储异常时不永久遮挡）
    const minTimer = window.setTimeout(() => setMinDelayPassed(true), 240);
    const maxTimer = window.setTimeout(() => setCoverTimeout(true), 6000);
    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(maxTimer);
    };
  }, []);

  useEffect(() => {
    const ready = (uiBooted && docsBooted && minDelayPassed) || coverTimeout;
    if (coverPhase !== 'shown' || !ready) {
      return undefined;
    }
    setCoverPhase('fading');
    const timer = window.setTimeout(() => setCoverPhase('gone'), 180);
    return () => window.clearTimeout(timer);
  }, [uiBooted, docsBooted, minDelayPassed, coverTimeout, coverPhase]);

  const tab = useUiStore((state) => state.tab);
  const subPage = useUiStore((state) => state.subPage);
  const currentDocId = useDocStore((state) => state.current?.id ?? null);
  /** 已经打开过的工具子页：保持挂载，返回工具列表 / 切换 Tab 后再进入不重置 */
  const [mountedSubPages, setMountedSubPages] = useState<SubPageId[]>([]);

  useEffect(() => {
    if (subPage === null) {
      return;
    }
    setMountedSubPages((prev) => (prev.includes(subPage) ? prev : [...prev, subPage]));
  }, [subPage]);

  // 查看新序列后所有工具页重新初始化
  const lastDocIdRef = useRef<string | null>(currentDocId);
  useEffect(() => {
    if (lastDocIdRef.current === currentDocId) {
      return;
    }
    lastDocIdRef.current = currentDocId;
    setMountedSubPages(subPage === null ? [] : [subPage]);
  }, [currentDocId, subPage]);
  const setTab = useUiStore((state) => state.setTab);
  const toast = useUiStore((state) => state.toast);
  const dismissToast = useUiStore((state) => state.dismissToast);
  const confirm = useUiStore((state) => state.confirm);
  const closeConfirm = useUiStore((state) => state.closeConfirm);
  const pendingFasta = useDocStore((state) => state.pendingFasta);
  const updateDot = useAppUpdateStore((state) => state.dot);
  const bootedRef = useRef(false);

  // 启动引导：设置 → 最近文件 → 分析参数同步 → 系统分享进来的文件
  useEffect(() => {
    if (bootedRef.current) {
      return;
    }
    bootedRef.current = true;
    const boot = async (): Promise<void> => {
      await useUiStore.getState().boot();
      useAnalysisStore.getState().syncFromSettings(useUiStore.getState().settings);
      try {
        await useDocStore.getState().boot();
      } catch (err) {
        // 存储不可用时仍要进得去界面（空态 + 导入按钮）
        console.warn('[gp:AppShell] document boot failed', err);
      }
      await tryConsumeIntent();
      // 计算器历史与打开哪条序列无关：启动即从磁盘读入，避免首存时覆盖旧记录
      void useCalcLibraryStore.getState().ensureLoaded();
      // 酶库数据自动检查（手动/每周/每月；无 URL 或未到期则静默跳过，失败不提示）
      void maybeAutoCheckEnzymeDataUpdate();
      // 首屏稳定后后台扫描已有文件的引物，自动建立引物库
      window.setTimeout(() => {
        void scanPrimerLibraries();
      }, 1500);
      // App 版本自动检查：首屏稳定后延迟 3 秒，每次进入 App 检查一次；有新版本只亮设置 Tab 红点
      window.setTimeout(() => {
        void maybeAutoCheckAppUpdate(currentAppVersion());
      }, 3000);
    };
    void boot();
  }, []);

  // 状态栏图标颜色跟随主题：浅色主题用深色图标，深色主题用浅色图标
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      return;
    }
    void StatusBar.setStyle({
      style: resolvedMode === 'dark' ? Style.Dark : Style.Light,
    }).catch(() => undefined);
  }, [resolvedMode]);

  // 系统分享 / 用其他应用打开（含冷启动与热启动）
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      return undefined;
    }
    const listener = CapacitorApp.addListener('appStateChange', (state) => {
      if (state.isActive) {
        void tryConsumeIntent();
      }
    });
    return () => {
      void listener.then((handle) => handle.remove());
    };
  }, []);

  // Android 返回键：先走应用内返回栈（浮层 / 弹窗 / 选区 / 子页）；
  // 页面内的 MUI 弹窗 / 底部弹层 / 菜单不在返回栈里，单独关掉最上层；
  // 只有在五个主页面、且没有任何弹层时，才需要连续按两次退出。
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) {
      return undefined;
    }
    let lastBackAt = 0;
    let armedTab: string | null = null;
    const listener = CapacitorApp.addListener('backButton', () => {
      if (useUiStore.getState().back() || closeTopLayer()) {
        lastBackAt = 0;
        armedTab = null;
        return;
      }
      const now = Date.now();
      const tab = useUiStore.getState().tab;
      if (now - lastBackAt <= EXIT_PRESS_MS && armedTab === tab) {
        void CapacitorApp.exitApp();
        return;
      }
      lastBackAt = now;
      armedTab = tab;
      useUiStore.getState().showToast({ message: t('app.exitHint') });
    });
    return () => {
      void listener.then((handle) => handle.remove());
    };
  }, []);

  // 物理屏幕方向 → html[data-orientation]（不再用 CSS orientation 媒体查询：
  // 软键盘弹出时 adjustResize 会把竖屏的高度压到比宽度小，媒体查询会误判成横屏）
  useEffect(() => {
    applyOrientation();
    const screenOrientation = window.screen?.orientation;
    screenOrientation?.addEventListener('change', applyOrientation);
    window.addEventListener('orientationchange', applyOrientation);
    return () => {
      screenOrientation?.removeEventListener('change', applyOrientation);
      window.removeEventListener('orientationchange', applyOrientation);
    };
  }, []);

  // Android 文件选择器 / 键盘关闭后，强制 WebView 重新计算布局。
  // 关键：只派发 resize，绝不写死 html 高度 —— 写死会把选择器/键盘期间的
  // 临时 innerHeight 固化下来，首屏就会只占半屏、下方留一大块白。
  useEffect(() => {
    let settleTimer = 0;
    const refresh = (): void => {
      // 从其他应用切回时方向事件可能丢失：先按物理屏幕重算，再让 WebView 重排
      applyOrientation();
      window.requestAnimationFrame(() => {
        applyOrientation();
        window.dispatchEvent(new Event('resize'));
      });
    };
    // 切屏 / 键盘收起存在多段过渡，补一次延迟刷新（只重算方向与布局，不写死高度）
    const settle = (): void => {
      refresh();
      if (settleTimer !== 0) {
        window.clearTimeout(settleTimer);
      }
      settleTimer = window.setTimeout(refresh, 320);
    };
    const onVisibility = (): void => {
      if (!document.hidden) {
        settle();
      }
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('orientationchange', refresh);
    document.addEventListener('visibilitychange', onVisibility);
    const screenOrientation = window.screen?.orientation;
    screenOrientation?.addEventListener('change', refresh);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', refresh);
    const listener = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) {
        settle();
      }
    });
    return () => {
      if (settleTimer !== 0) {
        window.clearTimeout(settleTimer);
      }
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('orientationchange', refresh);
      document.removeEventListener('visibilitychange', onVisibility);
      screenOrientation?.removeEventListener('change', refresh);
      vv?.removeEventListener('resize', refresh);
      void listener.then((handle) => handle.remove());
    };
  }, []);

  // 退到后台 / 退出软件 / 页面隐藏：把当前文档与修改历史立即落盘，避免丢失
  useEffect(() => {
    const flushAll = (): void => {
      void useDocStore.getState().flush();
      void flushHistory();
    };
    const onVisibility = (): void => {
      if (document.hidden) {
        flushAll();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flushAll);
    const listener = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        flushAll();
      }
    });
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flushAll);
      void listener.then((handle) => handle.remove());
    };
  }, []);

  // Toast 自动消失
  useEffect(() => {
    if (!toast.open) {
      return undefined;
    }
    const duration = toast.onAction != null ? TOAST_ACTION_MS : TOAST_MS;
    const timer = setTimeout(() => dismissToast(), duration);
    return () => clearTimeout(timer);
  }, [toast, dismissToast]);

  // Escape 键映射到返回栈（桌面网页端可用；Android 硬件返回走 popstate，不经过这里）
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') {
        return;
      }
      if (useUiStore.getState().back()) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const renderSubPage = (id: SubPageId): JSX.Element => {
    switch (id) {
      case 'enzyme':
        return <EnzymePage />;
      case 'primer':
        return <PrimerPage />;
      case 'align':
        return <AlignPage />;
      case 'multialign':
        return <MultiAlignPage />;
      case 'orf':
        return <OrfPage />;
      case 'codon':
        return <CodonUsagePage />;
      case 'aacode':
        return <AminoAcidTablePage />;
      case 'gibson':
        return <GibsonPage />;
      case 'dpni':
        return <DpniPage />;
      case 'digest':
        return <DigestReactionPage />;
      case 'methyl':
        return <MethylationPage />;
      case 'plannotate':
        return <PlannotatePage />;
      case 'settings':
      default:
        return <SettingsPage />;
    }
  };

  const page = ((): JSX.Element => {
    switch (tab) {
      case 'files':
        return <FilesPage />;
      case 'map':
        return <MapPage />;
      case 'analyze':
        return <AnalyzePage />;
      case 'more':
        return <SettingsPage />;
      case 'seq':
      default:
        return <SequencePage />;
    }
  })();

  return (
    <Box
      sx={{
        position: 'fixed',
        top: 0,
        bottom: 0,
        // 横屏避开系统导航栏 / 挖孔区：fixed 元素不受 body padding 影响，
        // 必须直接按安全区收左右边（竖屏为 0）。
        left: 'var(--gp-app-inset-left, 0px)',
        right: 'var(--gp-app-inset-right, 0px)',
        display: 'flex',
        flexDirection: 'column',
        bgcolor: tokens.bg.canvas,
        overflow: 'hidden',
      }}
    >
      <Box sx={{ flex: '1 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {subPage === null && page}
        {mountedSubPages.map((id) => (
          <Box
            key={id}
            sx={{
              flex: '1 1 auto',
              minHeight: 0,
              display: subPage === id ? 'flex' : 'none',
              flexDirection: 'column',
            }}
          >
            {renderSubPage(id)}
          </Box>
        ))}
      </Box>

      <TabBar value={tab} onChange={setTab} dots={{ more: updateDot }} />

      <GpOverlays />
      <AutoAnnotatePreviewHost />

      <Toast
        open={toast.open}
        message={toast.message}
        actionLabel={toast.actionLabel}
        onAction={toast.onAction ?? undefined}
        onClose={dismissToast}
      />

      <ConfirmDialog
        open={confirm.open}
        title={confirm.title}
        message={confirm.body}
        confirmLabel={confirm.confirmLabel}
        destructive={confirm.destructive}
        onCancel={closeConfirm}
        onConfirm={() => {
          const action = confirm.onConfirm;
          closeConfirm();
          action?.();
        }}
      />

      {pendingFasta !== null && <FastaRecordPicker />}

      <AiAssistant />

      {/* 启动时检查 Download 授权（文件页自动识别 GenePocket 序列依赖它） */}
      <StoragePermissionPrompt />

      {coverPhase !== 'gone' && <LaunchCover fading={coverPhase === 'fading'} />}
    </Box>
  );
}

/** 启动遮罩：底色来自 index.html 首屏脚本写入的 --gp-boot-bg，与应用真实主题一致 */
function LaunchCover({ fading }: { fading: boolean }): JSX.Element {
  return (
    <Box
      aria-hidden
      sx={{
        position: 'absolute',
        inset: 0,
        zIndex: 3000,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 1.75,
        bgcolor: 'var(--gp-boot-bg, #F6F7F9)',
        color: 'var(--gp-boot-fg, #101828)',
        opacity: fading ? 0 : 1,
        transition: 'opacity 180ms ease',
        pointerEvents: fading ? 'none' : 'auto',
      }}
    >
      <Box
        component="img"
        src="./dna-192.png"
        alt=""
        sx={{
          width: 76,
          height: 76,
          borderRadius: '22%',
          boxShadow: '0 6px 24px rgba(0, 0, 0, 0.12)',
        }}
      />
      <Box component="span" sx={{ fontSize: 15, fontWeight: 600, letterSpacing: 0.6 }}>
        GenePocket
      </Box>
      <Box
        component="span"
        sx={{
          width: 18,
          height: 18,
          borderRadius: '50%',
          border: '2px solid currentColor',
          borderTopColor: 'transparent',
          opacity: 0.55,
          animation: 'gpBootSpin 0.8s linear infinite',
          '@keyframes gpBootSpin': { to: { transform: 'rotate(360deg)' } },
        }}
      />
    </Box>
  );
}

/**
 * 关闭当前最上层的页面内弹层（MUI Dialog / Drawer / Menu / Popover）。
 * 这些弹层由各页面自己用 useState 管理，不在 uiStore 的返回栈里，
 * 统一通过 MUI 自带的 Escape 关闭逻辑处理。
 *
 * @returns true = 关掉了一层，本次返回键已被应用消化
 */
function closeTopLayer(): boolean {
  const layers = Array.from(
    document.querySelectorAll<HTMLElement>('.MuiModal-root, .MuiPopover-root'),
  ).filter(
    (el) => el.getClientRects().length > 0 && el.getAttribute('aria-hidden') !== 'true',
  );
  const top = layers[layers.length - 1];
  if (top === undefined) {
    return false;
  }
  const target = top.querySelector<HTMLElement>('[tabindex]') ?? top;
  target.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Escape',
      code: 'Escape',
      bubbles: true,
      cancelable: true,
    }),
  );
  return true;
}

/** 取系统 pending 文件并导入（失败只提示，不阻塞） */
async function tryConsumeIntent(): Promise<void> {
  const pending = await consumePendingImport();
  if (pending === null) {
    return;
  }
  const outcome = await useDocStore.getState().importBytes(pending.bytes, pending.name, pending.mime);
  if (outcome.kind === 'doc') {
    // 系统「用其他应用打开」进来的文件：同步落一份到 Download/GenePocket，
    // 后续编辑与路径显示都用这份真实文件（已在 GenePocket 内则直接复用）。
    let mirrored = false;
    // 无法解析出真实路径（displayPath 为空，常见于系统 Downloads/文件管理器）也按外部文件处理：
    // 否则复制成功却不会询问「是否保留源文件」。
    const insideGenePocket =
      pending.displayPath.length > 0 && toRelativePath(pending.displayPath) !== null;
    const sourceOutside = !insideGenePocket;
    if (isNativeFileTools()) {
      try {
        const root = await getStorageRoot();
        if (root !== null) {
          if (toRelativePath(pending.displayPath) !== null) {
            useFolderStore.getState().assignFile(outcome.doc.id, null, {
              sourcePath: pending.displayPath,
              sourceUri: null,
            });
          } else {
            const saved = await ensurePublicFile(outcome.doc.name, pending.bytes, pending.mime);
            if (saved.ok && saved.path !== undefined) {
              mirrored = true;
              useFolderStore.getState().assignFile(outcome.doc.id, null, {
                sourcePath: saved.path,
                sourceUri: null,
              });
            }
          }
        }
      } catch (err) {
        console.warn('[gp:AppShell] mirror to GenePocket failed', err);
      }
    }
    useUiStore.getState().setTab('seq');
    useUiStore.getState().showToast({ message: t('toast.imported', { name: outcome.doc.name }) });
    // 源文件在 GenePocket 之外：无论是否复制成功都询问是否删除源文件（取消即保留）；
    // 选「删除源文件」后若缺 Download 授权，会强制弹出系统授权窗口再重试。
    if (sourceOutside && isNativeFileTools()) {
      useUiStore.getState().openConfirm({
        title: gpT('files.import.keepSourceTitle', '是否保留源文件？', 'Keep the source file?'),
        body: mirrored
          ? gpT(
              'files.import.keepSourceBody',
              `已导入「${outcome.doc.name}」并复制到 Download/GenePocket。是否保留原位置的文件？`,
              `Imported “${outcome.doc.name}” and copied it to Download/GenePocket. Keep the original file?`,
            )
          : gpT(
              'files.import.keepSourceBodyAppOnly',
              `已导入「${outcome.doc.name}」到应用内（未写入 Download/GenePocket）。是否保留原位置的文件？`,
              `Imported “${outcome.doc.name}” into the app (not copied to Download/GenePocket). Keep the original file?`,
            ),
        confirmLabel: gpT('files.import.deleteSource', '删除源文件', 'Delete source'),
        destructive: true,
        onConfirm: () => {
          void (async () => {
            let result = { ok: false } as Awaited<ReturnType<typeof deleteSourceFile>>;
            try {
              result = await deleteSourceFile({
                uri: pending.uri,
                // 必须是源文件名（应用内文档名可能被去重改写），并带上真实路径
                name: pending.name,
                size: pending.bytes.length,
                path: pending.displayPath.startsWith('/') ? pending.displayPath : null,
              });
            } catch (err) {
              console.warn('[gp:AppShell] delete source failed', err);
            }
            const message = result.ok
              ? gpT('files.import.sourceDeleted', '源文件已删除', 'Source file deleted')
              : result.reason === 'ambiguous'
                ? gpT(
                    'files.import.sourceAmbiguous',
                    '找到多个同名文件，未删除。请在文件管理器中手动删除',
                    'Multiple files share this name; nothing was deleted. Delete it in Files manually',
                  )
                : result.reason === 'notfound'
                  ? gpT(
                      'files.import.sourceNotFound',
                      '未在 Download 中找到源文件（可能在应用私有目录），请手动删除',
                      'Source not found under Download (it may be in a private folder); delete it manually',
                    )
                  : result.reason === 'permission'
                    ? gpT(
                        'files.import.sourceNoPermission',
                        '未获得 Download 文件夹授权，无法删除源文件',
                        'Download folder permission denied; cannot delete the source',
                      )
                    : gpT(
                        'files.import.sourceKept',
                        '无法删除源文件，已保留',
                        'Could not delete the source file; it was kept',
                      );
            useUiStore.getState().showToast({ message });
          })();
        },
      });
    }
    return;
  }
  if (outcome.kind === 'fasta-multi') {
    useUiStore.getState().setTab('files');
    return;
  }
  useUiStore.getState().showToast({ message: t('warn.import.intentFailed') });
}

export default AppShell;
