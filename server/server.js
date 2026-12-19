'use strict';

const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { WebSocketServer, WebSocket } = require('ws');
const Engine = require('../public/game-engine');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });
const PORT = Number(process.env.PORT) || 3000;
const rooms = new Map();
const socketSessions = new Map();

app.disable('x-powered-by');
app.use(express.static(path.join(__dirname, '..', 'public'), {
  extensions: ['html'],
  setHeaders(res, filePath) {
    if (/\.(html|js|css)$/.test(filePath) || filePath.endsWith('.webmanifest')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    if (filePath.endsWith('.webmanifest')) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    }
  }
}));
app.get('/health', (_req, res) => res.json({ ok: true, service: 'mench-plus', rooms: rooms.size }));
app.get('/api/status', (_req, res) => {
  res.json({ online: true, rooms: rooms.size, game: 'Mench Plus', version: '1.7.0' });
});

function send(socket, type, data = {}) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    try {
      socket.send(JSON.stringify({ type, ...data }));
    } catch {
      try { socket.terminate(); } catch { /* socket already closed */ }
    }
  }
}

function sendError(socket, message, extra = {}) {
  send(socket, 'error', { message, ...extra });
}

function makeCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = Array.from({ length: 6 }, () => alphabet[crypto.randomInt(0, alphabet.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function safeName(value) {
  const name = String(value || '').replace(/[<>]/g, '').trim().slice(0, 20);
  return name || 'بازیکن';
}

function roomSnapshot(room) {
  return {
    code: room.code,
    maxPlayers: room.maxPlayers,
    hostId: room.hostId,
    started: room.started,
    players: room.players.map(player => ({
      id: player.id,
      name: player.name,
      connected: Boolean(player.socket && player.socket.readyState === WebSocket.OPEN)
    }))
  };
}

function syncConnectionFlags(room) {
  if (!room.state) return;
  room.state.players.forEach(statePlayer => {
    const roomPlayer = room.players.find(item => item.id === statePlayer.id);
    statePlayer.connected = Boolean(roomPlayer?.socket && roomPlayer.socket.readyState === WebSocket.OPEN);
  });
}

function broadcastRoom(room) {
  syncConnectionFlags(room);
  const snapshot = roomSnapshot(room);
  room.players.forEach(player => send(player.socket, 'room', { room: snapshot }));
}

function broadcastState(room, type = 'state') {
  syncConnectionFlags(room);
  const snapshot = roomSnapshot(room);
  room.players.forEach(player => send(player.socket, type, { state: room.state, room: snapshot }));
}

function getSession(socket) {
  const session = socketSessions.get(socket);
  if (!session) return null;
  const room = rooms.get(session.code);
  if (!room) return null;
  const player = room.players.find(item => item.id === session.playerId);
  if (!player) return null;
  return { room, player };
}

function restoreRoomFromSnapshot(code, playerId, recovery) {
  if (!recovery || typeof recovery !== 'object') return null;
  const sourceRoom = recovery.room;
  const sourceState = recovery.state;
  if (!sourceRoom || sourceRoom.code !== code || !Array.isArray(sourceRoom.players)) return null;
  if (sourceRoom.players.length < 2 || sourceRoom.players.length > 4) return null;

  const ids = new Set();
  const players = [];
  for (const item of sourceRoom.players) {
    const id = String(item?.id || '');
    if (!id || id.length > 80 || ids.has(id)) return null;
    ids.add(id);
    players.push({ id, name: safeName(item?.name), socket: null });
  }
  if (!ids.has(playerId) || !ids.has(String(sourceRoom.hostId || ''))) return null;

  const requestedMax = Number(sourceRoom.maxPlayers);
  const maxPlayers = Math.min(4, Math.max(players.length, Number.isInteger(requestedMax) ? requestedMax : players.length));
  const started = sourceRoom.started === true;
  let state = null;

  if (started) {
    if (!sourceState || !Array.isArray(sourceState.players) || !Array.isArray(sourceState.tokens)) return null;
    if (sourceState.players.length !== players.length || sourceState.tokens.length !== players.length) return null;
    if (!Number.isInteger(sourceState.currentPlayer) || sourceState.currentPlayer < 0 || sourceState.currentPlayer >= players.length) return null;
    if (sourceState.dice !== null && (!Number.isInteger(sourceState.dice) || sourceState.dice < 1 || sourceState.dice > 6)) return null;
    if (!Number.isInteger(sourceState.turnNumber) || sourceState.turnNumber < 1) return null;
    if (!Number.isInteger(sourceState.consecutiveSixes) || sourceState.consecutiveSixes < 0 || sourceState.consecutiveSixes > 2) return null;
    if (!['playing', 'finished'].includes(sourceState.status)) return null;
    if (sourceState.winner !== null && (!Number.isInteger(sourceState.winner) || sourceState.winner < 0 || sourceState.winner >= players.length)) return null;
    if (sourceState.status === 'finished' && sourceState.winner === null) return null;
    if (sourceState.status === 'playing' && sourceState.winner !== null) return null;

    for (let i = 0; i < players.length; i += 1) {
      if (String(sourceState.players[i]?.id || '') !== players[i].id) return null;
      if (!Array.isArray(sourceState.tokens[i]) || sourceState.tokens[i].length !== 4) return null;
      if (!sourceState.tokens[i].every(value => Number.isInteger(value) && value >= 0 && value <= 56)) return null;
    }

    state = Engine.createGame(players.map(player => ({ id: player.id, name: player.name, isAI: false, connected: false })));
    state.tokens = sourceState.tokens.map(tokens => tokens.slice());
    state.currentPlayer = sourceState.currentPlayer;
    state.dice = sourceState.dice;
    state.lastRoll = Number.isInteger(sourceState.lastRoll) && sourceState.lastRoll >= 1 && sourceState.lastRoll <= 6 ? sourceState.lastRoll : null;
    state.consecutiveSixes = sourceState.consecutiveSixes;
    state.winner = sourceState.winner;
    state.status = sourceState.status;
    state.turnNumber = sourceState.turnNumber;
    state.lastEvent = String(sourceState.lastEvent || 'بازی بازیابی شد.').slice(0, 180);
  }

  return {
    code,
    maxPlayers,
    hostId: String(sourceRoom.hostId),
    players,
    started,
    state,
    createdAt: Date.now(),
    lastActivity: Date.now()
  };
}

function attachPlayer(room, player, socket) {
  if (player.socket && player.socket !== socket && player.socket.readyState === WebSocket.OPEN) {
    try { player.socket.close(4001, 'Session moved'); } catch { /* no-op */ }
  }
  player.socket = socket;
  socketSessions.set(socket, { code: room.code, playerId: player.id });
  room.lastActivity = Date.now();
}

function createRoom(socket, message) {
  const requested = Number(message.maxPlayers);
  const maxPlayers = Math.min(4, Math.max(2, Number.isInteger(requested) ? requested : 4));
  const player = {
    id: crypto.randomUUID(),
    name: safeName(message.name),
    socket
  };
  const code = makeCode();
  const room = {
    code,
    maxPlayers,
    hostId: player.id,
    players: [player],
    started: false,
    state: null,
    createdAt: Date.now(),
    lastActivity: Date.now()
  };
  rooms.set(code, room);
  attachPlayer(room, player, socket);
  send(socket, 'created', { playerId: player.id, isHost: true, room: roomSnapshot(room) });
  broadcastRoom(room);
}

function joinRoom(socket, message) {
  const code = String(message.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  let room = rooms.get(code);
  const reconnectId = String(message.playerId || '');
  if (!room && reconnectId && message.recovery) {
    room = restoreRoomFromSnapshot(code, reconnectId, message.recovery);
    if (room) {
      rooms.set(code, room);
      console.log(`Room ${code} restored from a player snapshot.`);
    }
  }
  if (!room) return sendError(socket, 'اتاقی با این کد پیدا نشد.');

  if (reconnectId) {
    const existing = room.players.find(player => player.id === reconnectId);
    if (existing) {
      attachPlayer(room, existing, socket);
      send(socket, 'joined', { playerId: existing.id, isHost: existing.id === room.hostId, room: roomSnapshot(room) });
      broadcastRoom(room);
      if (room.started && room.state) send(socket, 'game', { state: room.state, room: roomSnapshot(room) });
      return;
    }
  }

  if (room.started) return sendError(socket, 'این بازی شروع شده و امکان ورود بازیکن جدید وجود ندارد.');
  if (room.players.length >= room.maxPlayers) return sendError(socket, 'ظرفیت این اتاق تکمیل شده است.');

  const player = { id: crypto.randomUUID(), name: safeName(message.name), socket };
  room.players.push(player);
  room.lastActivity = Date.now();
  attachPlayer(room, player, socket);
  send(socket, 'joined', { playerId: player.id, isHost: false, room: roomSnapshot(room) });
  broadcastRoom(room);
}

function reconnect(socket, message) {
  const code = String(message.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  joinRoom(socket, { ...message, code, playerId: message.playerId });
}

function startGame(socket) {
  const session = getSession(socket);
  if (!session) return sendError(socket, 'ابتدا وارد یک اتاق شو.');
  const { room, player } = session;
  if (player.id !== room.hostId) return sendError(socket, 'فقط میزبان می‌تواند بازی را شروع کند.');
  if (room.started) return sendError(socket, 'بازی قبلاً شروع شده است.');
  if (room.players.length < 2) return sendError(socket, 'برای شروع بازی حداقل دو بازیکن لازم است.');

  room.started = true;
  room.state = Engine.createGame(room.players.map(item => ({
    id: item.id,
    name: item.name,
    isAI: false,
    connected: Boolean(item.socket && item.socket.readyState === WebSocket.OPEN)
  })));
  room.lastActivity = Date.now();
  broadcastState(room, 'game');
}

function rollDice(socket) {
  const session = getSession(socket);
  if (!session) return sendError(socket, 'اتاق بازی پیدا نشد.');
  const { room, player } = session;
  if (!room.started || !room.state) return sendError(socket, 'بازی هنوز شروع نشده است.');
  const current = room.state.players[room.state.currentPlayer];
  const authoritative = { state: room.state, room: roomSnapshot(room) };
  if (!current || current.id !== player.id) return sendError(socket, 'الان نوبت شما نیست.', authoritative);
  if (room.state.dice !== null) return sendError(socket, 'ابتدا مهرهٔ قابل حرکت را انتخاب کن.', authoritative);

  room.state = Engine.roll(room.state);
  if (room.state.dice !== null && Engine.getMovableTokens(room.state).length === 0) {
    room.state = Engine.resolveNoMoves(room.state);
  }
  room.lastActivity = Date.now();
  broadcastState(room);
}

function sendRoomChat(socket, message) {
  const session = getSession(socket);
  if (!session) return sendError(socket, 'ابتدا وارد یک اتاق شو.');
  const { room, player } = session;
  if (typeof message.text !== 'string') return sendError(socket, 'متن پیام معتبر نیست.');
  const text = message.text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!text) return;

  const now = Date.now();
  if (now - (player.lastChatAt || 0) < 650) return;
  player.lastChatAt = now;
  room.lastActivity = now;
  const payload = {
    senderId: player.id,
    senderName: player.name,
    text,
    sentAt: now
  };
  room.players.forEach(member => send(member.socket, 'chat', payload));
}

function moveToken(socket, message) {
  const session = getSession(socket);
  if (!session) return sendError(socket, 'اتاق بازی پیدا نشد.');
  const { room, player } = session;
  if (!room.started || !room.state) return sendError(socket, 'بازی هنوز شروع نشده است.');
  const current = room.state.players[room.state.currentPlayer];
  const authoritative = { state: room.state, room: roomSnapshot(room) };
  if (!current || current.id !== player.id) return sendError(socket, 'الان نوبت شما نیست.', authoritative);
  const tokenIndex = Number(message.tokenIndex);
  if (!Number.isInteger(tokenIndex) || !Engine.getMovableTokens(room.state).includes(tokenIndex)) {
    return sendError(socket, 'این مهره امکان حرکت ندارد.', authoritative);
  }
  room.state = Engine.move(room.state, tokenIndex);
  room.lastActivity = Date.now();
  broadcastState(room);
}

function leaveRoom(socket) {
  const session = getSession(socket);
  if (!session) {
    send(socket, 'left');
    return;
  }
  const { room, player } = session;
  socketSessions.delete(socket);
  if (room.started) {
    // During a running match, keep the seat reserved so this player can reconnect.
    if (player.socket === socket) player.socket = null;
    room.lastActivity = Date.now();
    broadcastRoom(room);
  } else {
    room.players = room.players.filter(item => item.id !== player.id);
    if (room.players.length === 0) rooms.delete(room.code);
    else {
      if (room.hostId === player.id) room.hostId = room.players[0].id;
      room.lastActivity = Date.now();
      broadcastRoom(room);
    }
  }
  send(socket, 'left');
}

wss.on('connection', socket => {
  socket.isAlive = true;
  socket.on('pong', () => { socket.isAlive = true; });
  socket.on('error', error => { console.warn('WebSocket error:', error.message); });
  socket.on('message', raw => {
    let message;
    try { message = JSON.parse(raw.toString()); }
    catch { return sendError(socket, 'پیام ارسالی معتبر نیست.'); }
    if (!message || typeof message.type !== 'string') return sendError(socket, 'نوع درخواست مشخص نیست.');

    try {
      switch (message.type) {
        case 'heartbeat': return send(socket, 'heartbeat', { at: Date.now() });
        case 'create': return createRoom(socket, message);
        case 'join': return joinRoom(socket, message);
        case 'reconnect': return reconnect(socket, message);
        case 'start': return startGame(socket);
        case 'roll': return rollDice(socket);
        case 'move': return moveToken(socket, message);
        case 'chat': return sendRoomChat(socket, message);
        case 'leave': return leaveRoom(socket);
        default: return sendError(socket, 'درخواست ناشناخته است.');
      }
    } catch (error) {
      console.error('Request error:', error);
      sendError(socket, 'خطای داخلی سرور رخ داد.');
    }
  });

  socket.on('close', () => {
    const session = getSession(socket);
    socketSessions.delete(socket);
    if (!session) return;
    const { room, player } = session;
    if (player.socket === socket) player.socket = null;
    room.lastActivity = Date.now();
    broadcastRoom(room);
  });
});

// Detect half-open connections (for example, Wi-Fi loss without a clean close event).
const websocketHeartbeat = setInterval(() => {
  for (const socket of wss.clients) {
    if (socket.isAlive === false) {
      socket.terminate();
      continue;
    }
    socket.isAlive = false;
    try { socket.ping(); } catch { socket.terminate(); }
  }
}, 25000);
websocketHeartbeat.unref();

// Keep abandoned rooms for two hours so players can recover a match after a longer connection loss.
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    const hasConnectedPlayer = room.players.some(player => player.socket && player.socket.readyState === WebSocket.OPEN);
    if (!hasConnectedPlayer && now - room.lastActivity > 2 * 60 * 60 * 1000) rooms.delete(code);
  }
}, 5 * 60 * 1000).unref();

server.listen(PORT, () => {
  console.log(`Mench Plus server listening on port ${PORT}`);
});
