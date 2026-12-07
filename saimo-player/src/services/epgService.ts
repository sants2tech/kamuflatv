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
/**
 * EPG publicado pela lista Saimo. O arquivo central já contém os horários
 * compilados; guia.txt associa o nome do canal ao slug do Guia de TV ou código
 * do MeuGuia. Mantemos cache em memória para não baixar a grade por canal.
 */
const SAIMO_CHANNELS_BASE = 'https://canais-saimo.pages.dev/';
type SaimoCentral = {
  g?: Record<string, Array<[number, number, string, string?]>>;
  m?: Record<string, Array<[number, number, string, string?]>>;
};
type SaimoTables = { meuguia: Record<string,string>; guiadetv: Record<string,string> };
let saimoPromise: Promise<{ central: SaimoCentral; tables: SaimoTables } | null> | null = null;

async function loadSaimoGuide() {
  if (saimoPromise) return saimoPromise;
  saimoPromise = (async () => {
    try {
      const [centralResult, tablesResult] = await Promise.allSettled([
        fetch(SAIMO_CHANNELS_BASE + 'epg.json', { cache: 'no-cache', signal: AbortSignal.timeout(30000) }),
        fetch(SAIMO_CHANNELS_BASE + 'guia.txt', { cache: 'no-cache', signal: AbortSignal.timeout(30000) }),
      ]);
      if (centralResult.status !== 'fulfilled' || !centralResult.value.ok) {
        throw new Error('EPG central Saimo indisponível: ' + (centralResult.status === 'fulfilled' ? centralResult.value.status : String(centralResult.reason)));
      }
      const central = await centralResult.value.json() as SaimoCentral;
      if (!central || typeof central !== 'object' || (!central.g && !central.m)) throw new Error('Formato do EPG Saimo inválido');
      const tables: SaimoTables = { meuguia: {}, guiadetv: {} };
      if (tablesResult.status === 'fulfilled' && tablesResult.value.ok) {
        const text = await tablesResult.value.text();
        for (const line of text.split(/\r?\n/)) {
          if (!line.trim() || line.trimStart().startsWith('#')) continue;
          const [kind, channelName = '', value = ''] = line.split('\t').map(part => part.trim());
          if (!channelName || !value) continue;
          if (kind === 'meuguia') tables.meuguia[normalise(channelName)] = value;
          if (kind === 'guiadetv') tables.guiadetv[normalise(channelName)] = value;
        }
      } else {
        console.warn('[EPG Saimo] guia.txt não foi acessível; tentando chaves derivadas dos nomes.');
      }
      console.info('[EPG Saimo] Central carregada', {
        guiadetv: Object.keys(central.g || {}).length,
        meuguia: Object.keys(central.m || {}).length,
        mapeamentosGuia: Object.keys(tables.guiadetv).length,
        mapeamentosMeuGuia: Object.keys(tables.meuguia).length,
      });
      return { central, tables };
    } catch (error) {
      console.error('[EPG Saimo] Falha ao carregar fontes:', error);
      saimoPromise = null;
      return null;
    }
  })();
  return saimoPromise;
}
function saimoPrograms(rows: Array<[number, number, string, string?]> | undefined, channelId: string, description: boolean): Program[] {
  if (!Array.isArray(rows)) return [];
  return rows.map(([start, stop, title, extra], index) => {
    const startTime = new Date(Number(start) * 1000);
    const endTime = new Date(Number(stop) * 1000);
    if (!Number.isFinite(startTime.getTime()) || !Number.isFinite(endTime.getTime()) || endTime <= startTime || !title) return null;
    return {
      id: channelId + '-saimo-' + start + '-' + index,
      title: String(title),
      description: description ? String(extra || '') : '',
      startTime,
      endTime,
      category: description ? undefined : String(extra || '') || undefined,
    } satisfies Program;
  }).filter((program): program is Program => !!program);
}

async function getSaimoPrograms(channel: Channel): Promise<Program[]> {
  const loaded = await loadSaimoGuide();
  if (!loaded) return [];
  const originalName = String(channel.name || '').replace(/\s*\((?:s\d+|ot|rk|b\d+|alt)\)\s*$/i, '');
  const names = [...new Set([normalise(originalName), normalise(channel.name)])].filter(Boolean);
  const slugify = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const candidates = (value: string | undefined, name: string) => {
    const values = [value || '', (value || '').trim().replace(/\/$/, '')];
    const clean = values[1];
    const last = clean.split('/').filter(Boolean).pop() || clean;
    values.push(last, last.replace(/\.html?$/i, ''), slugify(name));
    return [...new Set(values.map(v => v.trim()).filter(Boolean))];
  };
  // Segue o comportamento do Saimo: a chave pode ser URL completa ou slug.
  for (const name of names) {
    const value = loaded.tables.guiadetv[name];
    for (const candidate of candidates(value, originalName)) {
      const programs = saimoPrograms(loaded.central.g?.[candidate], channel.id, true);
      if (programs.length) return programs;
    }
  }
  for (const name of names) {
    const value = loaded.tables.meuguia[name];
    for (const candidate of candidates(value, originalName)) {
      const programs = saimoPrograms(loaded.central.m?.[candidate], channel.id, false);
      if (programs.length) return programs;
    }
  }
  // Também tenta o slug natural quando a tabela não traz uma linha específica.
  for (const candidate of candidates('', originalName)) {
    const programs = saimoPrograms(loaded.central.g?.[candidate], channel.id, true);
    if (programs.length) return programs;
    const meuguia = saimoPrograms(loaded.central.m?.[candidate], channel.id, false);
    if (meuguia.length) return meuguia;
  }
  return [];
}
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
  if (!channels.length) return false;

  loading = (async () => {
    const changed = new Set<string>();
    // Primeiro carrega a fonte central Saimo uma única vez e preenche a grade
    // sem esperar consultas Xtream individuais de centenas de canais.
    await Promise.all(channels.map(async (channel) => {
      try {
        const programs = await getSaimoPrograms(channel);
        cache.set(key(channel.id), programs);
        if (programs.length) changed.add(key(channel.id));
      } catch (error) {
        console.warn('[EPG] Falha ao mapear canal Saimo:', channel.name, error);
        cache.set(key(channel.id), []);
      }
    }));

    // A grade já pode ser exibida: ausência de dados vira "Sem programação",
    // nunca um estado infinito de carregamento.
    ready = true;
    emit(changed);

    // Xtream é apenas complemento para canais sem programação Saimo.
    // Roda em segundo plano para não bloquear a abertura da grade.
    const getEPG = window.KamuflaTVBridge?.getEPG;
    if (getEPG) {
      let cursor = 0;
      const workers = Array.from({ length: Math.min(6, channels.length) }, async () => {
        while (cursor < channels.length) {
          const channel = channels[cursor++];
          if ((cache.get(key(channel.id)) || []).length) continue;
          try {
            const result = await Promise.race([
              getEPG(channel.id),
              new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 10000)),
            ]);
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
            if (programs.length) {
              cache.set(key(channel.id), programs);
              emit(new Set([key(channel.id)]));
            }
          } catch (error) {
            console.warn('[EPG] Fallback Xtream indisponível para:', channel.name, error);
          }
        }
      });
      void Promise.all(workers);
    }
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
