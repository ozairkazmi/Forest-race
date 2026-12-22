import 'dotenv/config';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import {
  CharacterId,
  ChatMessage,
  ClientMessage,
  DEFAULT_CHARACTER_ID,
  DEFAULT_ROOM_CAPACITY,
  EmoteId,
  ExplorerState,
  MAX_ROOM_CAPACITY,
  MIN_ROOM_CAPACITY,
  PublicRoomSummary,
  RoomStatus,
  ServerMessage,
  WorldRoomSnapshot,
  isValidCharacterId,
} from './src/shared/worldTypes.ts';
import { getCampSpawnPosition, getExplorerRegionLabel } from './src/shared/worldData.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const VALID_EMOTES = new Set<EmoteId>(['none', 'wave', 'cheer', 'sit', 'point']);

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  worldId: string | null;
  alive: boolean;
}

interface InternalExplorer {
  clientId: string;
  joinedAt: number;
  state: ExplorerState;
}

interface WorldInstance {
  id: string;
  code: string;
  name: string;
  description: string;
  isPublic: boolean;
  maxPlayers: number;
  hostId: string;
  hostName: string;
  status: RoomStatus;
  players: Map<string, InternalExplorer>;
  chatHistory: ChatMessage[];
  createdAt: number;
}

const clients = new Map<string, ConnectedClient>();
const worlds = new Map<string, WorldInstance>(); // keyed by unique room id
const worldsByCode = new Map<string, string>(); // uppercase code -> room id

let idCounter = 1;
function nextId(prefix = 'exp'): string {
  return `${prefix}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;
}

function generateUniqueCode(): string {
  for (let attempt = 0; attempt < 80; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    }
    if (!worldsByCode.has(code)) return code;
  }
  return `FW${Date.now().toString(36).slice(-4).toUpperCase()}`;
}

function sanitizeName(raw: unknown, fallback = 'Explorer'): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 18);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeRoomName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 42);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeDescription(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, 140);
}

function sanitizeCapacity(raw: unknown, fallback = DEFAULT_ROOM_CAPACITY): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(MIN_ROOM_CAPACITY, Math.min(MAX_ROOM_CAPACITY, Math.round(num)));
}

function sanitizeColor(raw: unknown): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
  return '#22c55e';
}

function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ').slice(0, 160);
}

function sanitizeCharacterId(raw: unknown): CharacterId {
  return isValidCharacterId(raw) ? raw : DEFAULT_CHARACTER_ID;
}

function normalizeInviteCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function send(ws: WebSocket, msg: ServerMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastWorld(world: WorldInstance, msg: ServerMessage) {
  const payload = JSON.stringify(msg);
  for (const exp of world.players.values()) {
    const client = clients.get(exp.clientId);
    if (client && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function getPublicRoomSummaries(): PublicRoomSummary[] {
  const list: PublicRoomSummary[] = [];
  for (const world of worlds.values()) {
    if (!world.isPublic || world.players.size === 0) continue;
    list.push({
      id: world.id,
      code: world.code,
      name: world.name,
      description: world.description,
      hostName: world.hostName,
      playerCount: world.players.size,
      maxPlayers: world.maxPlayers,
      status: world.status,
      isPublic: true,
      isFull: world.players.size >= world.maxPlayers,
      createdAt: world.createdAt,
    });
  }
  // Sort lobby rooms first, then by player count desc, then newest
  list.sort((a, b) => {
    if (a.isFull !== b.isFull) return a.isFull ? 1 : -1;
    if (a.status !== b.status) return a.status === 'lobby' ? -1 : 1;
    if (b.playerCount !== a.playerCount) return b.playerCount - a.playerCount;
    return b.createdAt - a.createdAt;
  });
  return list;
}

function getTotalExplorersInRooms(): number {
  let count = 0;
  for (const world of worlds.values()) {
    count += world.players.size;
  }
  return count;
}

let roomListBroadcastTimer: NodeJS.Timeout | null = null;
function scheduleRoomListBroadcast() {
  if (roomListBroadcastTimer) return;
  roomListBroadcastTimer = setTimeout(() => {
    roomListBroadcastTimer = null;
    const msg: ServerMessage = {
      type: 'rooms:list',
      rooms: getPublicRoomSummaries(),
      totalOnline: getTotalExplorersInRooms(),
      serverTime: Date.now(),
    };
    const payload = JSON.stringify(msg);
    for (const client of clients.values()) {
      if (!client.worldId && client.ws.readyState === WebSocket.OPEN) {
        client.ws.send(payload);
      }
    }
  }, 80);
}

function sendRoomListToClient(client: ConnectedClient) {
  send(client.ws, {
    type: 'rooms:list',
    rooms: getPublicRoomSummaries(),
    totalOnline: getTotalExplorersInRooms(),
    serverTime: Date.now(),
  });
}

function pushChat(world: WorldInstance, msg: ChatMessage) {
  world.chatHistory.push(msg);
  if (world.chatHistory.length > 50) {
    world.chatHistory.shift();
  }
  broadcastWorld(world, { type: 'world:chat', message: msg });
}

function syncHostFlags(world: WorldInstance) {
  for (const exp of world.players.values()) {
    exp.state.isHost = exp.clientId === world.hostId;
  }
}

function toSnapshot(world: WorldInstance): WorldRoomSnapshot {
  syncHostFlags(world);
  return {
    id: world.id,
    code: world.code,
    name: world.name,
    description: world.description,
    isPublic: world.isPublic,
    maxPlayers: world.maxPlayers,
    hostId: world.hostId,
    hostName: world.hostName,
    status: world.status,
    createdAt: world.createdAt,
    players: Array.from(world.players.values())
      .sort((a, b) => a.joinedAt - b.joinedAt)
      .map((p) => p.state),
    chatHistory: world.chatHistory,
  };
}

function createRoomInstance(opts: {
  name: string;
  description: string;
  isPublic: boolean;
  maxPlayers: number;
  hostClient: ConnectedClient;
  hostName: string;
  initialStatus?: RoomStatus;
}): WorldInstance {
  const id = nextId('rm');
  const code = generateUniqueCode();
  const world: WorldInstance = {
    id,
    code,
    name: opts.name,
    description: opts.description,
    isPublic: opts.isPublic,
    maxPlayers: opts.maxPlayers,
    hostId: opts.hostClient.id,
    hostName: opts.hostName,
    status: opts.initialStatus ?? 'lobby',
    players: new Map(),
    chatHistory: [
      {
        id: nextId('sys'),
        senderId: 'system',
        senderName: 'Forest Trail Log',
        senderColor: opts.isPublic ? '#34d399' : '#f59e0b',
        text: opts.isPublic
          ? `Public room "${opts.name}" opened. Invite code: ${code}.`
          : `Private room "${opts.name}" created. Share invite code ${code} with friends.`,
        timestamp: Date.now(),
        system: true,
      },
    ],
    createdAt: Date.now(),
  };
  worlds.set(id, world);
  worldsByCode.set(code, id);
  return world;
}

function deleteRoom(world: WorldInstance) {
  worlds.delete(world.id);
  worldsByCode.delete(world.code);
}

function removeClientFromWorld(client: ConnectedClient, reason = 'left') {
  if (!client.worldId) return;
  const world = worlds.get(client.worldId);
  client.worldId = null;
  if (!world) return;

  const leaving = world.players.get(client.id);
  world.players.delete(client.id);

  if (world.players.size === 0) {
    deleteRoom(world);
    scheduleRoomListBroadcast();
    return;
  }

  let hostTransferredTo: InternalExplorer | null = null;
  if (world.hostId === client.id) {
    // Transfer host privileges to the earliest-joined remaining explorer
    const sorted = Array.from(world.players.values()).sort((a, b) => a.joinedAt - b.joinedAt);
    const nextHost = sorted[0];
    if (nextHost) {
      world.hostId = nextHost.clientId;
      world.hostName = nextHost.state.name;
      nextHost.state.isReady = true;
      hostTransferredTo = nextHost;
    }
  }

  syncHostFlags(world);

  if (leaving) {
    pushChat(world, {
      id: nextId('sys'),
      senderId: 'system',
      senderName: 'Trail Log',
      senderColor: '#94a3b8',
      text:
        reason === 'kicked'
          ? `${leaving.state.name} was removed from the room by the host.`
          : `${leaving.state.name} left the room.`,
      timestamp: Date.now(),
      system: true,
    });
  }

  if (hostTransferredTo) {
    pushChat(world, {
      id: nextId('sys'),
      senderId: 'system',
      senderName: 'Trail Log',
      senderColor: '#f59e0b',
      text: `${hostTransferredTo.state.name} is now the room host.`,
      timestamp: Date.now(),
      system: true,
    });
  }

  broadcastWorld(world, { type: 'world:updated', world: toSnapshot(world) });

  if (world.status === 'in_game') {
    broadcastWorld(world, {
      type: 'world:positions',
      players: Array.from(world.players.values()).map((p) => p.state),
      serverTime: Date.now(),
    });
  }

  scheduleRoomListBroadcast();
}

function joinExplorerToWorld(
  client: ConnectedClient,
  world: WorldInstance,
  name: string,
  color: string,
  characterId: CharacterId = DEFAULT_CHARACTER_ID,
) {
  removeClientFromWorld(client);

  const slotIdx = world.players.size;
  const spawn = getCampSpawnPosition(slotIdx);
  const isHost = world.hostId === client.id;
  const state: ExplorerState = {
    id: client.id,
    name,
    color,
    characterId,
    x: spawn.x,
    y: 101.4,
    z: spawn.z,
    yaw: spawn.yaw,
    speed: 0,
    isJumping: false,
    isSprinting: false,
    inVehicle: false,
    emote: 'none',
    areaName: getExplorerRegionLabel(spawn.x, spawn.z),
    discoveredCount: 1,
    connected: true,
    isReady: isHost || world.status === 'in_game',
    isHost,
  };

  world.players.set(client.id, {
    clientId: client.id,
    joinedAt: Date.now(),
    state,
  });
  client.worldId = world.id;

  if (isHost) {
    world.hostName = name;
  }

  send(client.ws, {
    type: 'world:joined',
    world: toSnapshot(world),
    playerId: client.id,
  });

  if (slotIdx > 0) {
    pushChat(world, {
      id: nextId('sys'),
      senderId: 'system',
      senderName: 'Trail Log',
      senderColor: color,
      text: `${name} joined the ${world.status === 'in_game' ? 'forest' : 'lobby'}.`,
      timestamp: Date.now(),
      system: true,
    });
  }

  broadcastWorld(world, { type: 'world:updated', world: toSnapshot(world) });

  if (world.status === 'in_game') {
    broadcastWorld(world, {
      type: 'world:positions',
      players: Array.from(world.players.values()).map((p) => p.state),
      serverTime: Date.now(),
    });
  }

  scheduleRoomListBroadcast();
}

function getClientWorldAsHost(client: ConnectedClient): WorldInstance | null {
  if (!client.worldId) {
    send(client.ws, {
      type: 'world:error',
      code: 'ROOM_NOT_FOUND',
      message: 'You are not currently inside a room.',
    });
    return null;
  }
  const world = worlds.get(client.worldId);
  if (!world) {
    send(client.ws, {
      type: 'world:error',
      code: 'ROOM_NOT_FOUND',
      message: 'This room is no longer available.',
    });
    return null;
  }
  if (world.hostId !== client.id) {
    send(client.ws, {
      type: 'world:error',
      code: 'NOT_HOST',
      message: 'Only the room host can perform this action.',
    });
    return null;
  }
  return world;
}

async function startServer() {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      rooms: worlds.size,
      publicRooms: getPublicRoomSummaries().length,
      players: clients.size,
    });
  });

  app.get('/api/rooms', (_req, res) => {
    res.json({
      rooms: getPublicRoomSummaries(),
      totalOnline: getTotalExplorersInRooms(),
      serverTime: Date.now(),
    });
  });

  app.use(
    express.static(path.join(__dirname, 'public'), {
      maxAge: '1h',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.bin.gz')) {
          res.setHeader('Content-Type', 'application/octet-stream');
        }
      },
    }),
  );

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const clientId = nextId('p');
    const client: ConnectedClient = {
      id: clientId,
      ws,
      worldId: null,
      alive: true,
    };
    clients.set(clientId, client);

    send(ws, { type: 'welcome', playerId: clientId, serverTime: Date.now() });
    sendRoomListToClient(client);

    ws.on('pong', () => {
      client.alive = true;
    });

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        send(ws, { type: 'world:error', code: 'BAD_REQUEST', message: 'Invalid message payload.' });
        return;
      }

      if (!msg || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'rooms:list': {
          sendRoomListToClient(client);
          break;
        }

        case 'world:createPublic': {
          const name = sanitizeName(msg.name);
          const color = sanitizeColor(msg.color);
          const characterId = sanitizeCharacterId(msg.characterId);
          const roomName = sanitizeRoomName(msg.roomName, `${name}'s Forest`);
          const description = sanitizeDescription(msg.description);
          const maxPlayers = sanitizeCapacity(msg.maxPlayers, DEFAULT_ROOM_CAPACITY);

          const world = createRoomInstance({
            name: roomName,
            description,
            isPublic: true,
            maxPlayers,
            hostClient: client,
            hostName: name,
            initialStatus: 'lobby',
          });
          joinExplorerToWorld(client, world, name, color, characterId);
          break;
        }

        case 'world:createPrivate': {
          const name = sanitizeName(msg.name);
          const color = sanitizeColor(msg.color);
          const characterId = sanitizeCharacterId(msg.characterId);
          const roomName = sanitizeRoomName(msg.roomName, `${name}'s Gathering`);
          const description = sanitizeDescription(msg.description);
          const maxPlayers = sanitizeCapacity(msg.maxPlayers, DEFAULT_ROOM_CAPACITY);

          const world = createRoomInstance({
            name: roomName,
            description,
            isPublic: false,
            maxPlayers,
            hostClient: client,
            hostName: name,
            initialStatus: 'lobby',
          });
          joinExplorerToWorld(client, world, name, color, characterId);
          break;
        }

        case 'world:joinById': {
          const roomId = typeof msg.roomId === 'string' ? msg.roomId.trim() : '';
          const world = worlds.get(roomId);
          if (!world || (!world.isPublic && world.hostId !== client.id)) {
            send(ws, {
              type: 'world:error',
              code: 'ROOM_NOT_FOUND',
              message: 'That room is no longer available.',
            });
            return;
          }
          if (world.players.size >= world.maxPlayers && !world.players.has(clientId)) {
            send(ws, {
              type: 'world:error',
              code: 'WORLD_FULL',
              message: `"${world.name}" is full (${world.players.size}/${world.maxPlayers} explorers).`,
            });
            return;
          }
          const name = sanitizeName(msg.name);
          const color = sanitizeColor(msg.color);
          const characterId = sanitizeCharacterId(msg.characterId);
          joinExplorerToWorld(client, world, name, color, characterId);
          break;
        }

        case 'world:joinPublic': {
          const name = sanitizeName(msg.name);
          const color = sanitizeColor(msg.color);
          const characterId = sanitizeCharacterId(msg.characterId);
          let target: WorldInstance | undefined;
          for (const world of worlds.values()) {
            if (world.isPublic && world.players.size < world.maxPlayers) {
              target = world;
              break;
            }
          }
          if (!target) {
            target = createRoomInstance({
              name: `${name}'s Forest`,
              description: 'Open-world woodland exploration session.',
              isPublic: true,
              maxPlayers: DEFAULT_ROOM_CAPACITY,
              hostClient: client,
              hostName: name,
              initialStatus: 'in_game',
            });
          }
          joinExplorerToWorld(client, target, name, color, characterId);
          break;
        }

        case 'world:joinPrivate': {
          const normalized = normalizeInviteCode(msg.code);
          const roomId = worldsByCode.get(normalized);
          const world = roomId ? worlds.get(roomId) : undefined;
          if (normalized.length < 4 || !world) {
            send(ws, {
              type: 'world:error',
              code: 'INVALID_CODE',
              message: 'No room found for that invitation code. Please double-check and try again.',
            });
            return;
          }
          if (world.players.size >= world.maxPlayers && !world.players.has(clientId)) {
            send(ws, {
              type: 'world:error',
              code: 'WORLD_FULL',
              message: `"${world.name}" is full (${world.maxPlayers}/${world.maxPlayers} explorers).`,
            });
            return;
          }
          const name = sanitizeName(msg.name);
          const color = sanitizeColor(msg.color);
          const characterId = sanitizeCharacterId(msg.characterId);
          joinExplorerToWorld(client, world, name, color, characterId);
          break;
        }

        case 'lobby:setReady': {
          if (!client.worldId) return;
          const world = worlds.get(client.worldId);
          if (!world) return;
          const exp = world.players.get(clientId);
          if (!exp) return;
          exp.state.isReady = Boolean(msg.ready);
          broadcastWorld(world, { type: 'world:updated', world: toSnapshot(world) });
          break;
        }

        case 'lobby:updateSettings': {
          const world = getClientWorldAsHost(client);
          if (!world) return;
          if (typeof msg.roomName === 'string') {
            world.name = sanitizeRoomName(msg.roomName, world.name);
          }
          if (typeof msg.description === 'string') {
            world.description = sanitizeDescription(msg.description);
          }
          if (typeof msg.maxPlayers === 'number') {
            const minAllowed = Math.max(MIN_ROOM_CAPACITY, world.players.size);
            world.maxPlayers = Math.max(minAllowed, Math.min(MAX_ROOM_CAPACITY, Math.round(msg.maxPlayers)));
          }
          if (typeof msg.isPublic === 'boolean') {
            world.isPublic = msg.isPublic;
          }
          broadcastWorld(world, { type: 'world:updated', world: toSnapshot(world) });
          scheduleRoomListBroadcast();
          break;
        }

        case 'lobby:kickPlayer': {
          const world = getClientWorldAsHost(client);
          if (!world) return;
          const targetId = typeof msg.targetPlayerId === 'string' ? msg.targetPlayerId : '';
          if (!targetId || targetId === client.id) return;
          const targetClient = clients.get(targetId);
          if (!world.players.has(targetId)) return;
          if (targetClient) {
            removeClientFromWorld(targetClient, 'kicked');
            send(targetClient.ws, {
              type: 'world:kicked',
              reason: `You were removed from "${world.name}" by the host.`,
            });
          } else {
            world.players.delete(targetId);
            broadcastWorld(world, { type: 'world:updated', world: toSnapshot(world) });
            scheduleRoomListBroadcast();
          }
          break;
        }

        case 'lobby:startGame': {
          const world = getClientWorldAsHost(client);
          if (!world) return;
          if (world.status === 'in_game') {
            send(client.ws, { type: 'world:started', world: toSnapshot(world), serverTime: Date.now() });
            return;
          }
          world.status = 'in_game';
          for (const exp of world.players.values()) {
            exp.state.isReady = true;
          }
          pushChat(world, {
            id: nextId('sys'),
            senderId: 'system',
            senderName: 'Forest Trail Log',
            senderColor: '#34d399',
            text: `${world.hostName} started the forest expedition. Have a wonderful adventure!`,
            timestamp: Date.now(),
            system: true,
          });
          const snapshot = toSnapshot(world);
          broadcastWorld(world, {
            type: 'world:started',
            world: snapshot,
            serverTime: Date.now(),
          });
          scheduleRoomListBroadcast();
          break;
        }

        case 'world:leave': {
          removeClientFromWorld(client);
          send(ws, { type: 'world:left' });
          sendRoomListToClient(client);
          break;
        }

        case 'player:update': {
          if (!client.worldId) return;
          const world = worlds.get(client.worldId);
          if (!world || world.status !== 'in_game') return;
          const exp = world.players.get(clientId);
          if (!exp) return;

          const u = msg.state;
          if (
            !Number.isFinite(u.x) ||
            !Number.isFinite(u.y) ||
            !Number.isFinite(u.z) ||
            !Number.isFinite(u.yaw) ||
            !Number.isFinite(u.speed)
          ) {
            return;
          }

          exp.state.x = Math.max(10, Math.min(1014, u.x));
          exp.state.y = Math.max(-50, Math.min(420, u.y));
          exp.state.z = Math.max(-2038, Math.min(1014, u.z));
          exp.state.yaw = u.yaw;
          exp.state.speed = Math.max(0, Math.min(55, u.speed));
          exp.state.isJumping = Boolean(u.isJumping);
          exp.state.isSprinting = Boolean(u.isSprinting);
          exp.state.inVehicle = Boolean(u.inVehicle);
          if (u.characterId !== undefined && isValidCharacterId(u.characterId)) {
            exp.state.characterId = u.characterId;
          }
          exp.state.emote = VALID_EMOTES.has(u.emote) ? u.emote : 'none';
          exp.state.areaName =
            typeof u.areaName === 'string' && u.areaName.trim()
              ? u.areaName.trim().slice(0, 40)
              : getExplorerRegionLabel(exp.state.x, exp.state.z);
          exp.state.discoveredCount = Math.max(0, Math.min(20, Math.floor(Number(u.discoveredCount) || 0)));
          break;
        }

        case 'player:chat': {
          if (!client.worldId) return;
          const world = worlds.get(client.worldId);
          if (!world) return;
          const exp = world.players.get(clientId);
          if (!exp) return;
          const text = sanitizeChatText(msg.text);
          if (!text) return;
          pushChat(world, {
            id: nextId('msg'),
            senderId: exp.state.id,
            senderName: exp.state.name,
            senderColor: exp.state.color,
            text,
            timestamp: Date.now(),
          });
          break;
        }

        case 'player:discover': {
          if (!client.worldId) return;
          const world = worlds.get(client.worldId);
          if (!world) return;
          const exp = world.players.get(clientId);
          if (!exp) return;
          const landmarkName = sanitizeName(msg.landmarkName);
          pushChat(world, {
            id: nextId('disc'),
            senderId: 'system',
            senderName: 'Discovery',
            senderColor: '#34d399',
            text: `${exp.state.name} discovered ${landmarkName}!`,
            timestamp: Date.now(),
            system: true,
          });
          break;
        }
      }
    });

    ws.on('close', () => {
      removeClientFromWorld(client);
      clients.delete(clientId);
    });
  });

  // 20 Hz synchronized explorer state broadcast (only active in-game rooms)
  setInterval(() => {
    const now = Date.now();
    for (const world of worlds.values()) {
      if (world.players.size === 0 || world.status !== 'in_game') continue;
      const players = Array.from(world.players.values()).map((p) => p.state);
      broadcastWorld(world, { type: 'world:positions', players, serverTime: now });
    }
  }, 50);

  // Heartbeat keepalive (15s) + stale empty room cleanup
  setInterval(() => {
    for (const client of clients.values()) {
      if (!client.alive) {
        client.ws.terminate();
        continue;
      }
      client.alive = false;
      if (client.ws.readyState === WebSocket.OPEN) {
        client.ws.ping();
      }
    }
    const now = Date.now();
    for (const world of Array.from(worlds.values())) {
      if (world.players.size === 0 && now - world.createdAt > 30000) {
        deleteRoom(world);
      }
    }
  }, 15000);

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Forest Race Open-World server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Forest Race server:', err);
  process.exit(1);
});
