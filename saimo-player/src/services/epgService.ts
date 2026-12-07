import type { Channel } from '../types/channel';
import type { ChannelEPG, CurrentProgram, Program } from '../types/epg';
import { normalise } from '../utils/nomes';

type Listener = (changed: ReadonlySet<string>) => void;
type Bridge = {
  getEPG?: (id: string) => Promise<{ programs?: Array<{ start?: string | number; stop?: string | number; title?: string; desc?: string; description?: string; category?: string; thumbnail?: string }> } | null>;
};
declare global { interface Window { KamuflaTVBridge?: Bridge } }

const cache = new Map<string, Program[]>();
const listeners = new Set<Listener>();
let channels: Channel[] = [];
let ready = false;
let loading: Promise<boolean> | null = null;

function key(id: string): string { return normalise(String(id || '').replace(/-/g, ' ')); }
function toDate(value: string | number | undefined): Date {
  if (typeof value === 'number') return new Date(Math.abs(value) < 1e12 ? value * 1000 : value);
  const raw = String(value ?? '').trim();
  if (/^\d{14}(?:\s*[+-]\d{4})?$/.test(raw)) {
    const m = raw.match(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})(?:\s*([+-])(\d{2})(\d{2}))?$/);
    if (m) {
      const utc = Date.UTC(+m[1], +m[2]-1, +m[3], +m[4], +m[5], +m[6]);
      const offset = m[7] ? (+m[8]*60 + +m[9]) * (m[7] === '+' ? 1 : -1) : 0;
      return new Date(utc - offset * 60000);
    }
  }
  return new Date(raw);
}
function emit(changed: ReadonlySet<string>) { listeners.forEach(fn => { try { fn(changed); } catch {} }); }

export function registerChannels(list: Channel[]) {
  channels = Array.isArray(list) ? list : [];
  ready = false;
  void fetchRealEPG();
}
export function onEPGUpdate(fn: Listener): () => void { listeners.add(fn); return () => listeners.delete(fn); }
export function isEPGReady(): boolean { return ready; }
export function epgKey(id: string): string { return key(id); }

export async function fetchRealEPG(): Promise<boolean> {
  if (ready) return true;
  if (loading) return loading;
  const getEPG = window.KamuflaTVBridge?.getEPG;
  if (!getEPG || !channels.length) return false;
  loading = (async () => {
    let cursor = 0;
    const changed = new Set<string>();
    const workers = Array.from({ length: Math.min(8, channels.length) }, async () => {
      while (cursor < channels.length) {
        const channel = channels[cursor++];
        try {
          const result = await getEPG(channel.id);
          const programs = (result?.programs || []).map((raw, index) => {
            const startTime = toDate(raw.start), endTime = toDate(raw.stop);
            if (!Number.isFinite(startTime.getTime()) || !Number.isFinite(endTime.getTime()) || endTime <= startTime) return null;
            return {
              id: channel.id + '-' + startTime.getTime() + '-' + index,
              title: String(raw.title || 'Programa'),
              description: String(raw.description || raw.desc || ''),
              startTime, endTime,
              category: raw.category || undefined,
              thumbnail: raw.thumbnail || undefined,
            } satisfies Program;
          }).filter((p): p is Program => !!p);
          cache.set(key(channel.id), programs);
          changed.add(key(channel.id));
        } catch {}
      }
    });
    await Promise.all(workers);
    ready = true;
    emit(changed);
    return true;
  })().finally(() => { loading = null; });
  return loading;
}
export function getChannelEPG(id: string): ChannelEPG {
  return { channelId: id, programs: cache.get(key(id)) || [] };
}
export function getCurrentProgram(id: string): CurrentProgram | null {
  const list = cache.get(key(id)) || [];
  const now = Date.now();
  const index = list.findIndex(p => p.startTime.getTime() <= now && p.endTime.getTime() > now);
  const current = index >= 0 ? list[index] : null;
  const next = index >= 0 ? list[index + 1] || null : list.find(p => p.startTime.getTime() > now) || null;
  const progress = current ? Math.max(0, Math.min(100, ((now-current.startTime.getTime())/(current.endTime.getTime()-current.startTime.getTime()))*100)) : 0;
  return { current, next, progress };
}
export async function getCurrentProgramAsync(id: string): Promise<CurrentProgram | null> {
  await fetchRealEPG();
  return getCurrentProgram(id);
}
export function firstEndingAfter(programs: Program[], timestamp: number): number {
  let low = 0, high = programs.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (programs[mid].endTime.getTime() <= timestamp) low = mid + 1;
    else high = mid;
  }
  return low;
}
