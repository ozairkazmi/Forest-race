export type EmoteId = 'none' | 'wave' | 'cheer' | 'sit' | 'point';

export type AtmospherePreset = 'morning' | 'noon' | 'golden' | 'twilight';

export type RoomStatus = 'lobby' | 'in_game';

export type MusicTrackId = 'instrumental' | 'vocal';

export type CharacterId =
  | 'jungle-explorer'
  | 'druid'
  | 'elf-toymaker'
  | 'draevorn'
  | 'mordrak'
  | 'red-riding-hood';

export interface CharacterDefinition {
  id: CharacterId;
  name: string;
  role: string;
  description: string;
  modelUrl: string;
  targetHeight: number;
  yawOffset: number;
  accentColor: string;
  rigged: boolean;
  pedestalColor: string;
}

export const DEFAULT_CHARACTER_ID: CharacterId = 'jungle-explorer';

export const MIN_ROOM_CAPACITY = 2;
export const MAX_ROOM_CAPACITY = 50;
export const DEFAULT_ROOM_CAPACITY = 16;

export const CHARACTER_ROSTER: CharacterDefinition[] = [
  {
    id: 'jungle-explorer',
    name: 'Jungle Explorer',
    role: 'Wilderness Pathfinder',
    description: 'Nimble trailblazer geared for deep canopy hikes, cliff overlooks, and swift forest sprints.',
    modelUrl: '/assets/characters/jungle_explorer.glb',
    targetHeight: 1.96,
    yawOffset: 0,
    accentColor: '#22c55e',
    rigged: true,
    pedestalColor: '#1f4d35',
  },
  {
    id: 'druid',
    name: 'Elder Druid',
    role: 'Grove Guardian',
    description: 'Keeper of the mossy valleys and cedar shrines, walking lightly beside ancient woodland roots.',
    modelUrl: '/assets/characters/druid.glb',
    targetHeight: 2.06,
    yawOffset: 0,
    accentColor: '#14b8a6',
    rigged: true,
    pedestalColor: '#164540',
  },
  {
    id: 'elf-toymaker',
    name: 'Elf Artisan',
    role: 'Lantern Craftsman',
    description: 'Agile forest tinkerer with quick footwork, curious spirit, and warm glowing charm.',
    modelUrl: '/assets/characters/elf_toymaker.glb',
    targetHeight: 1.72,
    yawOffset: 0,
    accentColor: '#f59e0b',
    rigged: true,
    pedestalColor: '#523819',
  },
  {
    id: 'draevorn',
    name: 'Draevorn',
    role: 'Cinderhelm Warden',
    description: 'Armored mountain sentinel forged for long treks across foggy ridges and stone tunnels.',
    modelUrl: '/assets/characters/draevorn.glb',
    targetHeight: 2.22,
    yawOffset: 0,
    accentColor: '#f97316',
    rigged: false,
    pedestalColor: '#4f2618',
  },
  {
    id: 'mordrak',
    name: 'Mordrak',
    role: 'Highland Executioner',
    description: 'Towering twilight wanderer clad in weathered iron, striding fearlessly along fjord cliffs.',
    modelUrl: '/assets/characters/mordrak.glb',
    targetHeight: 2.18,
    yawOffset: 0,
    accentColor: '#a855f7',
    rigged: false,
    pedestalColor: '#361e4a',
  },
  {
    id: 'red-riding-hood',
    name: 'Crimson Hood',
    role: 'Trail Wanderer',
    description: 'Cloaked woodland traveler ready to chart hidden clearings, streams, and sunset paths.',
    modelUrl: '/assets/characters/red_riding_hood.glb',
    targetHeight: 1.9,
    yawOffset: 0,
    accentColor: '#f43f5e',
    rigged: false,
    pedestalColor: '#4f1b28',
  },
];

export const VALID_CHARACTER_IDS = new Set<string>(CHARACTER_ROSTER.map((c) => c.id));

export function isValidCharacterId(id: unknown): id is CharacterId {
  return typeof id === 'string' && VALID_CHARACTER_IDS.has(id);
}

export function getCharacterDefinition(id: CharacterId | undefined): CharacterDefinition {
  return CHARACTER_ROSTER.find((c) => c.id === id) ?? CHARACTER_ROSTER[0];
}

export interface ExplorerAppearance {
  color: string;
  label: string;
}

export const EXPLORER_COLORS: ExplorerAppearance[] = [
  { color: '#22c55e', label: 'Moss Emerald' },
  { color: '#f59e0b', label: 'Campfire Amber' },
  { color: '#38bdf8', label: 'Fjord Sky' },
  { color: '#f43f5e', label: 'Wildberry Crimson' },
  { color: '#a855f7', label: 'Twilight Violet' },
  { color: '#eab308', label: 'Sunbeam Gold' },
  { color: '#14b8a6', label: 'Alpine Teal' },
  { color: '#fb923c', label: 'Cedar Autumn' },
];

export interface ExplorerState {
  id: string;
  name: string;
  color: string;
  characterId?: CharacterId;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  isJumping: boolean;
  isSprinting: boolean;
  inVehicle?: boolean;
  emote: EmoteId;
  areaName: string;
  discoveredCount: number;
  connected: boolean;
  isReady?: boolean;
  isHost?: boolean;
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  text: string;
  timestamp: number;
  system?: boolean;
}

export interface PublicRoomSummary {
  id: string;
  code: string;
  name: string;
  description: string;
  hostName: string;
  playerCount: number;
  maxPlayers: number;
  status: RoomStatus;
  isPublic: boolean;
  isFull: boolean;
  createdAt: number;
}

export interface WorldRoomSnapshot {
  id: string;
  code: string;
  name: string;
  description: string;
  isPublic: boolean;
  maxPlayers: number;
  hostId: string;
  hostName: string;
  status: RoomStatus;
  createdAt: number;
  players: ExplorerState[];
  chatHistory: ChatMessage[];
}

export interface ClientInputUpdate {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
  isJumping: boolean;
  isSprinting: boolean;
  inVehicle?: boolean;
  characterId?: CharacterId;
  emote: EmoteId;
  areaName: string;
  discoveredCount: number;
}

export type ClientMessage =
  | { type: 'rooms:list' }
  | {
      type: 'world:createPublic';
      roomName?: string;
      description?: string;
      maxPlayers?: number;
      name: string;
      color: string;
      characterId?: CharacterId;
    }
  | {
      type: 'world:createPrivate';
      roomName?: string;
      description?: string;
      maxPlayers?: number;
      name: string;
      color: string;
      characterId?: CharacterId;
    }
  | {
      type: 'world:joinById';
      roomId: string;
      name: string;
      color: string;
      characterId?: CharacterId;
    }
  | { type: 'world:joinPublic'; name: string; color: string; characterId?: CharacterId }
  | { type: 'world:joinPrivate'; code: string; name: string; color: string; characterId?: CharacterId }
  | { type: 'lobby:setReady'; ready: boolean }
  | {
      type: 'lobby:updateSettings';
      roomName?: string;
      description?: string;
      maxPlayers?: number;
      isPublic?: boolean;
    }
  | { type: 'lobby:kickPlayer'; targetPlayerId: string }
  | { type: 'lobby:startGame' }
  | { type: 'world:leave' }
  | { type: 'player:update'; state: ClientInputUpdate }
  | { type: 'player:chat'; text: string }
  | { type: 'player:discover'; landmarkName: string };

export type ServerMessage =
  | { type: 'welcome'; playerId: string; serverTime: number }
  | { type: 'rooms:list'; rooms: PublicRoomSummary[]; totalOnline: number; serverTime: number }
  | { type: 'world:joined'; world: WorldRoomSnapshot; playerId: string }
  | { type: 'world:updated'; world: WorldRoomSnapshot }
  | { type: 'world:started'; world: WorldRoomSnapshot; serverTime: number }
  | { type: 'world:positions'; players: ExplorerState[]; serverTime: number }
  | { type: 'world:chat'; message: ChatMessage }
  | { type: 'world:left' }
  | { type: 'world:kicked'; reason: string }
  | {
      type: 'world:error';
      code: 'INVALID_CODE' | 'WORLD_FULL' | 'BAD_REQUEST' | 'NOT_HOST' | 'ROOM_NOT_FOUND';
      message: string;
    };

export interface GameSettings {
  graphicsQuality: 'high' | 'medium';
  cameraSensitivity: number;
  soundVolume: number;
  musicEnabled: boolean;
  musicVolume: number;
  musicTrack: MusicTrackId;
  ambientVolume: number;
  showTouchControls: 'auto' | 'always' | 'off';
  atmosphere: AtmospherePreset;
}

export const DEFAULT_SETTINGS: GameSettings = {
  graphicsQuality: 'high',
  cameraSensitivity: 1.0,
  soundVolume: 0.7,
  musicEnabled: true,
  musicVolume: 0.45,
  musicTrack: 'instrumental',
  ambientVolume: 0.55,
  showTouchControls: 'auto',
  atmosphere: 'morning',
};
