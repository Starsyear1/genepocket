/**
 * 把接口返回的原始错误整理成一句可读的中文提示。
 *
 * 上游（尤其是 OpenRouter）经常把整页 HTML 或整段 JSON 塞进 message，
 * 直接展示会撑爆气泡，这里统一剥标签、截断并归类常见错误。
 */
const HTML_START = /<(!doctype|html|head|body)/i;
const KNOWN = [
  {
    test: /rate[- ]?limit|too many requests|"code"\s*:\s*429|(^|\D)429(\D|$)/i,
    text: '上游限流（免费模型常见），请换模型或稍后重试',
  },
  {
    test: /"code"\s*:\s*503|(^|\D)503(\D|$)|service unavailable|provider returned error/i,
    text: '上游服务暂时不可用（提供商故障），请稍后重试或换模型',
  },
  {
    test: /insufficient|余额不足|quota|exceeded your current quota/i,
    text: '账户余额或额度不足，请到服务商控制台充值',
  },
  {
    test: /"code"\s*:\s*401|invalid api key|unauthorized/i,
    text: 'API Key 无效或已失效，请重新填写',
  },
  {
    test: /"code"\s*:\s*404|model.*not.*found|no such model/i,
    text: '模型不存在或已下线，请检查模型 ID',
  },
  {
    test: /region|地区|country.*not supported/i,
    text: '该模型在当前地区不可用',
  },
];

export function friendlyError(raw: string): string {
  const input = raw ?? '';
  for (const item of KNOWN) {
    if (item.test.test(input)) {
      return item.text;
    }
  }
  // 去掉 HTML 页面（从 <!DOCTYPE 或 <html 开始整段丢弃）
  const htmlAt = input.search(HTML_START);
  let text = htmlAt > 0 ? input.slice(0, htmlAt) : input;
  text = text
    .replace(/<[^>]*>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text === '') {
    return '请求失败（服务商未返回详细信息）';
  }
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
}
