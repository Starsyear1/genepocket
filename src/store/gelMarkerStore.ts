/**
 * 电泳 Marker 设置。
 *
 * 用户在设置里维护自己的 Marker（名称 + 条带大小），酶切电泳模拟图
 * 使用「当前 Marker」作为 ladder 泳道。
 *
 * 持久化：localStorage 同步键 `gp.gelMarkers.v1`（轻量偏好，不走 IndexedDB）。
 */
import { create } from 'zustand';

import { GEL_LADDER_1KB } from '../core/gel';

export interface GelMarker {
  id: string;
  name: string;
  /** 条带大小（bp），降序存储 */
  bands: number[];
  /** 内置 Marker 不允许删除 */
  builtin?: boolean;
}

export interface GelMarkerState {
  markers: GelMarker[];
  /** 当前用于电泳图的 Marker id */
  selectedId: string;
  /** 新 Marker，返回 id；名称为空或条带为空时返回 null */
  addMarker: (name: string, bands: readonly number[]) => string | null;
  updateMarker: (id: string, patch: { name?: string; bands?: readonly number[] }) => void;
  removeMarker: (id: string) => void;
  selectMarker: (id: string) => void;
}

const KEY = 'gp.gelMarkers.v1';

const BUILTIN_ID = 'ladder-1kb';

const DEFAULT_MARKERS: GelMarker[] = [
  {
    id: BUILTIN_ID,
    name: '1 kb DNA Ladder',
    bands: [...GEL_LADDER_1KB],
    builtin: true,
  },
];

/** 规范条带：正整数、去重、降序、最多 30 条 */
export function normalizeBands(bands: readonly number[]): number[] {
  return Array.from(
    new Set(
      bands
        .filter((value) => Number.isFinite(value))
        .map((value) => Math.round(value))
        .filter((value) => value > 0 && value <= 100000),
    ),
  )
    .sort((a, b) => b - a)
    .slice(0, 30);
}

function sanitizeMarkers(value: unknown): GelMarker[] {
  if (!Array.isArray(value)) {
    return DEFAULT_MARKERS;
  }
  const out: GelMarker[] = [];
  for (const item of value) {
    if (item === null || typeof item !== 'object') {
      continue;
    }
    const raw = item as Partial<GelMarker>;
    if (typeof raw.id !== 'string' || typeof raw.name !== 'string') {
      continue;
    }
    const bands = normalizeBands(Array.isArray(raw.bands) ? raw.bands : []);
    if (raw.name.trim() === '' || bands.length === 0) {
      continue;
    }
    out.push({
      id: raw.id,
      name: raw.name.trim(),
      bands,
      builtin: raw.builtin === true,
    });
  }
  // 内置 Marker 缺失时补回
  if (!out.some((marker) => marker.id === BUILTIN_ID)) {
    out.unshift({ ...DEFAULT_MARKERS[0], bands: [...DEFAULT_MARKERS[0].bands] });
  }
  return out;
}

interface Persisted {
  markers: GelMarker[];
  selectedId: string;
}

function load(): Persisted {
  if (typeof window === 'undefined') {
    return { markers: DEFAULT_MARKERS, selectedId: BUILTIN_ID };
  }
  try {
    const raw = window.localStorage.getItem(KEY);
    if (raw === null) {
      return { markers: DEFAULT_MARKERS, selectedId: BUILTIN_ID };
    }
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    const markers = sanitizeMarkers(parsed.markers);
    const selectedId =
      typeof parsed.selectedId === 'string' &&
      markers.some((marker) => marker.id === parsed.selectedId)
        ? parsed.selectedId
        : markers[0].id;
    return { markers, selectedId };
  } catch {
    return { markers: DEFAULT_MARKERS, selectedId: BUILTIN_ID };
  }
}

function save(state: Persisted): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // 配额满 / 隐私模式：偏好保存失败不影响功能
  }
}

function nextId(markers: readonly GelMarker[]): string {
  let index = markers.length + 1;
  while (markers.some((marker) => marker.id === `marker-${index}`)) {
    index += 1;
  }
  return `marker-${index}`;
}

export const useGelMarkerStore = create<GelMarkerState>((set, get) => ({
  ...load(),

  addMarker: (name, bands) => {
    const trimmed = name.trim();
    const normalized = normalizeBands(bands);
    if (trimmed === '' || normalized.length === 0) {
      return null;
    }
    const markers = get().markers;
    const id = nextId(markers);
    set({
      markers: [...markers, { id, name: trimmed, bands: normalized }],
      selectedId: id,
    });
    return id;
  },

  updateMarker: (id, patch) => {
    set((state) => ({
      markers: state.markers.map((marker) => {
        if (marker.id !== id) {
          return marker;
        }
        const name = patch.name === undefined ? marker.name : patch.name.trim();
        const bands =
          patch.bands === undefined ? marker.bands : normalizeBands(patch.bands);
        return { ...marker, name: name === '' ? marker.name : name, bands };
      }),
    }));
  },

  removeMarker: (id) => {
    set((state) => {
      const target = state.markers.find((marker) => marker.id === id);
      if (target === undefined || target.builtin === true) {
        return state;
      }
      const markers = state.markers.filter((marker) => marker.id !== id);
      return {
        markers,
        selectedId: state.selectedId === id ? markers[0].id : state.selectedId,
      };
    });
  },

  selectMarker: (id) => {
    if (get().markers.some((marker) => marker.id === id)) {
      set({ selectedId: id });
    }
  },
}));

// 订阅持久化
useGelMarkerStore.subscribe((state) => {
  save({ markers: state.markers, selectedId: state.selectedId });
});

export default useGelMarkerStore;
