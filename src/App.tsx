import { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { CharacterSelectionRoom } from './components/CharacterSelectionRoom';
import { CinematicLoader } from './components/CinematicLoader';
import { ExplorationHud } from './components/ExplorationHud';
import { ForestBackdrop } from './components/ForestBackdrop';
import {
  ForestViewport,
  TeleportRequest,
  TouchInputState,
  VehicleActionRequest,
  VehicleHudState,
} from './components/ForestViewport';
import { MainMenu } from './components/MainMenu';
import { RoomBrowser } from './components/RoomBrowser';
import { RoomCreateModal } from './components/RoomCreateModal';
import { RoomLobby } from './components/RoomLobby';
import { SettingsModal } from './components/SettingsModal';
import { TouchControls } from './components/TouchControls';
import { forestAudio } from './game/audioManager';
import { soundEngine } from './game/soundEngine';
import { Terrain3DDataset } from './game/terrainData';
import { useMultiplayer } from './hooks/useMultiplayer';
import { WorldLandmark } from './shared/worldData';
import {
  AtmospherePreset,
  CharacterId,
  DEFAULT_CHARACTER_ID,
  DEFAULT_SETTINGS,
  EXPLORER_COLORS,
  EmoteId,
  GameSettings,
  isValidCharacterId,
} from './shared/worldTypes';

const SETTINGS_KEY = 'forest_race_world_settings_v1';
const PROFILE_KEY = 'forest_race_explorer_v1';
const CHARACTER_KEY = 'forest_race_character_v1';
const ATMOSPHERE_ORDER: AtmospherePreset[] = ['morning', 'noon', 'golden', 'twilight'];

type HubView = 'menu' | 'browse' | 'createPublic' | 'createPrivate';

function loadStoredSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw) };
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SETTINGS;
}

function loadStoredProfile(): { name: string; color: string } {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : 'Forest Explorer',
        color: typeof parsed.color === 'string' ? parsed.color : EXPLORER_COLORS[0].color,
      };
    }
  } catch {
    // ignore
  }
  return { name: 'Forest Explorer', color: EXPLORER_COLORS[0].color };
}

function loadStoredCharacter(): CharacterId {
  try {
    const raw = localStorage.getItem(CHARACTER_KEY);
    if (isValidCharacterId(raw)) return raw;
  } catch {
    // ignore
  }
  return DEFAULT_CHARACTER_ID;
}

export default function App() {
  const initialProfile = loadStoredProfile();
  const [playerName, setPlayerName] = useState(initialProfile.name);
  const [playerColor, setPlayerColor] = useState(initialProfile.color);
  const [selectedCharacterId, setSelectedCharacterId] = useState<CharacterId>(loadStoredCharacter);
  const [selectionRoomOpen, setSelectionRoomOpen] = useState(false);
  const [settings, setSettings] = useState<GameSettings>(loadStoredSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paused, setPaused] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [chatInputFocused, setChatInputFocused] = useState(false);
  const [exited, setExited] = useState(false);
  const [hubView, setHubView] = useState<HubView>('menu');

  const [loadProgress, setLoadProgress] = useState({
    pct: 0,
    label: 'Loading wilderness terrain...',
    ready: false,
  });
  const [stamina, setStamina] = useState(100);
  const [areaName, setAreaName] = useState('Elderwood Hearth');
  const [explorerCoords, setExplorerCoords] = useState({ x: 460, y: 102, z: 356, yaw: 0 });
  const [activeEmote, setActiveEmote] = useState<EmoteId>('none');
  const [discoveredIds, setDiscoveredIds] = useState<string[]>([]);
  const [recentDiscovery, setRecentDiscovery] = useState<WorldLandmark | null>(null);
  const [teleportRequest, setTeleportRequest] = useState<TeleportRequest | null>(null);
  const [vehicleActionRequest, setVehicleActionRequest] = useState<VehicleActionRequest | null>(null);
  const [vehicleState, setVehicleState] = useState<VehicleHudState>({
    inVehicle: false,
    nearRover: false,
    speedKmh: 0,
    headlightsOn: false,
    roverX: 466.5,
    roverZ: 360.5,
    roverReady: false,
  });
  const [isTouchDevice, setIsTouchDevice] = useState(false);

  const datasetRef = useRef<Terrain3DDataset | null>(null);
  const discoveryToastTimerRef = useRef<number | null>(null);
  const lastChatCountRef = useRef(0);

  const touchInputRef = useRef<TouchInputState>({
    moveX: 0,
    moveY: 0,
    sprint: false,
    jumpPressed: false,
  });

  const initialInviteCode = (() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  })();

  const mp = useMultiplayer();

  const inLobby = Boolean(mp.world && mp.playerId && mp.world.status === 'lobby');
  const inGame = Boolean(mp.world && mp.playerId && mp.world.status === 'in_game');

  // Sync SFX, Music, and Forest Ambience settings + localStorage persistence
  useEffect(() => {
    soundEngine.setVolume(settings.soundVolume);
    forestAudio.applySettings({
      musicEnabled: settings.musicEnabled,
      musicVolume: settings.musicVolume,
      musicTrack: settings.musicTrack,
      ambientVolume: settings.ambientVolume,
    });
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify({ name: playerName, color: playerColor }));
    } catch {
      // ignore
    }
  }, [playerName, playerColor]);

  useEffect(() => {
    try {
      localStorage.setItem(CHARACTER_KEY, selectedCharacterId);
    } catch {
      // ignore
    }
  }, [selectedCharacterId]);

  useEffect(() => {
    const checkTouch = () => {
      const hasTouch =
        'ontouchstart' in window ||
        navigator.maxTouchPoints > 0 ||
        window.innerWidth < 768;
      setIsTouchDevice(hasTouch);
    };
    checkTouch();
    window.addEventListener('resize', checkTouch);
    return () => window.removeEventListener('resize', checkTouch);
  }, []);

  // Soft audio chime on incoming chat from other explorers
  useEffect(() => {
    if (mp.chatMessages.length > lastChatCountRef.current) {
      const newest = mp.chatMessages[mp.chatMessages.length - 1];
      if (newest && !newest.system && newest.senderId !== mp.playerId) {
        soundEngine.playChatPing();
      }
    }
    lastChatCountRef.current = mp.chatMessages.length;
  }, [mp.chatMessages, mp.playerId]);

  const cycleAtmosphere = useCallback(() => {
    setSettings((prev) => {
      const idx = ATMOSPHERE_ORDER.indexOf(prev.atmosphere);
      const next = ATMOSPHERE_ORDER[(idx + 1) % ATMOSPHERE_ORDER.length];
      return { ...prev, atmosphere: next };
    });
  }, []);

  // Keyboard shortcuts while actively exploring in the 3D world
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
        if (e.code === 'Escape') {
          (e.target as HTMLElement).blur();
        }
        return;
      }
      if (!inGame) return;

      if (e.code === 'Escape') {
        if (settingsOpen) {
          setSettingsOpen(false);
        } else if (mapOpen) {
          setMapOpen(false);
        } else {
          setPaused((p) => !p);
        }
      } else if (e.code === 'KeyM' && !e.repeat && !paused && !settingsOpen) {
        setMapOpen((m) => !m);
      } else if (e.code === 'KeyT' && !e.repeat && !paused && !settingsOpen) {
        cycleAtmosphere();
      } else if (!paused && !mapOpen && !settingsOpen) {
        if (e.code === 'Digit1') setActiveEmote((cur) => (cur === 'wave' ? 'none' : 'wave'));
        else if (e.code === 'Digit2') setActiveEmote((cur) => (cur === 'cheer' ? 'none' : 'cheer'));
        else if (e.code === 'Digit3') setActiveEmote((cur) => (cur === 'sit' ? 'none' : 'sit'));
        else if (e.code === 'Digit4') setActiveEmote((cur) => (cur === 'point' ? 'none' : 'point'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inGame, settingsOpen, mapOpen, paused, cycleAtmosphere]);

  // Reset exploration HUD state when leaving world
  useEffect(() => {
    if (!mp.world) {
      setPaused(false);
      setMapOpen(false);
      setChatInputFocused(false);
      setActiveEmote('none');
      setDiscoveredIds([]);
      setRecentDiscovery(null);
      setVehicleState((prev) => ({
        ...prev,
        inVehicle: false,
        nearRover: false,
        speedKmh: 0,
      }));
    } else {
      // Clear hub view when successfully inside a room/lobby
      setHubView('menu');
    }
  }, [mp.world]);

  const handleLoadProgress = useCallback((pct: number, label: string, ready: boolean) => {
    setLoadProgress({ pct, label, ready });
  }, []);

  const handleDatasetReady = useCallback((ds: Terrain3DDataset | null) => {
    datasetRef.current = ds;
  }, []);

  const handleClearEmote = useCallback(() => {
    setActiveEmote('none');
  }, []);

  const handleLandmarkDiscovered = useCallback(
    (landmark: WorldLandmark) => {
      setDiscoveredIds((prev) => (prev.includes(landmark.id) ? prev : [...prev, landmark.id]));
      setRecentDiscovery(landmark);
      mp.announceDiscovery(landmark.name);

      if (discoveryToastTimerRef.current) {
        window.clearTimeout(discoveryToastTimerRef.current);
      }
      discoveryToastTimerRef.current = window.setTimeout(() => {
        setRecentDiscovery(null);
      }, 4500);
    },
    [mp],
  );

  const handleTeleport = useCallback((x: number, z: number, yaw?: number) => {
    setTeleportRequest((prev) => ({
      x,
      z,
      yaw,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleVehicleAction = useCallback((type: VehicleActionRequest['type']) => {
    setVehicleActionRequest((prev) => ({
      type,
      nonce: (prev?.nonce ?? 0) + 1,
    }));
  }, []);

  const handleOpenCharacterRoom = useCallback(() => {
    forestAudio.unlock();
    setPaused(false);
    setMapOpen(false);
    setLoadProgress({ pct: 0, label: 'Loading wilderness terrain...', ready: false });
    setSelectionRoomOpen(true);
  }, []);

  const handleCloseCharacterRoom = useCallback(() => {
    setSelectionRoomOpen(false);
  }, []);

  const handleConfirmCharacter = useCallback(
    (charId: CharacterId) => {
      setSelectedCharacterId(charId);
      setSelectionRoomOpen(false);
      setExited(false);
    },
    [],
  );

  const handleCreateRoomSubmit = useCallback(
    (opts: { isPublic: boolean; roomName: string; description: string; maxPlayers: number }) => {
      forestAudio.unlock();
      const payload = {
        roomName: opts.roomName,
        description: opts.description,
        maxPlayers: opts.maxPlayers,
        name: playerName,
        color: playerColor,
        characterId: selectedCharacterId,
      };
      if (opts.isPublic) {
        mp.createPublicRoom(payload);
      } else {
        mp.createPrivateRoom(payload);
      }
    },
    [mp, playerName, playerColor, selectedCharacterId],
  );

  const showTouchHud =
    inGame &&
    !paused &&
    !mapOpen &&
    (settings.showTouchControls === 'always' ||
      (settings.showTouchControls === 'auto' && isTouchDevice));

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#060f0a]">
      {/* Dedicated 3D Character Selection Room (exclusive WebGL context) */}
      {selectionRoomOpen ? (
        <CharacterSelectionRoom
          initialCharacterId={selectedCharacterId}
          graphicsQuality={settings.graphicsQuality}
          onConfirm={handleConfirmCharacter}
          onCancel={handleCloseCharacterRoom}
          cancelLabel={inGame ? 'Return to Forest' : 'Back to Menu'}
        />
      ) : (
        <ForestViewport
          world={inGame ? mp.world : null}
          playerId={inGame ? mp.playerId : null}
          characterId={selectedCharacterId}
          explorersRef={mp.explorersRef}
          latestBubbleByPlayerRef={mp.latestBubbleByPlayerRef}
          settings={settings}
          paused={paused || mapOpen || !inGame}
          chatInputFocused={chatInputFocused}
          touchInputRef={touchInputRef}
          teleportRequest={teleportRequest}
          vehicleActionRequest={vehicleActionRequest}
          activeEmote={activeEmote}
          onClearEmote={handleClearEmote}
          onSendUpdate={mp.sendExplorerUpdate}
          onAreaChange={setAreaName}
          onLandmarkDiscovered={handleLandmarkDiscovered}
          onStaminaChange={setStamina}
          onExplorerCoordsChange={setExplorerCoords}
          onVehicleStateChange={setVehicleState}
          onDatasetReady={handleDatasetReady}
          onLoadProgress={handleLoadProgress}
        />
      )}

      {/* Cinematic Opening Loading Screen */}
      {!selectionRoomOpen && !loadProgress.ready && (
        <CinematicLoader pct={loadProgress.pct} label={loadProgress.label} />
      )}

      {/* Exited State */}
      {!selectionRoomOpen && loadProgress.ready && exited && !mp.world && (
        <div className="fixed inset-0 z-20 flex items-center justify-center p-4">
          <ForestBackdrop scrim="deep" />
          <div className="relative z-10 w-full max-w-sm rounded-2xl bg-[#0a150f]/95 border border-white/14 p-7 text-center space-y-4 shadow-2xl">
            <h2 className="font-display text-2xl font-bold text-white">Session Ended</h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              You have left the forest canopy. Return to the hub whenever you are ready to explore again.
            </p>
            <button
              type="button"
              onClick={() => {
                setExited(false);
                setHubView('menu');
              }}
              className="w-full min-h-[46px] px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Return to Main Menu</span>
            </button>
          </div>
        </div>
      )}

      {/* Opening Hub / Room Browser / Create Room */}
      {!selectionRoomOpen && loadProgress.ready && !exited && !mp.world && (
        <>
          {hubView === 'menu' && (
            <MainMenu
              connected={mp.connected}
              playerName={playerName}
              playerColor={playerColor}
              selectedCharacterId={selectedCharacterId}
              initialInviteCode={initialInviteCode}
              publicRoomCount={mp.publicRooms.length}
              totalOnline={mp.totalOnline}
              settings={settings}
              error={mp.error}
              notice={mp.notice}
              onClearError={mp.clearError}
              onClearNotice={mp.clearNotice}
              onSettingsChange={setSettings}
              onNameChange={setPlayerName}
              onColorChange={setPlayerColor}
              onOpenCharacterRoom={handleOpenCharacterRoom}
              onOpenCreatePublic={() => {
                forestAudio.unlock();
                mp.clearError();
                setHubView('createPublic');
              }}
              onOpenCreatePrivate={() => {
                forestAudio.unlock();
                mp.clearError();
                setHubView('createPrivate');
              }}
              onOpenBrowser={() => {
                forestAudio.unlock();
                mp.clearError();
                mp.refreshRooms();
                setHubView('browse');
              }}
              onJoinPrivate={(code) => {
                forestAudio.unlock();
                mp.joinPrivateWorld(code, playerName, playerColor, selectedCharacterId);
              }}
              onOpenSettings={() => {
                forestAudio.unlock();
                setSettingsOpen(true);
              }}
              onExit={() => setExited(true)}
            />
          )}

          {(hubView === 'createPublic' || hubView === 'createPrivate') && (
            <RoomCreateModal
              initialMode={hubView === 'createPublic' ? 'public' : 'private'}
              connected={mp.connected}
              hostName={playerName}
              hostColor={playerColor}
              error={mp.error}
              onClearError={mp.clearError}
              onBack={() => {
                mp.clearError();
                setHubView('menu');
              }}
              onSubmit={handleCreateRoomSubmit}
            />
          )}

          {hubView === 'browse' && (
            <RoomBrowser
              connected={mp.connected}
              rooms={mp.publicRooms}
              totalOnline={mp.totalOnline}
              loading={mp.loadingRooms}
              error={mp.error}
              onClearError={mp.clearError}
              onBack={() => {
                mp.clearError();
                setHubView('menu');
              }}
              onRefresh={mp.refreshRooms}
              onCreatePublic={() => {
                mp.clearError();
                setHubView('createPublic');
              }}
              onCreatePrivate={() => {
                mp.clearError();
                setHubView('createPrivate');
              }}
              onJoinRoom={(roomId) => {
                forestAudio.unlock();
                mp.joinRoomById(roomId, playerName, playerColor, selectedCharacterId);
              }}
              onJoinByCode={(code) => {
                forestAudio.unlock();
                mp.joinPrivateWorld(code, playerName, playerColor, selectedCharacterId);
              }}
            />
          )}
        </>
      )}

      {/* Multiplayer Room Lobby (before host starts game) */}
      {!selectionRoomOpen && loadProgress.ready && inLobby && mp.world && mp.playerId && (
        <RoomLobby
          world={mp.world}
          playerId={mp.playerId}
          chatMessages={mp.chatMessages}
          settings={settings}
          error={mp.error}
          onClearError={mp.clearError}
          onSettingsChange={setSettings}
          onSetReady={mp.setReady}
          onUpdateRoomSettings={mp.updateRoomSettings}
          onKickPlayer={mp.kickPlayer}
          onSendChat={mp.sendChat}
          onStartGame={() => {
            forestAudio.unlock();
            mp.startGame();
          }}
          onLeave={mp.leaveWorld}
        />
      )}

      {/* Active Open-World Exploration HUD */}
      {!selectionRoomOpen && loadProgress.ready && inGame && mp.world && mp.playerId && (
        <ExplorationHud
          world={mp.world}
          playerId={mp.playerId}
          areaName={areaName}
          explorerCoords={explorerCoords}
          stamina={stamina}
          discoveredIds={discoveredIds}
          recentDiscovery={recentDiscovery}
          chatMessages={mp.chatMessages}
          activeEmote={activeEmote}
          atmosphere={settings.atmosphere}
          paused={paused}
          mapOpen={mapOpen}
          datasetRef={datasetRef}
          onSelectEmote={setActiveEmote}
          onSendChat={mp.sendChat}
          onChatFocusChange={setChatInputFocused}
          onTeleport={handleTeleport}
          onCycleAtmosphere={cycleAtmosphere}
          onToggleMap={() => setMapOpen((m) => !m)}
          onTogglePause={() => setPaused((p) => !p)}
          onOpenSettings={() => setSettingsOpen(true)}
          onOpenCharacterRoom={handleOpenCharacterRoom}
          onLeaveWorld={mp.leaveWorld}
          vehicleState={vehicleState}
          onVehicleAction={handleVehicleAction}
        />
      )}

      {/* Mobile Touch Joystick & Driving Controls */}
      {!selectionRoomOpen && showTouchHud && (
        <TouchControls
          touchInputRef={touchInputRef}
          inVehicle={vehicleState.inVehicle}
          nearRover={vehicleState.nearRover}
          onEnterExitVehicle={() => handleVehicleAction('toggleEnter')}
        />
      )}

      {/* Audio & World Settings Modal */}
      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onChange={setSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
}
