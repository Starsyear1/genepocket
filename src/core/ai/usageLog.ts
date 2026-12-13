/**
 * AI 请求用量日志（「用量统计」弹窗的数据源）。
 *
 * 每完成一次发送记一条：时间、服务商、接口域名、模型、思考强度、上下文大小、
 * 数据模式、请求步数、输入 / 输出 / 思考 token、耗时。
 * 只记数字与模型参数，不保存提问内容和图片；最多保留最近 500 条。
 */
import type { ThinkingEffort } from './client';

export interface UsageRecord {
  /** 本次发送的开始时间（毫秒时间戳） */
  at: number;
  /** 服务商显示名（智谱、DeepSeek…） */
  provider: string;
  /** 接口域名，用于区分官方接口与自建网关 */
  host: string;
  model: string;
  thinking: ThinkingEffort;
  contextSize: 'standard' | 'large';
  mode: 'push' | 'pull';
  /** 本次发送包含的请求步数（工具调用会多步） */
  steps: number;
  prompt: number;
  completion: number;
  reasoning: number;
  total: number;
  /** 耗时（毫秒） */
  ms: number;
}

const KEY = 'gp.ai.usage.v1';
const LIMIT = 500;

export function readUsageLog(): UsageRecord[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw === null) {
      return [];
    }
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter((item): item is UsageRecord => {
      if (item === null || typeof item !== 'object') {
        return false;
      }
      const record = item as UsageRecord;
      return typeof record.at === 'number' && typeof record.total === 'number';
    });
  } catch {
    return [];
  }
}

export function appendUsage(record: UsageRecord): void {
  try {
    const next = [...readUsageLog(), record].slice(-LIMIT);
    window.localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // 存储失败不影响对话本身
  }
}

export function clearUsageLog(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // 忽略
  }
}

export interface UsageTotals {
  calls: number;
  prompt: number;
  completion: number;
  reasoning: number;
  total: number;
}

export function sumUsage(records: readonly UsageRecord[]): UsageTotals {
  const totals: UsageTotals = { calls: 0, prompt: 0, completion: 0, reasoning: 0, total: 0 };
  for (const record of records) {
    totals.calls += 1;
    totals.prompt += record.prompt;
    totals.completion += record.completion;
    totals.reasoning += record.reasoning;
    totals.total += record.total;
  }
  return totals;
}

export interface UsageGroup extends UsageTotals {
  key: string;
  provider: string;
  model: string;
  lastAt: number;
}

/** 按「服务商 + 模型」汇总，按消耗从高到低排序 */
export function groupUsage(records: readonly UsageRecord[]): UsageGroup[] {
  const groups = new Map<string, UsageGroup>();
  for (const record of records) {
    const key = `${record.provider}\u0000${record.model}`;
    const existing = groups.get(key);
    if (existing === undefined) {
      groups.set(key, {
        key,
        provider: record.provider,
        model: record.model,
        calls: 1,
        prompt: record.prompt,
        completion: record.completion,
        reasoning: record.reasoning,
        total: record.total,
        lastAt: record.at,
      });
      continue;
    }
    existing.calls += 1;
    existing.prompt += record.prompt;
    existing.completion += record.completion;
    existing.reasoning += record.reasoning;
    existing.total += record.total;
    existing.lastAt = Math.max(existing.lastAt, record.at);
  }
  return [...groups.values()].sort((a, b) => b.total - a.total);
}

/** 今天的用量（按本地时区 0 点起算） */
export function todayUsage(records: readonly UsageRecord[], now = Date.now()): UsageTotals {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  return sumUsage(records.filter((record) => record.at >= start.getTime()));
}

/** 去掉协议与路径，只留域名，便于区分自建网关 */
export function hostOf(baseUrl: string): string {
  return baseUrl
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .trim();
}
