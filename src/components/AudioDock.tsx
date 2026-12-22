import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX, Music, Waves, ChevronDown, ChevronUp, AlertCircle } from 'lucide-react';
import {
  AudioStatusSnapshot,
  FOREST_MUSIC_TRACKS,
  forestAudio,
} from '../game/audioManager';
import { GameSettings, MusicTrackId } from '../shared/worldTypes';

interface AudioDockProps {
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  compact?: boolean;
}

export const AudioDock: React.FC<AudioDockProps> = ({ settings, onChange, compact = false }) => {
  const [expanded, setExpanded] = useState(false);
  const [status, setStatus] = useState<AudioStatusSnapshot>(() => forestAudio.getStatus());

  useEffect(() => {
    return forestAudio.subscribe(setStatus);
  }, []);

  const toggleMusic = () => {
    forestAudio.unlock();
    onChange({ ...settings, musicEnabled: !settings.musicEnabled });
  };

  const selectTrack = (track: MusicTrackId) => {
    forestAudio.unlock();
    onChange({ ...settings, musicTrack: track, musicEnabled: true });
  };

  const isMutedAll = !settings.musicEnabled && settings.ambientVolume <= 0.01;
  const activeMeta = FOREST_MUSIC_TRACKS[settings.musicTrack];

  return (
    <div className="relative z-20">
      <div className="flex items-center gap-1.5 rounded-xl bg-[#0b1610]/92 border border-white/12 p-1 shadow-xl">
        <button
          type="button"
          onClick={toggleMusic}
          title={settings.musicEnabled ? 'Mute music' : 'Play forest music'}
          aria-label={settings.musicEnabled ? 'Mute music' : 'Play forest music'}
          className={`min-h-[38px] px-3 rounded-lg flex items-center gap-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            settings.musicEnabled
              ? 'bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30'
              : 'text-slate-300 hover:text-white hover:bg-white/8'
          }`}
        >
          {isMutedAll ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          {!compact && (
            <span>{settings.musicEnabled ? 'Music On' : 'Music Off'}</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            forestAudio.unlock();
            setExpanded((e) => !e);
          }}
          aria-expanded={expanded}
          className="min-h-[38px] px-2.5 rounded-lg text-xs font-medium text-slate-200 hover:text-white hover:bg-white/8 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Music className="w-3.5 h-3.5 text-amber-300" />
          <span className="hidden sm:inline truncate max-w-[130px]">
            {settings.musicTrack === 'instrumental' ? 'Acoustic Theme' : 'Vocal Song'}
          </span>
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {expanded && (
        <div className="absolute right-0 mt-2 w-72 sm:w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#0a140f] border border-white/15 shadow-2xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-sm font-display font-bold text-white">Forest Audio</span>
            <button
              type="button"
              onClick={toggleMusic}
              className="text-xs font-semibold text-emerald-300 hover:text-emerald-200 cursor-pointer"
            >
              {settings.musicEnabled ? 'Mute Music' : 'Enable Music'}
            </button>
          </div>

          {/* Two-track selector */}
          <div className="space-y-1.5">
            <div className="text-xs text-slate-300 font-medium">Music Track</div>
            <div className="grid grid-cols-1 gap-1.5">
              {(['instrumental', 'vocal'] as MusicTrackId[]).map((trackId) => {
                const meta = FOREST_MUSIC_TRACKS[trackId];
                const isSelected = settings.musicTrack === trackId;
                const unavailable = trackId === 'vocal' && !status.vocalAvailable;
                return (
                  <button
                    key={trackId}
                    type="button"
                    onClick={() => selectTrack(trackId)}
                    className={`w-full text-left px-3 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-emerald-500/18 border-emerald-400/50 text-white'
                        : 'bg-[#07100b] border-white/10 text-slate-300 hover:border-white/25 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">{meta.title}</span>
                      <span className="text-[11px] font-mono-num shrink-0 text-slate-400">
                        {unavailable ? 'Missing' : isSelected && settings.musicEnabled ? 'Active' : 'Select'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                      {meta.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>
            {settings.musicTrack === 'vocal' && !status.vocalAvailable && (
              <div className="flex items-start gap-2 rounded-lg bg-amber-950/60 border border-amber-500/35 px-3 py-2 text-[11px] text-amber-200 leading-snug">
                <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                <span>{FOREST_MUSIC_TRACKS.vocal.note}</span>
              </div>
            )}
          </div>

          {/* Independent Music Volume */}
          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-200">
              <span className="flex items-center gap-1.5 font-medium">
                <Music className="w-3.5 h-3.5 text-emerald-400" />
                Music Volume
              </span>
              <span className="font-mono-num text-emerald-300">
                {Math.round(settings.musicVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.musicVolume}
              onChange={(e) => {
                forestAudio.unlock();
                onChange({ ...settings, musicVolume: parseFloat(e.target.value) });
              }}
              className="w-full forest-slider"
            />
          </label>

          {/* Independent Forest Ambience Volume */}
          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-200">
              <span className="flex items-center gap-1.5 font-medium">
                <Waves className="w-3.5 h-3.5 text-sky-300" />
                Forest Ambience (Stream &amp; Birds)
              </span>
              <span className="font-mono-num text-emerald-300">
                {Math.round(settings.ambientVolume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={settings.ambientVolume}
              onChange={(e) => {
                forestAudio.unlock();
                onChange({ ...settings, ambientVolume: parseFloat(e.target.value) });
              }}
              className="w-full forest-slider"
            />
          </label>

          {!status.unlocked && (
            <div className="text-[11px] text-slate-400 leading-snug">
              Tap anywhere or toggle Music to start {activeMeta.title} and woodland ambience.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
