import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crown,
  Globe,
  Link2,
  Lock,
  LogOut,
  MessageSquare,
  Play,
  Send,
  Settings,
  UserMinus,
  Users,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  ChatMessage,
  GameSettings,
  MAX_ROOM_CAPACITY,
  MIN_ROOM_CAPACITY,
  WorldRoomSnapshot,
  getCharacterDefinition,
} from '../shared/worldTypes';
import { AudioDock } from './AudioDock';
import { ForestBackdrop } from './ForestBackdrop';

interface RoomLobbyProps {
  world: WorldRoomSnapshot;
  playerId: string;
  chatMessages: ChatMessage[];
  settings: GameSettings;
  error: string | null;
  onClearError: () => void;
  onSettingsChange: (next: GameSettings) => void;
  onSetReady: (ready: boolean) => void;
  onUpdateRoomSettings: (patch: {
    roomName?: string;
    description?: string;
    maxPlayers?: number;
    isPublic?: boolean;
  }) => void;
  onKickPlayer: (targetPlayerId: string) => void;
  onSendChat: (text: string) => void;
  onStartGame: () => void;
  onLeave: () => void;
}

export const RoomLobby: React.FC<RoomLobbyProps> = ({
  world,
  playerId,
  chatMessages,
  settings,
  error,
  onClearError,
  onSettingsChange,
  onSetReady,
  onUpdateRoomSettings,
  onKickPlayer,
  onSendChat,
  onStartGame,
  onLeave,
}) => {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [chatText, setChatText] = useState('');
  const [hostModalOpen, setHostModalOpen] = useState(false);

  const [editName, setEditName] = useState(world.name);
  const [editDesc, setEditDesc] = useState(world.description);
  const [editMax, setEditMax] = useState(world.maxPlayers);
  const [editPublic, setEditPublic] = useState(world.isPublic);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const isHost = world.hostId === playerId;
  const me = world.players.find((p) => p.id === playerId);
  const myReady = Boolean(me?.isReady);
  const readyCount = world.players.filter((p) => p.isReady || p.isHost).length;

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chatMessages]);

  useEffect(() => {
    if (hostModalOpen) {
      setEditName(world.name);
      setEditDesc(world.description);
      setEditMax(world.maxPlayers);
      setEditPublic(world.isPublic);
    }
  }, [hostModalOpen, world.name, world.description, world.maxPlayers, world.isPublic]);

  const handleCopyCode = () => {
    navigator.clipboard?.writeText(world.code).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleCopyShareLink = () => {
    const url = `${window.location.origin}?room=${world.code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = chatText.trim();
    if (!cleaned) return;
    onSendChat(cleaned);
    setChatText('');
  };

  const handleSaveHostSettings = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateRoomSettings({
      roomName: editName.trim() || world.name,
      description: editDesc.trim(),
      maxPlayers: editMax,
      isPublic: editPublic,
    });
    setHostModalOpen(false);
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col">
      <ForestBackdrop scrim="deep" />

      <div className="relative z-10 flex-1 scroll-panel">
        <div className="w-full max-w-5xl mx-auto p-4 sm:p-8 space-y-5">
          {/* Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onLeave}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#0c1812]/92 hover:bg-rose-950/70 border border-white/12 hover:border-rose-500/35 text-sm font-medium text-slate-200 hover:text-rose-200 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Leave Room</span>
            </button>

            <div className="flex items-center gap-2">
              {isHost && (
                <button
                  type="button"
                  onClick={() => setHostModalOpen(true)}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#0c1812]/92 hover:bg-[#14271d] border border-white/12 text-xs sm:text-sm font-medium text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-amber-300" />
                  <span>Manage</span>
                </button>
              )}
              <AudioDock settings={settings} onChange={onSettingsChange} compact />
            </div>
          </div>

          {/* Room Identity Banner */}
          <div className="rounded-2xl bg-[#0a150f]/95 border border-white/14 p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
            <div className="space-y-2 min-w-0">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-300">
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-300">
                  {world.isPublic ? (
                    <>
                      <Globe className="w-3.5 h-3.5" />
                      Public Room
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5 text-amber-300" />
                      <span className="text-amber-300">Private Room</span>
                    </>
                  )}
                </span>
                <span aria-hidden="true">·</span>
                <span>Host: {world.hostName}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-num">
                  {world.players.length}/{world.maxPlayers} explorers
                </span>
              </div>

              <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-white tracking-tight break-words">
                {world.name}
              </h1>

              {world.description && (
                <p className="text-sm text-slate-300 max-w-2xl leading-relaxed">
                  {world.description}
                </p>
              )}
            </div>

            {/* Invite Code & Share Link */}
            <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2.5 shrink-0">
              <div className="flex items-center gap-2 rounded-xl bg-[#060d09] border border-white/12 px-3.5 py-2">
                <div className="mr-2">
                  <div className="text-[11px] text-slate-400 leading-none">Invite Code</div>
                  <div className="font-mono-num text-lg font-bold tracking-[0.16em] text-amber-300 mt-1">
                    {world.code}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="min-h-[38px] px-3 rounded-lg bg-[#122219] hover:bg-[#1a3325] border border-white/12 text-xs font-semibold text-white flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedCode ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              <button
                type="button"
                onClick={handleCopyShareLink}
                className="min-h-[38px] px-3.5 rounded-lg bg-[#0e1b14] hover:bg-[#15291e] border border-white/12 text-xs font-medium text-slate-200 flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Invite Link Copied</span>
                  </>
                ) : (
                  <>
                    <Link2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Copy Invite Link</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2.5 rounded-xl bg-rose-950/90 border border-rose-500/40 px-4 py-3 text-sm text-rose-200">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="flex-1">{error}</span>
              <button
                type="button"
                onClick={onClearError}
                className="text-xs font-semibold text-rose-300 hover:text-white cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Main Grid: Connected Players + Lobby Chat */}
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 items-stretch">
            {/* Players List (3 cols) */}
            <div className="lg:col-span-3 rounded-2xl bg-[#0a150f]/95 border border-white/12 flex flex-col overflow-hidden">
              <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-emerald-400" />
                  <h2 className="font-display font-bold text-base text-white">Explorers</h2>
                </div>
                <span className="font-mono-num text-xs text-slate-300">
                  {readyCount}/{world.players.length} ready
                </span>
              </div>

              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1 content-start">
                {world.players.map((p) => {
                  const char = getCharacterDefinition(p.characterId);
                  const isMe = p.id === playerId;
                  const pIsHost = p.id === world.hostId || Boolean(p.isHost);
                  const pReady = Boolean(p.isReady) || pIsHost;
                  return (
                    <div
                      key={p.id}
                      className="rounded-xl bg-[#07100b] border border-white/10 p-3.5 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-10 h-10 rounded-xl flex items-center justify-center font-display font-bold text-sm text-white shrink-0 border border-white/15"
                          style={{ backgroundColor: `${p.color}38` }}
                        >
                          {p.name.slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-sm font-semibold text-white truncate">
                              {p.name}
                            </span>
                            {isMe && <span className="text-[11px] text-slate-400 shrink-0">(You)</span>}
                            {pIsHost && (
                              <Crown className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-label="Host" />
                            )}
                          </div>
                          <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5 truncate">
                            <span className="truncate">{char.name}</span>
                            <span aria-hidden="true">·</span>
                            <span className={pReady ? 'text-emerald-300 font-medium' : 'text-amber-200/85'}>
                              {pIsHost ? 'Host' : pReady ? 'Ready' : 'Preparing'}
                            </span>
                          </div>
                        </div>
                      </div>

                      {isHost && !isMe && (
                        <button
                          type="button"
                          onClick={() => onKickPlayer(p.id)}
                          title={`Remove ${p.name}`}
                          aria-label={`Remove ${p.name}`}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-950/60 transition-colors cursor-pointer shrink-0"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Action Bar */}
              <div className="p-4 sm:p-5 border-t border-white/10 bg-[#07100b] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                {!isHost ? (
                  <>
                    <button
                      type="button"
                      onClick={() => onSetReady(!myReady)}
                      className={`min-h-[48px] px-6 rounded-xl font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        myReady
                          ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/50 hover:bg-emerald-500/30'
                          : 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      }`}
                    >
                      <Check className="w-4 h-4" />
                      <span>{myReady ? 'Ready' : 'Mark Ready'}</span>
                    </button>
                    <p className="text-xs text-slate-300 text-center sm:text-right">
                      Waiting for <span className="text-white font-semibold">{world.hostName}</span> to start the game.
                    </p>
                  </>
                ) : (
                  <>
                    <div className="text-xs text-slate-300">
                      Room ID: <span className="font-mono-num text-slate-200">{world.id}</span>
                    </div>
                    <button
                      type="button"
                      onClick={onStartGame}
                      className="min-h-[48px] px-7 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors shadow-lg whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>Start Game</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* Lobby Chat (2 cols) */}
            <div className="lg:col-span-2 rounded-2xl bg-[#0a150f]/95 border border-white/12 flex flex-col overflow-hidden min-h-[280px] max-h-[460px]">
              <div className="px-5 py-4 border-b border-white/10 flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-emerald-400" />
                <h2 className="font-display font-bold text-base text-white">Lobby Chat</h2>
              </div>

              <div className="flex-1 scroll-panel p-4 space-y-2.5 text-xs sm:text-sm">
                {chatMessages.map((m) => (
                  <div key={m.id} className="leading-relaxed break-words">
                    {m.system ? (
                      <span className="text-emerald-300/90 italic">{m.text}</span>
                    ) : (
                      <>
                        <span className="font-semibold" style={{ color: m.senderColor }}>
                          {m.senderName}:{' '}
                        </span>
                        <span className="text-slate-100">{m.text}</span>
                      </>
                    )}
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>

              <form onSubmit={handleChatSubmit} className="p-3 border-t border-white/10 bg-[#060d09] flex gap-2">
                <input
                  type="text"
                  maxLength={140}
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder="Say hello to the group..."
                  className="flex-1 min-h-[42px] rounded-xl bg-[#0a150f] border border-white/12 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                />
                <button
                  type="submit"
                  aria-label="Send message"
                  className="min-h-[42px] px-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          </div>
        </div>
      </div>

      {/* Host Manage Room Modal */}
      {hostModalOpen && isHost && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
          <form
            onSubmit={handleSaveHostSettings}
            className="w-full max-w-md rounded-2xl bg-[#0a150f] border border-white/15 shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
              <h3 className="font-display text-lg font-bold text-white">Room Settings</h3>
              <button
                type="button"
                onClick={() => setHostModalOpen(false)}
                aria-label="Close room settings"
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-200">Room Name</span>
                <input
                  type="text"
                  maxLength={42}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl bg-[#050b07] border border-white/15 px-3.5 text-sm text-white focus:outline-none focus:border-emerald-400"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-slate-200">Description</span>
                <textarea
                  rows={2}
                  maxLength={140}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full rounded-xl bg-[#050b07] border border-white/15 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-emerald-400 resize-none"
                />
              </label>

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                  <span>Player Capacity</span>
                  <span className="font-mono-num text-emerald-300">{editMax} Explorers</span>
                </div>
                <input
                  type="range"
                  min={Math.max(MIN_ROOM_CAPACITY, world.players.length)}
                  max={MAX_ROOM_CAPACITY}
                  step={1}
                  value={editMax}
                  onChange={(e) => setEditMax(Number(e.target.value))}
                  className="w-full forest-slider"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#050b07] border border-white/12">
                <button
                  type="button"
                  onClick={() => setEditPublic(true)}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    editPublic ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Public
                </button>
                <button
                  type="button"
                  onClick={() => setEditPublic(false)}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                    !editPublic ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Private
                </button>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-white/10 bg-[#060d09] flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setHostModalOpen(false)}
                className="min-h-[42px] px-4 rounded-xl bg-[#0f1d16] hover:bg-[#172c21] text-sm font-medium text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[42px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-sm cursor-pointer"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
