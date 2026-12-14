/**
 * 模型单价表与费用换算（用量统计用）。
 *
 * 只收录能确认价格的型号；查不到的返回 null，界面上显示「未收录单价」，
 * 不猜价格。单位：每百万 token，与各厂商官网一致。
 */
import type { UsageRecord } from './usageLog';

export interface ModelPrice {
  /** 每百万输入 token */
  input: number;
  /** 每百万输出 token（含思考） */
  output: number;
  currency: 'CNY' | 'USD';
}

interface PriceRule {
  test: RegExp;
  price: ModelPrice;
}

const RULES: PriceRule[] = [
  // 智谱（人民币）
  { test: /^glm-5\.4/i, price: { input: 8, output: 28, currency: 'CNY' } },
  { test: /^glm-5\.3-flash/i, price: { input: 0.8, output: 2.8, currency: 'CNY' } },
  { test: /^glm-4\.7-flash/i, price: { input: 0, output: 0, currency: 'CNY' } },
  { test: /^glm-4\.6v-flash/i, price: { input: 0, output: 0, currency: 'CNY' } },
  // DeepSeek（美元）
  { test: /^deepseek-flash/i, price: { input: 0.3, output: 1.2, currency: 'USD' } },
  { test: /^deepseek-v4-pro/i, price: { input: 1.32, output: 3.96, currency: 'USD' } },
  // OpenAI（美元）
  { test: /^gpt-6\.3-astra/i, price: { input: 8, output: 40, currency: 'USD' } },
  { test: /^gpt-5\.6-sol/i, price: { input: 5, output: 30, currency: 'USD' } },
  { test: /^gpt-5\.6-luna/i, price: { input: 0.2, output: 1.2, currency: 'USD' } },
  // xAI（美元）
  { test: /^grok-4\.7/i, price: { input: 2, output: 6, currency: 'USD' } },
  { test: /^grok-4\.6/i, price: { input: 2, output: 6, currency: 'USD' } },
  { test: /^grok-4\.5/i, price: { input: 2, output: 6, currency: 'USD' } },
];

export function priceOf(model: string): ModelPrice | null {
  const name = model.trim();
  for (const rule of RULES) {
    if (rule.test.test(name)) {
      return rule.price;
    }
  }
  return null;
}

export interface Cost {
  amount: number;
  currency: 'CNY' | 'USD';
}

/** 单次请求费用（reasoning 已包含在 completion 里） */
export function costOfUsage(
  model: string,
  usage: { prompt: number; completion: number },
): Cost | null {
  const price = priceOf(model);
  if (price === null) {
    return null;
  }
  const amount =
    (usage.prompt / 1_000_000) * price.input + (usage.completion / 1_000_000) * price.output;
  return { amount, currency: price.currency };
}

export function costOfRecord(record: UsageRecord): Cost | null {
  return costOfUsage(record.model, record);
}

/** 汇总行（按模型累计后）的费用 */
export function costOfTotal(model: string, prompt: number, completion: number): Cost | null {
  return costOfUsage(model, { prompt, completion });
}

/** 费用格式化：小于 0.01 时保留 4 位小数，避免全部显示成 0.00 */
export function formatCost(cost: Cost): string {
  const symbol = cost.currency === 'CNY' ? '¥' : '$';
  if (cost.amount === 0) {
    return `${symbol}0`;
  }
  const digits = cost.amount < 0.01 ? 4 : 2;
  return `${symbol}${cost.amount.toFixed(digits)}`;
}

export interface CostTotals {
  CNY: number;
  USD: number;
}

/** 按币种分别累计（人民币与美元不混算） */
export function sumCost(records: readonly UsageRecord[]): CostTotals {
  const totals: CostTotals = { CNY: 0, USD: 0 };
  for (const record of records) {
    const cost = costOfRecord(record);
    if (cost !== null) {
      totals[cost.currency] += cost.amount;
    }
  }
  return totals;
}
