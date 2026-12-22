import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Trees,
  Users,
  AlertCircle,
} from 'lucide-react';
import { PublicRoomSummary } from '../shared/worldTypes';
import { ForestBackdrop } from './ForestBackdrop';

type RoomFilter = 'all' | 'available' | 'full';

interface RoomBrowserProps {
  connected: boolean;
  rooms: PublicRoomSummary[];
  totalOnline: number;
  loading: boolean;
  error: string | null;
  onClearError: () => void;
  onBack: () => void;
  onRefresh: () => void;
  onCreatePublic: () => void;
  onCreatePrivate: () => void;
  onJoinRoom: (roomId: string) => void;
  onJoinByCode: (code: string) => void;
}

export const RoomBrowser: React.FC<RoomBrowserProps> = ({
  connected,
  rooms,
  totalOnline,
  loading,
  error,
  onClearError,
  onBack,
  onRefresh,
  onCreatePublic,
  onCreatePrivate,
  onJoinRoom,
  onJoinByCode,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<RoomFilter>('all');
  const [inviteCode, setInviteCode] = useState('');

  const filteredRooms = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rooms.filter((room) => {
      if (filter === 'available' && room.isFull) return false;
      if (filter === 'full' && !room.isFull) return false;
      if (!q) return true;
      return (
        room.name.toLowerCase().includes(q) ||
        room.hostName.toLowerCase().includes(q) ||
        room.description.toLowerCase().includes(q) ||
        room.code.toLowerCase().includes(q)
      );
    });
  }, [rooms, search, filter]);

  const handleCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = inviteCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean.length < 4) return;
    onClearError();
    onJoinByCode(clean);
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col">
      <ForestBackdrop scrim="deep" />

      <div className="relative z-10 flex-1 scroll-panel">
        <div className="w-full max-w-5xl mx-auto p-4 sm:p-8 space-y-6">
          {/* Header Row */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={onBack}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#0c1812]/90 hover:bg-[#14271d] border border-white/12 text-sm font-medium text-slate-200 hover:text-white flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Menu</span>
              </button>

              <div className="min-w-0">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight truncate">
                  Public Rooms
                </h1>
                <p className="text-xs text-slate-300 font-mono-num">
                  {rooms.length} {rooms.length === 1 ? 'room' : 'rooms'} open · {totalOnline} exploring
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="min-h-[42px] px-3.5 rounded-xl bg-[#0c1812]/90 hover:bg-[#14271d] border border-white/12 text-xs sm:text-sm font-medium text-slate-200 flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">Refresh</span>
              </button>

              <button
                type="button"
                onClick={onCreatePublic}
                className="min-h-[42px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-xs sm:text-sm flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Create Room</span>
              </button>
            </div>
          </div>

          {/* Join by Invite Code Strip */}
          <form
            onSubmit={handleCodeSubmit}
            className="rounded-2xl bg-[#0a150f]/95 border border-white/12 p-4 flex flex-col sm:flex-row sm:items-center gap-3"
          >
            <div className="flex items-center gap-2.5 text-sm text-slate-200 shrink-0">
              <KeyRound className="w-4 h-4 text-amber-300" />
              <span className="font-medium">Have an invite code?</span>
            </div>
            <div className="flex-1 flex gap-2">
              <input
                type="text"
                maxLength={8}
                value={inviteCode}
                onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                placeholder="Enter 6-character code (e.g. K7M4P9)"
                className="flex-1 min-h-[42px] rounded-xl bg-[#050b07] border border-white/15 px-3.5 font-mono-num text-sm tracking-widest uppercase text-white placeholder:text-slate-500 placeholder:tracking-normal placeholder:font-sans focus:outline-none focus:border-amber-400"
              />
              <button
                type="submit"
                disabled={!connected || inviteCode.trim().length < 4}
                className="min-h-[42px] px-5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:opacity-45 text-slate-950 font-display font-bold text-sm flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Join</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </form>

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

          {/* Search & Filter Controls */}
          <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search rooms by name, host, or description..."
                className="w-full min-h-[44px] rounded-xl bg-[#0a150f]/95 border border-white/12 pl-10 pr-4 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
              />
            </div>

            <div className="flex items-center gap-1 p-1 rounded-xl bg-[#0a150f]/95 border border-white/12 self-start sm:self-auto">
              {(['all', 'available', 'full'] as RoomFilter[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilter(f)}
                  className={`min-h-[36px] px-3.5 rounded-lg text-xs font-semibold capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filter === f
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {/* Room Grid or Clean Empty State */}
          {filteredRooms.length === 0 ? (
            <div className="rounded-2xl bg-[#0a150f]/92 border border-white/12 px-6 py-14 text-center space-y-4">
              <div className="w-12 h-12 mx-auto rounded-xl bg-emerald-500/12 border border-emerald-400/25 flex items-center justify-center text-emerald-300">
                <Trees className="w-6 h-6" />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h2 className="font-display text-xl font-bold text-white">
                  {rooms.length === 0 ? 'No public rooms active right now' : 'No rooms match your search'}
                </h2>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {rooms.length === 0
                    ? 'Be the first to open a forest gathering. Start a public room so other explorers can join you.'
                    : 'Try clearing your search or switching the availability filter.'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                {rooms.length === 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={onCreatePublic}
                      className="min-h-[44px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-sm flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Globe className="w-4 h-4" />
                      <span>Create Public Room</span>
                    </button>
                    <button
                      type="button"
                      onClick={onCreatePrivate}
                      className="min-h-[44px] px-5 rounded-xl bg-[#0f1f17] hover:bg-[#162d22] border border-white/14 text-slate-100 font-semibold text-sm flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <KeyRound className="w-4 h-4 text-amber-300" />
                      <span>Create Private Room</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setSearch('');
                      setFilter('all');
                    }}
                    className="min-h-[42px] px-5 rounded-xl bg-[#0f1f17] hover:bg-[#162d22] border border-white/14 text-slate-100 font-semibold text-sm cursor-pointer"
                  >
                    Clear Filters
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredRooms.map((room) => (
                <div
                  key={room.id}
                  className="rounded-2xl bg-[#0a150f]/95 border border-white/12 hover:border-emerald-400/35 p-5 flex flex-col justify-between gap-4 transition-colors"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="font-display text-lg font-bold text-white leading-snug break-words">
                        {room.name}
                      </h3>
                      <span className="font-mono-num text-xs text-slate-400 shrink-0 pt-1">
                        {room.code}
                      </span>
                    </div>

                    {/* Clean unboxed metadata */}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-300">
                      <span>Host: {room.hostName}</span>
                      <span aria-hidden="true">·</span>
                      <span className={room.status === 'in_game' ? 'text-amber-300' : 'text-emerald-300'}>
                        {room.status === 'in_game' ? 'In Forest' : 'Waiting in Lobby'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>Public</span>
                    </div>

                    {room.description && (
                      <p className="text-xs text-slate-400 leading-relaxed line-clamp-2">
                        {room.description}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-4 pt-3 border-t border-white/10">
                    <div className="flex items-center gap-2 text-xs text-slate-200 font-mono-num">
                      <Users className="w-4 h-4 text-emerald-400" />
                      <span>
                        {room.playerCount} / {room.maxPlayers}
                      </span>
                      <span className="font-sans text-slate-400">
                        {room.isFull ? 'Full' : 'Open'}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={!connected || room.isFull}
                      onClick={() => onJoinRoom(room.id)}
                      className="min-h-[40px] px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-white/10 disabled:text-slate-400 text-slate-950 font-display font-bold text-xs sm:text-sm flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <span>
                        {room.isFull
                          ? 'Room Full'
                          : room.status === 'in_game'
                            ? 'Enter Forest'
                            : 'Join Lobby'}
                      </span>
                      {!room.isFull && <ArrowRight className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
