/**
 * AI 对话导出：Markdown / 纯文本。
 *
 * 导出内容包含消息正文、思考过程、附带数据与工具读取记录，便于归档或发给他人。
 */
import type { AiChatMessage, AiConversation } from '../../store/aiStore';

export interface AiExportMeta {
  providerName: string;
  model: string;
}

function pad(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

export function formatDateTime(value: number): string {
  const date = new Date(value);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

/** 文件名用时间戳：20261214-1030 */
export function fileStamp(value: number): string {
  const date = new Date(value);
  return `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(
    date.getHours(),
  )}${pad(date.getMinutes())}`;
}

/** 去掉文件名里的非法字符 */
export function safeFileName(title: string): string {
  const cleaned = title.replace(/[\\/:*?"<>|\r\n\t]/g, '_').trim();
  return cleaned === '' ? '对话' : cleaned.slice(0, 40);
}

function roleLabel(message: AiChatMessage, language: 'zh' | 'en'): string {
  if (message.role === 'user') {
    return language === 'en' ? 'User' : '用户';
  }
  return language === 'en' ? 'AI assistant' : 'AI 助手';
}

export function conversationToMarkdown(
  conversation: AiConversation,
  meta: AiExportMeta,
  language: 'zh' | 'en',
): string {
  const lines: string[] = [];
  lines.push(`# ${conversation.title}`);
  lines.push('');
  lines.push(
    language === 'en'
      ? `- Model: ${meta.providerName} · ${meta.model}`
      : `- 模型：${meta.providerName} · ${meta.model}`,
  );
  lines.push(
    language === 'en'
      ? `- Started: ${formatDateTime(conversation.createdAt)}`
      : `- 开始时间：${formatDateTime(conversation.createdAt)}`,
  );
  lines.push(
    language === 'en'
      ? `- Messages: ${conversation.messages.length}`
      : `- 消息数：${conversation.messages.length}`,
  );
  lines.push('');
  lines.push('---');
  lines.push('');

  for (const message of conversation.messages) {
    lines.push(`## ${roleLabel(message, language)}`);
    lines.push('');
    if (message.reasoning !== undefined && message.reasoning !== '') {
      lines.push(language === 'en' ? '### Reasoning' : '### 思考过程');
      lines.push('');
      lines.push(message.reasoning);
      lines.push('');
    }
    lines.push(message.content);
    lines.push('');
    if (message.attachments !== undefined && message.attachments.length > 0) {
      lines.push(
        (language === 'en' ? '> Attached: ' : '> 附带：') + message.attachments.join('、'),
      );
      lines.push('');
    }
    if (message.toolLabels !== undefined && message.toolLabels.length > 0) {
      lines.push(
        (language === 'en' ? '> Read: ' : '> 读取：') + message.toolLabels.join('、'),
      );
      lines.push('');
    }
  }
  return lines.join('\n');
}

export function conversationToText(
  conversation: AiConversation,
  meta: AiExportMeta,
  language: 'zh' | 'en',
): string {
  const lines: string[] = [];
  lines.push(conversation.title);
  lines.push(
    language === 'en'
      ? `Model: ${meta.providerName} · ${meta.model}`
      : `模型：${meta.providerName} · ${meta.model}`,
  );
  lines.push(
    language === 'en'
      ? `Started: ${formatDateTime(conversation.createdAt)}`
      : `开始时间：${formatDateTime(conversation.createdAt)}`,
  );
  lines.push('');

  for (const message of conversation.messages) {
    const label = roleLabel(message, language);
    lines.push(`【${label}】`);
    if (message.reasoning !== undefined && message.reasoning !== '') {
      lines.push(language === 'en' ? '[Reasoning]' : '[思考过程]');
      lines.push(message.reasoning);
    }
    lines.push(message.content);
    if (message.attachments !== undefined && message.attachments.length > 0) {
      lines.push((language === 'en' ? '（附带：' : '（附带：') + message.attachments.join('、') + '）');
    }
    if (message.toolLabels !== undefined && message.toolLabels.length > 0) {
      lines.push((language === 'en' ? '(Read: ' : '（读取：') + message.toolLabels.join('、') + '）');
    }
    lines.push('');
  }
  return lines.join('\n');
}
