import React, { useEffect, useState } from 'react';
import {
  Volume2,
  Sliders,
  Monitor,
  Smartphone,
  Sun,
  X,
  Music,
  Waves,
  AlertCircle,
} from 'lucide-react';
import {
  AudioStatusSnapshot,
  FOREST_MUSIC_TRACKS,
  forestAudio,
} from '../game/audioManager';
import { AtmospherePreset, GameSettings, MusicTrackId } from '../shared/worldTypes';

interface SettingsModalProps {
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  onClose: () => void;
}

const ATMOSPHERE_OPTIONS: { id: AtmospherePreset; label: string }[] = [
  { id: 'morning', label: 'Morning Mist' },
  { id: 'noon', label: 'Sunlit Noon' },
  { id: 'golden', label: 'Golden Hour' },
  { id: 'twilight', label: 'Twilight' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onChange,
  onClose,
}) => {
  const [audioStatus, setAudioStatus] = useState<AudioStatusSnapshot>(() =>
    forestAudio.getStatus(),
  );

  useEffect(() => {
    return forestAudio.subscribe(setAudioStatus);
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-4">
      <div className="w-full max-w-lg max-h-[90vh] rounded-2xl bg-[#0a150f] border border-white/15 shadow-2xl flex flex-col overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-5 h-5 text-emerald-400" />
            <h2 className="font-display text-lg font-bold text-white">Audio &amp; World Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 scroll-panel p-6 space-y-6">
          {/* Music & Forest Ambience Section */}
          <div className="space-y-4 pb-5 border-b border-white/10">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-sm font-display font-bold text-white">
                <Music className="w-4 h-4 text-amber-300" />
                <span>Music &amp; Forest Audio</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  forestAudio.unlock();
                  onChange({ ...settings, musicEnabled: !settings.musicEnabled });
                }}
                className={`min-h-[34px] px-3.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  settings.musicEnabled
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-[#07100b] text-slate-300 border border-white/15'
                }`}
              >
                {settings.musicEnabled ? 'Music On' : 'Music Off'}
              </button>
            </div>

            {/* Two-track switcher */}
            <div className="grid grid-cols-1 gap-2">
              {(['instrumental', 'vocal'] as MusicTrackId[]).map((trackId) => {
                const meta = FOREST_MUSIC_TRACKS[trackId];
                const active = settings.musicTrack === trackId;
                const unavailable = trackId === 'vocal' && !audioStatus.vocalAvailable;
                return (
                  <button
                    key={trackId}
                    type="button"
                    onClick={() => {
                      forestAudio.unlock();
                      onChange({ ...settings, musicTrack: trackId, musicEnabled: true });
                    }}
                    className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition-colors cursor-pointer ${
                      active
                        ? 'bg-emerald-500/16 border-emerald-400/55 text-white'
                        : 'bg-[#060d09] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold">{meta.title}</span>
                      <span className="text-[11px] font-mono-num text-slate-400">
                        {unavailable ? 'Missing file' : active && settings.musicEnabled ? 'Playing' : 'Select'}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                      {meta.subtitle}
                    </div>
                  </button>
                );
              })}
            </div>

            {!audioStatus.vocalAvailable && settings.musicTrack === 'vocal' && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-950/60 border border-amber-500/35 px-3 py-2.5 text-xs text-amber-200 leading-snug">
                <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <span>{FOREST_MUSIC_TRACKS.vocal.note}</span>
              </div>
            )}

            {/* Music Volume */}
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-200 mb-2">
                <span className="flex items-center gap-2">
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
            </div>

            {/* Forest Ambience Volume */}
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-200 mb-2">
                <span className="flex items-center gap-2">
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
            </div>

            {/* SFX Volume */}
            <div>
              <div className="flex items-center justify-between text-xs font-semibold text-slate-200 mb-2">
                <span className="flex items-center gap-2">
                  <Volume2 className="w-3.5 h-3.5 text-emerald-400" />
                  Sound Effects Volume
                </span>
                <span className="font-mono-num text-emerald-300">
                  {Math.round(settings.soundVolume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={settings.soundVolume}
                onChange={(e) =>
                  onChange({ ...settings, soundVolume: parseFloat(e.target.value) })
                }
                className="w-full forest-slider"
              />
            </div>
          </div>

          {/* Forest Atmosphere */}
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-200 mb-2">
              <Sun className="w-4 h-4 text-amber-400" />
              <span>Forest Time of Day</span>
            </div>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#060d09] border border-white/10">
              {ATMOSPHERE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChange({ ...settings, atmosphere: opt.id })}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    settings.atmosphere === opt.id
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Graphics Quality */}
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-200 mb-2">
              <Monitor className="w-4 h-4 text-emerald-400" />
              <span>Graphics &amp; Foliage Density</span>
            </div>
            <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-[#060d09] border border-white/10">
              {(['high', 'medium'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => onChange({ ...settings, graphicsQuality: tier })}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                    settings.graphicsQuality === tier
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {tier === 'high' ? 'High Fidelity' : 'Balanced'}
                </button>
              ))}
            </div>
          </div>

          {/* Camera Sensitivity */}
          <div>
            <div className="flex items-center justify-between text-sm font-semibold text-slate-200 mb-2">
              <span>Camera Orbit Sensitivity</span>
              <span className="font-mono-num text-emerald-300">
                {settings.cameraSensitivity.toFixed(1)}x
              </span>
            </div>
            <input
              type="range"
              min={0.4}
              max={2.0}
              step={0.1}
              value={settings.cameraSensitivity}
              onChange={(e) =>
                onChange({ ...settings, cameraSensitivity: parseFloat(e.target.value) })
              }
              className="w-full forest-slider"
            />
          </div>

          {/* Touch Controls */}
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-200 mb-2">
              <Smartphone className="w-4 h-4 text-emerald-400" />
              <span>On-Screen Touch Controls</span>
            </div>
            <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-[#060d09] border border-white/10">
              {(['auto', 'always', 'off'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChange({ ...settings, showTouchControls: mode })}
                  className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                    settings.showTouchControls === mode
                      ? 'bg-emerald-500 text-slate-950'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-[#060d09] border-t border-white/10 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-6 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
