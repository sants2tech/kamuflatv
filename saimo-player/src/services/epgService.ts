import type { Channel } from '../types/channel';
import type { ChannelEPG, CurrentProgram, Program } from '../types/epg';
import { normalise } from '../utils/nomes';
import { lerGuia, TABELAS_VAZIAS } from '../utils/guiaTabelas';
import EpgWorker from '../workers/epgWorker?worker&inline';

type Listener = (changed: ReadonlySet<string>) => void;
type WorkerProgramme = { title:string; category?:string; start:number; stop:number; poster?:string; episode?:string; description?:string };
type WorkerMessage = { type:'partial'|'done'|'error'; grade?:Record<string,WorkerProgramme[]>; message?:string };
const SAIMO_BASE='https://canais-saimo.pages.dev/';
const cache=new Map<string,Program[]>();
const listeners=new Set<Listener>();
let channels:Channel[]=[];
let ready=false;
let loading:Promise<boolean>|null=null;
let worker:Worker|null=null;
let saimoPromise:Promise<{central:string;tabelas:ReturnType<typeof lerGuia>}|null>|null=null;
const key=(id:string)=>normalise(String(id||'').replace(/-/g,' '));
function emit(ids:ReadonlySet<string>){ for(const fn of listeners){try{fn(ids)}catch(e){console.error('[EPG] listener falhou',e)}}}
async function loadSaimo(){
  if(saimoPromise) return saimoPromise;
  saimoPromise=(async()=>{
    try {
      const [central,tabela]=await Promise.all([
        fetch(SAIMO_BASE+'epg.json',{cache:'no-cache',signal:AbortSignal.timeout(30000)}),
        fetch(SAIMO_BASE+'guia.txt',{cache:'no-cache',signal:AbortSignal.timeout(30000)}).catch(()=>null),
      ]);
      if(!central.ok) throw new Error('epg.json HTTP '+central.status);
      const data=await central.json();
      if(!data || !data.g || !data.m) throw new Error('Formato do EPG central inválido');
      const texto=tabela?.ok ? await tabela.text() : '';
      const tabelas=lerGuia(texto);
      console.info('[EPG Saimo] fontes carregadas',{guiadetv:Object.keys(tabelas.guiadetv).length,meuguia:Object.keys(tabelas.meuguia).length,aliases:Object.keys(tabelas.alias).length,feeds:tabelas.feeds.length,pluto:!!tabelas.pluto,centralG:Object.keys(data.g).length,centralM:Object.keys(data.m).length});
      return {central:SAIMO_BASE+'epg.json',tabelas};
    } catch(e){ console.error('[EPG Saimo] erro ao carregar fontes',e); saimoPromise=null; return null; }
  })();
  return saimoPromise;
}
function converter(name:string,id:string,rows:WorkerProgramme[]):Program[]{
  return rows.filter(p=>p && Number.isFinite(p.start) && Number.isFinite(p.stop) && p.stop>p.start && !!p.title)
    .map((p,i)=>({id:id+'-saimo-'+p.start+'-'+i,title:String(p.title),description:String(p.description||''),category:p.category||undefined,thumbnail:p.poster||undefined,startTime:new Date(p.start),endTime:new Date(p.stop)}));
}
function aplicar(grade:Record<string,WorkerProgramme[]>){
  const changed=new Set<string>();
  for(const [name,rows] of Object.entries(grade)){
    const channel=channels.find(c=>normalise(c.name)===normalise(name));
    if(!channel) continue;
    const id=key(channel.id);
    const programs=converter(name,channel.id,rows);
    cache.set(id,programs);
    if(programs.length) changed.add(id);
  }
  if(changed.size) emit(changed);
}
export function registerChannels(list:Channel[]){
  channels=Array.isArray(list)?list:[];
  ready=false;
  worker?.terminate(); worker=null; loading=null;
  void fetchRealEPG();
}
export function onEPGUpdate(fn:Listener):()=>void{listeners.add(fn);return()=>listeners.delete(fn)}
export function isEPGReady(){return ready}
export function epgKey(id:string){return key(id)}
export async function fetchRealEPG():Promise<boolean>{
  if(ready) return true;
  if(loading) return loading;
  if(!channels.length) return false;
  loading=(async()=>{
    const loaded=await loadSaimo();
    if(!loaded){ready=true;emit(new Set());return true;}
    try{
      worker=new EpgWorker();
      await new Promise<void>(resolve=>{
        const active=worker!;
        active.onmessage=(event:MessageEvent<WorkerMessage>)=>{
          const data=event.data;
          if(data.grade) aplicar(data.grade);
          if(data.type==='done'||data.type==='error'){
            if(data.type==='error') console.error('[EPG Saimo] worker:',data.message);
            ready=true; emit(new Set()); active.terminate(); if(worker===active) worker=null; resolve();
          }
        };
        active.onerror=(event)=>{console.error('[EPG Saimo] worker falhou',event.message);ready=true;emit(new Set());active.terminate();if(worker===active)worker=null;resolve();};
        active.postMessage({names:channels.map(c=>c.name),origin:'',tabelas:loaded.tabelas,central:loaded.central});
      });
      return true;
    }catch(e){console.error('[EPG Saimo] não foi possível iniciar o worker',e);ready=true;emit(new Set());return true;}
  })().finally(()=>{loading=null});
  return loading;
}
export function getChannelEPG(id:string):ChannelEPG{return {channelId:id,programs:cache.get(key(id))||[]}}
export function getCurrentProgram(id:string):CurrentProgram|null{
  const list=cache.get(key(id))||[],now=Date.now();
  const index=list.findIndex(p=>p.startTime.getTime()<=now&&p.endTime.getTime()>now);
  const current=index>=0?list[index]:null;
  const next=index>=0?list[index+1]||null:list.find(p=>p.startTime.getTime()>now)||null;
  const progress=current?Math.max(0,Math.min(100,((now-current.startTime.getTime())/(current.endTime.getTime()-current.startTime.getTime()))*100)):0;
  return {current,next,progress};
}
export async function getCurrentProgramAsync(id:string):Promise<CurrentProgram|null>{await fetchRealEPG();return getCurrentProgram(id)}
export function firstEndingAfter(programs:Program[],timestamp:number):number{
  let low=0,high=programs.length;
  while(low<high){const mid=(low+high)>>>1;if(programs[mid].endTime.getTime()<=timestamp)low=mid+1;else high=mid;}
  return low;
}
