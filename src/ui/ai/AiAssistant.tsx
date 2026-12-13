/**
 * AI 助手：可拖动悬浮入口 + 全屏对话面板 + 多段对话记录。
 *
 * - 推模式：提问时附带当前文件与手动选择的应用内数据；
 * - 拉模式：授权后模型通过只读工具读取应用内文件；
 * - 对话内切换服务商 / 模型版本、思考强度与上下文；
 * - 长按悬浮机器人隐藏，隐藏后右边缘留一个可上下拖动的扁平 ‹ 图标。
 */
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import Fab from '@mui/material/Fab';
import IconButton from '@mui/material/IconButton';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Typography from '@mui/material/Typography';
import AddCommentIcon from '@mui/icons-material/AddComment';
import AddIcon from '@mui/icons-material/Add';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import DeleteIcon from '@mui/icons-material/Delete';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import HistoryIcon from '@mui/icons-material/History';
import ImageIcon from '@mui/icons-material/Image';
import InsertDriveFileIcon from '@mui/icons-material/InsertDriveFile';
import SendIcon from '@mui/icons-material/Send';
import ShareIcon from '@mui/icons-material/Share';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import StopCircleIcon from '@mui/icons-material/StopCircle';
import { Share } from '@capacitor/share';
import { App as CapacitorApp } from '@capacitor/app';

import { flushAiConversations, useActiveProvider, useAiStore } from '../../store/aiStore';
import { useDocStore } from '../../store/docStore';
import { usePrimerLibraryStore } from '../../store/primerLibraryStore';
import { useUiStore } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import { MarkdownDoc } from '../components/MarkdownDoc';
import {
  createDataAttachment,
  makeFileAttachment,
  makeImageAttachment,
  type AiAttachment,
  type AiAttachmentKind,
} from '../../core/ai/attachments';
import { AMINO_ACIDS } from '../../data/aminoAcids';
import { ENZYMES } from '../../data/enzymes';
import { supportsWebSearch } from '../../core/ai/client';
import {
  conversationToMarkdown,
  conversationToText,
  fileStamp,
  safeFileName,
} from '../../core/ai/export';
import { writeExportFile } from '../../store/aiChatFiles';
import { AiModelSheet } from './AiModelSheet';

const FAB_POS_KEY = 'gp.ai.fabPos.v1';
/** 悬浮入口尺寸（MUI Fab medium 默认 56） */
const FAB_SIZE = 56;
/** 长时间不操作后自动隐藏（毫秒） */
const AUTO_HIDE_MS = 60000;

interface FabPosition {
  x: number;
  y: number;
}

function readFabPosition(): FabPosition | null {
  try {
    const raw = window.localStorage.getItem(FAB_POS_KEY);
    if (raw === null) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<FabPosition>;
    if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
      return { x: parsed.x, y: parsed.y };
    }
    return null;
  } catch {
    return null;
  }
}

function writeFabPosition(position: FabPosition): void {
  try {
    window.localStorage.setItem(FAB_POS_KEY, JSON.stringify(position));
  } catch {
    // 忽略
  }
}

/** 默认悬浮位置：右下角 right 16 / bottom 88 对应的左上角坐标 */
function defaultFabPosition(): FabPosition {
  return {
    x: Math.max(4, window.innerWidth - 16 - FAB_SIZE),
    y: Math.max(40, window.innerHeight - 88 - FAB_SIZE),
  };
}

export function AiAssistant(): JSX.Element | null {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const language = useUiStore((state) => state.settings.language);
  const openConfirm = useUiStore((state) => state.openConfirm);
  const showToast = useUiStore((state) => state.showToast);
  const active = useAiStore((state) => state.active);
  const hidden = useAiStore((state) => state.hidden);
  const panelOpen = useAiStore((state) => state.panelOpen);
  const historyOpen = useAiStore((state) => state.historyOpen);
  const mode = useAiStore((state) => state.mode);
  const permission = useAiStore((state) => state.permission);
  const messages = useAiStore((state) => state.messages);
  const conversations = useAiStore((state) => state.conversations);
  const activeConversationId = useAiStore((state) => state.activeConversationId);
  const provider = useActiveProvider();
  const thinking = useAiStore((state) => state.thinking);
  const contextSize = useAiStore((state) => state.contextSize);
  const webSearch = useAiStore((state) => state.webSearch);
  const streamContent = useAiStore((state) => state.streamContent);
  const streamReasoning = useAiStore((state) => state.streamReasoning);
  const busy = useAiStore((state) => state.busy);
  const status = useAiStore((state) => state.status);
  const openPanel = useAiStore((state) => state.openPanel);
  const closePanel = useAiStore((state) => state.closePanel);
  const hide = useAiStore((state) => state.hide);
  const show = useAiStore((state) => state.show);
  const setMode = useAiStore((state) => state.setMode);
  const setWebSearch = useAiStore((state) => state.setWebSearch);
  const grantPermission = useAiStore((state) => state.grantPermission);
  const setHistoryOpen = useAiStore((state) => state.setHistoryOpen);
  const newConversation = useAiStore((state) => state.newConversation);
  const openConversation = useAiStore((state) => state.openConversation);
  const deleteConversation = useAiStore((state) => state.deleteConversation);
  const send = useAiStore((state) => state.send);
  const stop = useAiStore((state) => state.stop);
  const clear = useAiStore((state) => state.clear);
  const currentDoc = useDocStore((state) => state.current);
  const primerCount = usePrimerLibraryStore((state) => state.entries.length);
  const universalCount = usePrimerLibraryStore((state) =>
    state.universal.reduce((total, library) => total + library.entries.length, 0),
  );

  const [input, setInput] = useState('');
  // 附带当前文件只用于本次对话的首条消息，后续默认不再重复上传
  const [attachCurrent, setAttachCurrent] = useState(messages.length === 0);
  const [attachments, setAttachments] = useState<AiAttachment[]>([]);
  const [attachOpen, setAttachOpen] = useState(false);
  const [modelSheetOpen, setModelSheetOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [fabPos, setFabPos] = useState<FabPosition | null>(() => readFabPosition());
  const [elapsed, setElapsed] = useState(0);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef({
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
    moved: false,
    longPressed: false,
    timer: 0 as number,
  });
  const hiddenDragRef = useRef({ startY: 0, originY: 0, moved: false });

  const T = (key: string, zh: string, en: string): string =>
    language === 'en' ? en : zh;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [messages, busy, status, panelOpen]);

  // 流式输出时保持底部可见
  useEffect(() => {
    if (busy) {
      bottomRef.current?.scrollIntoView({ block: 'end' });
    }
  }, [streamContent, streamReasoning, busy]);

  // 长时间不点机器人 → 自动隐藏（面板打开或正在请求时不计时）
  useEffect(() => {
    if (!active || hidden || panelOpen || busy) {
      return undefined;
    }
    const timer = window.setTimeout(() => hide(), AUTO_HIDE_MS);
    return () => window.clearTimeout(timer);
  }, [active, hidden, panelOpen, busy, hide]);

  // 请求计时：思考型模型一次回答可能要几十秒，给用户一个进度感
  useEffect(() => {
    if (!busy) {
      setElapsed(0);
      return undefined;
    }
    const startedAt = Date.now();
    setElapsed(0);
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - startedAt) / 1000));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [busy]);

  // 切换对话时重置「附带当前文件」：新对话默认带上，已有对话默认不带
  useEffect(() => {
    setAttachCurrent(messages.length === 0);
    // 只跟随对话切换，不跟随消息数量变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConversationId]);

  // 启动时从私有目录读取对话；退到后台时立即落盘并更新 Download 备份
  useEffect(() => {
    void useAiStore.getState().hydrate();
    const handle = CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) {
        void flushAiConversations();
      }
    });
    return () => {
      void handle.then((listener) => listener.remove());
    };
  }, []);

  if (!active) {
    return null;
  }

  const effortLabel =
    thinking === 'off'
      ? T('ai.effort.off', '关闭', 'Off')
      : thinking === 'low'
        ? T('ai.effort.low', '轻', 'Low')
        : thinking === 'max'
          ? T('ai.effort.max', '极高', 'Max')
          : T('ai.effort.high', '高', 'High');

  // 联网搜索只有智谱的 web_search 工具是确定可用的
  const webSearchSupported = supportsWebSearch(provider?.baseUrl ?? '');

  /** 打开模型面板前先收起软键盘，避免面板被键盘挡住看起来「没反应」 */
  const openModelSheet = (): void => {
    const focused = document.activeElement;
    if (focused instanceof HTMLElement) {
      focused.blur();
    }
    setModelSheetOpen(true);
  };

  const confirmDeleteCurrent = (): void => {
    openConfirm({
      title: T('ai.clearTitle', '删除当前对话？', 'Delete this chat?'),
      body: T(
        'ai.clearBody',
        '当前对话的所有消息将被删除，无法恢复。',
        'All messages in this chat will be deleted permanently.',
      ),
      confirmLabel: T('ai.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        clear();
      },
    });
  };

  const confirmDeleteConversation = (id: string, title: string): void => {
    openConfirm({
      title: T('ai.deleteConvTitle', '删除这段对话？', 'Delete this conversation?'),
      body: T(
        'ai.deleteConvBody',
        `「${title}」的所有消息将被删除，无法恢复。`,
        `All messages in "${title}" will be deleted permanently.`,
      ),
      confirmLabel: T('ai.delete', '删除', 'Delete'),
      destructive: true,
      onConfirm: () => {
        deleteConversation(id);
      },
    });
  };

  const submit = (): void => {
    const text = input.trim();
    if (text === '' || busy) {
      return;
    }
    setInput('');
    const current = attachments;
    setAttachments([]);
    void send(text, attachCurrent, current);
    // 首条消息发送后关闭自动附带，避免每轮都把整条序列重新上传
    setAttachCurrent(false);
  };

  /** 导出当前对话到 Download/GenePocket/AI chat */
  const exportConversation = async (kind: 'md' | 'txt'): Promise<void> => {
    const state = useAiStore.getState();
    const conversation = state.conversations.find(
      (item) => item.id === state.activeConversationId,
    );
    if (conversation === undefined) {
      return;
    }
    const meta = { providerName: provider?.name ?? '', model: provider?.model ?? '' };
    const text =
      kind === 'md'
        ? conversationToMarkdown(conversation, meta, language)
        : conversationToText(conversation, meta, language);
    const name = `${safeFileName(conversation.title)}-${fileStamp(Date.now())}.${kind}`;
    setExportOpen(false);
    const path = await writeExportFile(name, text);
    showToast({
      message:
        path === null
          ? T(
              'ai.export.failed',
              '导出失败：请先在设置里完成 Download 目录授权',
              'Export failed: grant the Download folder in settings first',
            )
          : T('ai.export.done', `已导出：${path}`, `Exported: ${path}`),
    });
  };

  /** 走系统分享面板直接分享这段对话（纯文本） */
  const shareConversation = async (): Promise<void> => {
    const state = useAiStore.getState();
    const conversation = state.conversations.find(
      (item) => item.id === state.activeConversationId,
    );
    if (conversation === undefined) {
      return;
    }
    const text = conversationToText(
      conversation,
      { providerName: provider?.name ?? '', model: provider?.model ?? '' },
      language,
    );
    setExportOpen(false);
    try {
      await Share.share({
        title: conversation.title,
        text,
        dialogTitle: T('ai.export.share', '分享对话', 'Share conversation'),
      });
    } catch {
      showToast({ message: T('ai.export.shareFailed', '分享失败', 'Share failed') });
    }
  };

  const addData = (kind: AiAttachmentKind): void => {
    if (kind === 'image') {
      imageInputRef.current?.click();
      return;
    }
    if (kind === 'file') {
      fileInputRef.current?.click();
      return;
    }
    const attachment = createDataAttachment(kind);
    if (attachment !== null) {
      setAttachments((prev) => [...prev, attachment]);
    }
    setAttachOpen(false);
  };

  const suggestions =
    language === 'en'
      ? [
          'Design primers to amplify 1–1200 bp and add NdeI/XhoI sites',
          'Analyze the restriction sites of the current plasmid',
          'Compare this sequencing result with the reference',
        ]
      : [
          '帮我设计一对扩增 1–1200 bp 的引物，并加 NdeI/XhoI 位点',
          '分析当前质粒的酶切位点，推荐一套酶切方案',
          '帮我分析这个测序结果和参考序列的差异',
        ];

  const moodChips: Array<{ kind: AiAttachmentKind; label: string; enabled: boolean }> = [
    {
      kind: 'sequence',
      label: T('ai.attach.sequence', '当前序列', 'Current sequence'),
      enabled: currentDoc !== null,
    },
    {
      kind: 'primers',
      label: T('ai.attach.primers', `引物库（${primerCount}）`, `Primer library (${primerCount})`),
      enabled: primerCount > 0,
    },
    {
      kind: 'universal',
      label: T('ai.attach.universal', `通用引物库（${universalCount}）`, `Universal primers (${universalCount})`),
      enabled: universalCount > 0,
    },
    {
      kind: 'enzymes',
      label: T('ai.attach.enzymes', `内切酶（${ENZYMES.length}）`, `Enzymes (${ENZYMES.length})`),
      enabled: true,
    },
    {
      kind: 'amino',
      label: T('ai.attach.amino', `氨基酸（${AMINO_ACIDS.length}）`, `Amino acids (${AMINO_ACIDS.length})`),
      enabled: true,
    },
  ];

  // 隐藏态：右边缘扁平 ‹，与机器人同高，可上下拖动
  if (hidden) {
    const current = fabPos ?? defaultFabPosition();
    return (
      <Box
        role="button"
        tabIndex={0}
        aria-label="show AI assistant"
        onPointerDown={(event: ReactPointerEvent<HTMLDivElement>) => {
          hiddenDragRef.current = {
            startY: event.clientY,
            originY: current.y,
            moved: false,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event: ReactPointerEvent<HTMLDivElement>) => {
          const drag = hiddenDragRef.current;
          const dy = event.clientY - drag.startY;
          if (!drag.moved && Math.abs(dy) > 4) {
            drag.moved = true;
          }
          if (drag.moved) {
            const maxY = Math.max(16, window.innerHeight - FAB_SIZE - 16);
            setFabPos({
              x: current.x,
              y: Math.min(Math.max(drag.originY + dy, 16), maxY),
            });
          }
        }}
        onPointerUp={() => {
          const drag = hiddenDragRef.current;
          if (!drag.moved) {
            show();
            return;
          }
          if (fabPos !== null) {
            writeFabPosition(fabPos);
          }
        }}
        onPointerCancel={() => {
          hiddenDragRef.current.moved = false;
        }}
        sx={{
          position: 'fixed',
          right: 0,
          top: current.y,
          zIndex: 1200,
          width: 34,
          height: FAB_SIZE,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: 'transparent',
          opacity: 0.85,
          touchAction: 'none',
          cursor: 'pointer',
          userSelect: 'none',
          '&:active': { opacity: 1 },
        }}
      >
        {/* 圆角方形小遮罩：贴在屏幕边缘也能一眼看到 */}
        <Box
          sx={{
            width: 28,
            height: 40,
            borderRadius: '9px',
            bgcolor: tokens.bg.surface,
            border: `1px solid ${tokens.border}`,
            boxShadow: '0 1px 5px rgba(16, 24, 40, 0.18)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: tokens.text.secondary,
          }}
        >
          <ChevronLeftIcon sx={{ fontSize: 18 }} />
        </Box>
      </Box>
    );
  }

  return (
    <>
      <Fab
        color="primary"
        aria-label="AI assistant"
        onPointerDown={(event: ReactPointerEvent<HTMLButtonElement>) => {
          const rect = event.currentTarget.getBoundingClientRect();
          dragRef.current = {
            startX: event.clientX,
            startY: event.clientY,
            originX: rect.left,
            originY: rect.top,
            moved: false,
            longPressed: false,
            timer: window.setTimeout(() => {
              dragRef.current.longPressed = true;
              hide();
            }, 600),
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event: ReactPointerEvent<HTMLButtonElement>) => {
          const drag = dragRef.current;
          if (drag.timer === 0 && !drag.moved) {
            return;
          }
          const dx = event.clientX - drag.startX;
          const dy = event.clientY - drag.startY;
          if (!drag.moved && Math.hypot(dx, dy) > 6) {
            drag.moved = true;
            window.clearTimeout(drag.timer);
            drag.timer = 0;
          }
          if (drag.moved) {
            const maxX = window.innerWidth - FAB_SIZE - 4;
            const maxY = window.innerHeight - FAB_SIZE - 16;
            setFabPos({
              x: Math.min(Math.max(drag.originX + dx, 4), maxX),
              y: Math.min(Math.max(drag.originY + dy, 40), maxY),
            });
          }
        }}
        onPointerUp={() => {
          const drag = dragRef.current;
          window.clearTimeout(drag.timer);
          drag.timer = 0;
          if (drag.longPressed) {
            return;
          }
          if (drag.moved) {
            if (fabPos !== null) {
              writeFabPosition(fabPos);
            }
            return;
          }
          openPanel();
        }}
        onPointerCancel={() => {
          window.clearTimeout(dragRef.current.timer);
          dragRef.current.timer = 0;
        }}
        sx={{
          position: 'fixed',
          zIndex: 1200,
          boxShadow: 4,
          touchAction: 'none',
          ...(fabPos === null ? { right: 16, bottom: 88 } : { left: fabPos.x, top: fabPos.y }),
        }}
      >
        <SmartToyIcon />
      </Fab>

      <Dialog
        fullScreen
        open={panelOpen}
        onClose={() => {
          setModelSheetOpen(false);
          closePanel();
        }}
      >
        <Box
          sx={{
            position: 'relative',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            bgcolor: tokens.bg.canvas,
            pt: 'var(--gp-safe-top)',
          }}
        >
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.25,
              px: 1,
              py: 0.75,
              bgcolor: tokens.bg.surface,
              borderBottom: `1px solid ${tokens.border}`,
            }}
          >
            <IconButton
              onClick={() => {
                setModelSheetOpen(false);
                closePanel();
              }}
              size="small"
              aria-label="close"
            >
              <ArrowBackIcon fontSize="small" />
            </IconButton>
            <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
              <Typography sx={{ fontSize: 16, fontWeight: 700, lineHeight: 1.2 }}>
                {T('ai.title', 'AI 助手', 'AI assistant')}
              </Typography>
              <Chip
                size="small"
                label={
                  provider === null || provider.model === ''
                    ? T('ai.noModel', '未选择模型', 'No model')
                    : `${provider.name} · ${provider.model}`
                }
                onClick={openModelSheet}
                variant="outlined"
                sx={{
                  height: 20,
                  fontSize: 10.5,
                  mt: 0.25,
                  maxWidth: '100%',
                  color: tokens.primary,
                  borderColor: tokens.primary,
                  '& .MuiChip-label': { fontWeight: 600 },
                }}
              />
            </Box>
            <IconButton size="small" aria-label="history" onClick={() => setHistoryOpen(true)}>
              <HistoryIcon fontSize="small" />
            </IconButton>
            <IconButton size="small" aria-label="new chat" onClick={newConversation}>
              <AddCommentIcon fontSize="small" />
            </IconButton>
            <IconButton
              size="small"
              aria-label="export conversation"
              onClick={() => setExportOpen(true)}
            >
              <ShareIcon fontSize="small" />
            </IconButton>
            <IconButton size="small" aria-label="delete chat" onClick={confirmDeleteCurrent}>
              <DeleteSweepIcon fontSize="small" />
            </IconButton>
          </Box>

          {/*
           * 聊天区与对话记录共用这一块：记录在「AI 助手」标题下方铺开，
           * 不再用抽屉，避免白色面板压住系统状态栏和底部导航栏。
           */}
          <Box
            sx={{
              position: 'relative',
              flex: '1 1 auto',
              minHeight: 0,
              display: 'flex',
              flexDirection: 'column',
            }}
          >
          <Box sx={{ px: 2, pt: 1.25, pb: 0.5 }}>
            <ToggleButtonGroup
              exclusive
              fullWidth
              size="small"
              value={mode}
              onChange={(_, value: 'push' | 'pull' | null) => {
                if (value !== null) {
                  setMode(value);
                }
              }}
            >
              <ToggleButton value="push" sx={{ fontSize: 12, py: 0.8 }}>
                {T('ai.mode.push', 'A · 附带数据', 'A · Attach data')}
              </ToggleButton>
              <ToggleButton value="pull" sx={{ fontSize: 12, py: 0.8 }}>
                {T('ai.mode.pull', 'B · 授权读取', 'B · Let AI read')}
              </ToggleButton>
            </ToggleButtonGroup>
          </Box>

          {mode === 'push' ? (
            <Box
              sx={{
                mx: 2,
                mt: 0.75,
                px: 1.25,
                py: 0.75,
                borderRadius: '10px',
                bgcolor: tokens.bg.surfaceAlt,
                display: 'flex',
                alignItems: 'center',
                gap: 1,
              }}
            >
              <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                <Typography sx={{ fontSize: 11.5, fontWeight: 600 }}>
                  {T('ai.attach.title', '附带当前文件', 'Attach current file')}
                </Typography>
                <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }} noWrap>
                  {currentDoc === null
                    ? T('ai.attach.none', '当前没有打开序列', 'No sequence is open')
                    : `${currentDoc.name} · ${currentDoc.seqLength.toLocaleString()} bp`}
                </Typography>
                {messages.length > 0 && (
                  <Typography sx={{ fontSize: 10, color: tokens.text.secondary, mt: 0.25 }}>
                    {T(
                      'ai.attach.firstOnly',
                      '首条消息已附带，之后默认不再重复上传',
                      'Already sent with the first message; not re-uploaded by default',
                    )}
                  </Typography>
                )}
              </Box>
              <Switch
                size="small"
                checked={attachCurrent && currentDoc !== null}
                disabled={currentDoc === null}
                onChange={(event) => setAttachCurrent(event.target.checked)}
              />
            </Box>
          ) : permission ? (
            <Box sx={{ mx: 2, mt: 0.75, display: 'flex', alignItems: 'center', gap: 0.75 }}>
              <Chip
                size="small"
                label={T('ai.permission.granted', '已授权 · 只读', 'Allowed · read-only')}
                color="success"
                variant="outlined"
                sx={{ height: 22, fontSize: 10.5 }}
              />
              <Typography sx={{ fontSize: 10.5, color: tokens.text.secondary }}>
                {T('ai.permission.hint', 'AI 只能读取文件，不能修改', 'The AI can read but never modify files')}
              </Typography>
            </Box>
          ) : (
            <Box
              sx={{
                mx: 2,
                mt: 0.75,
                p: 1.25,
                borderRadius: '10px',
                border: `1px solid ${tokens.border}`,
                bgcolor: tokens.bg.surface,
              }}
            >
              <Typography sx={{ fontSize: 12, fontWeight: 700, mb: 0.5 }}>
                {T('ai.permission.title', '允许 AI 读取本应用的数据？', 'Allow the AI to read this app\'s data?')}
              </Typography>
              <Typography sx={{ fontSize: 11, color: tokens.text.secondary, lineHeight: 1.6 }}>
                {T(
                  'ai.permission.body',
                  '授权后，AI 可按需读取你的基因文件列表、序列片段和注释信息，用于回答问题。只读，不能修改或删除；每次读取都会在对话里标出。',
                  'Once allowed, the AI may read your file list, sequence ranges and annotations to answer questions. Read-only: it cannot modify or delete anything, and every read is shown in the chat.',
                )}
              </Typography>
              <Button
                size="small"
                variant="contained"
                disableElevation
                onClick={grantPermission}
                sx={{ mt: 1, borderRadius: '8px', fontSize: 12 }}
              >
                {T('ai.permission.allow', '允许读取', 'Allow')}
              </Button>
            </Box>
          )}

          <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', px: 2, py: 1.25 }}>
            {messages.length === 0 ? (
              <Box sx={{ pt: 3 }}>
                <Typography sx={{ fontSize: 14, fontWeight: 700, mb: 0.5 }}>
                  {T('ai.empty.title', '有什么可以帮你？', 'What can I help with?')}
                </Typography>
                <Typography sx={{ fontSize: 12, color: tokens.text.secondary, mb: 1.5, lineHeight: 1.6 }}>
                  {T(
                    'ai.empty.body',
                    '可以问引物设计、酶切/连接方案、测序结果分析。点输入框左侧「+」可附带引物库、内切酶、图片等数据。',
                    'Ask about primer design, restriction/ligation plans or sequencing results. Tap "+" to attach the primer library, enzymes, images and more.',
                  )}
                </Typography>
                {suggestions.map((text) => (
                  <Chip
                    key={text}
                    label={text}
                    onClick={() => setInput(text)}
                    sx={{ mr: 0.75, mb: 0.75, fontSize: 11.5, height: 'auto', py: 0.6, '& .MuiChip-label': { whiteSpace: 'normal' } }}
                  />
                ))}
              </Box>
            ) : (
              messages.map((message) => (
                <Box
                  key={message.id}
                  sx={{
                    display: 'flex',
                    justifyContent: message.role === 'user' ? 'flex-end' : 'flex-start',
                    mb: 1.25,
                  }}
                >
                  <Box
                    sx={{
                      maxWidth: message.role === 'user' ? '86%' : '94%',
                      px: 1.5,
                      py: 1,
                      borderRadius: message.role === 'user' ? '14px 14px 4px 14px' : '14px 14px 14px 4px',
                      bgcolor:
                        message.role === 'user'
                          ? tokens.primary
                          : message.error === true
                            ? 'rgba(198,40,40,0.08)'
                            : tokens.bg.surface,
                      color: message.role === 'user' ? '#fff' : tokens.text.primary,
                      border: message.role === 'user' ? 'none' : `1px solid ${tokens.border}`,
                      overflow: 'hidden',
                    }}
                  >
                    {/* 思考过程：默认展开，长文可在框内滚动 */}
                    {message.role === 'assistant' && message.reasoning !== undefined && (
                      <Box
                        sx={{
                          mb: 0.75,
                          px: 1,
                          py: 0.75,
                          borderRadius: '8px',
                          bgcolor: tokens.bg.surfaceAlt,
                          borderLeft: `2px solid ${tokens.primary}`,
                        }}
                      >
                        <Typography
                          sx={{
                            fontSize: 10.5,
                            fontWeight: 700,
                            color: tokens.text.secondary,
                            mb: 0.25,
                          }}
                        >
                          {T('ai.reasoning', '深度思考', 'Reasoning')}
                        </Typography>
                        <Typography
                          sx={{
                            fontSize: 11.5,
                            whiteSpace: 'pre-wrap',
                            color: tokens.text.secondary,
                            lineHeight: 1.65,
                            maxHeight: 260,
                            overflowY: 'auto',
                          }}
                        >
                          {message.reasoning}
                        </Typography>
                      </Box>
                    )}
                    {message.role === 'assistant' ? (
                      <Box
                        sx={{
                          fontSize: 13,
                          lineHeight: 1.65,
                          '& h1': { fontSize: '16px !important', mt: '8px !important', mb: '6px !important' },
                          '& h2': { fontSize: '15px !important', mt: '10px !important', mb: '6px !important', pt: '0 !important', borderTop: 'none !important' },
                          '& h3': { fontSize: '14px !important', mt: '8px !important', mb: '4px !important' },
                          '& p': { fontSize: '13px !important', my: '5px !important', lineHeight: '1.65 !important' },
                          '& li': { fontSize: '12.5px !important', lineHeight: '1.6 !important' },
                          '& pre': { fontSize: '11.5px !important', p: '8px !important', borderRadius: '8px' },
                          '& code': { fontSize: '11.5px !important' },
                          '& table': { fontSize: '11.5px !important' },
                          '& hr': { my: '8px !important' },
                        }}
                      >
                        <MarkdownDoc markdown={message.content} />
                      </Box>
                    ) : (
                      <Typography
                        sx={{
                          fontSize: 13,
                          lineHeight: 1.65,
                          whiteSpace: 'pre-wrap',
                          wordBreak: 'break-word',
                        }}
                      >
                        {message.content}
                      </Typography>
                    )}
                    {(message.attachments !== undefined || message.toolLabels !== undefined) && (
                      <Box sx={{ mt: 0.75, display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                        {(message.attachments ?? []).map((label) => (
                          <Chip
                            key={`att-${label}`}
                            size="small"
                            label={T('ai.chip.attached', `附带：${label}`, `Attached: ${label}`)}
                            sx={{ height: 20, fontSize: 10 }}
                          />
                        ))}
                        {(message.toolLabels ?? []).map((label, index) => (
                          <Chip
                            key={`tool-${label}-${index}`}
                            size="small"
                            label={T('ai.chip.read', `读取：${label}`, `Read: ${label}`)}
                            sx={{ height: 20, fontSize: 10 }}
                          />
                        ))}
                      </Box>
                    )}
                    {message.role === 'assistant' && message.usage !== undefined && (
                      <Typography
                        sx={{ mt: 0.5, fontSize: 9.5, color: tokens.text.secondary, opacity: 0.9 }}
                      >
                        {T(
                          'ai.usage',
                          `本次 ${message.usage.totalTokens.toLocaleString()} tokens · 输入 ${message.usage.promptTokens.toLocaleString()} / 输出 ${message.usage.completionTokens.toLocaleString()}`,
                          `${message.usage.totalTokens.toLocaleString()} tokens · in ${message.usage.promptTokens.toLocaleString()} / out ${message.usage.completionTokens.toLocaleString()}`,
                        )}
                        {message.usage.reasoningTokens !== undefined
                          ? T(
                              'ai.usage.reasoning',
                              ` · 思考 ${message.usage.reasoningTokens.toLocaleString()}`,
                              ` · reasoning ${message.usage.reasoningTokens.toLocaleString()}`,
                            )
                          : ''}
                      </Typography>
                    )}
                  </Box>
                </Box>
              ))
            )}
            {busy && (streamReasoning !== '' || streamContent !== '') && (
              <Box sx={{ display: 'flex', justifyContent: 'flex-start', mb: 1.25 }}>
                <Box
                  sx={{
                    maxWidth: '94%',
                    px: 1.5,
                    py: 1,
                    borderRadius: '14px 14px 14px 4px',
                    bgcolor: tokens.bg.surface,
                    border: `1px solid ${tokens.border}`,
                    overflow: 'hidden',
                  }}
                >
                  {streamReasoning !== '' && (
                    <Box
                      sx={{
                        mb: 0.75,
                        px: 1,
                        py: 0.75,
                        borderRadius: '8px',
                        bgcolor: tokens.bg.surfaceAlt,
                        borderLeft: `2px solid ${tokens.primary}`,
                      }}
                    >
                      <Typography
                        sx={{ fontSize: 10.5, fontWeight: 700, color: tokens.text.secondary, mb: 0.25 }}
                      >
                        {T('ai.reasoning.live', '思考过程', 'Reasoning')}
                      </Typography>
                      <Typography
                        sx={{
                          fontSize: 11.5,
                          whiteSpace: 'pre-wrap',
                          color: tokens.text.secondary,
                          lineHeight: 1.65,
                        }}
                      >
                        {streamReasoning}
                      </Typography>
                    </Box>
                  )}
                  {streamContent !== '' ? (
                    <Box
                      sx={{
                        fontSize: 13,
                        lineHeight: 1.65,
                        '& h1, & h2, & h3': { fontSize: '15px !important', my: '6px !important' },
                        '& p': { fontSize: '13px !important', my: '5px !important', lineHeight: '1.65 !important' },
                        '& li': { fontSize: '12.5px !important' },
                      }}
                    >
                      <MarkdownDoc markdown={streamContent} />
                    </Box>
                  ) : (
                    <Typography sx={{ fontSize: 12, color: tokens.text.secondary }}>
                      {T('ai.streaming', '正在生成…', 'Generating…')}
                    </Typography>
                  )}
                </Box>
              </Box>
            )}
            {busy && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 0.5, py: 0.5 }}>
                <CircularProgress size={12} />
                <Typography sx={{ fontSize: 11.5, color: tokens.text.secondary }}>
                  {status === '' ? T('ai.thinking', '正在思考…', 'Thinking…') : status}
                  {elapsed > 0 ? ` · ${elapsed}s` : ''}
                </Typography>
              </Box>
            )}
            <div ref={bottomRef} />
          </Box>

          <Box
            sx={{
              px: 1.5,
              pt: 0.75,
              pb: 'calc(var(--gp-safe-bottom) + 10px)',
              bgcolor: tokens.bg.surface,
              borderTop: `1px solid ${tokens.border}`,
            }}
          >
            <Box sx={{ display: 'flex', gap: 0.5, mb: 0.5, flexWrap: 'wrap' }}>
              <Chip
                size="small"
                label={T('ai.effortChip', `思考：${effortLabel}`, `Think: ${effortLabel}`)}
                color={thinking === 'off' ? 'default' : 'primary'}
                variant={thinking === 'off' ? 'outlined' : 'filled'}
                sx={{ height: 22, fontSize: 10.5 }}
              />
              <Chip
                size="small"
                label={T(
                  'ai.contextChip',
                  `上下文：${contextSize === 'large' ? '更大' : '标准'}`,
                  `Context: ${contextSize === 'large' ? 'Larger' : 'Standard'}`,
                )}
                variant="outlined"
                sx={{ height: 22, fontSize: 10.5 }}
              />
              <Chip
                size="small"
                label={
                  webSearchSupported
                    ? T('ai.webSearch', '联网搜索', 'Web search')
                    : T('ai.webSearchOnlyZhipu', '联网搜索（仅智谱）', 'Web search (Zhipu only)')
                }
                color={webSearch && webSearchSupported ? 'primary' : 'default'}
                variant={webSearch && webSearchSupported ? 'filled' : 'outlined'}
                disabled={!webSearchSupported}
                onClick={() => setWebSearch(!webSearch)}
                sx={{ height: 22, fontSize: 10.5 }}
              />
            </Box>
            {attachments.length > 0 && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.5, mb: 0.5 }}>
                {attachments.map((attachment) => (
                  <Chip
                    key={attachment.id}
                    size="small"
                    label={attachment.label}
                    onDelete={() =>
                      setAttachments((prev) => prev.filter((item) => item.id !== attachment.id))
                    }
                    sx={{ height: 22, fontSize: 10.5 }}
                  />
                ))}
              </Box>
            )}
            <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 0.5 }}>
              <IconButton
                size="small"
                aria-label="attach data"
                onClick={() => setAttachOpen(true)}
                sx={{ mb: 0.25 }}
              >
                <AddIcon fontSize="small" />
              </IconButton>
              <TextField
                multiline
                minRows={1}
                maxRows={4}
                fullWidth
                size="small"
                placeholder={T('ai.input.placeholder', '问点什么…', 'Ask anything…')}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                sx={{ '& .MuiInputBase-root': { borderRadius: '12px', fontSize: 13 } }}
              />
              {busy ? (
                <IconButton color="error" onClick={stop} aria-label="stop">
                  <StopCircleIcon />
                </IconButton>
              ) : (
                <IconButton
                  color="primary"
                  onClick={submit}
                  disabled={input.trim() === ''}
                  aria-label="send"
                >
                  <SendIcon />
                </IconButton>
              )}
            </Box>
            <Typography sx={{ fontSize: 10, color: tokens.text.secondary, mt: 0.5, textAlign: 'center' }}>
              {T(
                'ai.disclaimer',
                'AI 可能出错，实验前请核对关键参数；长按悬浮图标可隐藏',
                'AI can make mistakes; verify key parameters. Long-press the floating icon to hide it.',
              )}
            </Typography>
          </Box>

          {/* 对话记录：在「AI 助手」标题下方铺开，底部避开系统导航栏 */}
          {historyOpen && (
            <Box
              sx={{
                position: 'absolute',
                inset: 0,
                zIndex: 5,
                bgcolor: tokens.bg.surface,
                display: 'flex',
                flexDirection: 'column',
                pb: 'calc(var(--gp-safe-bottom) + 8px)',
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, px: 1.5, py: 0.75 }}>
                <IconButton
                  size="small"
                  aria-label="back to chat"
                  onClick={() => setHistoryOpen(false)}
                >
                  <ArrowBackIcon fontSize="small" />
                </IconButton>
                <Typography sx={{ flex: '1 1 auto', fontSize: 15, fontWeight: 700 }}>
                  {T('ai.historyTitle', '对话记录', 'Chat history')}
                </Typography>
                <Button
                  size="small"
                  startIcon={<AddCommentIcon fontSize="small" />}
                  onClick={newConversation}
                  sx={{ fontSize: 11 }}
                >
                  {T('ai.newChat', '新对话', 'New')}
                </Button>
              </Box>
              {conversations.length === 0 ? (
                <Typography sx={{ fontSize: 12, color: tokens.text.secondary, py: 3, textAlign: 'center' }}>
                  {T('ai.historyEmpty', '还没有对话记录', 'No conversations yet')}
                </Typography>
              ) : (
                <Box sx={{ flex: '1 1 auto', minHeight: 0, overflowY: 'auto', px: 1.5 }}>
                  <List dense disablePadding>
                    {conversations.map((conversation) => (
                      <ListItemButton
                        key={conversation.id}
                        selected={conversation.id === activeConversationId}
                        onClick={() => openConversation(conversation.id)}
                        sx={{ borderRadius: '8px', mb: 0.25 }}
                      >
                        <ListItemText
                          primary={conversation.title}
                          secondary={`${conversation.messages.length} ${T('ai.messages', '条消息', 'messages')} · ${new Date(conversation.updatedAt).toLocaleString()}`}
                          slotProps={{
                            primary: { fontSize: 12.5, fontWeight: 600, noWrap: true },
                            secondary: { fontSize: 10 },
                          }}
                        />
                        <IconButton
                          edge="end"
                          size="small"
                          aria-label="delete conversation"
                          onClick={(event) => {
                            event.stopPropagation();
                            confirmDeleteConversation(conversation.id, conversation.title);
                          }}
                        >
                          <DeleteIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      </ListItemButton>
                    ))}
                  </List>
                </Box>
              )}
            </Box>
          )}
          </Box>

          <AiModelSheet open={modelSheetOpen} onClose={() => setModelSheetOpen(false)} />
        </Box>
      </Dialog>

      {/* 选择要附带的应用内数据 */}
      <Dialog open={attachOpen} onClose={() => setAttachOpen(false)} fullWidth maxWidth="xs">
        <Box sx={{ p: 1.5 }}>
          <Typography sx={{ fontSize: 14, fontWeight: 700, mb: 0.5 }}>
            {T('ai.attachSheet.title', '附带应用内数据', 'Attach app data')}
          </Typography>
          <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mb: 1 }}>
            {T(
              'ai.attachSheet.body',
              '数据只在本机读取，随这一次提问发送给模型。',
              'Data is read on this device and sent with this question only.',
            )}
          </Typography>
          {moodChips.map((item) => (
            <Button
              key={item.kind}
              fullWidth
              disabled={!item.enabled}
              onClick={() => addData(item.kind)}
              sx={{ justifyContent: 'flex-start', fontSize: 13, py: 1 }}
            >
              {item.label}
            </Button>
          ))}
          <Button
            fullWidth
            onClick={() => addData('image')}
            startIcon={<ImageIcon fontSize="small" />}
            sx={{ justifyContent: 'flex-start', fontSize: 13, py: 1 }}
          >
            {T('ai.attach.image', '电泳图 / 图片', 'Gel image / photo')}
          </Button>
          <Button
            fullWidth
            onClick={() => addData('file')}
            startIcon={<InsertDriveFileIcon fontSize="small" />}
            sx={{ justifyContent: 'flex-start', fontSize: 13, py: 1 }}
          >
            {T('ai.attach.file', '本地文件（文本）', 'Local text file')}
          </Button>
        </Box>
      </Dialog>

      {/* 导出 / 分享当前对话 */}
      <Dialog open={exportOpen} onClose={() => setExportOpen(false)} fullWidth maxWidth="xs">
        <Box sx={{ p: 1.5 }}>
          <Typography sx={{ fontSize: 15, fontWeight: 700, mb: 0.5 }}>
            {T('ai.export.title', '导出当前对话', 'Export this conversation')}
          </Typography>
          <Typography sx={{ fontSize: 11, color: tokens.text.secondary, mb: 1, lineHeight: 1.6 }}>
            {T(
              'ai.export.body',
              '文件保存到 Download/GenePocket/AI chat，卸载应用也不会删除；重装后会自动恢复到对话记录。',
              'Saved to Download/GenePocket/AI chat; it survives uninstall and is restored after reinstall.',
            )}
          </Typography>
          <Button
            fullWidth
            onClick={() => void exportConversation('md')}
            sx={{ justifyContent: 'flex-start', fontSize: 13, py: 1 }}
          >
            {T('ai.export.md', '导出为 Markdown（.md）', 'Export as Markdown (.md)')}
          </Button>
          <Button
            fullWidth
            onClick={() => void exportConversation('txt')}
            sx={{ justifyContent: 'flex-start', fontSize: 13, py: 1 }}
          >
            {T('ai.export.txt', '导出为纯文本（.txt）', 'Export as plain text (.txt)')}
          </Button>
          <Button
            fullWidth
            onClick={() => void shareConversation()}
            sx={{ justifyContent: 'flex-start', fontSize: 13, py: 1 }}
          >
            {T('ai.export.share', '分享对话文本', 'Share as text')}
          </Button>
        </Box>
      </Dialog>

      <input
        ref={imageInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file === undefined) {
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              setAttachments((prev) => [...prev, makeImageAttachment(file, reader.result as string)]);
            }
          };
          reader.readAsDataURL(file);
          setAttachOpen(false);
        }}
      />
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,.csv,.tsv,.json,.gb,.gbk,.gbff,.genbank,.fa,.fasta,.fna,.fas"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file === undefined) {
            return;
          }
          const reader = new FileReader();
          reader.onload = () => {
            if (typeof reader.result === 'string') {
              setAttachments((prev) => [...prev, makeFileAttachment(file, reader.result as string)]);
            }
          };
          reader.readAsText(file);
          setAttachOpen(false);
        }}
      />
    </>
  );
}
