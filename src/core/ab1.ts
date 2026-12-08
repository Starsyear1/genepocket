/**
 * AB1（ABIF）Sanger 色谱文件解析（纯函数）。
 *
 * ABIF 是 ABI 测序仪的二进制定长标签格式：文件头 → 目录 → 各标签数据。
 * 这里只取展示所需的最小集合：
 *   PBAS/BASE  碱基序列
 *   PCON       质量值（原样保留，UI 只做相对高度）
 *   PLOC       每个碱基的峰位置（scan index）
 *   DATA 9..12 四色荧光通道
 *   SMPL       样本名
 *
 * 四色通道与碱基的对应关系不写死：按“峰位置处哪个通道最高”投票，
 * 兼容不同染料组合；投票失败时退回常见的 G/A/T/C = DATA9..12。
 */
import { getLanguage } from '../i18n';

/** 解析错误按当前界面语言输出 */
function ab1Error(zh: string, en: string): Error {
  return new Error(getLanguage() === 'en' ? en : zh);
}

export interface Ab1Trace {
  name: string;
  bases: string;
  /** 原始质量值（AB1 的 PCON 字节），长度与 bases 一致 */
  qualities: number[];
  /** 每个碱基的峰位置（scan index） */
  peaks: number[];
  channels: { A: number[]; C: number[]; G: number[]; T: number[] };
  /** 荧光扫描点数（四个通道等长） */
  scanCount: number;
}

interface AbifEntry {
  name: string;
  number: number;
  type: number;
  elementSize: number;
  count: number;
  dataSize: number;
  dataOffset: number;
  /** 目录项自身在文件中的偏移（dataSize <= 4 时值内联在这里） */
  entryOffset: number;
}

function decodeAscii(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

/** ABIF 字符串常带一个长度前缀字节（Pascal 风格），去掉它 */
function decodeAbifString(bytes: Uint8Array): string {
  if (bytes.length === 0) {
    return '';
  }
  const first = bytes[0];
  if (first > 0 && first < 32 && first === bytes.length - 1) {
    return decodeAscii(bytes.subarray(1)).replace(/\0+$/g, '').trim();
  }
  return decodeAscii(bytes).replace(/\0+$/g, '').trim();
}

export function parseAb1(input: ArrayBuffer | Uint8Array): Ab1Trace {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 128) {
    throw ab1Error('AB1 文件过短', 'AB1 file is too short');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = decodeAscii(bytes.subarray(0, 4));
  if (magic !== 'ABIF') {
    throw ab1Error('不是 AB1/ABIF 文件', 'Not an AB1/ABIF file');
  }

  const entryCount = view.getInt32(18, false);
  const dirOffset = view.getInt32(26, false);
  if (entryCount <= 0 || entryCount > 10000 || dirOffset <= 0 || dirOffset + entryCount * 28 > bytes.length) {
    throw ab1Error('AB1 目录损坏', 'AB1 directory is corrupted');
  }

  const entries: AbifEntry[] = [];
  for (let i = 0; i < entryCount; i += 1) {
    const entryOffset = dirOffset + i * 28;
    entries.push({
      name: decodeAscii(bytes.subarray(entryOffset, entryOffset + 4)),
      number: view.getInt32(entryOffset + 4, false),
      type: view.getInt16(entryOffset + 8, false),
      elementSize: view.getInt16(entryOffset + 10, false),
      count: view.getInt32(entryOffset + 12, false),
      dataSize: view.getInt32(entryOffset + 16, false),
      dataOffset: view.getInt32(entryOffset + 20, false),
      entryOffset,
    });
  }

  const find = (name: string, number = 1): AbifEntry | undefined =>
    entries.find((entry) => entry.name === name && entry.number === number) ??
    entries.find((entry) => entry.name === name);

  const entryBytes = (entry: AbifEntry): Uint8Array => {
    if (entry.dataSize <= 0) {
      return new Uint8Array(0);
    }
    if (entry.dataSize <= 4) {
      return bytes.subarray(entry.entryOffset + 20, entry.entryOffset + 20 + entry.dataSize);
    }
    const start = Math.max(0, entry.dataOffset);
    const end = Math.min(bytes.length, start + entry.dataSize);
    return bytes.subarray(start, end);
  };

  const readString = (name: string): string => {
    const entry = find(name);
    return entry === undefined ? '' : decodeAbifString(entryBytes(entry));
  };

  const readU16 = (name: string, number = 1): number[] => {
    const entry = find(name, number);
    if (entry === undefined) {
      return [];
    }
    const raw = entryBytes(entry);
    const out: number[] = [];
    for (let offset = 0; offset + 1 < raw.length; offset += 2) {
      out.push((raw[offset] << 8) | raw[offset + 1]);
    }
    return out;
  };

  const basesEntry = find('PBAS') ?? find('BASE');
  if (basesEntry === undefined) {
    throw ab1Error('AB1 缺少碱基序列', 'AB1 file has no base sequence');
  }
  const bases = decodeAscii(entryBytes(basesEntry)).replace(/[^ACGTNacgtn]/g, '').toUpperCase();
  if (bases.length === 0) {
    throw ab1Error('AB1 碱基序列为空', 'AB1 base sequence is empty');
  }

  const qualitiesEntry = find('PCON');
  const qualityRaw = qualitiesEntry === undefined ? [] : Array.from(entryBytes(qualitiesEntry));
  const qualities = bases.split('').map((_, index) => qualityRaw[index] ?? 0);

  const peaks = readU16('PLOC').slice(0, bases.length);
  while (peaks.length < bases.length) {
    peaks.push(peaks.length === 0 ? 0 : peaks[peaks.length - 1] + 1);
  }

  const rawChannels = [9, 10, 11, 12].map((number) => readU16('DATA', number));
  const scanCount = rawChannels.reduce((max, channel) => Math.max(max, channel.length), 0);

  // 通道 → 碱基：在峰位置投票，避免不同染料组合下颜色错位
  const votes: Record<string, number[]> = {
    A: [0, 0, 0, 0],
    C: [0, 0, 0, 0],
    G: [0, 0, 0, 0],
    T: [0, 0, 0, 0],
  };
  for (let index = 0; index < bases.length; index += 1) {
    const base = bases[index];
    if (votes[base] === undefined) {
      continue;
    }
    const peak = peaks[index];
    let bestChannel = -1;
    let bestValue = -1;
    for (let channel = 0; channel < 4; channel += 1) {
      const value = rawChannels[channel][peak] ?? 0;
      if (value > bestValue) {
        bestValue = value;
        bestChannel = channel;
      }
    }
    if (bestChannel >= 0) {
      votes[base][bestChannel] += 1;
    }
  }

  const used = new Set<number>();
  const assign = (base: string): number => {
    let best = -1;
    let bestVotes = -1;
    for (let channel = 0; channel < 4; channel += 1) {
      if (used.has(channel)) {
        continue;
      }
      if (votes[base][channel] > bestVotes) {
        bestVotes = votes[base][channel];
        best = channel;
      }
    }
    if (best < 0) {
      best = [0, 1, 2, 3].find((channel) => !used.has(channel)) ?? 0;
    }
    used.add(best);
    return best;
  };

  const channelFor = {
    A: assign('A'),
    C: assign('C'),
    G: assign('G'),
    T: assign('T'),
  };

  const empty = (): number[] => new Array(scanCount).fill(0);
  return {
    name: readString('SMPL') || readString('APFN') || 'Sanger read',
    bases,
    qualities,
    peaks,
    channels: {
      A: rawChannels[channelFor.A] ?? empty(),
      C: rawChannels[channelFor.C] ?? empty(),
      G: rawChannels[channelFor.G] ?? empty(),
      T: rawChannels[channelFor.T] ?? empty(),
    },
    scanCount,
  };
}

export default parseAb1;
