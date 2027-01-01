/**
 * AI 流式输出（SSE）通道。
 *
 * Android 上 CapacitorHttp 只能一次性读完响应，无法增量显示；
 * 这里通过原生 AiStream 插件（HttpURLConnection 逐行读 text/event-stream）
 * 把每条 SSE 数据推回 Web 层，解析成 content / reasoning 增量。
 *
 * 浏览器里退回非流式请求（一次性回调），保证功能一致。
 */
import { Capacitor, registerPlugin } from '@capacitor/core';

import {
  chatCompletion,
  createChatBody,
  detectVendor,
  parseChatUsage,
  type AiConfig,
  type ChatMessage,
  type ChatOptions,
  type ChatReply,
  type ChatUsage,
  type ToolCall,
} from './client';

interface AiStreamPlugin {
  start(options: {
    url: string;
    headers: Record<string, string>;
    data: Record<string, unknown>;
  }): Promise<{ id: string }>;
  stop(options: { id: string }): Promise<void>;
  addListener(
    eventName: 'chunk',
    listener: (event: { id: string; type: string; data: string }) => void,
  ): Promise<{ remove: () => Promise<void> }>;
}

const AiStream = registerPlugin<AiStreamPlugin>('AiStream');

/** 是否有原生流式能力（浏览器没有） */
export function isStreamingAvailable(): boolean {
  return Capacitor.isNativePlatform();
}

export interface StreamDelta {
  content: string;
  reasoning: string;
}

/** 请求失败时附在 Error 上的已收到内容（错误消息里仍保留失败原因） */
export interface PartialReply {
  content: string;
  reasoning: string;
  usage?: ChatUsage;
}

const STREAM_TIMEOUT_MS = 300000;
/**
 * 只思考不给答案的看门狗：推理型模型偶尔会一直思考、不产出正文，最后撞上 300 秒总超时。
 * 长篇推理（例如逐段扫描上万 bp 的序列）两分钟常常还没说完，这里给到 3 分钟再中止，
 * 让用户尽快拿到可读提示，又不至于把正常的深度思考误杀。
 */
const THINKING_ONLY_LIMIT_MS = 180000;

function endpointOf(baseUrl: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  return `${base}/chat/completions`;
}

/**
 * 流式调用一次对话补全。
 * onDelta 会收到逐字增量；返回的 Promise 在所有增量结束后给出完整结果（含工具调用）。
 */
export async function chatCompletionStream(
  config: AiConfig,
  messages: ChatMessage[],
  options: ChatOptions,
  onDelta: (delta: StreamDelta) => void,
): Promise<ChatReply> {
  if (config.apiKey.trim() === '') {
    throw new Error('API Key 为空');
  }
  if (config.model.trim() === '') {
    throw new Error('模型名称为空');
  }
  if (!isStreamingAvailable()) {
    const reply = await chatCompletion(config, messages, options);
    if (reply.reasoning !== '') {
      onDelta({ content: '', reasoning: reply.reasoning });
    }
    if (reply.content !== '') {
      onDelta({ content: reply.content, reasoning: '' });
    }
    return reply;
  }

  const body = createChatBody(config, messages, options);
  body.stream = true;
  // 让支持 include_usage 的服务商在最后一包返回 token 消耗（智谱默认就返回）
  if (detectVendor(config.baseUrl) !== 'zhipu') {
    body.stream_options = { include_usage: true };
  }
  const { id } = await AiStream.start({
    url: endpointOf(config.baseUrl),
    headers: { Authorization: `Bearer ${config.apiKey.trim()}` },
    data: body,
  });

  return new Promise<ChatReply>((resolve, reject) => {
    let content = '';
    let reasoning = '';
    let usage: ChatUsage | undefined;
    const toolMap = new Map<number, { id: string; name: string; args: string }>();
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let watchdog: ReturnType<typeof setInterval> | null = null;
    let listener: { remove: () => Promise<void> } | null = null;
    const startedAt = Date.now();

    const finish = (error?: Error): void => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      if (watchdog !== null) {
        clearInterval(watchdog);
        watchdog = null;
      }
      options.signal?.removeEventListener('abort', onAbort);
      if (listener !== null) {
        void listener.remove();
      }
      if (error !== undefined) {
        // 失败时把已经收到的思考 / 正文 / 用量带出去，界面上照常展示，而不是只剩一句报错
        (error as Error & { partial?: PartialReply }).partial = { content, reasoning, usage };
        reject(error);
        return;
      }
      const toolCalls: ToolCall[] = [...toolMap.values()]
        .filter((item) => item.name !== '')
        .map((item, index) => ({
          id: item.id === '' ? `call-${index}` : item.id,
          type: 'function' as const,
          function: { name: item.name, arguments: item.args === '' ? '{}' : item.args },
        }));
      resolve({ content, reasoning, toolCalls, usage });
    };

    const onAbort = (): void => {
      void AiStream.stop({ id });
      finish(new DOMException('aborted', 'AbortError'));
    };

    const parseDelta = (raw: string): void => {
      if (raw === '') {
        return;
      }
      let payload: unknown;
      try {
        payload = JSON.parse(raw);
      } catch {
        return;
      }
      const choices = (payload as { choices?: unknown }).choices;
      const maybeUsage = parseChatUsage((payload as { usage?: unknown }).usage);
      if (maybeUsage !== undefined) {
        usage = maybeUsage;
      }
      if (!Array.isArray(choices) || choices.length === 0) {
        return;
      }
      const delta = (choices[0] as { delta?: Record<string, unknown> }).delta;
      if (delta === undefined || delta === null) {
        return;
      }
      const reasoningPart =
        typeof delta.reasoning_content === 'string'
          ? delta.reasoning_content
          : typeof delta.reasoning === 'string'
            ? delta.reasoning
            : '';
      if (reasoningPart !== '') {
        reasoning += reasoningPart;
        onDelta({ content: '', reasoning: reasoningPart });
      }
      if (typeof delta.content === 'string' && delta.content !== '') {
        content += delta.content;
        onDelta({ content: delta.content, reasoning: '' });
      }
      if (Array.isArray(delta.tool_calls)) {
        for (const raw of delta.tool_calls as Array<Record<string, unknown>>) {
          const index = typeof raw.index === 'number' ? raw.index : 0;
          const current = toolMap.get(index) ?? { id: '', name: '', args: '' };
          if (typeof raw.id === 'string' && raw.id !== '') {
            current.id = raw.id;
          }
          const fn = raw.function as { name?: unknown; arguments?: unknown } | undefined;
          if (fn !== undefined) {
            if (typeof fn.name === 'string' && fn.name !== '') {
              current.name += fn.name;
            }
            if (typeof fn.arguments === 'string' && fn.arguments !== '') {
              current.args += fn.arguments;
            }
          }
          toolMap.set(index, current);
        }
      }
    };

    timer = setTimeout(() => {
      void AiStream.stop({ id });
      finish(new Error('请求超时：模型长时间没有返回'));
    }, STREAM_TIMEOUT_MS);

    // 只有思考、没有正文：超过 120 秒就主动中止，避免无限思考拖到总超时
    watchdog = setInterval(() => {
      if (settled || content !== '' || reasoning === '') {
        return;
      }
      if (Date.now() - startedAt < THINKING_ONLY_LIMIT_MS) {
        return;
      }
      void AiStream.stop({ id });
      finish(
        new Error(
          `模型思考超过 ${Math.round(THINKING_ONLY_LIMIT_MS / 60000)} 分钟仍未开始回答，已自动中止。可换用响应更快的模型，或把问题拆小后重试。`,
        ),
      );
    }, 5000);

    if (options.signal !== undefined) {
      if (options.signal.aborted) {
        onAbort();
        return;
      }
      options.signal.addEventListener('abort', onAbort);
    }

    void AiStream.addListener('chunk', (event) => {
      if (event.id !== id || settled) {
        return;
      }
      if (event.type === 'error') {
        finish(new Error(event.data === '' ? '流式请求失败' : event.data));
        return;
      }
      if (event.type === 'done') {
        finish();
        return;
      }
      parseDelta(event.data);
    }).then((handle) => {
      listener = handle;
      if (settled) {
        void handle.remove();
      }
    });
  });
}
