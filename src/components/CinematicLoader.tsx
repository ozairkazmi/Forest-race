import React, { useEffect, useState } from 'react';
import { Trees } from 'lucide-react';
import { ForestBackdrop } from './ForestBackdrop';

const ATMOSPHERIC_MESSAGES = [
  'Mapping ancient cedar ridges and fjord coves...',
  'Warming the hearth at Elderwood Camp...',
  'Filling mountain streams and coastal shallows...',
  'Gathering explorers across the valley...',
  'Tuning the woodland canopy and morning mist...',
];

interface CinematicLoaderProps {
  pct: number;
  label: string;
}

export const CinematicLoader: React.FC<CinematicLoaderProps> = ({ pct, label }) => {
  const [msgIndex, setMsgIndex] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setMsgIndex((idx) => (idx + 1) % ATMOSPHERIC_MESSAGES.length);
    }, 2800);
    return () => window.clearInterval(timer);
  }, []);

  const clampedPct = Math.max(0, Math.min(100, Math.round(pct)));

  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-between p-6 sm:p-10 text-white">
      <ForestBackdrop scrim="soft" />

      {/* Top minimal wordmark */}
      <div className="relative z-10 flex items-center gap-2.5">
        <Trees className="w-5 h-5 text-emerald-400" />
        <span className="font-display text-sm font-semibold tracking-wide text-slate-100">
          Forest Race
        </span>
      </div>

      {/* Center hero title */}
      <div className="relative z-10 max-w-2xl mx-auto text-center space-y-4">
        <h1 className="font-display text-[clamp(2.5rem,7vw,5rem)] font-extrabold tracking-tight leading-[1.02] text-white text-balance drop-shadow-lg">
          Forest Race
        </h1>
        <p className="text-sm sm:text-base text-slate-200 max-w-md mx-auto leading-relaxed">
          An expansive open-world multiplayer forest built for free exploration, discovery, and shared wilderness travel.
        </p>
      </div>

      {/* Bottom progress bar & dynamic status */}
      <div className="relative z-10 w-full max-w-xl mx-auto space-y-3 pb-2">
        <div className="flex items-end justify-between gap-4 text-xs sm:text-sm">
          <span className="text-slate-200 truncate">
            {label || ATMOSPHERIC_MESSAGES[msgIndex]}
          </span>
          <span className="font-mono-num font-bold text-emerald-300 shrink-0">
            {clampedPct}%
          </span>
        </div>

        <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
          <div
            className="h-full bg-emerald-400 transition-[width] duration-300 ease-out"
            style={{ width: `${clampedPct}%` }}
          />
        </div>

        <p className="text-xs text-slate-300/85 text-center truncate">
          {ATMOSPHERIC_MESSAGES[msgIndex]}
        </p>
      </div>
    </div>
  );
};
