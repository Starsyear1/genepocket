/**
 * AI 助手状态：多服务商配置、悬浮入口、多段对话、两种数据模式、工具调用。
 *
 * 所有请求由手机直连用户配置的模型服务；本文件不经过任何中转服务器。
 * 推模式：发送时由 App 附带当前文件与手动选择的应用内数据。
 * 拉模式：模型通过只读工具主动读取本地文件（需用户先授权）。
 */
import { create } from 'zustand';

import { useDocStore } from './docStore';
import { useUiStore } from './uiStore';
import {
  chatCompletion,
  listModels,
  maxTokensFor,
  modelSupportsVision,
  testConnection,
  type AiConfig,
  type ChatMessage,
  type ChatUsage,
  type ContentPart,
  type ThinkingEffort,
} from '../core/ai/client';
import { chatCompletionStream, type PartialReply } from '../core/ai/stream';
import { friendlyError } from '../core/ai/errors';
import { historyBudget, trimToBudget } from '../core/ai/tokens';
import { aiToolDefinitions, buildToolOutline, runTool, toolManifest } from '../core/ai/tools';
import { pluginCommands, syncPluginsFromDisk } from '../core/ai/plugins';
import { recognizeImages } from '../native/ocr';import type { AiAttachment } from '../core/ai/attachments';
import { appendUsage, hostOf } from '../core/ai/usageLog';
import {
  loadConversations,
  saveConversations,
  serializeConversations,
  type AiConversationDisk,
} from './aiChatFiles';

const LEGACY_CONFIG_KEY = 'gp.ai.config.v1';
const PROVIDERS_KEY = 'gp.ai.providers.v1';
const ACTIVE_KEY = 'gp.ai.active.v1';
const HIDDEN_KEY = 'gp.ai.hidden.v1';
const CONVERSATIONS_KEY = 'gp.ai.conversations.v1';
const THINKING_KEY = 'gp.ai.thinking.v1';
const EFFORT_KEY = 'gp.ai.effort.v1';
const CONTEXT_KEY = 'gp.ai.context.v1';
const WEB_SEARCH_KEY = 'gp.ai.webSearch.v1';

export type AiMode = 'push' | 'pull';
export type ContextSize = 'standard' | 'large';

/** 一个服务商（公司）配置；同一个 Key 下可有多个模型版本 */
export interface AiProvider {
  id: string;
  /** 公司 / 服务商显示名 */
  name: string;
  baseUrl: string;
  apiKey: string;
  /** 当前选中的模型版本 */
  model: string;
  /** /models 拉到的可用版本 */
  models: string[];
}

export interface AiProviderInput {
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  /** 深度思考内容 */
  reasoning?: string;
  /** 本次附带 / 读取的数据标签 */
  attachments?: string[];
  toolLabels?: string[];
  /** 本次回复的 token 消耗 */
  usage?: ChatUsage;
  error?: boolean;
}

export interface AiConversation {
  id: string;
  title: string;
  messages: AiChatMessage[];
  createdAt: number;
  updatedAt: number;
  /** 较早消息的摘要（长对话自动生成），后续请求用它代替原文 */
  summary?: string;
  /** 摘要已覆盖到第几条消息（0 = 未摘要） */
  summaryCount?: number;
}

interface AiState {
  providers: AiProvider[];
  activeProviderId: string;
  active: boolean;
  panelOpen: boolean;
  hidden: boolean;
  conversations: AiConversation[];
  activeConversationId: string;
  messages: AiChatMessage[];
  historyOpen: boolean;
  /** 是否已尝试从磁盘读取对话（避免重复覆盖） */
  hydrated: boolean;
  hydrate: () => Promise<void>;
  thinking: ThinkingEffort;
  contextSize: ContextSize;
  webSearch: boolean;
  busy: boolean;
  status: string;
  /** 流式输出中的临时内容（尚未写入消息列表） */
  streamContent: string;
  streamReasoning: string;
  addProvider: (input: AiProviderInput) => Promise<void>;
  updateProvider: (id: string, input: AiProviderInput) => void;
  removeProvider: (id: string) => void;
  activateProvider: (id: string) => Promise<void>;
  /** 切换当前使用的服务商（不做连通测试，用于对话内快速切换） */
  selectProvider: (id: string) => void;
  deactivate: () => void;
  setModel: (model: string) => void;
  refreshModels: () => Promise<void>;
  openPanel: () => void;
  closePanel: () => void;
  hide: () => void;
  show: () => void;
  setThinking: (effort: ThinkingEffort) => void;
  setContextSize: (size: ContextSize) => void;
  setWebSearch: (value: boolean) => void;
  setHistoryOpen: (open: boolean) => void;
  newConversation: () => void;
  openConversation: (id: string) => void;
  deleteConversation: (id: string) => void;
  send: (text: string, attachments?: AiAttachment[]) => Promise<void>;
  /** 斜杠命令：本地直接执行工具，不走模型；返回 false 表示不是命令 */
  runCommand: (text: string) => Promise<boolean>;
  stop: () => void;
  clear: () => void;
}

/** 常见服务商主机名 → 显示名（仅用于新建时自动填名称） */
const KNOWN_HOSTS: Array<[RegExp, string]> = [
  [/bigmodel\.cn$/i, '智谱 GLM'],
  [/deepseek\.com$/i, 'DeepSeek'],
  [/moonshot\.cn$/i, '月之暗面 Kimi'],
  [/dashscope\.aliyuncs\.com$/i, '阿里通义千问'],
  [/siliconflow\.cn$/i, '硅基流动'],
  [/volces\.com$/i, '火山方舟'],
  [/hunyuan\.tencentcloudapi\.com$/i, '腾讯混元'],
  [/openai\.com$/i, 'OpenAI'],
];

export function guessProviderName(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  for (const [pattern, name] of KNOWN_HOSTS) {
    if (pattern.test(trimmed)) {
      return name;
    }
  }
  try {
    return new URL(trimmed).hostname;
  } catch {
    return trimmed;
  }
}

function readJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : (JSON.parse(raw) as T);
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // 忽略配额 / 隐私模式错误
  }
}

function readBool(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : raw === '1';
  } catch {
    return fallback;
  }
}

function writeBool(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // 忽略
  }
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isUsable(config: AiConfig): boolean {
  return (
    config.apiKey.trim() !== '' && config.model.trim() !== '' && config.baseUrl.trim() !== ''
  );
}

function configOf(provider: AiProvider | undefined): AiConfig {
  if (provider === undefined) {
    return { baseUrl: '', apiKey: '', model: '' };
  }
  return {
    baseUrl: provider.baseUrl.trim(),
    apiKey: provider.apiKey.trim(),
    model: provider.model.trim(),
  };
}

interface StoredProviders {
  providers: AiProvider[];
  activeId: string;
}

/** 读取服务商列表；旧版单配置（gp.ai.config.v1）自动迁移成一条记录 */
function loadProviders(): StoredProviders {
  const stored = readJson<StoredProviders>(PROVIDERS_KEY);
  if (stored !== null && Array.isArray(stored.providers)) {
    const providers = stored.providers.filter(
      (item): item is AiProvider =>
        item !== null &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.baseUrl === 'string',
    );
    if (providers.length > 0) {
      const activeId = providers.some((item) => item.id === stored.activeId)
        ? stored.activeId
        : providers[0].id;
      return { providers, activeId };
    }
  }
  const legacy = readJson<AiConfig>(LEGACY_CONFIG_KEY);
  if (legacy !== null && isUsable(legacy)) {
    const provider: AiProvider = {
      id: newId('prov'),
      name: guessProviderName(legacy.baseUrl),
      baseUrl: legacy.baseUrl,
      apiKey: legacy.apiKey,
      model: legacy.model,
      models: [],
    };
    return { providers: [provider], activeId: provider.id };
  }
  return { providers: [], activeId: '' };
}

function persistProviders(providers: AiProvider[], activeId: string): void {
  writeJson(PROVIDERS_KEY, { providers, activeId });
}

function readThinking(): ThinkingEffort {
  const stored = readJson<ThinkingEffort>(EFFORT_KEY);
  if (stored === 'off' || stored === 'low' || stored === 'high' || stored === 'max') {
    return stored;
  }
  // 旧版只有开关：开 → 高，关 → 关闭
  return readBool(THINKING_KEY, true) ? 'high' : 'off';
}

function readContextSize(): ContextSize {
  return readJson<ContextSize>(CONTEXT_KEY) === 'large' ? 'large' : 'standard';
}

function language(): 'zh' | 'en' {
  return useUiStore.getState().settings.language;
}

function systemPrompt(): string {
  const zh = [
    '你是 GenePocket（口袋基因）内置的分子生物学助手，帮助用户做引物设计、酶切/连接方案、测序结果分析等工作。',
    '规则：',
    '1. 涉及具体文件、序列、长度、注释、酶切、Tm 时，先调用工具读取，不要凭空编造。',
    '2. 工具返回的数据是唯一事实来源；不确定就说明不确定。',
    '3. 你只能读取数据，不能修改、删除或写入用户文件；需要改动时给出方案让用户自己操作。',
    '4. 回答简洁，给可执行步骤；设计引物时给出序列、Tm、GC 和注意事项。',
    '5. 一次只查必要范围，避免读取整条长序列；先用 get_file_info 看结构再决定读哪段。',
  ].join('\n');
  const en = [
    'You are the molecular biology assistant built into GenePocket. Help with primer design, restriction/ligation setup and sequencing analysis.',
    'Rules:',
    '1. When a question depends on files, sequences, lengths, annotations, digests or Tm, call a tool first; never invent them.',
    '2. Tool output is the only source of truth; say so when unsure.',
    '3. You can only read data. You cannot modify, delete or write user files; propose steps for the user instead.',
    '4. Be concise and actionable; when designing primers give sequence, Tm, GC and caveats.',
    '5. Read only the range you need; call get_file_info first to see the structure.',
  ].join('\n');
  return language() === 'en' ? en : zh;
}

/** 推模式：当前打开文件的上下文 */
export function buildCurrentContext(maxChars = 12000): { text: string; labels: string[] } {
  const doc = useDocStore.getState().current;
  if (doc === null) {
    return { text: '', labels: [] };
  }
  const topology = doc.topology === 'circular' ? '环状' : '线状';
  const sequence =
    doc.sequence.length > maxChars
      ? `${doc.sequence.slice(0, maxChars)}\n（序列共 ${doc.sequence.length} bp，此处只附前 ${maxChars} bp）`
      : doc.sequence;
  return {
    text: `用户当前打开的文件：\n名称：${doc.name}\n长度：${doc.seqLength} bp\n拓扑：${topology}\n序列：\n${sequence}`,
    labels: [`${doc.name}（${doc.seqLength.toLocaleString()} bp）`],
  };
}

function deriveTitle(messages: AiChatMessage[]): string {
  const first = messages.find((message) => message.role === 'user');
  if (first === undefined) {
    return language() === 'en' ? 'New chat' : '新对话';
  }
  const text = first.content.replace(/\s+/g, ' ').trim();
  return text.length > 24 ? `${text.slice(0, 24)}…` : text;
}

/** 合并多步请求的 token 消耗 */
function addUsage(current: ChatUsage | undefined, next: ChatUsage | undefined): ChatUsage | undefined {
  if (next === undefined) {
    return current;
  }
  if (current === undefined) {
    return next;
  }
  return {
    promptTokens: current.promptTokens + next.promptTokens,
    completionTokens: current.completionTokens + next.completionTokens,
    totalTokens: current.totalTokens + next.totalTokens,
    reasoningTokens:
      current.reasoningTokens === undefined && next.reasoningTokens === undefined
        ? undefined
        : (current.reasoningTokens ?? 0) + (next.reasoningTokens ?? 0),
    cachedTokens:
      current.cachedTokens === undefined && next.cachedTokens === undefined
        ? undefined
        : (current.cachedTokens ?? 0) + (next.cachedTokens ?? 0),
  };
}

/** 把较早的一段对话压成摘要；失败时返回空串，不阻断本次发送 */
async function summarizeMessages(
  config: AiConfig,
  chunk: readonly AiChatMessage[],
  signal: AbortSignal,
): Promise<string> {
  const transcript = chunk
    .map((item) => `${item.role === 'user' ? '用户' : '助手'}：${item.content}`)
    .join('\n')
    .slice(0, 12000);
  try {
    const reply = await chatCompletion(
      config,
      [
        {
          role: 'system',
          content:
            '把下面的对话压缩成不超过 200 字的中文摘要，保留结论、关键数据（序列名、坐标、数值）和未完成的问题，不要加入新内容。',
        },
        { role: 'user', content: transcript },
      ],
      { signal, maxTokens: 600, thinkingEffort: 'off' },
    );
    return reply.content.trim().slice(0, 800);
  } catch {
    return '';
  }
}

function trimConversations(list: AiConversation[]): AiConversation[] {
  return [...list]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 30)
    .map((item) =>
      item.messages.length > 80
        ? { ...item, messages: item.messages.slice(-80), summary: undefined, summaryCount: 0 }
        : item,
    );
}

const storedConversations = trimConversations(
  readJson<AiConversation[]>(CONVERSATIONS_KEY) ?? [],
);
const initialConversation: AiConversation =
  storedConversations[0] ?? {
    id: newId('conv'),
    title: language() === 'en' ? 'New chat' : '新对话',
    messages: [],
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
const initialProviders = loadProviders();

let controller: AbortController | null = null;

export const useAiStore = create<AiState>((set, get) => {
  /** 保存当前会话消息，并返回最新会话列表 */
  const commit = (messages: AiChatMessage[]): AiConversation[] => {
    const id = get().activeConversationId;
    const now = Date.now();
    const exists = get().conversations.some((item) => item.id === id);
    const base: AiConversation = exists
      ? (get().conversations.find((item) => item.id === id) as AiConversation)
      : {
          id,
          title: deriveTitle(messages),
          messages: [],
          createdAt: now,
          updatedAt: now,
        };
    const updated: AiConversation = {
      ...base,
      title: base.messages.length === 0 ? deriveTitle(messages) : base.title,
      messages,
      updatedAt: now,
    };
    const next = trimConversations([
      updated,
      ...get().conversations.filter((item) => item.id !== id),
    ]);
    set({ messages, conversations: next });
    writeJson(CONVERSATIONS_KEY, next);
    return next;
  };

  const applyProviders = (providers: AiProvider[], activeId: string, activeFlag?: boolean): void => {
    const active =
      activeFlag ??
      (providers.length > 0 &&
        providers.some((item) => item.id === activeId) &&
        get().active);
    set({ providers, activeProviderId: activeId, active });
    persistProviders(providers, activeId);
    writeBool(ACTIVE_KEY, active);
  };

  /** 用磁盘内容替换内存里的对话（并同步一份到 localStorage 作快速缓存） */
  const applyDisk = (disk: AiConversationDisk): void => {
    const conversations = trimConversations(disk.conversations);
    const active =
      conversations.find((item) => item.id === disk.activeId) ?? conversations[0];
    set({
      conversations,
      activeConversationId: active.id,
      messages: active.messages,
    });
    writeJson(CONVERSATIONS_KEY, conversations);
  };

  return {
    providers: initialProviders.providers,
    activeProviderId: initialProviders.activeId,
    active:
      initialProviders.providers.length > 0 &&
      readBool(ACTIVE_KEY, true),
    panelOpen: false,
    hidden: readBool(HIDDEN_KEY, false),
    conversations: storedConversations.length === 0 ? [initialConversation] : storedConversations,
    activeConversationId: initialConversation.id,
    messages: initialConversation.messages,
    historyOpen: false,
    hydrated: false,
    thinking: readThinking(),
    contextSize: readContextSize(),
    webSearch: readBool(WEB_SEARCH_KEY, false),
    busy: false,
    status: '',
    streamContent: '',
    streamReasoning: '',

    addProvider: async (input) => {
      const config: AiConfig = {
        baseUrl: input.baseUrl.trim(),
        apiKey: input.apiKey.trim(),
        model: input.model.trim(),
      };
      await testConnection(config);
      const provider: AiProvider = {
        id: newId('prov'),
        name: input.name.trim() === '' ? guessProviderName(config.baseUrl) : input.name.trim(),
        ...config,
        models: [],
      };
      const providers = [...get().providers, provider];
      applyProviders(providers, provider.id, true);
      void get().refreshModels();
    },

    updateProvider: (id, input) => {
      const providers = get().providers.map((item) =>
        item.id === id
          ? {
              ...item,
              name: input.name.trim() === '' ? item.name : input.name.trim(),
              baseUrl: input.baseUrl.trim(),
              apiKey: input.apiKey.trim(),
              model: input.model.trim(),
            }
          : item,
      );
      applyProviders(providers, get().activeProviderId);
      if (id === get().activeProviderId) {
        void get().refreshModels();
      }
    },

    removeProvider: (id) => {
      const providers = get().providers.filter((item) => item.id !== id);
      const activeId =
        get().activeProviderId === id ? (providers[0]?.id ?? '') : get().activeProviderId;
      applyProviders(providers, activeId, providers.length > 0 && get().active);
      if (providers.length === 0) {
        set({ panelOpen: false });
      }
    },

    activateProvider: async (id) => {
      const provider = get().providers.find((item) => item.id === id);
      if (provider === undefined) {
        throw new Error('服务商不存在');
      }
      await testConnection(configOf(provider));
      applyProviders(get().providers, id, true);
      void get().refreshModels();
    },

    selectProvider: (id) => {
      const provider = get().providers.find((item) => item.id === id);
      if (provider === undefined) {
        return;
      }
      applyProviders(get().providers, id, isUsable(configOf(provider)));
      if (provider.models.length === 0) {
        void get().refreshModels();
      }
    },

    deactivate: () => {
      set({ active: false, panelOpen: false });
      writeBool(ACTIVE_KEY, false);
    },

    setModel: (model) => {
      const id = get().activeProviderId;
      const providers = get().providers.map((item) =>
        item.id === id ? { ...item, model } : item,
      );
      applyProviders(providers, id);
    },

    refreshModels: async () => {
      const provider = get().providers.find((item) => item.id === get().activeProviderId);
      if (provider === undefined || !isUsable(configOf(provider))) {
        return;
      }
      const models = await listModels(configOf(provider));
      const providers = get().providers.map((item) =>
        item.id === provider.id ? { ...item, models } : item,
      );
      applyProviders(providers, provider.id);
    },

    openPanel: () => set({ panelOpen: true }),
    closePanel: () => set({ panelOpen: false, historyOpen: false }),

    hide: () => {
      set({ hidden: true, panelOpen: false, historyOpen: false });
      writeBool(HIDDEN_KEY, true);
    },

    show: () => {
      set({ hidden: false });
      writeBool(HIDDEN_KEY, false);
    },

    setThinking: (effort) => {
      set({ thinking: effort });
      writeJson(EFFORT_KEY, effort);
      writeBool(THINKING_KEY, effort !== 'off');
    },

    setContextSize: (size) => {
      set({ contextSize: size });
      writeJson(CONTEXT_KEY, size);
    },

    setWebSearch: (value) => {
      set({ webSearch: value });
      writeBool(WEB_SEARCH_KEY, value);
    },

    setHistoryOpen: (open) => set({ historyOpen: open }),

    hydrate: async () => {
      if (get().hydrated) {
        return;
      }
      set({ hydrated: true });
      try {
        // 对话统一存在 Download/GenePocket/AI chat，卸载重装后直接读取，无需搬移
        const disk = await loadConversations();
        if (disk !== null) {
          applyDisk(disk);
        }
      } catch {
        // 磁盘不可用时继续用 localStorage
      }
      // 插件目录：Download/GenePocket/Plugin，扫描后写进工具清单与记忆大纲
      try {
        await syncPluginsFromDisk();
      } catch {
        // 未授权或目录不存在时忽略，下次打开插件页会再扫
      }
    },

    newConversation: () => {
      if (get().busy) {
        return;
      }
      const conversation: AiConversation = {
        id: newId('conv'),
        title: language() === 'en' ? 'New chat' : '新对话',
        messages: [],
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      const next = trimConversations([conversation, ...get().conversations]);
      set({
        conversations: next,
        activeConversationId: conversation.id,
        messages: [],
        historyOpen: false,
        status: '',
      });
      writeJson(CONVERSATIONS_KEY, next);
    },

    openConversation: (id) => {
      const conversation = get().conversations.find((item) => item.id === id);
      if (conversation === undefined) {
        return;
      }
      set({
        activeConversationId: id,
        messages: conversation.messages,
        historyOpen: false,
      });
    },

    deleteConversation: (id) => {
      if (get().busy) {
        return;
      }
      const rest = get().conversations.filter((item) => item.id !== id);
      if (rest.length === 0) {
        const conversation: AiConversation = {
          id: newId('conv'),
          title: language() === 'en' ? 'New chat' : '新对话',
          messages: [],
          createdAt: Date.now(),
          updatedAt: Date.now(),
        };
        set({
          conversations: [conversation],
          activeConversationId: conversation.id,
          messages: [],
        });
        writeJson(CONVERSATIONS_KEY, [conversation]);
        void flushAiConversations();
        return;
      }
      set({
        conversations: rest,
        activeConversationId:
          get().activeConversationId === id ? rest[0].id : get().activeConversationId,
        messages:
          get().activeConversationId === id ? rest[0].messages : get().messages,
      });
      writeJson(CONVERSATIONS_KEY, rest);
      // 手动删除要同步到磁盘（私有目录 + Download 备份），避免备份里残留
      void flushAiConversations();
    },

    send: async (text, attachments = []) => {
      const trimmed = text.trim();
      const state = get();
      const provider = state.providers.find((item) => item.id === state.activeProviderId);
      const config = configOf(provider);
      const startedAt = Date.now();
      if (trimmed === '' || state.busy || !state.active || !isUsable(config)) {
        return;
      }
      const labels = attachments.map((item) => item.label);
      const userMessage: AiChatMessage = { id: newId('msg'), role: 'user', content: trimmed };
      if (labels.length > 0) {
        userMessage.attachments = labels;
      }
      const priorMessages = state.messages;
      const history = [...state.messages, userMessage];
      set({ messages: history, busy: true, status: '' });

      const large = state.contextSize === 'large';
      controller = new AbortController();
      const activeController = controller;

      // 长对话：把较早的消息压成摘要，之后每轮只带摘要 + 最近若干条
      const conversation = state.conversations.find(
        (item) => item.id === state.activeConversationId,
      );
      let summary = conversation?.summary ?? '';
      let summaryCount = conversation?.summaryCount ?? 0;
      if (conversation !== undefined && priorMessages.length - summaryCount >= 24) {
        const chunk = priorMessages.slice(summaryCount, priorMessages.length - 10);
        if (chunk.length > 0) {
          set({ status: language() === 'en' ? 'Summarizing earlier messages…' : '正在整理较早的对话…' });
          const digest = await summarizeMessages(config, chunk, activeController.signal);
          if (digest !== '') {
            summary = digest;
            summaryCount += chunk.length;
            const target = conversation.id;
            set((current) => ({
              conversations: current.conversations.map((item) =>
                item.id === target
                  ? { ...item, summary, summaryCount, updatedAt: Date.now() }
                  : item,
              ),
            }));
          }
        }
      }

      // 组装发送给模型的上下文
      const contextParts: string[] = [];
      for (const attachment of attachments) {
        if (attachment.text !== undefined && attachment.text !== '') {
          contextParts.push(attachment.text);
        }
      }

      const apiMessages: ChatMessage[] = [
        { role: 'system', content: systemPrompt() },
        // 记忆大纲：应用里有什么数据、能调哪些工具（具体数据仍由工具按需读取）
        { role: 'system', content: buildToolOutline() },
      ];
      if (contextParts.length > 0) {
        apiMessages.push({ role: 'system', content: contextParts.join('\n\n') });
      }
      if (summary !== '') {
        apiMessages.push({
          role: 'system',
          content: `以下是较早对话的摘要，供参考：\n${summary}`,
        });
      }
      const recent = priorMessages.slice(summaryCount);
      // 按 token 预算从最近往前取，避免长回答把上下文撑爆
      for (const item of trimToBudget(recent, historyBudget(large))) {
        apiMessages.push({ role: item.role, content: item.content });
      }
      const images = attachments.filter((item) => item.imageDataUrl !== undefined);
      // 纯文本模型不接受 image_url 内容块（服务商直接 400，例如智谱 code 1210），
      // 这类模型只发文字，并用一条系统消息说明图片没能读取，避免整轮对话失败。
      const imagesReadable =
        images.length > 0 && modelSupportsVision(config.baseUrl, config.model);
      if (images.length > 0 && !imagesReadable) {
        // 先用端侧 OCR 把图片转成文字（纯文本模型也能"看图"），识别不到再降级提示
        set({ status: language() === 'en' ? 'Reading image text…' : '正在识别图片文字…' });
        const ocr = await recognizeImages(images.map((item) => item.imageDataUrl as string));
        if (ocr.text !== '') {
          apiMessages.push({
            role: 'system',
            content:
              language() === 'en'
                ? `The model cannot read images directly, so ${ocr.used} attached image(s) were OCR'd on-device. Text extracted:\n\n${ocr.text}`
                : `当前模型不能直接读图，已在本机把 ${ocr.used} 张图片做 OCR，识别出的文字如下：\n\n${ocr.text}`,
          });
          useUiStore.getState().showToast({
            message:
              language() === 'en'
                ? `Model ${config.model} cannot read images; OCR text from ${ocr.used} image(s) was sent instead.`
                : `当前模型不支持读图，已改用本机 OCR 识别的文字（${ocr.used} 张）。`,
          });
        } else {
          apiMessages.push({
            role: 'system',
            content:
              language() === 'en'
                ? `The user attached ${images.length} image(s), but model ${config.model} cannot read images and on-device OCR found no text. Ask the user to switch to a vision model (e.g. GLM-4.6V, Qwen-VL).`
                : `用户附带了 ${images.length} 张图片，但当前模型 ${config.model} 不支持读图，本机 OCR 也没有识别出文字。如果必须看图，请提示用户改用支持视觉的模型（例如 glm-4.6v、qwen-vl）。`,
          });
          useUiStore.getState().showToast({
            message:
              language() === 'en'
                ? `Model ${config.model} cannot read images and OCR found no text. Switch to a vision model for images.`
                : `当前模型不支持读图，OCR 也没识别出文字。要看图片请换用视觉模型（如 glm-4.6v）。`,
          });
        }
      }
      if (imagesReadable) {
        const parts: ContentPart[] = [{ type: 'text', text: trimmed }];
        for (const image of images) {
          parts.push({ type: 'image_url', image_url: { url: image.imageDataUrl as string } });
        }
        apiMessages.push({ role: 'user', content: parts });
      } else {
        apiMessages.push({ role: 'user', content: trimmed });
      }
      const toolLabels: string[] = [];
      const toolOutputs: string[] = [];
      const toolCache = new Map<string, string>();
      let liveContent = '';
      let liveReasoning = '';
      let liveTimer: number | null = null;
      const clearLiveTimer = (): void => {
        if (liveTimer !== null) {
          window.clearTimeout(liveTimer);
          liveTimer = null;
        }
      };
      let reasoningBudget = 6000;
      let reasoningOverBudget = false;
      let stepSignal: AbortController | null = null;
      const onDelta = (delta: { content: string; reasoning: string }): void => {
        if (delta.reasoning !== '') {
          liveReasoning += delta.reasoning;
        }
        if (delta.content !== '') {
          liveContent += delta.content;
        }
        // 只顾着想、迟迟不落笔：到预算就掐断这一轮，转去把已经想到的收成结论，
        // 而不是让它一路想到超时被强行中断。
        if (
          !reasoningOverBudget &&
          liveContent === '' &&
          liveReasoning.length > reasoningBudget &&
          stepSignal !== null
        ) {
          reasoningOverBudget = true;
          set({ status: '思考已到上限，先收束成结论…' });
          stepSignal.abort();
        }
        if (liveTimer === null) {
          // 80ms 合并一次，避免每个 token 都触发整页重渲染
          liveTimer = window.setTimeout(() => {
            liveTimer = null;
            set({ streamContent: liveContent, streamReasoning: liveReasoning });
          }, 80);
        }
      };
      let steps = 0;
      try {
        let finalText = '';
        let finalReasoning = '';
        let totalUsage: ChatUsage | undefined;
        // 读数据常要连查多个文件，5 步不够用；给到 8 步，用尽后强制收尾
        for (let step = 0; step < 8; step += 1) {
          steps += 1;
          set({ status: step === 0 ? '正在思考…' : '正在整理…' });
          reasoningOverBudget = false;
          reasoningBudget = 6000;
          const controller = new AbortController();
          stepSignal = controller;
          activeController.signal.addEventListener('abort', () => controller.abort(), { once: true });
          let reply: Awaited<ReturnType<typeof chatCompletionStream>> | null = null;
          try {
            reply = await chatCompletionStream(
              config,
              apiMessages,
              {
                tools: aiToolDefinitions(),
                webSearch: state.webSearch,
                thinkingEffort: state.thinking,
                // 输出上限按厂商给：推理模型思考很占额度，给小了会在思考阶段被截断
                maxTokens: maxTokensFor(config.baseUrl, state.thinking),
                signal: controller.signal,
              },
              onDelta,
            );
          } catch (error) {
            clearLiveTimer();
            if (!reasoningOverBudget) {
              throw error;
            }
            // 思考超预算被我们主动掐断：不再报错，转去「收束成结论」
            reply = null;
          }
          if (activeController.signal.aborted) {
            return;
          }
          if (reply === null) {
            break;
          }
          clearLiveTimer();
          totalUsage = addUsage(totalUsage, reply.usage);
          if (activeController.signal.aborted) {
            return;
          }
          if (reply.reasoning !== '') {
            // 工具调用会分多步请求：把每一步的思考拼接起来，不要覆盖前面的
            finalReasoning =
              finalReasoning === '' ? reply.reasoning : `${finalReasoning}\n\n${reply.reasoning}`;
          }
          if (reply.toolCalls.length === 0) {
            finalText = reply.content;
            break;
          }
          apiMessages.push({
            role: 'assistant',
            content: reply.content,
            tool_calls: reply.toolCalls,
          });
          for (const call of reply.toolCalls) {
            set({ status: '正在读取本地数据…' });
            const cacheKey = `${call.function.name}:${call.function.arguments}`;
            const cached = toolCache.get(cacheKey);
            if (cached !== undefined) {
              // 同一工具同一参数再读一次：不重复执行，直接把上次结果回给模型
              toolLabels.push(`复用上次结果（${call.function.name}）`);
              apiMessages.push({
                role: 'tool',
                tool_call_id: call.id,
                name: call.function.name,
                content: `${cached}\n\n（这次请求与之前完全相同，已省略重复查询；直接用上面的数据作答。）`,
              });
              continue;
            }
            const outcome = await runTool(call.function.name, call.function.arguments);
            if (activeController.signal.aborted) {
              return;
            }
            toolCache.set(cacheKey, outcome.text);
            toolLabels.push(outcome.label);
            toolOutputs.push(outcome.text);
            set({ status: `正在${outcome.label}…` });
            apiMessages.push({
              role: 'tool',
              tool_call_id: call.id,
              name: call.function.name,
              content: outcome.text,
            });
          }
          // 模型记不住上一步的思考过程，把「已读到什么、还剩几步」贴进最后一条工具结果，
          // 否则它会反复重读同一段序列、一直想下去。
          const lastToolMsg = apiMessages[apiMessages.length - 1];
          if (lastToolMsg !== undefined && lastToolMsg.role === 'tool') {
            lastToolMsg.content += `\n\n【本轮进度】第 ${step + 1}/8 步，已读取：${toolLabels.join(
              '；',
            )}。规则：不要重复读取已读过的区间；信息足够就直接给结论；不确定就明确说不确定，不要编造。`;
          }
        }
        if (finalText.trim() === '') {
          // 走到这里说明模型只顾着想、没落笔（或工具步数用尽）。不再直接报错，
          // 把已经想到的内容交回去，让它先总结事实、再给结论——有始有终。
          const thoughtTail =
            finalReasoning.length > 4000 ? finalReasoning.slice(-4000) : finalReasoning;
          apiMessages.push({
            role: 'user',
            content: `（系统提示）停止调用工具。你刚才的思考过程如下（节选）：\n${
              thoughtTail === '' ? '（无）' : thoughtTail
            }\n\n请先用 2～4 句总结你已经确认的事实，再给出结论；不确定的部分直接说「不确定」并说明还缺什么数据。不要重复思考过程里的原文。`,
          });
          set({ status: '正在收束成结论…', streamContent: '', streamReasoning: finalReasoning });
          liveContent = '';
          reasoningOverBudget = false;
          reasoningBudget = 8000;
          const controller = new AbortController();
          stepSignal = controller;
          activeController.signal.addEventListener('abort', () => controller.abort(), { once: true });
          try {
            const reply = await chatCompletionStream(
              config,
              apiMessages,
              {
                tools: [],
                webSearch: false,
                thinkingEffort: state.thinking,
                maxTokens: Math.min(16384, (maxTokensFor(config.baseUrl, state.thinking) ?? 8192) * 2),
                signal: controller.signal,
              },
              onDelta,
            );
            totalUsage = addUsage(totalUsage, reply.usage);
            finalText = reply.content;
            if (reply.reasoning !== '') {
              finalReasoning =
                finalReasoning === '' ? reply.reasoning : `${finalReasoning}\n\n${reply.reasoning}`;
            }
          } catch (error) {
            if (!reasoningOverBudget) {
              throw error;
            }
          }
          clearLiveTimer();
        }
        const nextMessages: AiChatMessage[] = [
          ...history,
          {
            id: newId('msg'),
            role: 'assistant',
            content:
              finalText.trim() !== ''
                ? finalText
                : finalReasoning.trim() !== ''
                  ? `模型这次没来得及写完结论。它已经想到的部分（末尾摘录）：\n\n${
                      finalReasoning.trim().length > 700
                        ? `…${finalReasoning.trim().slice(-700)}`
                        : finalReasoning.trim()
                    }${toolLabels.length > 0 ? `\n\n已读取：${toolLabels.join('；')}` : ''}\n\n可以回一句「接着说结论」让它从这里继续。`
                  : toolLabels.length > 0
                    ? `模型这次没有给出结论（已读取：${toolLabels.join(
                        '；',
                      )}）。已经取到的数据如下，可据此判断，或直接说「接着说结论」：\n\n${toolOutputs
                        .slice(-3)
                        .map((text) => `· ${text.length > 400 ? `${text.slice(0, 400)}…` : text}`)
                        .join('\n\n')}`
                    : '模型没有返回内容，请换个问法，或换一个响应更快的模型再试。',
            reasoning: finalReasoning === '' ? undefined : finalReasoning,
            toolLabels: toolLabels.length > 0 ? toolLabels : undefined,
            usage: totalUsage,
          },
        ];
        commit(nextMessages);
        if (totalUsage !== undefined) {
          appendUsage({
            at: startedAt,
            provider: provider?.name ?? '未配置服务商',
            host: hostOf(config.baseUrl),
            model: config.model,
            thinking: state.thinking,
            contextSize: state.contextSize,
            steps,
            prompt: totalUsage.promptTokens,
            completion: totalUsage.completionTokens,
            reasoning: totalUsage.reasoningTokens ?? 0,
            total: totalUsage.totalTokens,
            ms: Date.now() - startedAt,
          });
        }
        set({ busy: false, status: '', streamContent: '', streamReasoning: '' });
      } catch (error) {
        if (activeController.signal.aborted) {
          set({ busy: false, status: '', streamContent: '', streamReasoning: '' });
          return;
        }
        // 失败也要保留已经发生的思考、已生成的部分正文与已消耗的 token
        const partial = (error as { partial?: PartialReply }).partial;
        const failedReasoning =
          partial?.reasoning !== undefined && partial.reasoning !== ''
            ? partial.reasoning
            : liveReasoning;
        const failedContent = partial?.content ?? '';
        const failedUsage = partial?.usage;
        const reasonText = friendlyError(
          error instanceof Error ? error.message : language() === 'en' ? 'unknown error' : '未知错误',
          language(),
        );
        const failedPrefix = language() === 'en' ? 'Request failed: ' : '请求失败：';
        const nextMessages: AiChatMessage[] = [
          ...history,
          {
            id: newId('msg'),
            role: 'assistant',
            content:
              failedContent.trim() === ''
                ? `${failedPrefix}${reasonText}`
                : `${failedContent}\n\n${failedPrefix}${reasonText}`,
            reasoning: failedReasoning === '' ? undefined : failedReasoning,
            usage: failedUsage,
            error: true,
          },
        ];
        commit(nextMessages);
        if (failedUsage !== undefined) {
          // 失败也要计入用量统计：这部分 token 已经被服务商扣掉了
          appendUsage({
            at: startedAt,
            provider: provider?.name ?? '未配置服务商',
            host: hostOf(config.baseUrl),
            model: config.model,
            thinking: state.thinking,
            contextSize: state.contextSize,
            steps,
            prompt: failedUsage.promptTokens,
            completion: failedUsage.completionTokens,
            reasoning: failedUsage.reasoningTokens ?? 0,
            total: failedUsage.totalTokens,
            ms: Date.now() - startedAt,
          });
        }
        set({ busy: false, status: '', streamContent: '', streamReasoning: '' });
      } finally {
        controller = null;
      }
    },

    runCommand: async (text) => {
      const raw = text.trim();
      if (!raw.startsWith('/')) {
        return false;
      }
      // 「?」结尾：先本地执行，再把结果交给模型解读
      const interpret = raw.endsWith('?');
      const body = (interpret ? raw.slice(1, -1) : raw.slice(1)).trim();
      if (body === '') {
        return false;
      }
      const space = body.indexOf(' ');
      const alias = space < 0 ? body : body.slice(0, space);
      const rest = space < 0 ? '' : body.slice(space + 1).trim();
      const builtin = toolManifest().find((item) => item.name === alias);
      const plugin = pluginCommands().find((item) => item.command === alias);
      const toolName = builtin?.name ?? plugin?.tool ?? null;
      if (toolName === null) {
        useUiStore.getState().showToast({
          message: language() === 'en' ? `Unknown command: /${alias}` : `未知命令：/${alias}`,
        });
        return true;
      }
      // 参数：JSON 原样传；普通文本按 query 处理（大部分工具都收 query）
      const argsJson = rest === '' ? '{}' : rest.startsWith('{') ? rest : JSON.stringify({ query: rest });
      const userMessage: AiChatMessage = { id: newId('msg'), role: 'user', content: raw };
      const priorMessages = get().messages;
      set({ messages: [...priorMessages, userMessage], busy: true, status: '' });
      const outcome = await runTool(toolName, argsJson);
      const reply: AiChatMessage = {
        id: newId('msg'),
        role: 'assistant',
        content: outcome.text,
        toolLabels: [outcome.label],
      };
      commit([...priorMessages, userMessage, reply]);
      set({ busy: false, status: '' });
      if (interpret) {
        await get().send(
          language() === 'en'
            ? 'Interpret the tool result above: highlight the key numbers and suggest next steps.'
            : '请解读上面这条工具结果：指出关键数据，并给出下一步建议。',
        );
      }
      return true;
    },

    stop: () => {
      controller?.abort();
      controller = null;
      set({ busy: false, status: '', streamContent: '', streamReasoning: '' });
    },

    clear: () => {
      get().deleteConversation(get().activeConversationId);
    },
  };
});

/** 当前正在使用的服务商（null = 还没有配置） */
export function useActiveProvider(): AiProvider | null {
  return useAiStore(
    (state) => state.providers.find((item) => item.id === state.activeProviderId) ?? null,
  );
}

/**
 * 对话落盘：
 * - 内容变更 600ms 后写入应用私有目录（用户访问不到，卸载即删）；
 * - App 退到后台时再写一份 Download/GenePocket/AI chat 备份（卸载后仍保留）。
 * Android 没有可靠的「卸载前执行代码」回调，后台备份是最接近的可行方案。
 */
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let lastConversations: AiConversation[] | null = null;
let lastActiveId = '';

useAiStore.subscribe((state) => {
  if (!state.hydrated) {
    return;
  }
  if (
    state.conversations === lastConversations &&
    state.activeConversationId === lastActiveId
  ) {
    return;
  }
  lastConversations = state.conversations;
  lastActiveId = state.activeConversationId;
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
  }
  const text = serializeConversations(state.conversations, state.activeConversationId);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void saveConversations(text);
  }, 600);
});

/** 立即落盘（App 退到后台时调用） */
export async function flushAiConversations(): Promise<void> {
  const state = useAiStore.getState();
  if (!state.hydrated) {
    return;
  }
  if (persistTimer !== null) {
    clearTimeout(persistTimer);
    persistTimer = null;
  }
  const text = serializeConversations(state.conversations, state.activeConversationId);
  await saveConversations(text);
}
