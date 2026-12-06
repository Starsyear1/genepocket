/**
 * Worker 客户端：Promise 化 + 请求 id + 5 s 超时 + 主线程降级。
 *
 * 降级策略（ARCHITECTURE §7.5 / T06 验收）：Worker 不可用、报错或超时，
 * 一律回落主线程同步计算并只 console.warn —— 用户永远拿到结果，只是慢一点。
 */
import { alignPair, type AlignOptions } from '../core/align';
import { findEnzymeSites } from '../core/enzymes';
import type {
  AlignResult,
  Enzyme,
  EnzymeSite,
  Topology,
  WorkerRequest,
  WorkerResponse,
} from '../types';

export const WORKER_TIMEOUT_MS = 5000;

interface PendingEntry {
  resolve: (value: WorkerResponse) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

let worker: Worker | null = null;
let workerFailed = false;
let nextRequestId = 1;
const pending = new Map<number, PendingEntry>();

function failAll(reason: string): void {
  for (const [, entry] of pending) {
    clearTimeout(entry.timer);
    entry.reject(new Error(reason));
  }
  pending.clear();
}

function getWorker(): Worker | null {
  if (worker !== null) {
    return worker;
  }
  if (workerFailed || typeof Worker === 'undefined') {
    return null;
  }
  try {
    worker = new Worker(new URL('./analysis.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<WorkerResponse>): void => {
      const entry = pending.get(ev.data.id);
      if (entry === undefined) {
        return;
      }
      pending.delete(ev.data.id);
      clearTimeout(entry.timer);
      entry.resolve(ev.data);
    };
    worker.onerror = (ev: ErrorEvent): void => {
      console.error('[gp:worker] runtime error', ev.message);
      failAll('worker-error');
      worker?.terminate();
      worker = null;
      workerFailed = true;
    };
    return worker;
  } catch (err) {
    console.warn('[gp:worker] unavailable, fallback to main thread', err);
    workerFailed = true;
    return null;
  }
}

function send(request: WorkerRequest, timeoutMs: number): Promise<WorkerResponse> {
  const w = getWorker();
  if (w === null) {
    return Promise.reject(new Error('worker-unavailable'));
  }
  return new Promise<WorkerResponse>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(request.id);
      // 超时的 Worker 状态不可信：直接销毁，下次重建
      w.terminate();
      worker = null;
      workerFailed = false;
      failAll('worker-timeout');
      reject(new Error('worker-timeout'));
    }, timeoutMs);
    pending.set(request.id, { resolve, reject, timer });
    w.postMessage(request);
  });
}

/** 请求 id 自增（模块级，保证同一 Worker 内唯一） */
function allocateId(): number {
  const id = nextRequestId;
  nextRequestId += 1;
  return id;
}

/**
 * 比对（自动降级）。返回 null = 未找到匹配区段。
 */
export async function alignInWorker(
  reference: string,
  query: string,
  topo: Topology,
  opts: Partial<AlignOptions> = {},
  timeoutMs: number = WORKER_TIMEOUT_MS,
): Promise<AlignResult | null> {
  try {
    const res = await send(
      {
        id: allocateId(),
        kind: 'align',
        payload: { reference, query, topo, opts: opts as unknown as Record<string, number | boolean> },
      },
      timeoutMs,
    );
    if (!res.ok) {
      throw new Error(res.error);
    }
    if (res.kind !== 'align') {
      throw new Error('unexpected-response');
    }
    return res.result;
  } catch (err) {
    console.warn('[gp:worker] align fallback to main thread', err);
    return alignPair(reference, query, topo, opts);
  }
}

/**
 * 大序列酶切扫描（自动降级）。返回 Map<酶名, 位点[]>。
 */
export async function largeEnzymeScanInWorker(
  seq: string,
  enzymes: readonly Enzyme[],
  topo: Topology,
  timeoutMs: number = WORKER_TIMEOUT_MS,
): Promise<Map<string, EnzymeSite[]>> {
  try {
    const res = await send(
      {
        id: allocateId(),
        kind: 'largeEnzymeScan',
        payload: { seq, enzymes: [...enzymes], topo },
      },
      timeoutMs,
    );
    if (!res.ok) {
      throw new Error(res.error);
    }
    if (res.kind !== 'largeEnzymeScan') {
      throw new Error('unexpected-response');
    }
    return new Map(res.result);
  } catch (err) {
    console.warn('[gp:worker] enzyme scan fallback to main thread', err);
    return findEnzymeSites(seq, enzymes, topo);
  }
}

/** 主动销毁 Worker（页面卸载时调用，避免后台占用） */
export function terminateAnalysisWorker(): void {
  failAll('worker-terminated');
  worker?.terminate();
  worker = null;
}
