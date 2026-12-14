/**
 * AI 对话可附带的应用内数据（引物库、通用引物库、常用酶、当前序列）。
 * 上传的文件与当前序列原样附带，不做长度截断；库类列表保留上限，避免上下文过大。
 */
import { ENZYMES } from '../../data/enzymes';
import { useDocStore } from '../../store/docStore';
import {
  commonEnzymeNames,
  useEnzymeCommonStore,
} from '../../store/enzymeCommonStore';
import { usePrimerLibraryStore } from '../../store/primerLibraryStore';

export type AiAttachmentKind =
  | 'sequence'
  | 'primers'
  | 'universal'
  | 'enzymes'
  | 'image'
  | 'file';

export interface AiAttachment {
  id: string;
  kind: AiAttachmentKind;
  label: string;
  /** 文本内容（图片 / 文件也可以有） */
  text?: string;
  /** 图片 data URL（视觉模型用） */
  imageDataUrl?: string;
}

function makeId(kind: string): string {
  return `att-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function cap(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}\n（内容过长，已截断）` : text;
}

export function createDataAttachment(kind: AiAttachmentKind): AiAttachment | null {
  if (kind === 'sequence') {
    const doc = useDocStore.getState().current;
    if (doc === null) {
      return null;
    }
    const topology = doc.topology === 'circular' ? '环状' : '线状';
    return {
      id: makeId('seq'),
      kind,
      label: `${doc.name}（${doc.seqLength.toLocaleString()} bp）`,
      text: `当前文件：${doc.name}\n长度：${doc.seqLength} bp\n拓扑：${topology}\n序列：\n${doc.sequence}`,
    };
  }
  if (kind === 'primers') {
    const entries = usePrimerLibraryStore.getState().entries;
    if (entries.length === 0) {
      return null;
    }
    return {
      id: makeId('primers'),
      kind,
      label: `引物库（${entries.length} 条）`,
      text: cap(
        `引物库（${entries.length} 条）：\n${entries
          .slice(0, 300)
          .map((entry) => `- ${entry.name}: ${entry.sequence}`)
          .join('\n')}`,
        16000,
      ),
    };
  }
  if (kind === 'universal') {
    const libraries = usePrimerLibraryStore.getState().universal;
    const count = libraries.reduce((total, library) => total + library.entries.length, 0);
    if (count === 0) {
      return null;
    }
    const lines: string[] = [];
    for (const library of libraries) {
      lines.push(`【${library.name}】`);
      for (const entry of library.entries.slice(0, 200)) {
        lines.push(`- ${entry.name}: ${entry.sequence}`);
      }
    }
    return {
      id: makeId('universal'),
      kind,
      label: `通用引物库（${count} 条）`,
      text: cap(`通用引物库（${count} 条）：\n${lines.join('\n')}`, 16000),
    };
  }
  if (kind === 'enzymes') {
    const common = new Set<string>(commonEnzymeNames(useEnzymeCommonStore.getState().custom));
    const picked = ENZYMES.filter((enzyme) => common.has(enzyme.name.toUpperCase()));
    if (picked.length === 0) {
      return null;
    }
    return {
      id: makeId('enzymes'),
      kind,
      label: `常用酶（${picked.length} 个）`,
      text: `常用内切酶（${picked.length} 个，格式 名称: 识别序列）：\n${picked
        .map((enzyme) => `- ${enzyme.name}: ${enzyme.site}`)
        .join('\n')}`,
    };
  }
  return null;
}

export function makeImageAttachment(file: File, dataUrl: string): AiAttachment {
  return {
    id: makeId('image'),
    kind: 'image',
    label: file.name === '' ? '图片' : file.name,
    imageDataUrl: dataUrl,
  };
}

/** 长边上限：视觉模型在这个尺寸下 token 最省且细节够用 */
const IMAGE_MAX_SIDE = 1568;
/** 小于这个体积且尺寸不大时原样发送，避免二次压缩损失 */
const IMAGE_SKIP_BYTES = 1_200_000;

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === 'string' ? reader.result : '');
    };
    reader.onerror = () => resolve('');
    reader.readAsDataURL(file);
  });
}

/**
 * 发送前压缩图片：长边 1568、JPEG 0.82。
 * 手机原图动辄 4000px，视觉模型按分辨率计 token，压完通常能省一半以上。
 */
export async function fileToImageDataUrl(file: File): Promise<string> {
  const raw = await readAsDataUrl(file);
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    if (scale >= 1 && file.size <= IMAGE_SKIP_BYTES) {
      bitmap.close();
      return raw;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (context === null) {
      bitmap.close();
      return raw;
    }
    // 透明 PNG 转 JPEG 会变黑，先铺白底
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return raw;
  }
}

export function makeFileAttachment(file: File, text: string): AiAttachment {
  return {
    id: makeId('file'),
    kind: 'file',
    label: file.name,
    text: `文件：${file.name}\n${text}`,
  };
}
