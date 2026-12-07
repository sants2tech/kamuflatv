/** Tabelas oficiais do EPG Saimo, lidas de guia.txt. */
import { normalise } from './nomes';
export interface TabelasGuia {
  meuguia: Record<string,string>;
  guiadetv: Record<string,string>;
  alias: Record<string,string>;
  feeds: string[];
  pluto: string;
}
export const TABELAS_VAZIAS: TabelasGuia = { meuguia:{}, guiadetv:{}, alias:{}, feeds:[], pluto:'' };
const httpOuHttps = (url:string) => /^https?:\\/\\//i.test(url);
export function lerGuia(texto:string): TabelasGuia {
  const t:TabelasGuia = { meuguia:{}, guiadetv:{}, alias:{}, feeds:[], pluto:'' };
  for (const bruta of texto.split('\\n')) {
    const linha=bruta.replace(/\\r$/,'');
    if (!linha.trim() || linha.trimStart().startsWith('#')) continue;
    const [tipo,chave='',valor='']=linha.split('\\t').map(c=>c.trim());
    if (!valor) continue;
    switch(tipo) {
      case 'meuguia': t.meuguia[normalise(chave)]=valor; break;
      case 'guiadetv': t.guiadetv[normalise(chave)]=valor; break;
      case 'alias': t.alias[normalise(chave)]=normalise(valor); break;
      case 'feed': if(httpOuHttps(valor)) t.feeds.push(valor); break;
      case 'pluto': if(httpOuHttps(valor) && !t.pluto) t.pluto=valor; break;
    }
  }
  return t;
}
