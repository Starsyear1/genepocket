/**
 * token 估算与历史预算裁剪。
 *
 * 不引入分词库：APK 会多出 1 MB，而这里只需要「大致不超预算」。
 * 经验系数：CJK 约 1 token/字，拉丁与符号约 3.5 字符/token，
 * 对 DNA 序列（连续 ACGT）会略低估，因此预算留了 20% 余量。
 */
import type { ChatMessage } from './client';

/** 单条消息的固定开销（role、分隔符等） */
const MESSAGE_OVERHEAD = 4;

export function estimateTokens(text: string): number {
  let cjk = 0;
  let other = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code >= 0x2e80) {
      cjk += 1;
    } else {
      other += 1;
    }
  }
  return Math.ceil(cjk * 1.05 + other / 3.5);
}

/** 一段消息（含正文、思考、工具参数）的估算 token */
export function messageTokens(message: { content: string; reasoning?: string }): number {
  const reasoning = message.reasoning ?? '';
  return estimateTokens(message.content) + estimateTokens(reasoning) + MESSAGE_OVERHEAD;
}

/**
 * 从最近一条往前累加，直到接近预算为止；至少保留最后 2 条。
 * 这样长回答不会被「取最近 10 条」的固定规则截断，短对话也不会浪费预算。
 */
export function trimToBudget<T extends { content: string; reasoning?: string }>(
  messages: readonly T[],
  budgetTokens: number,
): T[] {
  if (messages.length === 0) {
    return [];
  }
  let used = 0;
  let start = messages.length;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const cost = messageTokens(messages[index]);
    if (used + cost > budgetTokens && messages.length - index > 2) {
      break;
    }
    used += cost;
    start = index;
  }
  return messages.slice(start);
}

/** 组装给接口的 messages 时使用的预算（含 20% 余量） */
export function historyBudget(large: boolean): number {
  return large ? 24_000 : 8_000;
}
