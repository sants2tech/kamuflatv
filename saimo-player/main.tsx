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

  const close = useCallback(() => {
    setGuideOpen(false);
    setIsOpen(false);
    setChannel(null);
  }, []);

  const open = useCallback(({ channel: next, channels: list }: OpenPayload) => {
    const safeList = Array.isArray(list) ? list : [next];
    setChannels(safeList);
    setChannel(next);
    setGuideOpen(false);
    setIsOpen(true);
    registerChannels(safeList);
  }, []);

  useEffect(() => {
    const api: PlayerApi = { open, close };
    window.KamuflaSaimoPlayer = api;
    window.dispatchEvent(new CustomEvent('kamufla:saimo-ready'));
    return () => { if (window.KamuflaSaimoPlayer === api) delete window.KamuflaSaimoPlayer; };
  }, [open, close]);

  const currentIndex = useMemo(() => channels.findIndex(item => item.id === channel?.id), [channels, channel]);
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
        onOpenGuide={() => setGuideOpen(true)}
        onNextChannel={() => changeChannel(1)}
        onPrevChannel={() => changeChannel(-1)}
      />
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
