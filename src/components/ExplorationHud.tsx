import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Compass,
  Copy,
  Check,
  Map as MapIcon,
  MessageSquare,
  Menu,
  Users,
  Sun,
  X,
  Navigation,
  Sparkles,
  Hand,
  Armchair,
  LocateFixed,
  Sliders,
  LogOut,
  Play,
  Car,
  Lightbulb,
  Volume2,
  UserCheck,
} from 'lucide-react';
import type { VehicleActionRequest, VehicleHudState } from './ForestViewport';
import { Terrain3DDataset } from '../game/terrainData';
import { FOREST_FOOTPATHS, WORLD_LANDMARKS, WorldLandmark } from '../shared/worldData';
import {
  AtmospherePreset,
  ChatMessage,
  EmoteId,
  WorldRoomSnapshot,
} from '../shared/worldTypes';

interface ExplorationHudProps {
  world: WorldRoomSnapshot;
  playerId: string;
  areaName: string;
  explorerCoords: { x: number; y: number; z: number; yaw: number };
  stamina: number;
  discoveredIds: string[];
  recentDiscovery: WorldLandmark | null;
  chatMessages: ChatMessage[];
  activeEmote: EmoteId;
  atmosphere: AtmospherePreset;
  paused: boolean;
  mapOpen: boolean;
  datasetRef: React.MutableRefObject<Terrain3DDataset | null>;
  onSelectEmote: (emote: EmoteId) => void;
  onSendChat: (text: string) => void;
  onChatFocusChange: (focused: boolean) => void;
  onTeleport: (x: number, z: number, yaw?: number) => void;
  onCycleAtmosphere: () => void;
  onToggleMap: () => void;
  onTogglePause: () => void;
  onOpenSettings: () => void;
  onOpenCharacterRoom: () => void;
  onLeaveWorld: () => void;
  vehicleState: VehicleHudState;
  onVehicleAction: (type: VehicleActionRequest['type']) => void;
}

const ATMOSPHERE_LABEL: Record<AtmospherePreset, string> = {
  morning: 'Morning Mist',
  noon: 'Sunlit Noon',
  golden: 'Golden Hour',
  twilight: 'Twilight',
};

const CARDINALS: { label: string; deg: number }[] = [
  { label: 'N', deg: 0 },
  { label: 'NE', deg: 45 },
  { label: 'E', deg: 90 },
  { label: 'SE', deg: 135 },
  { label: 'S', deg: 180 },
  { label: 'SW', deg: 225 },
  { label: 'W', deg: 270 },
  { label: 'NW', deg: 315 },
];

const EMOTES: { id: EmoteId; key: string; label: string; icon: React.ReactNode }[] = [
  { id: 'wave', key: '1', label: 'Wave', icon: <Hand className="w-3.5 h-3.5" /> },
  { id: 'cheer', key: '2', label: 'Cheer', icon: <Sparkles className="w-3.5 h-3.5" /> },
  { id: 'sit', key: '3', label: 'Sit', icon: <Armchair className="w-3.5 h-3.5" /> },
  { id: 'point', key: '4', label: 'Point', icon: <LocateFixed className="w-3.5 h-3.5" /> },
];

function wrapDeg(deg: number): number {
  let d = ((deg + 180) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

export const ExplorationHud: React.FC<ExplorationHudProps> = ({
  world,
  playerId,
  areaName,
  explorerCoords,
  stamina,
  discoveredIds,
  recentDiscovery,
  chatMessages,
  activeEmote,
  atmosphere,
  paused,
  mapOpen,
  datasetRef,
  onSelectEmote,
  onSendChat,
  onChatFocusChange,
  onTeleport,
  onCycleAtmosphere,
  onToggleMap,
  onTogglePause,
  onOpenSettings,
  onOpenCharacterRoom,
  onLeaveWorld,
  vehicleState,
  onVehicleAction,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'explorers' | 'landmarks'>('explorers');
  const [chatText, setChatText] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  const chatListRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const mapCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const terrainBgCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Auto-scroll chat feed
  useEffect(() => {
    const el = chatListRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [chatMessages]);

  // Enter focuses chat input when not typing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.code === 'Enter' && !paused && !mapOpen) {
        e.preventDefault();
        chatInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [paused, mapOpen]);

  // Bearing in degrees (0 = North/-Z, 90 = East/+X, 180 = South/+Z, 270 = West/-X)
  const bearingDeg = useMemo(() => {
    const dx = Math.sin(explorerCoords.yaw);
    const dz = Math.cos(explorerCoords.yaw);
    const deg = (Math.atan2(dx, -dz) * 180) / Math.PI;
    return (deg + 360) % 360;
  }, [explorerCoords.yaw]);

  // Pre-render the Terrain3D elevation map image once when dataset is ready
  useEffect(() => {
    if (!mapOpen) return;
    const dataset = datasetRef.current;
    const canvas = mapCanvasRef.current;
    if (!canvas) return;

    if (!terrainBgCanvasRef.current && dataset) {
      const bg = document.createElement('canvas');
      const w = 520;
      const h = 560;
      bg.width = w;
      bg.height = h;
      const bctx = bg.getContext('2d')!;
      const img = bctx.createImageData(w, h);
      const data = img.data;

      // World window: X [120..960], Z [-620..620]
      const minX = 120;
      const maxX = 960;
      const minZ = -620;
      const maxZ = 620;

      for (let py = 0; py < h; py++) {
        const wz = minZ + (py / (h - 1)) * (maxZ - minZ);
        for (let px = 0; px < w; px++) {
          const wx = minX + (px / (w - 1)) * (maxX - minX);
          const elev = dataset.getHeightAt(wx, wz);
          const elevR = dataset.getHeightAt(wx + 3, wz);
          const elevD = dataset.getHeightAt(wx, wz + 3);
          const shade = Math.max(-0.22, Math.min(0.22, (elev - elevR) * 0.03 + (elev - elevD) * 0.025));

          let r = 14;
          let g = 42;
          let b = 58;
          if (elev < 5.5) {
            // Deep ocean & fjord water
            const depth = Math.max(0, Math.min(1, (5.5 - elev) / 14));
            r = 12 - depth * 5;
            g = 52 - depth * 22;
            b = 72 - depth * 24;
          } else if (elev < 14) {
            // Coastal gravel / shallow shore
            r = 46;
            g = 86;
            b = 64;
          } else if (elev < 85) {
            // Lush lowland moss & conifer forest
            const t = (elev - 14) / 71;
            r = 32 + t * 18;
            g = 78 + t * 24;
            b = 42 + t * 10;
          } else if (elev < 175) {
            // Highland forest ridges
            const t = (elev - 85) / 90;
            r = 50 + t * 34;
            g = 102 - t * 10;
            b = 52 + t * 18;
          } else if (elev < 255) {
            // Alpine rock slopes
            const t = (elev - 175) / 80;
            r = 88 + t * 55;
            g = 96 + t * 50;
            b = 88 + t * 52;
          } else {
            // High summit snow & granite
            r = 195;
            g = 208;
            b = 206;
          }

          if (elev >= 5.5) {
            r = Math.max(0, Math.min(255, Math.round(r * (1 + shade))));
            g = Math.max(0, Math.min(255, Math.round(g * (1 + shade))));
            b = Math.max(0, Math.min(255, Math.round(b * (1 + shade))));
          }

          const idx = (py * w + px) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = 255;
        }
      }
      bctx.putImageData(img, 0, 0);

      // Draw woodland footpaths softly onto map background
      const toMapX = (wx: number) => ((wx - minX) / (maxX - minX)) * w;
      const toMapY = (wz: number) => ((wz - minZ) / (maxZ - minZ)) * h;

      bctx.strokeStyle = 'rgba(216, 178, 118, 0.62)';
      bctx.lineWidth = 2.2;
      bctx.lineCap = 'round';
      for (const path of FOREST_FOOTPATHS) {
        if (path.length < 2) continue;
        bctx.beginPath();
        bctx.moveTo(toMapX(path[0].x), toMapY(path[0].z));
        for (let i = 1; i < path.length; i++) {
          bctx.lineTo(toMapX(path[i].x), toMapY(path[i].z));
        }
        bctx.stroke();
      }

      terrainBgCanvasRef.current = bg;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const minX = 120;
    const maxX = 960;
    const minZ = -620;
    const maxZ = 620;
    const toMapX = (wx: number) => ((wx - minX) / (maxX - minX)) * w;
    const toMapY = (wz: number) => ((wz - minZ) / (maxZ - minZ)) * h;

    ctx.clearRect(0, 0, w, h);
    if (terrainBgCanvasRef.current) {
      ctx.drawImage(terrainBgCanvasRef.current, 0, 0, w, h);
    } else {
      ctx.fillStyle = '#0f2419';
      ctx.fillRect(0, 0, w, h);
    }

    // Draw all 10 landmarks
    for (const lm of WORLD_LANDMARKS) {
      const mx = toMapX(lm.x);
      const my = toMapY(lm.z);
      const found = discoveredIds.includes(lm.id);

      ctx.save();
      ctx.beginPath();
      ctx.arc(mx, my, found ? 6.5 : 5, 0, Math.PI * 2);
      ctx.fillStyle = found ? lm.color : 'rgba(15, 23, 42, 0.85)';
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = found ? '#ffffff' : 'rgba(255,255,255,0.45)';
      ctx.stroke();

      ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = found ? '#f8fafc' : 'rgba(226, 232, 240, 0.72)';
      ctx.fillText(found ? lm.name : '?', mx, my - 10);
      ctx.restore();
    }

    // Draw remote explorers
    for (const p of world.players) {
      if (p.id === playerId) continue;
      const mx = toMapX(p.x);
      const my = toMapY(p.z);
      ctx.save();
      ctx.beginPath();
      ctx.arc(mx, my, 5.5, 0, Math.PI * 2);
      ctx.fillStyle = p.color;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff';
      ctx.fillText(p.name, mx, my + 16);
      ctx.restore();
    }

    // Draw parked Forestry Rover marker on map when explorer is on foot
    if (vehicleState.roverReady && !vehicleState.inVehicle) {
      const rx = toMapX(vehicleState.roverX);
      const ry = toMapY(vehicleState.roverZ);
      ctx.save();
      ctx.translate(rx, ry);
      ctx.fillStyle = '#f59e0b';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(-7, -5, 14, 10, 3);
      ctx.fill();
      ctx.stroke();
      ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#fde68a';
      ctx.fillText('Rover', 0, -9);
      ctx.restore();
    }

    // Draw local explorer arrow
    const px = toMapX(explorerCoords.x);
    const py = toMapY(explorerCoords.z);
    ctx.save();
    ctx.translate(px, py);
    const rad = (bearingDeg * Math.PI) / 180;
    ctx.rotate(rad);
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 7);
    ctx.lineTo(0, 3);
    ctx.lineTo(-7, 7);
    ctx.closePath();
    ctx.fillStyle = vehicleState.inVehicle ? '#f59e0b' : '#34d399';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.restore();
  }, [
    mapOpen,
    explorerCoords,
    world.players,
    discoveredIds,
    playerId,
    bearingDeg,
    datasetRef,
    vehicleState.inVehicle,
    vehicleState.roverReady,
    vehicleState.roverX,
    vehicleState.roverZ,
  ]);

  const handleMapClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = mapCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const cy = ((e.clientY - rect.top) / rect.height) * canvas.height;
    const minX = 120;
    const maxX = 960;
    const minZ = -620;
    const maxZ = 620;

    for (const lm of WORLD_LANDMARKS) {
      if (!discoveredIds.includes(lm.id)) continue;
      const mx = ((lm.x - minX) / (maxX - minX)) * canvas.width;
      const my = ((lm.z - minZ) / (maxZ - minZ)) * canvas.height;
      if (Math.hypot(cx - mx, cy - my) <= 18) {
        onTeleport(lm.x, lm.z);
        onToggleMap();
        return;
      }
    }
  };

  const handleCopyInvite = () => {
    const url = `${window.location.origin}?room=${world.code}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleChatSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (chatText.trim()) {
      onSendChat(chatText);
      setChatText('');
    }
    chatInputRef.current?.blur();
  };

  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none">
      {/* Top Bar: Region + Compass + World Controls */}
      <div className="flex items-start justify-between gap-4 p-4 sm:p-5">
        {/* Top-Left: Location, Discovery Progress & Online Explorers */}
        <div className="pointer-events-auto flex flex-col gap-2 max-w-xs">
          <div className="rounded-xl bg-[#09120d]/85 border border-white/15 px-4 py-2.5 shadow-lg">
            <div className="flex items-center gap-2">
              <Compass className="w-4 h-4 text-emerald-400 shrink-0" />
              <span className="font-display font-bold text-sm text-white truncate">
                {areaName}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2 text-xs text-slate-400 font-mono-num">
              <span>{Math.round(explorerCoords.y)}m elev</span>
              <span aria-hidden="true">·</span>
              <span>{discoveredIds.length}/{WORLD_LANDMARKS.length} Landmarks</span>
              <span aria-hidden="true">·</span>
              <span>{world.players.length} Online</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerOpen((o) => !o)}
              className="px-3 py-1.5 rounded-lg bg-[#09120d]/85 hover:bg-[#122219] border border-white/15 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Users className="w-3.5 h-3.5 text-emerald-400" />
              <span>Explorers &amp; Journal</span>
            </button>

            {vehicleState.roverReady && !vehicleState.inVehicle && !vehicleState.nearRover && (
              <button
                type="button"
                onClick={() => onVehicleAction('summon')}
                title="Bring Forestry Rover nearby (V)"
                className="px-3 py-1.5 rounded-lg bg-[#09120d]/85 hover:bg-[#122219] border border-amber-400/35 text-xs font-semibold text-amber-300 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Car className="w-3.5 h-3.5" />
                <span>Summon Rover (V)</span>
              </button>
            )}

            {!world.isPublic && (
              <button
                type="button"
                onClick={handleCopyInvite}
                className="px-3 py-1.5 rounded-lg bg-[#09120d]/85 hover:bg-[#122219] border border-amber-400/35 text-xs font-mono-num text-amber-300 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{world.code}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Top-Center: Cardinal Compass Ribbon */}
        <div className="hidden md:flex flex-col items-center gap-2">
          <div className="relative w-72 h-9 rounded-xl bg-[#09120d]/82 border border-white/15 overflow-hidden flex items-center justify-center shadow-lg">
            <div className="absolute top-0 bottom-0 left-1/2 w-0.5 -translate-x-1/2 bg-emerald-400/60" />
            {CARDINALS.map((c) => {
              const rel = wrapDeg(c.deg - bearingDeg);
              if (Math.abs(rel) > 85) return null;
              const xPct = 50 + (rel / 85) * 46;
              return (
                <span
                  key={c.label}
                  className={`absolute text-xs font-mono-num -translate-x-1/2 ${
                    c.label.length === 1 ? 'font-bold text-white' : 'text-slate-400 text-[11px]'
                  }`}
                  style={{ left: `${xPct}%` }}
                >
                  {c.label}
                </span>
              );
            })}
            {/* Landmark markers along compass */}
            {WORLD_LANDMARKS.map((lm) => {
              const targetDeg =
                (Math.atan2(lm.x - explorerCoords.x, -(lm.z - explorerCoords.z)) * 180) / Math.PI;
              const rel = wrapDeg(targetDeg - bearingDeg);
              if (Math.abs(rel) > 82) return null;
              const xPct = 50 + (rel / 85) * 46;
              const found = discoveredIds.includes(lm.id);
              return (
                <span
                  key={lm.id}
                  title={found ? lm.name : 'Undiscovered Landmark'}
                  className="absolute bottom-1 w-1.5 h-1.5 rotate-45 -translate-x-1/2"
                  style={{
                    left: `${xPct}%`,
                    backgroundColor: found ? lm.color : 'rgba(255,255,255,0.4)',
                  }}
                />
              );
            })}
          </div>

          {/* Discovery Toast Banner */}
          {recentDiscovery && (
            <div className="rounded-xl bg-[#0b1811]/95 border border-emerald-400/45 px-5 py-2.5 text-center shadow-2xl max-w-sm">
              <div className="text-[11px] font-semibold text-emerald-400">
                Location Discovered
              </div>
              <div className="font-display text-base font-bold text-white">
                {recentDiscovery.name}
              </div>
              <div className="text-xs text-slate-300 mt-0.5">
                {recentDiscovery.description}
              </div>
            </div>
          )}
        </div>

        {/* Top-Right: Time of Day, Map & Menu */}
        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={onCycleAtmosphere}
            title="Cycle Forest Time of Day (T)"
            className="px-3 py-2 rounded-xl bg-[#09120d]/85 hover:bg-[#122219] border border-white/15 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sun className="w-4 h-4 text-amber-400" />
            <span className="hidden sm:inline">{ATMOSPHERE_LABEL[atmosphere]}</span>
          </button>

          <button
            type="button"
            onClick={onToggleMap}
            title="Open World Map (M)"
            className={`px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mapOpen
                ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                : 'bg-[#09120d]/85 hover:bg-[#122219] border-white/15 text-slate-200'
            }`}
          >
            <MapIcon className="w-4 h-4" />
            <span>Map</span>
          </button>

          <button
            type="button"
            onClick={onTogglePause}
            aria-label="Open menu"
            className="p-2 rounded-xl bg-[#09120d]/85 hover:bg-[#122219] border border-white/15 text-slate-200 transition-colors cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Left Explorers & Landmarks Drawer */}
      {drawerOpen && (
        <div className="pointer-events-auto fixed left-4 sm:left-5 top-28 z-30 w-80 max-w-[calc(100vw-2rem)] rounded-2xl bg-[#09120d]/95 border border-white/15 shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#050a07] border border-white/10">
              <button
                type="button"
                onClick={() => setDrawerTab('explorers')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  drawerTab === 'explorers'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Explorers ({world.players.length})
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab('landmarks')}
                className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  drawerTab === 'landmarks'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Locations ({discoveredIds.length}/{WORLD_LANDMARKS.length})
              </button>
            </div>
            <button
              type="button"
              onClick={() => setDrawerOpen(false)}
              aria-label="Close drawer"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-white/10">
            {drawerTab === 'explorers' ? (
              world.players.map((p) => {
                const isMe = p.id === playerId;
                return (
                  <div key={p.id} className="px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: p.color }}
                        />
                        <span className="text-xs font-semibold text-white truncate">
                          {p.name} {isMe ? '(You)' : ''}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 truncate mt-0.5">
                        {p.areaName} · {p.discoveredCount} places
                      </div>
                    </div>
                    {!isMe && (
                      <button
                        type="button"
                        onClick={() => {
                          onTeleport(p.x + 3.5, p.z + 3.5, p.yaw);
                          setDrawerOpen(false);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#13241b] hover:bg-emerald-500 hover:text-slate-950 border border-emerald-400/25 text-emerald-300 text-[11px] font-semibold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Navigation className="w-3 h-3" />
                        <span>Meet</span>
                      </button>
                    )}
                  </div>
                );
              })
            ) : (
              WORLD_LANDMARKS.map((lm) => {
                const found = discoveredIds.includes(lm.id);
                return (
                  <div key={lm.id} className="px-4 py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">
                        {found ? lm.name : `Undiscovered · ${lm.region}`}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {found ? lm.description : 'Explore this region to uncover this landmark.'}
                      </div>
                    </div>
                    {found && (
                      <button
                        type="button"
                        onClick={() => {
                          onTeleport(lm.x, lm.z);
                          setDrawerOpen(false);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#13241b] hover:bg-emerald-500 hover:text-slate-950 border border-emerald-400/25 text-emerald-300 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Travel
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Bottom-Left: Explorer Chat & Social Emotes */}
      <div className="pointer-events-auto hidden sm:flex fixed left-4 sm:left-5 bottom-4 sm:bottom-5 z-20 w-80 flex-col gap-2">
        {/* Emote Row */}
        <div className="flex items-center gap-1.5">
          {EMOTES.map((em) => {
            const active = activeEmote === em.id;
            return (
              <button
                key={em.id}
                type="button"
                onClick={() => onSelectEmote(active ? 'none' : em.id)}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                    : 'bg-[#09120d]/85 hover:bg-[#13241b] border-white/15 text-slate-200'
                }`}
              >
                {em.icon}
                <span>{em.label}</span>
              </button>
            );
          })}
        </div>

        {/* Chat Log & Input */}
        <div className="rounded-xl bg-[#09120d]/82 border border-white/15 overflow-hidden shadow-lg">
          <div
            ref={chatListRef}
            className="max-h-36 overflow-y-auto px-3 py-2 space-y-1 text-xs"
          >
            {chatMessages.length === 0 ? (
              <div className="text-slate-400">Welcome to the forest. Say hello to nearby explorers.</div>
            ) : (
              chatMessages.map((m) => (
                <div key={m.id} className="leading-snug break-words">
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
              ))
            )}
          </div>

          <form onSubmit={handleChatSubmit} className="flex items-center border-t border-white/10 bg-[#050a07]/75">
            <MessageSquare className="w-3.5 h-3.5 text-slate-400 ml-3 shrink-0" />
            <input
              ref={chatInputRef}
              type="text"
              maxLength={140}
              value={chatText}
              onFocus={() => onChatFocusChange(true)}
              onBlur={() => onChatFocusChange(false)}
              onChange={(e) => setChatText(e.target.value)}
              placeholder="Press Enter to chat..."
              className="w-full bg-transparent px-2.5 py-2 text-xs text-white placeholder:text-slate-500 focus:outline-none"
            />
          </form>
        </div>
      </div>

      {/* Bottom-Center: Enter Prompt / Driving Dash / Sprint & Boost Bar / Key Hints */}
      <div className="fixed bottom-4 sm:bottom-5 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 pointer-events-none">
        {vehicleState.nearRover && !vehicleState.inVehicle && !paused && !mapOpen && (
          <button
            type="button"
            onClick={() => onVehicleAction('toggleEnter')}
            className="pointer-events-auto rounded-xl bg-[#0b1811]/92 hover:bg-[#12271c] border border-amber-400/45 px-4 py-2 text-xs font-semibold text-amber-200 flex items-center gap-2 shadow-xl transition-colors whitespace-nowrap cursor-pointer"
          >
            <Car className="w-4 h-4 text-amber-400" />
            <span>Press F to Drive Forestry Rover</span>
          </button>
        )}

        {vehicleState.inVehicle && !paused && !mapOpen && (
          <div className="pointer-events-auto rounded-xl bg-[#09120d]/90 border border-white/15 px-3.5 py-2 flex items-center gap-3 shadow-xl">
            <div className="flex items-baseline gap-1.5 pr-2 border-r border-white/15">
              <span className="font-mono-num text-xl font-extrabold text-amber-400 leading-none">
                {vehicleState.speedKmh}
              </span>
              <span className="text-[11px] font-semibold text-slate-400">km/h</span>
            </div>

            <button
              type="button"
              onClick={() => onVehicleAction('toggleLights')}
              title="Toggle Headlights (L)"
              className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                vehicleState.headlightsOn
                  ? 'bg-amber-400 text-slate-950 border-amber-200'
                  : 'bg-[#111f17] hover:bg-[#182d21] border-white/15 text-slate-200'
              }`}
            >
              <Lightbulb className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Lights</span>
            </button>

            <button
              type="button"
              onClick={() => onVehicleAction('horn')}
              title="Horn (H)"
              className="px-2.5 py-1.5 rounded-lg bg-[#111f17] hover:bg-[#182d21] border border-white/15 text-xs font-semibold text-slate-200 flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5 text-amber-300" />
              <span className="hidden sm:inline">Horn</span>
            </button>

            <button
              type="button"
              onClick={() => onVehicleAction('toggleEnter')}
              title="Exit Forestry Rover (F)"
              className="px-2.5 py-1.5 rounded-lg bg-[#111f17] hover:bg-emerald-500 hover:text-slate-950 border border-emerald-400/30 text-xs font-semibold text-emerald-300 flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Exit (F)</span>
            </button>
          </div>
        )}

        {stamina < 99 && (
          <div className="w-48 h-1.5 rounded-full bg-black/60 border border-white/15 overflow-hidden">
            <div
              className={`h-full transition-[width] duration-100 ${
                vehicleState.inVehicle ? 'bg-amber-400' : 'bg-emerald-400'
              }`}
              style={{ width: `${Math.max(0, Math.min(100, stamina))}%` }}
            />
          </div>
        )}

        <div className="hidden md:block rounded-lg bg-[#09120d]/75 border border-white/10 px-3.5 py-1 text-[11px] text-slate-300 whitespace-nowrap">
          {vehicleState.inVehicle
            ? 'WASD Drive · Shift Boost · Space Brake · Drag Look · C Cam · L Lights · H Horn · F Exit · M Map'
            : 'WASD Move · Shift Sprint · Space Jump · Drag Look · Q/E Turn · C Cam · F Rover · M Map · 1-4 Emotes'}
        </div>
      </div>

      {/* Interactive World Map Modal */}
      {mapOpen && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-3xl rounded-2xl bg-[#09120d] border border-emerald-500/25 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10">
              <div>
                <h2 className="font-display text-lg font-bold text-white">Wilderness Map</h2>
                <p className="text-xs text-slate-400">
                  Click any discovered landmark to travel there directly.
                </p>
              </div>
              <button
                type="button"
                onClick={onToggleMap}
                aria-label="Close map"
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-4 flex flex-col md:flex-row gap-4 items-center md:items-stretch">
              <canvas
                ref={mapCanvasRef}
                width={520}
                height={560}
                onClick={handleMapClick}
                className="w-full max-w-[440px] aspect-[520/560] rounded-xl border border-white/15 cursor-pointer bg-[#0b202b]"
              />

              <div className="flex-1 w-full flex flex-col justify-between gap-3">
                <div className="space-y-1.5 max-h-[380px] overflow-y-auto pr-1">
                  {WORLD_LANDMARKS.map((lm) => {
                    const found = discoveredIds.includes(lm.id);
                    return (
                      <button
                        key={lm.id}
                        type="button"
                        disabled={!found}
                        onClick={() => {
                          onTeleport(lm.x, lm.z);
                          onToggleMap();
                        }}
                        className={`w-full text-left px-3 py-2 rounded-lg border transition-colors ${
                          found
                            ? 'bg-[#0f1d16] hover:bg-[#162b20] border-white/10 cursor-pointer'
                            : 'bg-[#070d0a] border-white/5 opacity-55 cursor-default'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white">
                            {found ? lm.name : 'Undiscovered Landmark'}
                          </span>
                          <span className="text-[11px] text-slate-400">{lm.region}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="text-xs text-slate-400 border-t border-white/10 pt-2.5 flex items-center justify-between">
                  <span>{discoveredIds.length} of {WORLD_LANDMARKS.length} discovered</span>
                  <span>{world.players.length} explorers in forest</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pause / World Menu Modal */}
      {paused && (
        <div className="pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-[#09120d] border border-white/15 p-6 shadow-2xl space-y-4">
            <div className="text-center">
              <h2 className="font-display text-xl font-bold text-white">Forest Paused</h2>
              <p className="text-xs text-slate-400 mt-1">
                {world.isPublic ? 'Shared Public Wilderness' : `Private Gathering · ${world.code}`}
              </p>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={onTogglePause}
                className="w-full py-3 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4" />
                <span>Resume Exploring</span>
              </button>

              <button
                type="button"
                onClick={onOpenCharacterRoom}
                className="w-full py-2.5 px-4 rounded-xl bg-[#111f17] hover:bg-[#172b20] border border-emerald-400/25 text-emerald-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <UserCheck className="w-4 h-4 text-emerald-400" />
                <span>Switch Character</span>
              </button>

              <button
                type="button"
                onClick={onOpenSettings}
                className="w-full py-2.5 px-4 rounded-xl bg-[#111f17] hover:bg-[#172b20] border border-white/10 text-slate-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Sliders className="w-4 h-4 text-emerald-400" />
                <span>World Settings</span>
              </button>

              {!world.isPublic && (
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#111f17] hover:bg-[#172b20] border border-amber-400/30 text-amber-300 text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedCode ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span>{copiedCode ? 'Invite Link Copied' : `Copy Invite (${world.code})`}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onLeaveWorld}
                className="w-full py-2.5 px-4 rounded-xl bg-[#111f17] hover:bg-rose-950/60 border border-white/10 hover:border-rose-500/30 text-slate-200 hover:text-rose-200 text-sm font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Leave Forest</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
