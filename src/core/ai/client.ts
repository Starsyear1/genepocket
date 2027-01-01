/**
 * 极简 OpenAI 兼容客户端（AI 助手用）。
 *
 * 只支持 /chat/completions 非流式调用与 function calling；
 * Base URL 由用户配置，例如：
 * - 智谱：https://open.bigmodel.cn/api/paas/v4
 * - DeepSeek：https://api.deepseek.com
 *
 * Android 上优先走 CapacitorHttp（原生请求），绕开 WebView 的 CORS 限制；
 * 浏览器里回退到普通 fetch。
 */
import { Capacitor, CapacitorHttp } from '@capacitor/core';

export interface AiConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface ToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | ContentPart[];
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
}

export type ContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } };

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ChatReply {
  content: string;
  /** 深度思考内容（部分模型返回 reasoning_content） */
  reasoning: string;
  toolCalls: ToolCall[];
  /** 本次请求的 token 消耗（服务商返回时才有） */
  usage?: ChatUsage;
}

export interface ChatUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  reasoningTokens?: number;
  cachedTokens?: number;
}

/** 解析服务商返回的 usage（非流式与流式最后一包格式一致） */
export function parseChatUsage(value: unknown): ChatUsage | undefined {
  if (value === null || typeof value !== 'object') {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.total_tokens !== 'number' && typeof record.prompt_tokens !== 'number') {
    return undefined;
  }
  const promptTokens = typeof record.prompt_tokens === 'number' ? record.prompt_tokens : 0;
  const completionTokens =
    typeof record.completion_tokens === 'number' ? record.completion_tokens : 0;
  const totalTokens =
    typeof record.total_tokens === 'number' ? record.total_tokens : promptTokens + completionTokens;
  const promptDetails = record.prompt_tokens_details as { cached_tokens?: unknown } | undefined;
  const completionDetails = record.completion_tokens_details as
    | { reasoning_tokens?: unknown }
    | undefined;
  return {
    promptTokens,
    completionTokens,
    totalTokens,
    reasoningTokens:
      completionDetails !== undefined && typeof completionDetails.reasoning_tokens === 'number'
        ? completionDetails.reasoning_tokens
        : undefined,
    cachedTokens:
      promptDetails !== undefined && typeof promptDetails.cached_tokens === 'number'
        ? promptDetails.cached_tokens
        : undefined,
  };
}

/** 思考强度：关闭 / 轻 / 高 / 极高（映射到各家的 thinking + reasoning_effort） */
export type ThinkingEffort = 'off' | 'low' | 'high' | 'max';

export interface ChatOptions {
  tools?: ToolDefinition[];
  /** 联网搜索：仅部分厂商支持（智谱 web_search） */
  webSearch?: boolean;
  /** 思考强度；high 为服务商默认，不额外传参 */
  thinkingEffort?: ThinkingEffort;
  signal?: AbortSignal;
  temperature?: number;
  maxTokens?: number;
}

/**
 * 思考型模型一次非流式回答可能要 2–4 分钟（GLM-5.3-Flash 等默认始终思考），
 * 超时给足，避免长答案被误判为失败。
 */
const CONNECT_TIMEOUT_MS = 45000;
const READ_TIMEOUT_MS = 300000;

function endpoint(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  return `${base}/chat/completions`;
}

function errorMessage(payload: unknown, fallback: string): string {  if (payload !== null && typeof payload === 'object') {
    const record = payload as { error?: unknown; message?: unknown };
    const error = record.error;
    if (error !== null && typeof error === 'object') {
      const nested = (error as { message?: unknown }).message;
      if (typeof nested === 'string' && nested.trim() !== '') {
        return nested;
      }
    }
    if (typeof record.message === 'string' && record.message.trim() !== '') {
      return record.message;
    }
  }
  return fallback;
}

/** 原生平台用 CapacitorHttp 发请求，浏览器用 fetch */
async function postJson(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  signal: AbortSignal,
): Promise<{ status: number; text: string }> {
  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      url,
      method: 'POST',
      // 长请求不复用连接：Android 上复用到已被服务端关闭的 keep-alive 连接会立刻报
      // "Software caused connection abort"，每次新建连接更稳
      headers: { ...headers, Connection: 'close' },
      data: body,
      connectTimeout: CONNECT_TIMEOUT_MS,
      readTimeout: READ_TIMEOUT_MS,
    });
    const data: unknown = res.data;
    return {
      status: res.status,
      text: typeof data === 'string' ? data : JSON.stringify(data ?? null),
    };
  }
  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal,
  });
  return { status: res.status, text: await res.text() };
}

/** 瞬时断线（服务端/网络设备掐断连接），重发通常就能成功 */
const TRANSIENT_NETWORK_ERROR =
  /software caused connection abort|connection (reset|aborted|closed)|broken pipe|econnaborted|econnreset|unexpected end of stream|stream (closed|reset)/i;

/** 断线自动重发：最多 3 次，只针对瞬时断线，不重试超时（思考型模型重试太慢） */
async function postJsonWithRetry(
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  signal: AbortSignal,
): Promise<{ status: number; text: string }> {
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await postJson(url, headers, body, signal);
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      if (!TRANSIENT_NETWORK_ERROR.test(message) || signal.aborted || attempt === 2) {
        break;
      }
      // 短暂退避后再发，避免连着撞同一个故障节点
      await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error('网络请求失败');
}

export type AiVendor =
  | 'zhipu'
  | 'deepseek'
  | 'moonshot'
  | 'dashscope'
  | 'siliconflow'
  | 'openai'
  | 'gemini'
  | 'grok'
  | 'openrouter'
  | 'other';

/** 按服务地址识别服务商：不同厂商的思考 / 联网参数并不通用 */
export function detectVendor(baseUrl: string): AiVendor {
  const url = baseUrl.trim().toLowerCase();
  if (url.includes('bigmodel.cn')) {
    return 'zhipu';
  }
  if (url.includes('deepseek.com')) {
    return 'deepseek';
  }
  if (url.includes('moonshot.cn')) {
    return 'moonshot';
  }
  if (url.includes('dashscope.aliyuncs.com')) {
    return 'dashscope';
  }
  if (url.includes('siliconflow.cn')) {
    return 'siliconflow';
  }
  if (url.includes('openai.com') || url.includes('azure.com')) {
    return 'openai';
  }
  if (url.includes('generativelanguage.googleapis.com') || url.includes('googleapis.com/openai')) {
    return 'gemini';
  }
  if (url.includes('api.x.ai') || url.includes('x.ai/v1')) {
    return 'grok';
  }
  if (url.includes('openrouter.ai')) {
    return 'openrouter';
  }
  return 'other';
}

/** 联网搜索：智谱用 web_search 工具，通义用 enable_search，OpenRouter 用 web 插件 */
export function supportsWebSearch(baseUrl: string): boolean {
  const vendor = detectVendor(baseUrl);
  return vendor === 'zhipu' || vendor === 'dashscope' || vendor === 'openrouter';
}

/**
 * 模型是否支持读图（OpenAI 兼容的 image_url 内容块）。
 *
 * 纯文本模型（智谱 glm-4.6、DeepSeek 全系等）收到 image_url 会直接拒绝：
 * HTTP 400 {"code":1210,"message":"messages.content.type 参数非法，取值范围 ['text']"}。
 * 所以发送前先按「厂商 + 模型名」判断，不支持时降级为纯文本，避免整轮对话失败。
 * 认不出的厂商 / 模型返回 true，保持原有行为，交给服务端判断。
 */
export function modelSupportsVision(baseUrl: string, model: string): boolean {
  const vendor = detectVendor(baseUrl);
  const name = model.trim().toLowerCase();
  // 通用写法：带 vision / vl / omni 的基本都是视觉模型
  const visualWord = /vision|vl|omni/.test(name);
  switch (vendor) {
    case 'zhipu':
      // 智谱只有带 v 后缀的（glm-4v / glm-4.1v / glm-4.5v / glm-4.6v）能读图，glm-4.6 不能
      return /glm-[\d.]+v/.test(name) || visualWord;
    case 'deepseek':
      return visualWord;
    case 'moonshot':
      return /vision|kimi-latest/.test(name);
    case 'dashscope':
    case 'siliconflow':
      return visualWord;
    case 'openai':
      return /gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-4-vision|gpt-5|^o[1-9]/.test(name);
    case 'gemini':
      return true;
    case 'grok':
      return /vision|grok-[4-9]/.test(name);
    default:
      return true;
  }
}

/**
 * 强制思考的模型（智谱 GLM-5 系列、OpenAI o 系列）由服务端强制开启，
 * 下发「关闭」会被拒绝或忽略：这里直接不下发，省掉一次 400 重试，
 * 界面上也要提示用户「关闭」对它们无效。
 * 注：OpenAI gpt-5.4 / 5.5 支持 reasoning_effort=none，可以真正关闭，不在此列。
 */
export function forcesThinking(baseUrl: string, model: string): boolean {
  return forcesThinkingVendor(detectVendor(baseUrl), model);
}

function forcesThinkingVendor(vendor: AiVendor, model: string): boolean {
  const name = model.trim().toLowerCase();
  if (vendor === 'zhipu') {
    return /^glm-5/.test(name);
  }
  if (vendor === 'openai') {
    return /^o[1-9]/.test(name);
  }
  return false;
}

/** 按厂商下发思考参数，返回是否真的写了参数；拿不准的厂商一律不下发，避免 400。 */
/**
 * 每次请求的输出上限（推理模型的思考 token 也算在里面）。
 *
 * 关键点：推理型模型光思考就可能上万 token，上限给小了会在思考阶段被截断、
 * 拿不到正文；给大了又可能超过服务商允许的 max_tokens 直接 400。
 * 折中：智谱给到 16384 / 32768，其余厂商用 8192（DeepSeek 的上限就是 8192），
 * OpenAI 不下发（新模型要 max_completion_tokens）。
 */
export function maxTokensFor(
  baseUrl: string,
  thinking: ThinkingEffort,
): number | undefined {
  const vendor = detectVendor(baseUrl);
  if (vendor === 'openai') {
    return undefined;
  }
  if (vendor === 'zhipu') {
    return thinking === 'off' ? 16384 : 32768;
  }
  return 8192;
}

function applyThinkingParams(
  body: Record<string, unknown>,
  vendor: AiVendor,
  effort: ThinkingEffort,
  model: string,
): boolean {
  switch (vendor) {
    case 'zhipu':
    case 'deepseek':
    case 'moonshot': {
      // 这三家只认 thinking 开关。实测智谱在带 reasoning_effort（尤其 low）时
      // 会直接不返回 reasoning_content（reasoning_tokens=1），所以强度一律不下发。
      // 强制思考的模型（GLM-5 系列）连 disabled 都不发，否则会多一次 400 重试。
      if (effort === 'off' && forcesThinkingVendor(vendor, model)) {
        return false;
      }
      body.thinking = { type: effort === 'off' ? 'disabled' : 'enabled' };
      return true;
    }
    case 'dashscope':
    case 'siliconflow':
      // 通义 / 硅基流动用 enable_thinking 布尔开关
      body.enable_thinking = effort !== 'off';
      return true;
    case 'openai':
      // OpenAI 只认 reasoning_effort；gpt-5.4 / 5.5 支持 none 真正关闭思考
      if (effort === 'off') {
        body.reasoning_effort = 'none';
        return true;
      }
      if (effort === 'low') {
        body.reasoning_effort = 'low';
        return true;
      }
      if (effort === 'high') {
        body.reasoning_effort = 'high';
        return true;
      }
      if (effort === 'max') {
        body.reasoning_effort = 'xhigh';
        return true;
      }
      return false;
    case 'gemini':
    case 'grok':
      // Gemini（OpenAI 兼容层）与 Grok 只认 reasoning_effort；关闭没有统一取值，直接不下发
      if (effort === 'low') {
        body.reasoning_effort = 'low';
        return true;
      }
      if (effort === 'high') {
        body.reasoning_effort = 'high';
        return true;
      }
      if (effort === 'max') {
        body.reasoning_effort = 'high';
        return true;
      }
      return false;
    default:
      return false;
  }
}

interface DropFlags {
  thinking: boolean;
  webSearch: boolean;
  tools: boolean;
}

interface BuiltBody {
  body: Record<string, unknown>;
  /** 这次请求实际带了哪些可选参数（用于失败后逐项降级重试） */
  sent: DropFlags;
}

function buildBody(
  config: AiConfig,
  messages: ChatMessage[],
  options: ChatOptions,
  vendor: AiVendor,
  drop: DropFlags,
): BuiltBody {
  const body: Record<string, unknown> = {
    model: config.model.trim(),
    messages,
    stream: false,
  };
  const sent: DropFlags = { thinking: false, webSearch: false, tools: false };

  if (!drop.tools && options.tools !== undefined && options.tools.length > 0) {
    body.tools = options.tools;
    body.tool_choice = 'auto';
    sent.tools = true;
  }
  if (
    !drop.webSearch &&
    options.webSearch === true &&
    supportsWebSearch(config.baseUrl)
  ) {
    if (vendor === 'dashscope') {
      // 通义：请求体开关，默认 turbo 策略，不额外下发 search_options 以免参数不兼容
      body.enable_search = true;
    } else if (vendor === 'openrouter') {
      // OpenRouter：web 插件按次额外计费，模型 ID 不用改
      body.plugins = [{ id: 'web' }];
    } else {
      const existing = Array.isArray(body.tools) ? (body.tools as unknown[]) : [];
      body.tools = [
        ...existing,
        {
          type: 'web_search',
          web_search: { enable: true, search_engine: 'search_pro', search_result: true },
        },
      ];
    }
    sent.webSearch = true;
  }
  if (!drop.thinking && options.thinkingEffort !== undefined) {
    sent.thinking = applyThinkingParams(body, vendor, options.thinkingEffort, config.model);
  }
  if (options.temperature !== undefined) {
    body.temperature = options.temperature;
  }
  // OpenAI 新模型改用 max_completion_tokens，传 max_tokens 会 400，因此只对其它厂商下发
  if (options.maxTokens !== undefined && vendor !== 'openai') {
    body.max_tokens = options.maxTokens;
  }
  return { body, sent };
}

/** 供流式通道复用：按当前服务商生成与非流式一致的请求体 */
export function createChatBody(
  config: AiConfig,
  messages: ChatMessage[],
  options: ChatOptions,
): Record<string, unknown> {
  return buildBody(config, messages, options, detectVendor(config.baseUrl), {
    thinking: false,
    webSearch: false,
    tools: false,
  }).body;
}

function parseReply(payload: unknown): ChatReply {
  const choices = (payload as { choices?: unknown } | null)?.choices;
  const first = Array.isArray(choices) ? (choices[0] as Record<string, unknown> | undefined) : undefined;
  const message = (first?.message ?? null) as Record<string, unknown> | null;
  if (message === null) {
    throw new Error('接口返回格式不正确');
  }
  const content = typeof message.content === 'string' ? message.content : '';
  const reasoning =
    typeof message.reasoning_content === 'string'
      ? message.reasoning_content
      : typeof message.reasoning === 'string'
        ? message.reasoning
        : '';
  const toolCalls = Array.isArray(message.tool_calls)
    ? (message.tool_calls as ToolCall[])
    : [];
  return {
    content,
    reasoning,
    toolCalls,
    usage: parseChatUsage((payload as { usage?: unknown } | null)?.usage),
  };
}

/** 调用一次对话补全；网络或接口错误抛出中文可读信息 */
export async function chatCompletion(
  config: AiConfig,
  messages: ChatMessage[],
  options: ChatOptions = {},
): Promise<ChatReply> {
  if (config.apiKey.trim() === '') {
    throw new Error('API Key 为空');
  }
  if (config.model.trim() === '') {
    throw new Error('模型名称为空');
  }
  const controller = options.signal === undefined ? new AbortController() : null;
  const signal = options.signal ?? controller?.signal;
  const timer = controller === null ? null : window.setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
  try {
    const vendor = detectVendor(config.baseUrl);
    const drop: DropFlags = { thinking: false, webSearch: false, tools: false };
    let lastMessage = '接口返回格式不正确';
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const built = buildBody(config, messages, options, vendor, drop);
      const res = await postJsonWithRetry(
        endpoint(config.baseUrl),
        {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey.trim()}`,
        },
        built.body,
        signal as AbortSignal,
      );
      let payload: unknown = null;
      try {
        payload = res.text === '' ? null : JSON.parse(res.text);
      } catch {
        payload = null;
      }
      if (res.status >= 200 && res.status < 300) {
        return parseReply(payload);
      }
      lastMessage = errorMessage(payload, `HTTP ${res.status}`);
      // 只在「可选参数不被支持」这类 400/422 上降级重试，其它错误直接抛给用户
      const retryable =
        (res.status === 400 || res.status === 422) &&
        /(thinking|reasoning|web.?search|tool|function|unsupported|unrecognized|unknown|invalid|extra)/i.test(
          lastMessage,
        );
      if (!retryable) {
        break;
      }
      if (built.sent.thinking) {
        drop.thinking = true;
        continue;
      }
      if (built.sent.webSearch) {
        drop.webSearch = true;
        continue;
      }
      if (built.sent.tools) {
        drop.tools = true;
        continue;
      }
      break;
    }
    throw new Error(lastMessage);
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('请求已取消或超时');
    }
    // 原生 HttpURLConnection 的超时信息是英文（Timeout / Read timed out），统一转成可操作提示
    const message = error instanceof Error ? error.message : String(error);
    if (/timeout|timed out/i.test(message)) {
      throw new Error(
        '请求超时：模型长时间没有返回。可以降低思考强度、缩短问题，或换一个响应更快的模型再试。',
      );
    }
    if (TRANSIENT_NETWORK_ERROR.test(message)) {
      throw new Error(
        '连接被中断：网络或服务商断开了连接（已自动重试 2 次）。可改用稳定的 Wi-Fi / 移动网络，关闭「联网搜索」或降低思考强度后再试。',
      );
    }
    if (error instanceof TypeError) {
      throw new Error(
        '无法连接模型服务：请检查网络、服务地址是否正确，以及该服务是否允许 App 直连（跨域限制）。',
      );
    }
    throw error instanceof Error ? error : new Error('网络请求失败');
  } finally {
    if (timer !== null) {
      window.clearTimeout(timer);
    }
  }
}

/** 测试连通性：发一条最短消息，成功返回模型回复 */
export async function testConnection(config: AiConfig): Promise<string> {
  const reply = await chatCompletion(config, [
    { role: 'user', content: '回复「OK」两个字母即可。' },
  ]);
  return reply.content.trim() === '' ? 'OK' : reply.content.trim();
}

/** 拉取 OpenAI 兼容的模型列表；服务商不支持时返回空数组 */
export async function listModels(config: AiConfig): Promise<string[]> {
  const base = config.baseUrl.trim().replace(/\/+$/, '');
  try {
    let status = 0;
    let raw = '';
    if (Capacitor.isNativePlatform()) {
      const res = await CapacitorHttp.request({
        url: `${base}/models`,
        method: 'GET',
        headers: { Authorization: `Bearer ${config.apiKey.trim()}` },
        connectTimeout: 20000,
        readTimeout: 20000,
      });
      status = res.status;
      raw = typeof res.data === 'string' ? res.data : JSON.stringify(res.data ?? null);
    } else {
      const res = await fetch(`${base}/models`, {
        headers: { Authorization: `Bearer ${config.apiKey.trim()}` },
      });
      status = res.status;
      raw = await res.text();
    }
    if (status < 200 || status >= 300) {
      return [];
    }
    const payload = JSON.parse(raw) as { data?: unknown };
    if (!Array.isArray(payload.data)) {
      return [];
    }
    return payload.data
      .map((item) => (item as { id?: unknown }).id)
      .filter((id): id is string => typeof id === 'string' && id.trim() !== '')
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}
