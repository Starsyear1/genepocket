/**
 * 把接口返回的原始错误整理成一句可读提示（跟随界面语言）。
 *
 * 上游（尤其是 OpenRouter）经常把整页 HTML 或整段 JSON 塞进 message，
 * 直接展示会撑爆气泡，这里统一剥标签、截断并归类常见错误。
 */
const HTML_START = /<(!doctype|html|head|body)/i;

interface KnownError {
  test: RegExp;
  zh: string;
  en: string;
}

const KNOWN: KnownError[] = [
  {
    test: /rate[- ]?limit|too many requests|"code"\s*:\s*429|(^|\D)429(\D|$)/i,
    zh: '上游限流（免费模型常见），请换模型或稍后重试',
    en: 'Upstream rate limit (common with free models). Switch models or retry later.',
  },
  {
    test: /"code"\s*:\s*503|(^|\D)503(\D|$)|service unavailable|provider returned error/i,
    zh: '上游服务暂时不可用（提供商故障），请稍后重试或换模型',
    en: 'Upstream service unavailable (provider outage). Retry later or switch models.',
  },
  {
    test: /insufficient|余额不足|quota|exceeded your current quota/i,
    zh: '账户余额或额度不足，请到服务商控制台充值',
    en: 'Insufficient balance or quota. Top up in the provider console.',
  },
  {
    test: /"code"\s*:\s*401|invalid api key|unauthorized/i,
    zh: 'API Key 无效或已失效，请重新填写',
    en: 'Invalid or expired API key. Please enter it again.',
  },
  {
    // 纯文本模型收到 image_url 时智谱会返回 1210：messages.content.type 参数非法
    test: /content\.type|"code"\s*:\s*1210|多模态|multimodal.*not/i,
    zh: '当前模型不支持读图（图片内容被拒绝）。请换用支持视觉的模型（例如智谱 glm-4.6v、通义 qwen-vl），或去掉图片后重试',
    en: 'This model cannot read images. Switch to a vision model (e.g. GLM-4.6V, Qwen-VL) or retry without the image.',
  },
  {
    test: /"code"\s*:\s*404|model.*not.*found|no such model/i,
    zh: '模型不存在或已下线，请检查模型 ID',
    en: 'Model not found or retired. Check the model ID.',
  },
  {
    test: /region|地区|country.*not supported/i,
    zh: '该模型在当前地区不可用',
    en: 'This model is unavailable in your region.',
  },
];

export function friendlyError(raw: string, lang: 'zh' | 'en' = 'zh'): string {
  const input = raw ?? '';
  for (const item of KNOWN) {
    if (item.test.test(input)) {
      return lang === 'en' ? item.en : item.zh;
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
    return lang === 'en'
      ? 'Request failed (the provider returned no details)'
      : '请求失败（服务商未返回详细信息）';
  }
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
}
