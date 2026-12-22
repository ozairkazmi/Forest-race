import React, { useState } from 'react';
import {
  Trees,
  Globe,
  Lock,
  Search,
  KeyRound,
  Settings,
  LogOut,
  Wifi,
  WifiOff,
  AlertCircle,
  ArrowRight,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  CharacterId,
  EXPLORER_COLORS,
  GameSettings,
  getCharacterDefinition,
} from '../shared/worldTypes';
import { AudioDock } from './AudioDock';
import { ForestBackdrop } from './ForestBackdrop';

interface MainMenuProps {
  connected: boolean;
  playerName: string;
  playerColor: string;
  selectedCharacterId: CharacterId;
  initialInviteCode: string;
  publicRoomCount: number;
  totalOnline: number;
  settings: GameSettings;
  error: string | null;
  notice: string | null;
  onClearError: () => void;
  onClearNotice: () => void;
  onSettingsChange: (next: GameSettings) => void;
  onNameChange: (name: string) => void;
  onColorChange: (color: string) => void;
  onOpenCharacterRoom: () => void;
  onOpenCreatePublic: () => void;
  onOpenCreatePrivate: () => void;
  onOpenBrowser: () => void;
  onJoinPrivate: (code: string) => void;
  onOpenSettings: () => void;
  onExit: () => void;
}

export const MainMenu: React.FC<MainMenuProps> = ({
  connected,
  playerName,
  playerColor,
  selectedCharacterId,
  initialInviteCode,
  publicRoomCount,
  totalOnline,
  settings,
  error,
  notice,
  onClearError,
  onClearNotice,
  onSettingsChange,
  onNameChange,
  onColorChange,
  onOpenCharacterRoom,
  onOpenCreatePublic,
  onOpenCreatePrivate,
  onOpenBrowser,
  onJoinPrivate,
  onOpenSettings,
  onExit,
}) => {
  const [inviteCode, setInviteCode] = useState(initialInviteCode);
  const selectedChar = getCharacterDefinition(selectedCharacterId);

  const handleJoinCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleaned.length < 4) return;
    onClearError();
    onJoinPrivate(cleaned);
  };

  return (
    <div className="fixed inset-0 z-10 flex flex-col">
      <ForestBackdrop scrim="medium" />

      <div className="relative z-10 flex-1 scroll-panel flex flex-col">
        {/* Top Bar (minimal, 3 clean zones) */}
        <header className="w-full max-w-6xl mx-auto px-4 sm:px-8 pt-5 pb-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 shrink-0">
            <Trees className="w-5 h-5 text-emerald-400" />
            <span className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap">
              Forest Race
            </span>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs text-slate-300 font-mono-num">
            {connected ? (
              <>
                <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                <span>
                  {publicRoomCount} {publicRoomCount === 1 ? 'room' : 'rooms'} · {totalOnline} exploring
                </span>
              </>
            ) : (
              <>
                <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                <span className="font-sans text-amber-200">Connecting...</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <AudioDock settings={settings} onChange={onSettingsChange} compact />
          </div>
        </header>

        {/* Main Content Grid */}
        <main className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-6 sm:py-10 my-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left Hero & Primary Room Actions (7 cols) */}
          <div className="lg:col-span-7 space-y-6">
            <div className="space-y-3">
              <p className="text-xs sm:text-sm font-medium text-emerald-300 tracking-wide">
                Open-World Multiplayer Exploration
              </p>
              <h1 className="font-display text-[clamp(2.4rem,5.5vw,4.25rem)] font-extrabold tracking-tight leading-[1.03] text-white text-balance drop-shadow-md">
                Wander deep into a living forest together
              </h1>
              <p className="text-sm sm:text-base text-slate-200 max-w-xl leading-relaxed">
                Roam ancient cedar valleys, coastal cliffs, and woodland streams with friends or new explorers. No racing tracks, no timers — just open discovery.
              </p>
            </div>

            {/* Alerts */}
            {notice && (
              <div className="flex items-start gap-2.5 rounded-xl bg-amber-950/85 border border-amber-500/40 px-4 py-3 text-xs sm:text-sm text-amber-100">
                <AlertCircle className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                <span className="flex-1">{notice}</span>
                <button
                  type="button"
                  onClick={onClearNotice}
                  className="text-xs font-semibold text-amber-200 hover:text-white cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2.5 rounded-xl bg-rose-950/90 border border-rose-500/40 px-4 py-3 text-xs sm:text-sm text-rose-100">
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span className="flex-1">{error}</span>
                <button
                  type="button"
                  onClick={onClearError}
                  className="text-xs font-semibold text-rose-200 hover:text-white cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            {/* Primary Multiplayer Room Entry Actions */}
            <div className="space-y-3 max-w-xl">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  disabled={!connected}
                  onClick={onOpenCreatePublic}
                  className="min-h-[54px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-display font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors shadow-xl whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Globe className="w-5 h-5" />
                  <span>Create Public Room</span>
                </button>

                <button
                  type="button"
                  disabled={!connected}
                  onClick={onOpenCreatePrivate}
                  className="min-h-[54px] px-5 rounded-xl bg-[#0e1e15]/95 hover:bg-[#172e21] border border-amber-400/45 disabled:opacity-50 text-amber-200 font-display font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Lock className="w-4 h-4 text-amber-300" />
                  <span>Create Private Room</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onOpenBrowser}
                className="w-full min-h-[50px] px-5 rounded-xl bg-[#0c1912]/95 hover:bg-[#14271d] border border-white/15 hover:border-emerald-400/40 text-white font-semibold text-sm flex items-center justify-between gap-3 transition-colors cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Search className="w-4 h-4 text-emerald-400" />
                  <span>Browse Public Rooms</span>
                </span>
                <span className="flex items-center gap-2 text-xs text-slate-300 font-mono-num">
                  <Users className="w-3.5 h-3.5 text-slate-400" />
                  <span>{publicRoomCount} open</span>
                  <ArrowRight className="w-4 h-4 text-emerald-400" />
                </span>
              </button>

              {/* Join by invitation code */}
              <form
                onSubmit={handleJoinCodeSubmit}
                className="rounded-xl bg-[#0a150f]/92 border border-white/12 p-2.5 flex items-center gap-2"
              >
                <KeyRound className="w-4 h-4 text-amber-300 ml-2 shrink-0" />
                <input
                  type="text"
                  maxLength={8}
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                  placeholder="Enter invite code to join friends..."
                  className="flex-1 min-w-0 min-h-[38px] bg-transparent px-1 font-mono-num text-xs sm:text-sm tracking-widest uppercase text-white placeholder:text-slate-400 placeholder:tracking-normal placeholder:font-sans focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!connected || inviteCode.trim().length < 4}
                  className="min-h-[38px] px-4 rounded-lg bg-amber-400 hover:bg-amber-300 disabled:opacity-40 text-slate-950 font-display font-bold text-xs sm:text-sm flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Join</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </div>

          {/* Right Explorer Identity Card (5 cols) */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-[#0a150f]/95 border border-white/14 p-5 sm:p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between gap-2 pb-4 border-b border-white/10">
                <h2 className="font-display font-bold text-base text-white">Your Explorer</h2>
                <span className="text-xs text-slate-400 md:hidden font-mono-num">
                  {connected ? `${publicRoomCount} rooms · ${totalOnline} online` : 'Connecting'}
                </span>
              </div>

              {/* Name input */}
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-slate-300">Display Name</span>
                <input
                  type="text"
                  maxLength={18}
                  value={playerName}
                  onChange={(e) => onNameChange(e.target.value)}
                  placeholder="Enter your explorer name"
                  className="w-full min-h-[44px] rounded-xl bg-[#050b07] border border-white/14 px-3.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </label>

              {/* Color swatches */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-300">Nameplate Color</div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  {EXPLORER_COLORS.map((c) => {
                    const active = playerColor === c.color;
                    return (
                      <button
                        key={c.color}
                        type="button"
                        title={c.label}
                        aria-label={c.label}
                        onClick={() => onColorChange(c.color)}
                        className={`w-7 h-7 rounded-full transition-transform cursor-pointer ${
                          active
                            ? 'ring-2 ring-white ring-offset-2 ring-offset-[#0a150f] scale-110'
                            : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: c.color }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Selected Character Room launcher */}
              <button
                type="button"
                onClick={onOpenCharacterRoom}
                className="w-full rounded-xl bg-[#0e1d15] hover:bg-[#14291e] border border-white/12 hover:border-emerald-400/45 p-3.5 flex items-center justify-between gap-3 transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border border-white/14"
                    style={{
                      backgroundColor: `${selectedChar.accentColor}26`,
                      color: selectedChar.accentColor,
                    }}
                  >
                    <UserCheck className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-[11px] text-slate-400 leading-none">Playable Character</div>
                    <div className="font-display font-bold text-sm text-white truncate mt-1">
                      {selectedChar.name}
                    </div>
                    <div className="text-xs text-slate-400 truncate">{selectedChar.role}</div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1 whitespace-nowrap shrink-0">
                  <span>Change</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </button>

              {/* Settings & Exit row */}
              <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-white/10">
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#0e1b14] hover:bg-[#16291f] border border-white/10 text-slate-200 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Settings className="w-4 h-4 text-slate-400" />
                  <span>Audio &amp; Settings</span>
                </button>

                <button
                  type="button"
                  onClick={onExit}
                  className="min-h-[42px] px-3.5 rounded-xl bg-[#0e1b14] hover:bg-rose-950/60 border border-white/10 hover:border-rose-500/30 text-slate-200 hover:text-rose-200 text-xs sm:text-sm font-medium flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <LogOut className="w-4 h-4 text-slate-400" />
                  <span>Exit</span>
                </button>
              </div>
            </div>
          </div>
        </main>
      </div>
    </div>
  );
};
