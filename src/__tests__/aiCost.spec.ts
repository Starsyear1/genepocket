import { describe, expect, it } from 'vitest';

import { estimateTokens, historyBudget, trimToBudget } from '../core/ai/tokens';
import { costOfUsage, formatCost, sumCost } from '../core/ai/pricing';
import { friendlyError } from '../core/ai/errors';
import type { UsageRecord } from '../core/ai/usageLog';

describe('token 估算与预算裁剪', () => {
  it('中文按字近似、英文按字符比例估算', () => {
    const zh = estimateTokens('引物设计');
    const en = estimateTokens('primer design');
    expect(zh).toBeGreaterThanOrEqual(4);
    expect(en).toBeGreaterThan(0);
    expect(en).toBeLessThan(zh);
  });

  it('按预算从最近往前取，至少保留两条', () => {
    const messages = Array.from({ length: 20 }, (_, index) => ({
      content: 'A'.repeat(400),
    }));
    const trimmed = trimToBudget(messages, 500);
    expect(trimmed.length).toBeLessThan(messages.length);
    expect(trimmed.length).toBeGreaterThanOrEqual(2);
    expect(trimmed[trimmed.length - 1]).toBe(messages[messages.length - 1]);
  });

  it('预算随上下文大小变化', () => {
    expect(historyBudget(true)).toBeGreaterThan(historyBudget(false));
  });
});

describe('费用换算', () => {
  it('已知型号按单价换算', () => {
    const cost = costOfUsage('glm-5.4', { prompt: 1000, completion: 500 });
    expect(cost).not.toBeNull();
    expect(cost?.currency).toBe('CNY');
    expect(cost?.amount).toBeCloseTo((1000 / 1e6) * 8 + (500 / 1e6) * 28, 6);
  });

  it('免费型号费用为 0', () => {
    expect(costOfUsage('glm-4.7-flash', { prompt: 1000, completion: 1000 })?.amount).toBe(0);
  });

  it('未收录型号返回 null', () => {
    expect(costOfUsage('kimi-k2.6', { prompt: 10, completion: 10 })).toBeNull();
  });

  it('按币种分别累计', () => {
    const base: Omit<UsageRecord, 'model' | 'prompt' | 'completion'> = {
      at: Date.now(),
      provider: 'test',
      host: 'example.com',
      thinking: 'off',
      contextSize: 'standard',
      mode: 'push',
      steps: 1,
      reasoning: 0,
      total: 2000,
      ms: 100,
    };
    const totals = sumCost([
      { ...base, model: 'glm-5.4', prompt: 1000, completion: 1000 },
      { ...base, model: 'deepseek-flash', prompt: 1000, completion: 1000 },
    ]);
    expect(totals.CNY).toBeGreaterThan(0);
    expect(totals.USD).toBeGreaterThan(0);
  });

  it('小额费用保留四位小数', () => {
    expect(formatCost({ amount: 0.0012, currency: 'CNY' })).toBe('¥0.0012');
    expect(formatCost({ amount: 1.234, currency: 'USD' })).toBe('$1.23');
  });
});

describe('错误信息整理', () => {
  it('429 与 503 转成可操作提示', () => {
    expect(friendlyError('{"error":{"code":429,"message":"rate-limited"}}')).toContain('限流');
    expect(friendlyError('HTTP 503 upstream')).toContain('暂时不可用');
  });

  it('剥掉 HTML 并截断', () => {
    const raw = 'HTTP 503 {"error":{"metadata":{"raw":"<!DOCTYPE html><html><body>Sorry</body></html>"}}}';
    const text = friendlyError(raw);
    expect(text).not.toContain('<');
    expect(text.length).toBeLessThan(260);
  });

  it('空消息给出兜底文案', () => {
    expect(friendlyError('')).toContain('未返回详细信息');
  });
});
