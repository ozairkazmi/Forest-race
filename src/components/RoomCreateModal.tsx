import React, { useState } from 'react';
import { Globe, Lock, Users, ArrowLeft, ArrowRight, Crown, AlertCircle } from 'lucide-react';
import {
  DEFAULT_ROOM_CAPACITY,
  MAX_ROOM_CAPACITY,
  MIN_ROOM_CAPACITY,
} from '../shared/worldTypes';
import { ForestBackdrop } from './ForestBackdrop';

const CAPACITY_PRESETS = [8, 16, 24, 32, 50];

interface RoomCreateModalProps {
  initialMode: 'public' | 'private';
  connected: boolean;
  hostName: string;
  hostColor: string;
  error: string | null;
  onClearError: () => void;
  onBack: () => void;
  onSubmit: (opts: {
    isPublic: boolean;
    roomName: string;
    description: string;
    maxPlayers: number;
  }) => void;
}

export const RoomCreateModal: React.FC<RoomCreateModalProps> = ({
  initialMode,
  connected,
  hostName,
  hostColor,
  error,
  onClearError,
  onBack,
  onSubmit,
}) => {
  const [isPublic, setIsPublic] = useState(initialMode === 'public');
  const [roomName, setRoomName] = useState(
    initialMode === 'public' ? `${hostName}'s Woodland` : `${hostName}'s Gathering`,
  );
  const [description, setDescription] = useState('');
  const [maxPlayers, setMaxPlayers] = useState(DEFAULT_ROOM_CAPACITY);

  const handleModeSwitch = (pub: boolean) => {
    setIsPublic(pub);
    onClearError();
    if (!roomName.trim() || roomName === `${hostName}'s Woodland` || roomName === `${hostName}'s Gathering`) {
      setRoomName(pub ? `${hostName}'s Woodland` : `${hostName}'s Gathering`);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomName.trim() || (isPublic ? `${hostName}'s Woodland` : `${hostName}'s Gathering`);
    onSubmit({
      isPublic,
      roomName: cleaned,
      description: description.trim(),
      maxPlayers,
    });
  };

  return (
    <div className="fixed inset-0 z-20 flex flex-col">
      <ForestBackdrop scrim="deep" />

      <div className="relative z-10 flex-1 scroll-panel p-4 sm:p-8 flex flex-col items-center">
        <div className="w-full max-w-2xl my-auto">
          {/* Top navigation */}
          <div className="flex items-center justify-between gap-4 mb-5">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#0c1812]/90 hover:bg-[#14271d] border border-white/12 text-sm font-medium text-slate-200 hover:text-white flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>

            <div className="flex items-center gap-2 text-xs text-slate-300">
              <Crown className="w-3.5 h-3.5 text-amber-300" />
              <span>Host:</span>
              <span className="font-semibold text-white truncate max-w-[140px]">{hostName}</span>
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: hostColor }}
                aria-hidden="true"
              />
            </div>
          </div>

          <form
            onSubmit={handleSubmit}
            className="rounded-2xl bg-[#0a150f]/95 border border-white/14 shadow-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="px-6 sm:px-8 pt-7 pb-5 border-b border-white/10">
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight">
                {isPublic ? 'Create Public Room' : 'Create Private Room'}
              </h1>
              <p className="text-sm text-slate-300 mt-1.5 leading-relaxed">
                {isPublic
                  ? 'Visible in the public room browser so explorers from anywhere can join your forest.'
                  : 'Protected with a unique invitation code so only friends you invite can join.'}
              </p>
            </div>

            <div className="p-6 sm:p-8 space-y-6">
              {/* Public / Private toggle */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => handleModeSwitch(true)}
                  className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                    isPublic
                      ? 'bg-emerald-500/16 border-emerald-400/60 text-white'
                      : 'bg-[#07100b] border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center gap-2 font-display font-bold text-sm">
                    <Globe className={`w-4 h-4 ${isPublic ? 'text-emerald-300' : 'text-slate-400'}`} />
                    <span>Public Room</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 leading-snug">
                    Listed live in the room browser. Anyone can discover and join.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => handleModeSwitch(false)}
                  className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                    !isPublic
                      ? 'bg-amber-500/15 border-amber-400/60 text-white'
                      : 'bg-[#07100b] border-white/10 text-slate-300 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center gap-2 font-display font-bold text-sm">
                    <Lock className={`w-4 h-4 ${!isPublic ? 'text-amber-300' : 'text-slate-400'}`} />
                    <span>Private Room</span>
                  </div>
                  <p className="text-xs text-slate-400 mt-1 leading-snug">
                    Hidden from the public list. Auto-generates an invitation code.
                  </p>
                </button>
              </div>

              {/* Room Name */}
              <label className="block space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                  <span>Room Name</span>
                  <span className="font-mono-num text-slate-400">{roomName.length}/42</span>
                </div>
                <input
                  type="text"
                  maxLength={42}
                  required
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder="e.g. Sunset Ridge Campfire"
                  className="w-full min-h-[46px] rounded-xl bg-[#050b07] border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
                />
              </label>

              {/* Optional description */}
              <label className="block space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-200">
                  <span>Room Description <span className="font-normal text-slate-400">(optional)</span></span>
                  <span className="font-mono-num text-slate-400">{description.length}/140</span>
                </div>
                <textarea
                  rows={2}
                  maxLength={140}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Share what kind of walk, drive, or hidden landmark tour you have planned..."
                  className="w-full rounded-xl bg-[#050b07] border border-white/15 px-4 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400 resize-none"
                />
              </label>

              {/* Configurable player capacity */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                    <Users className="w-4 h-4 text-emerald-400" />
                    <span>Player Capacity</span>
                  </div>
                  <span className="font-mono-num text-sm font-bold text-emerald-300">
                    {maxPlayers} Explorers
                  </span>
                </div>

                <input
                  type="range"
                  min={MIN_ROOM_CAPACITY}
                  max={MAX_ROOM_CAPACITY}
                  step={1}
                  value={maxPlayers}
                  onChange={(e) => setMaxPlayers(Number(e.target.value))}
                  className="w-full forest-slider"
                />

                <div className="flex items-center gap-2 flex-wrap">
                  {CAPACITY_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setMaxPlayers(preset)}
                      className={`min-h-[36px] px-3.5 rounded-lg text-xs font-mono-num font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        maxPlayers === preset
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-[#07100b] text-slate-300 border-white/12 hover:border-white/30 hover:text-white'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                  <span className="text-xs text-slate-400 ml-auto">
                    Range: {MIN_ROOM_CAPACITY}–{MAX_ROOM_CAPACITY}
                  </span>
                </div>
              </div>

              {/* Room details summary (unboxed metadata) */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 border-t border-white/10 pt-4">
                <span>{isPublic ? 'Open join permission' : 'Invite code required'}</span>
                <span aria-hidden="true">·</span>
                <span>Unique ID &amp; code generated automatically</span>
                <span aria-hidden="true">·</span>
                <span>Opens in room lobby before entering the forest</span>
              </div>

              {error && (
                <div className="flex items-start gap-2.5 rounded-xl bg-rose-950/85 border border-rose-500/40 px-4 py-3 text-xs text-rose-200">
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <span className="flex-1">{error}</span>
                </div>
              )}

              {/* Submit */}
              <div className="flex flex-col-reverse sm:flex-row gap-3 pt-1">
                <button
                  type="button"
                  onClick={onBack}
                  className="min-h-[48px] px-6 rounded-xl bg-[#0f1d16] hover:bg-[#172c21] border border-white/12 text-sm font-semibold text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={!connected}
                  className={`flex-1 min-h-[48px] px-6 rounded-xl font-display font-bold text-sm sm:text-base flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer ${
                    isPublic
                      ? 'bg-emerald-500 hover:bg-emerald-400 text-slate-950'
                      : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
                  }`}
                >
                  <span>{isPublic ? 'Create Public Room' : 'Create Private Room'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
