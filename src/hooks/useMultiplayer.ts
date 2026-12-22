import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CharacterId,
  ChatMessage,
  ClientInputUpdate,
  ClientMessage,
  DEFAULT_CHARACTER_ID,
  DEFAULT_ROOM_CAPACITY,
  ExplorerState,
  PublicRoomSummary,
  ServerMessage,
  WorldRoomSnapshot,
} from '../shared/worldTypes';

export interface CreateRoomPayload {
  roomName: string;
  description: string;
  maxPlayers: number;
  name: string;
  color: string;
  characterId?: CharacterId;
}

export interface MultiplayerHook {
  connected: boolean;
  playerId: string | null;
  world: WorldRoomSnapshot | null;
  publicRooms: PublicRoomSummary[];
  totalOnline: number;
  loadingRooms: boolean;
  explorersRef: React.MutableRefObject<Map<string, ExplorerState>>;
  chatMessages: ChatMessage[];
  latestBubbleByPlayerRef: React.MutableRefObject<Map<string, { text: string; expiresAt: number }>>;
  error: string | null;
  notice: string | null;
  clearError: () => void;
  clearNotice: () => void;
  refreshRooms: () => void;
  createPublicRoom: (payload: CreateRoomPayload) => void;
  createPrivateRoom: (payload: CreateRoomPayload) => void;
  joinRoomById: (roomId: string, name: string, color: string, characterId?: CharacterId) => void;
  joinPublicWorld: (name: string, color: string, characterId?: CharacterId) => void;
  joinPrivateWorld: (code: string, name: string, color: string, characterId?: CharacterId) => void;
  setReady: (ready: boolean) => void;
  updateRoomSettings: (patch: {
    roomName?: string;
    description?: string;
    maxPlayers?: number;
    isPublic?: boolean;
  }) => void;
  kickPlayer: (targetPlayerId: string) => void;
  startGame: () => void;
  leaveWorld: () => void;
  sendExplorerUpdate: (state: ClientInputUpdate) => void;
  sendChat: (text: string) => void;
  announceDiscovery: (landmarkName: string) => void;
}

export function useMultiplayer(): MultiplayerHook {
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const [connected, setConnected] = useState(false);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [world, setWorld] = useState<WorldRoomSnapshot | null>(null);
  const [publicRooms, setPublicRooms] = useState<PublicRoomSummary[]>([]);
  const [totalOnline, setTotalOnline] = useState(0);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const explorersRef = useRef<Map<string, ExplorerState>>(new Map());
  const latestBubbleByPlayerRef = useRef<Map<string, { text: string; expiresAt: number }>>(new Map());
  const lastWorldUiSyncRef = useRef<number>(0);

  const sendMsg = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const fetchRoomsHttp = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch('/api/rooms', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.rooms)) {
        setPublicRooms(data.rooms);
      }
      if (typeof data.totalOnline === 'number') {
        setTotalOnline(data.totalOnline);
      }
    } catch {
      // ignore transient network errors; WS reconnect will refresh
    } finally {
      setLoadingRooms(false);
    }
  }, []);

  useEffect(() => {
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (disposed) return;
        setConnected(true);
        ws.send(JSON.stringify({ type: 'rooms:list' } satisfies ClientMessage));
      };

      ws.onmessage = (ev) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(ev.data) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'welcome':
            setPlayerId(msg.playerId);
            break;

          case 'rooms:list':
            setPublicRooms(msg.rooms);
            setTotalOnline(msg.totalOnline);
            setLoadingRooms(false);
            break;

          case 'world:joined':
            setError(null);
            setNotice(null);
            setPlayerId(msg.playerId);
            setWorld(msg.world);
            setChatMessages(msg.world.chatHistory);
            explorersRef.current.clear();
            msg.world.players.forEach((p) => explorersRef.current.set(p.id, p));
            break;

          case 'world:updated':
            setWorld(msg.world);
            explorersRef.current.clear();
            msg.world.players.forEach((p) => explorersRef.current.set(p.id, p));
            break;

          case 'world:started':
            setError(null);
            setWorld(msg.world);
            explorersRef.current.clear();
            msg.world.players.forEach((p) => explorersRef.current.set(p.id, p));
            break;

          case 'world:positions': {
            const nextMap = new Map<string, ExplorerState>();
            msg.players.forEach((p) => nextMap.set(p.id, p));
            explorersRef.current = nextMap;

            const now = performance.now();
            setWorld((prev) => {
              if (!prev) return prev;
              const rosterChanged =
                prev.players.length !== msg.players.length ||
                prev.players.some((p, i) => p.id !== msg.players[i]?.id);
              if (!rosterChanged && now - lastWorldUiSyncRef.current < 950) {
                return prev;
              }
              lastWorldUiSyncRef.current = now;
              return { ...prev, players: msg.players };
            });
            break;
          }

          case 'world:chat':
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === msg.message.id)) return prev;
              return [...prev.slice(-60), msg.message];
            });
            if (!msg.message.system) {
              latestBubbleByPlayerRef.current.set(msg.message.senderId, {
                text: msg.message.text,
                expiresAt: performance.now() + 5500,
              });
            }
            break;

          case 'world:left':
            setWorld(null);
            setChatMessages([]);
            explorersRef.current.clear();
            latestBubbleByPlayerRef.current.clear();
            break;

          case 'world:kicked':
            setWorld(null);
            setChatMessages([]);
            explorersRef.current.clear();
            latestBubbleByPlayerRef.current.clear();
            setNotice(msg.reason);
            break;

          case 'world:error':
            setError(msg.message);
            break;
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setConnected(false);
        setWorld(null);
        setChatMessages([]);
        explorersRef.current.clear();
        reconnectTimerRef.current = window.setTimeout(connect, 1800);
      };
    };

    connect();
    fetchRoomsHttp();
    return () => {
      disposed = true;
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      wsRef.current?.close();
    };
  }, [fetchRoomsHttp]);

  const refreshRooms = useCallback(() => {
    setLoadingRooms(true);
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      sendMsg({ type: 'rooms:list' });
    }
    fetchRoomsHttp();
  }, [sendMsg, fetchRoomsHttp]);

  const createPublicRoom = useCallback(
    (payload: CreateRoomPayload) => {
      setError(null);
      setNotice(null);
      sendMsg({
        type: 'world:createPublic',
        roomName: payload.roomName,
        description: payload.description,
        maxPlayers: payload.maxPlayers || DEFAULT_ROOM_CAPACITY,
        name: payload.name,
        color: payload.color,
        characterId: payload.characterId ?? DEFAULT_CHARACTER_ID,
      });
    },
    [sendMsg],
  );

  const createPrivateRoom = useCallback(
    (payload: CreateRoomPayload) => {
      setError(null);
      setNotice(null);
      sendMsg({
        type: 'world:createPrivate',
        roomName: payload.roomName,
        description: payload.description,
        maxPlayers: payload.maxPlayers || DEFAULT_ROOM_CAPACITY,
        name: payload.name,
        color: payload.color,
        characterId: payload.characterId ?? DEFAULT_CHARACTER_ID,
      });
    },
    [sendMsg],
  );

  const joinRoomById = useCallback(
    (roomId: string, name: string, color: string, characterId: CharacterId = DEFAULT_CHARACTER_ID) => {
      setError(null);
      setNotice(null);
      sendMsg({ type: 'world:joinById', roomId, name, color, characterId });
    },
    [sendMsg],
  );

  const joinPublicWorld = useCallback(
    (name: string, color: string, characterId: CharacterId = DEFAULT_CHARACTER_ID) => {
      setError(null);
      setNotice(null);
      sendMsg({ type: 'world:joinPublic', name, color, characterId });
    },
    [sendMsg],
  );

  const joinPrivateWorld = useCallback(
    (code: string, name: string, color: string, characterId: CharacterId = DEFAULT_CHARACTER_ID) => {
      setError(null);
      setNotice(null);
      sendMsg({ type: 'world:joinPrivate', code, name, color, characterId });
    },
    [sendMsg],
  );

  const setReady = useCallback(
    (ready: boolean) => {
      sendMsg({ type: 'lobby:setReady', ready });
    },
    [sendMsg],
  );

  const updateRoomSettings = useCallback(
    (patch: {
      roomName?: string;
      description?: string;
      maxPlayers?: number;
      isPublic?: boolean;
    }) => {
      sendMsg({ type: 'lobby:updateSettings', ...patch });
    },
    [sendMsg],
  );

  const kickPlayer = useCallback(
    (targetPlayerId: string) => {
      sendMsg({ type: 'lobby:kickPlayer', targetPlayerId });
    },
    [sendMsg],
  );

  const startGame = useCallback(() => {
    setError(null);
    sendMsg({ type: 'lobby:startGame' });
  }, [sendMsg]);

  const leaveWorld = useCallback(() => {
    sendMsg({ type: 'world:leave' });
    setWorld(null);
    setChatMessages([]);
    explorersRef.current.clear();
  }, [sendMsg]);

  const sendExplorerUpdate = useCallback(
    (state: ClientInputUpdate) => {
      sendMsg({ type: 'player:update', state });
    },
    [sendMsg],
  );

  const sendChat = useCallback(
    (text: string) => {
      const cleaned = text.trim();
      if (cleaned) sendMsg({ type: 'player:chat', text: cleaned });
    },
    [sendMsg],
  );

  const announceDiscovery = useCallback(
    (landmarkName: string) => {
      sendMsg({ type: 'player:discover', landmarkName });
    },
    [sendMsg],
  );

  return {
    connected,
    playerId,
    world,
    publicRooms,
    totalOnline,
    loadingRooms,
    explorersRef,
    chatMessages,
    latestBubbleByPlayerRef,
    error,
    notice,
    clearError: () => setError(null),
    clearNotice: () => setNotice(null),
    refreshRooms,
    createPublicRoom,
    createPrivateRoom,
    joinRoomById,
    joinPublicWorld,
    joinPrivateWorld,
    setReady,
    updateRoomSettings,
    kickPlayer,
    startGame,
    leaveWorld,
    sendExplorerUpdate,
    sendChat,
    announceDiscovery,
  };
}
