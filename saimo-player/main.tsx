import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { VideoPlayer } from './src/components/VideoPlayer';
import { ProgramGuide } from './src/components/ProgramGuide';
import { registerChannels } from './src/services/epgService';
// Reconstruir o bundle após alinhar o EPG ao mapeamento oficial do Saimo.
import type { Channel } from './src/types/channel';
import './src/components/VideoPlayer.css';
import './src/components/ProgramGuide.css';
import './src/components/ProgramInfo.css';
import './src/components/AvisoApp.css';
import './src/components/logo-carregando.css';
import './player-shell.css';

type OpenPayload = { channel: Channel; channels: Channel[] };
type PlayerApi = { open: (payload: OpenPayload) => void; close: () => void };
declare global {
  interface Window {
    KamuflaSaimoPlayer?: PlayerApi;
    KamuflaTVBridge?: { getEPG?: (id: string) => Promise<{ programs?: Array<{ start?: string | number; stop?: string | number; title?: string; desc?: string; description?: string; category?: string; thumbnail?: string }> } | null> };
    playChannelById?: (id: string, name?: string) => void;
  }
}

function SaimoShell() {
  const [channel, setChannel] = useState<Channel | null>(null);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [channelsPanelOpen, setChannelsPanelOpen] = useState(false);
  const [channelSearch, setChannelSearch] = useState('');

  const close = useCallback(() => {
    setGuideOpen(false);
    setChannelsPanelOpen(false);
    setChannelSearch('');
    setIsOpen(false);
    setChannel(null);
  }, []);

  const open = useCallback(({ channel: next, channels: list }: OpenPayload) => {
    const safeList = Array.isArray(list) ? list : [next];
    setChannels(safeList);
    setChannel(next);
    setGuideOpen(false);
    setChannelsPanelOpen(false);
    setChannelSearch('');
    setIsOpen(true);
    registerChannels(safeList);
  }, []);

  useEffect(() => {
    const api: PlayerApi = { open, close };
    window.KamuflaSaimoPlayer = api;
    window.dispatchEvent(new CustomEvent('kamufla:saimo-ready'));
    return () => { if (window.KamuflaSaimoPlayer === api) delete window.KamuflaSaimoPlayer; };
  }, [open, close]);

  // O root só captura ponteiro enquanto o player está aberto; fechado, o site
  // continua recebendo normalmente os cliques e toques.
  useEffect(() => {
    const root = document.getElementById('saimoPlayerRoot');
    root?.classList.toggle('kamufla-player-active', isOpen);
    return () => root?.classList.remove('kamufla-player-active');
  }, [isOpen]);

  // Atalhos globais do player: funcionam mesmo quando o foco está no vídeo.
  useEffect(() => {
    if (!isOpen) return;
    const handlePlayerKeys = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;

      const key = event.key.toLowerCase();
      if (key === 'escape') {
        event.preventDefault();
        if (guideOpen) setGuideOpen(false);
        else if (channelsPanelOpen) setChannelsPanelOpen(false);
        else close();
      } else if (key === 'g') {
        event.preventDefault();
        setGuideOpen(false);
        setChannelsPanelOpen(value => !value);
      } else if (key === 'e') {
        event.preventDefault();
        setChannelsPanelOpen(false);
        setGuideOpen(value => !value);
      } else if (key === 'arrowdown') {
        event.preventDefault();
        changeChannel(1);
      } else if (key === 'arrowup') {
        event.preventDefault();
        changeChannel(-1);
      }
    };
    document.addEventListener('keydown', handlePlayerKeys);
    return () => document.removeEventListener('keydown', handlePlayerKeys);
  }, [isOpen, guideOpen, channelsPanelOpen, close, changeChannel]);

  const currentIndex = useMemo(() => channels.findIndex(item => item.id === channel?.id), [channels, channel]);
  const filteredChannels = useMemo(() => {
    const term = channelSearch.trim().toLocaleLowerCase('pt-BR');
    return term ? channels.filter(item => item.name.toLocaleLowerCase('pt-BR').includes(term)) : channels;
  }, [channels, channelSearch]);

  const changeChannel = useCallback((delta: number) => {
    if (!channels.length) return;
    const next = channels[(Math.max(0, currentIndex) + delta + channels.length) % channels.length];
    if (next) window.playChannelById?.(next.id, next.name);
  }, [channels, currentIndex]);

  if (!isOpen || !channel) return null;
  return (
    <div className="saimo-shell" role="dialog" aria-label="Player ao vivo KamuflaTV">
      <VideoPlayer
        channel={channel}
        channelNumber={Math.max(0, currentIndex) + 1}
        isTheaterMode={false}
        onOpenGuide={() => { setChannelsPanelOpen(false); setGuideOpen(true); }}
        isChannelsPanelOpen={channelsPanelOpen}
        onToggleChannelsPanel={() => { setGuideOpen(false); setChannelsPanelOpen(value => !value); }}
        onNextChannel={() => changeChannel(1)}
        onPrevChannel={() => changeChannel(-1)}
      />
      {channelsPanelOpen && (
        <aside className="saimo-channel-panel" aria-label="Lista de canais">
          <div className="saimo-channel-panel-head">
            <div><strong>Canais ao vivo</strong><span>{filteredChannels.length} de {channels.length} canais</span></div>
            <button type="button" onClick={() => setChannelsPanelOpen(false)} aria-label="Fechar lista de canais">×</button>
          </div>
          <input className="saimo-channel-search" type="search" value={channelSearch} onChange={event => setChannelSearch(event.target.value)} placeholder="Buscar canal..." aria-label="Buscar canal" />
          <div className="saimo-channel-list">
            {filteredChannels.length ? filteredChannels.map((item, index) => (
              <button key={item.id} type="button" className={`saimo-channel-item${item.id === channel.id ? ' active' : ''}`} onClick={() => { setChannelsPanelOpen(false); window.playChannelById?.(item.id, item.name); }}>
                <span className="saimo-channel-number">{String(channels.indexOf(item) + 1).padStart(2, '0')}</span>
                {item.logo ? <img src={item.logo} alt="" loading="lazy" onError={event => { event.currentTarget.style.visibility = 'hidden'; }} /> : <span className="saimo-channel-placeholder">TV</span>}
                <span className="saimo-channel-label">{item.name}</span>
                {item.id === channel.id && <span className="saimo-channel-live">NO AR</span>}
              </button>
            )) : <p className="saimo-channel-empty">Nenhum canal encontrado.</p>}
          </div>
        </aside>
      )}
      <button className="saimo-shell-close" type="button" aria-label="Fechar player" title="Fechar player" onClick={close}>×</button>
      <ProgramGuide
        channels={channels}
        currentChannel={channel}
        isOpen={guideOpen}
        onClose={() => setGuideOpen(false)}
        onSelectChannel={(selected) => window.playChannelById?.(selected.id, selected.name)}
      />
    </div>
  );
}

const rootElement = document.getElementById('saimoPlayerRoot');
if (rootElement) createRoot(rootElement).render(<SaimoShell />);
