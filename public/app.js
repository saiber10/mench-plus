(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const Engine = window.LudoEngine;
  const COLORS = Engine.COLORS;
  // چیدمان کلاسیک منچ: چهار پایگاه در گوشه‌ها و مسیر پیوسته در امتداد لبه‌های داخلی آن‌ها.
  const CELL = 36;
  const OFFSET = 18;
  const START_INDEX = Engine.START_INDEX;
  const TRACK = [
    [6, 1], [6, 2], [6, 3], [6, 4], [6, 5], [6, 6], [5, 6],
    [4, 6], [3, 6], [2, 6], [1, 6], [0, 6], [0, 7],
    [0, 8], [1, 8], [2, 8], [3, 8], [4, 8], [5, 8], [6, 8],
    [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [7, 13],
    [8, 13], [8, 12], [8, 11], [8, 10], [8, 9], [8, 8],
    [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8], [14, 7],
    [14, 6], [13, 6], [12, 6], [11, 6], [10, 6], [9, 6], [8, 6],
    [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [7, 1]
  ];
  const HOME_LANES = [
    [[7, 2], [7, 3], [7, 4], [7, 5]],
    [[1, 7], [2, 7], [3, 7], [4, 7]],
    [[7, 12], [7, 11], [7, 10], [7, 9]],
    [[13, 7], [12, 7], [11, 7], [10, 7]]
  ];
  const SPAWN_POINTS = [
    [[84, 84], [168, 84], [84, 168], [168, 168]],
    [[432, 84], [516, 84], [432, 168], [516, 168]],
    [[432, 432], [516, 432], [432, 516], [516, 516]],
    [[84, 432], [168, 432], [84, 516], [168, 516]]
  ];
  const START_CLASS = ['start-red', 'start-green', 'start-yellow', 'start-blue'];
  const LANE_CLASS = ['lane-red', 'lane-green', 'lane-yellow', 'lane-blue'];
  const DIE_DIGITS = ['۱', '۲', '۳', '۴', '۵', '۶'];

  let gameState = null;
  let isOnline = false;
  let onlineSocket = null;
  let onlineSessionReady = false;
  let roomData = null;
  let myPlayerId = null;
  let isHost = false;
  let soundEnabled = true;
  let aiTimer = null;
  let gameEpoch = 0;
  let lastShownWinner = null;
  let pendingOnlineRequest = null;
  let leaveTimer = null;
  let reconnectTimer = null;
  let heartbeatTimer = null;
  let connectionAttemptTimer = null;
  let lastHeartbeatAckAt = 0;
  let reconnectAttempts = 0;
  let reconnectNoticeShown = false;

  function faNumber(value) {
    return String(value).replace(/[0-9]/g, digit => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
  }

  function colorByIndex(index) {
    return COLORS[index] || COLORS[0];
  }

  function svgCell(row, col, className = 'track-cell') {
    // خانه‌های مسیر و راه‌های رنگی به شکل دایره، مطابق صفحهٔ کلاسیک منچ.
    const cx = OFFSET + col * CELL + CELL / 2;
    const cy = OFFSET + row * CELL + CELL / 2;
    return `<circle class="${className}" cx="${cx}" cy="${cy}" r="16.4" />`;
  }

  function createBoardBase() {
    const trackCells = TRACK.map(([row, col], index) => {
      let className = 'track-cell';
      const colorStart = START_INDEX.indexOf(index);
      if (colorStart >= 0) className += ` ${START_CLASS[colorStart]}`;
      return svgCell(row, col, className);
    }).join('');

    const lanes = HOME_LANES.map((lane, playerIndex) => lane.map(([row, col], laneIndex) => {
      return svgCell(row, col, `lane-cell ${LANE_CLASS[playerIndex]} goal-slot`);
    }).join('')).join('');
    const camps = [
      { x: 31, y: 31, color: '#ff596d', label: 'قرمز', positions: SPAWN_POINTS[0] },
      { x: 379, y: 31, color: '#35c98b', label: 'سبز', positions: SPAWN_POINTS[1] },
      { x: 379, y: 379, color: '#ffc64b', label: 'زرد', positions: SPAWN_POINTS[2] },
      { x: 31, y: 379, color: '#5995ff', label: 'آبی', positions: SPAWN_POINTS[3] }
    ];
    const campMarkup = camps.map(camp => {
      const slots = camp.positions.map(([x, y]) => `<circle class="camp-slot" cx="${x}" cy="${y}" r="19" />`).join('');
      return `<g>
        <rect class="camp-box" x="${camp.x}" y="${camp.y}" width="190" height="190" rx="17" fill="${camp.color}" fill-opacity=".94" stroke="${camp.color}" />
        <rect class="camp-inner" x="${camp.x + 15}" y="${camp.y + 15}" width="160" height="160" rx="14" />
        <text class="camp-title" x="${camp.x + 95}" y="${camp.y + 35}">${camp.label}</text>
        ${slots}
      </g>`;
    }).join('');

    return `<defs>
      <linearGradient id="boardSurface" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff8e8"/><stop offset="1" stop-color="#d8d0bb"/></linearGradient>
      <linearGradient id="redToken" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffb3bb"/><stop offset=".48" stop-color="#ff596d"/><stop offset="1" stop-color="#c62c4b"/></linearGradient>
      <linearGradient id="greenToken" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b0f5d4"/><stop offset=".48" stop-color="#35c98b"/><stop offset="1" stop-color="#168056"/></linearGradient>
      <linearGradient id="yellowToken" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff6bf"/><stop offset=".48" stop-color="#ffc64b"/><stop offset="1" stop-color="#c88a1c"/></linearGradient>
      <linearGradient id="blueToken" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c8dcff"/><stop offset=".48" stop-color="#5995ff"/><stop offset="1" stop-color="#2857b4"/></linearGradient>
      <filter id="tokenShadow" x="-80%" y="-80%" width="260%" height="280%"><feGaussianBlur in="SourceAlpha" stdDeviation="2.2" result="blur"/><feOffset dy="3" result="offset"/><feComponentTransfer><feFuncA type="linear" slope=".42"/></feComponentTransfer><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      <filter id="tokenGlow" x="-100%" y="-100%" width="300%" height="300%"><feGaussianBlur stdDeviation="3" result="blur"/><feFlood flood-color="#fff4bf" flood-opacity=".9"/><feComposite in2="blur" operator="in"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>
    <rect class="board-base" x="8" y="8" width="584" height="584" rx="25" />
    <rect x="14" y="14" width="572" height="572" rx="21" fill="none" stroke="rgba(125,110,81,.32)" stroke-width="2" />
    ${campMarkup}
    ${trackCells}
    ${lanes}
    <circle class="dice-pad" cx="300" cy="300" r="21" />
    <circle class="dice-pad-inner" cx="300" cy="300" r="15" />`;
  }

  function tokenPosition(playerIndex, tokenIndex, progress) {
    if (progress === 0) return SPAWN_POINTS[playerIndex][tokenIndex];
    if (progress >= 1 && progress <= 52) {
      const trackIndex = Engine.getTrackPosition(playerIndex, progress);
      const [row, col] = TRACK[trackIndex];
      return [OFFSET + col * CELL + CELL / 2, OFFSET + row * CELL + CELL / 2];
    }
    if (progress >= 53 && progress <= 56) {
      const [row, col] = HOME_LANES[playerIndex][progress - 53];
      return [OFFSET + col * CELL + CELL / 2, OFFSET + row * CELL + CELL / 2];
    }
    return SPAWN_POINTS[playerIndex][tokenIndex];
  }

  function tokenMarkup(playerIndex, tokenIndex, x, y, isMovable) {
    const id = ['redToken', 'greenToken', 'yellowToken', 'blueToken'][playerIndex];
    const klass = isMovable ? 'token movable' : 'token';
    const ring = isMovable ? '<circle class="movable-ring" r="17" />' : '';
    return `<g class="${klass}" data-player="${playerIndex}" data-token="${tokenIndex}" transform="translate(${x} ${y})">
      ${ring}
      <ellipse cx="0" cy="7" rx="10.5" ry="4.5" fill="rgba(30,34,48,.22)" />
      <circle r="11.5" fill="url(#${id})" stroke="rgba(255,255,255,.84)" stroke-width="1.3" />
      <ellipse cx="-2.8" cy="-4" rx="3.4" ry="2.1" fill="rgba(255,255,255,.62)" />
      <text class="token-number" x="0" y="1">${tokenIndex + 1}</text>
    </g>`;
  }

  function renderBoard() {
    const board = $('#gameBoard');
    if (!board || !gameState) return;
    const movable = gameState.dice === null ? [] : Engine.getMovableTokens(gameState);
    const ownsTurn = isOnline ? gameState.players[gameState.currentPlayer]?.id === myPlayerId : !gameState.players[gameState.currentPlayer]?.isAI;
    const canControl = isOnline ? ownsTurn && onlineSessionReady && onlineSocket?.readyState === WebSocket.OPEN : ownsTurn;
    const movableSet = new Set(canControl ? movable : []);
    const items = [];
    const occupied = new Map();
    gameState.tokens.forEach((tokens, playerIndex) => {
      tokens.forEach((progress, tokenIndex) => {
        const [rawX, rawY] = tokenPosition(playerIndex, tokenIndex, progress);
        const cellKey = `${Math.round(rawX)}:${Math.round(rawY)}`;
        const stackIndex = occupied.get(cellKey) || 0;
        occupied.set(cellKey, stackIndex + 1);
        const offsets = [[0, 0], [8, -5], [-8, -5], [0, 8]];
        const [dx, dy] = offsets[stackIndex % offsets.length];
        const canMove = playerIndex === gameState.currentPlayer && movableSet.has(tokenIndex);
        items.push(tokenMarkup(playerIndex, tokenIndex, rawX + dx, rawY + dy, canMove));
      });
    });
    board.innerHTML = `${createBoardBase()}${items.join('')}`;
  }

  function renderPlayers() {
    if (!gameState) return;
    const current = gameState.players[gameState.currentPlayer];
    const colorIndex = gameState.currentPlayer;
    const color = colorByIndex(colorIndex);
    $('#activePlayerOrb').style.background = `linear-gradient(145deg, ${lighten(color.hex)}, ${color.hex})`;
    $('#activePlayerName').textContent = current?.name || 'بازیکن';
    $('#activePlayerSub').textContent = current?.isAI ? 'هوش مصنوعی در حال بازی است' : (isOnline ? (current?.connected === false ? 'اتصال قطع شده؛ نوبت محفوظ است' : (current?.id === myPlayerId ? 'نوبت شماست' : 'در انتظار حرکت حریف')) : 'مهره‌های خودت را حرکت بده');
    const ownsTurn = isOnline ? current?.id === myPlayerId : !current?.isAI;
    const onlineReady = !isOnline || (onlineSessionReady && onlineSocket?.readyState === WebSocket.OPEN);
    const canControl = ownsTurn && onlineReady;
    const legal = gameState.dice == null ? [] : Engine.getMovableTokens(gameState);
    const rollButton = $('#rollBtn');
    const canRoll = gameState.status === 'playing' && gameState.dice === null && canControl;
    rollButton.disabled = !canRoll;
    $('#rollLabel').textContent = gameState.dice !== null ? 'انتخاب مهره' : (isOnline && !onlineReady && ownsTurn ? 'اتصال مجدد...' : (canControl ? 'پرتاب تاس' : 'منتظر نوبت'));
    rollButton.setAttribute('aria-label', $('#rollLabel').textContent);
    $('#diceCaption').textContent = gameState.dice !== null
      ? (legal.length ? `${faNumber(legal.length)} مهره امکان حرکت دارد` : 'حرکتی وجود ندارد')
      : (canControl ? 'با آوردن ۶ مهره وارد بازی می‌شود' : 'نوبت بازیکن دیگر است');
    const status = $('#turnStatus');
    if (gameState.status === 'finished') status.textContent = 'بازی به پایان رسید.';
    else if (!canControl) status.textContent = isOnline && ownsTurn && !onlineReady ? 'اتصال قطع شده؛ در حال بازگشت خودکار به همین بازی...' : (current?.isAI ? 'ربات در حال تصمیم‌گیری است...' : (current?.connected === false ? 'اتصال این بازیکن قطع شده؛ بازی برای بازگشتش متوقف می‌ماند.' : 'حرکت بازیکن دیگر'));
    else if (gameState.dice !== null && legal.length) status.textContent = 'یکی از مهره‌های روشن‌شده را انتخاب کن.';
    else if (gameState.dice !== null) status.textContent = 'مهره‌ای برای حرکت نداری.';
    else status.textContent = 'برای شروع نوبت، تاس را پرتاب کن.';

    const number = gameState.lastRoll ? DIE_DIGITS[gameState.lastRoll - 1] : '?';
    $('#diceCube').innerHTML = `<b>${number}</b>`;
    $('#playerCountLabel').textContent = `${faNumber(gameState.players.length)} نفر`;
    $('#roundLabel').textContent = `نوبت ${faNumber(gameState.turnNumber)}`;
    $('#lastEvent').textContent = gameState.lastEvent || 'بازی شروع شد.';
    $('#playerList').innerHTML = gameState.players.map((player, index) => {
      const c = colorByIndex(index);
      const active = index === gameState.currentPlayer ? ' active' : '';
      const sub = player.isAI ? 'ربات' : (isOnline ? (player.connected === false ? 'قطع‌شده' : 'آنلاین') : 'بازیکن');
      return `<div class="player-row${active}"><i class="player-dot" style="background:${c.hex}"></i><strong>${escapeHtml(player.name)}</strong><small>${sub}</small></div>`;
    }).join('');
  }

  function lighten(hex) {
    const num = parseInt(hex.replace('#', ''), 16);
    const r = Math.min(255, ((num >> 16) & 255) + 60);
    const g = Math.min(255, ((num >> 8) & 255) + 60);
    const b = Math.min(255, (num & 255) + 60);
    return `rgb(${r},${g},${b})`;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }

  function renderGame() {
    if (!gameState) return;
    renderPlayers();
    renderBoard();
    $('#boardMetaText').textContent = isOnline ? 'مسابقهٔ آنلاین' : 'بازی دوستانه';
    $('#gameRoomBadge').hidden = !isOnline || !roomData?.code;
    $('#gameRoomBadge').textContent = roomData?.code ? `اتاق ${roomData.code}` : '';
    if (gameState.status === 'finished' && lastShownWinner !== gameState.winner) {
      lastShownWinner = gameState.winner;
      const winner = gameState.players[gameState.winner];
      showModal('🏆', 'قهرمان بازی!', `<p><strong>${escapeHtml(winner.name)}</strong> هر چهار خانهٔ مقصد رنگی را با مهره‌هایش پر کرد و برنده شد.</p>`, 'بازگشت به منو', returnHome);
    }
  }

  function showScreen(name) {
    $('#homeScreen').hidden = name !== 'home';
    $('#lobbyScreen').hidden = name !== 'lobby';
    $('#gameScreen').hidden = name !== 'game';
    const chatVisible = isOnline && Boolean(roomData?.code) && (name === 'lobby' || name === 'game');
    $('#chatMessageStack').hidden = !chatVisible;
    $('#chatComposer').hidden = !chatVisible;
    document.body.classList.toggle('has-room-chat', chatVisible);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function startLocalGame(mode) {
    clearTimeout(aiTimer);
    gameEpoch += 1;
    isOnline = false;
    onlineSessionReady = false;
    roomData = null;
    myPlayerId = null;
    lastShownWinner = null;
    let configs;
    if (mode === 'solo') {
      const playerName = ($('#onlineName').value || 'بازیکن').trim().slice(0, 20) || 'بازیکن';
      configs = [
        { id: 'local-human', name: playerName, isAI: false },
        { id: 'ai-green', name: 'ربات سبز', isAI: true },
        { id: 'ai-yellow', name: 'ربات زرد', isAI: true },
        { id: 'ai-blue', name: 'ربات آبی', isAI: true }
      ];
    } else {
      const count = Number(mode.split('-')[1]);
      configs = Array.from({ length: count }, (_, index) => ({ id: `local-${index}`, name: `بازیکن ${faNumber(index + 1)}`, isAI: false }));
    }
    gameState = Engine.createGame(configs);
    $('#gameBackBtn').textContent = '→ خروج از بازی';
    $('#newGameBtn').textContent = '↻ بازی جدید';
    showScreen('game');
    renderGame();
    maybeRunAI();
  }

  function updateConnectionLabel(online, text) {
    const pill = document.querySelector('.connection-pill');
    pill.classList.toggle('offline', !online);
    $('#connectionLabel').textContent = text;
  }

  function getWebSocketUrl() {
    const configured = (window.LUDO_CONFIG?.API_BASE || '').trim().replace(/\/$/, '');
    let base = configured;
    if (!base) {
      if (location.protocol === 'http:' || location.protocol === 'https:') base = location.origin;
      else return null;
    }
    if (base.startsWith('https://')) return `wss://${base.slice(8)}/ws`;
    if (base.startsWith('http://')) return `ws://${base.slice(7)}/ws`;
    return null;
  }

  function readSavedSession() {
    try {
      const saved = JSON.parse(localStorage.getItem('ludoSession') || 'null');
      if (saved?.code && saved?.playerId) return saved;
    } catch { /* ignore malformed local session */ }
    return null;
  }

  function persistOnlineSnapshot() {
    if (!isOnline || !roomData?.code || !myPlayerId) return;
    try {
      const previous = readSavedSession() || {};
      localStorage.setItem('ludoSession', JSON.stringify({
        code: roomData.code,
        playerId: myPlayerId,
        name: previous.name || roomData.players?.find(player => player.id === myPlayerId)?.name || 'بازیکن',
        room: roomData,
        state: gameState || null,
        savedAt: Date.now()
      }));
    } catch { /* storage may be unavailable or full */ }
  }

  function getRecoveryPayload(saved = readSavedSession()) {
    if (!saved?.room || saved.room.code !== saved.code) return undefined;
    if (saved.room.started && !saved.state) return undefined;
    return { room: saved.room, state: saved.state || null };
  }

  function stopHeartbeat() {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
    lastHeartbeatAckAt = 0;
  }

  function stopConnectionAttemptTimer() {
    clearTimeout(connectionAttemptTimer);
    connectionAttemptTimer = null;
  }

  // هر دو ثانیه یک پیام واقعی به سرور می‌فرستیم و فقط پس از دریافت پاسخ،
  // اتصال را سالم در نظر می‌گیریم؛ OPEN بودن WebSocket به‌تنهایی کافی نیست.
  const HEARTBEAT_INTERVAL_MS = 2000;
  const HEARTBEAT_TIMEOUT_MS = 7000;
  const RECONNECT_INTERVAL_MS = 2000;

  function sendHeartbeat(socket) {
    if (socket !== onlineSocket || socket.readyState !== WebSocket.OPEN) return;

    // در صورت جمع شدن داده‌ها در صف ارسال، اتصال عملاً پاسخ‌گو نیست.
    if (socket.bufferedAmount > 128 * 1024) {
      try { socket.close(4003, 'Heartbeat queue stalled'); } catch { /* no-op */ }
      return;
    }

    if (lastHeartbeatAckAt && Date.now() - lastHeartbeatAckAt > HEARTBEAT_TIMEOUT_MS) {
      try { socket.close(4003, 'Heartbeat timeout'); } catch { /* no-op */ }
      return;
    }

    try {
      socket.send(JSON.stringify({ type: 'heartbeat', sentAt: Date.now() }));
    } catch {
      try { socket.close(4003, 'Heartbeat send failed'); } catch { /* no-op */ }
    }
  }

  function startHeartbeat(socket) {
    stopHeartbeat();
    lastHeartbeatAckAt = Date.now();
    sendHeartbeat(socket);
    heartbeatTimer = setInterval(() => sendHeartbeat(socket), HEARTBEAT_INTERVAL_MS);
  }

  function scheduleReconnect() {
    if (!isOnline || reconnectTimer) return;
    const saved = readSavedSession();
    if (!saved) {
      isOnline = false;
      updateConnectionLabel(false, 'اتصال قطع شد');
      return;
    }

    // اتصال مجدد با فاصلهٔ ثابت دو ثانیه انجام می‌شود تا در اینترنت ناپایدار
    // بازیکن مدت طولانی منتظر مرحلهٔ بعدی تلاش نماند.
    const delay = RECONNECT_INTERVAL_MS;
    reconnectAttempts += 1;
    updateConnectionLabel(false, 'تلاش برای اتصال مجدد');
    if (!reconnectNoticeShown) {
      showToast('ارتباط موقتاً قطع شد؛ بازی حفظ می‌شود و اتصال را خودکار برقرار می‌کنیم.');
      reconnectNoticeShown = true;
    }

    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      const current = readSavedSession();
      if (!current || !isOnline) return;
      if (navigator.onLine === false) {
        scheduleReconnect();
        return;
      }
      connectForRoom({
        type: 'reconnect',
        code: current.code,
        playerId: current.playerId,
        name: current.name || 'بازیکن',
        recovery: getRecoveryPayload(current)
      }, { automatic: true });
    }, delay);
  }

  function connectForRoom(request, options = {}) {
    const automatic = options.automatic === true;
    const wsUrl = getWebSocketUrl();
    if (!wsUrl) {
      showToast('برای بازی آنلاین، آدرس سرور را در فایل config.js تنظیم کن.');
      $('#onlineHint').textContent = 'سرور آنلاین هنوز تنظیم نشده است؛ بازی آفلاین قابل استفاده است.';
      updateConnectionLabel(false, 'آفلاین');
      return;
    }

    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    stopHeartbeat();
    stopConnectionAttemptTimer();
    onlineSessionReady = false;
    pendingOnlineRequest = request;

    const previous = onlineSocket;
    onlineSocket = null;
    if (previous && previous.readyState < WebSocket.CLOSING) {
      try { previous.close(4000, 'Replacing connection'); } catch { /* no-op */ }
    }

    if (!automatic) {
      $('#createRoomBtn').disabled = true;
      $('#joinRoomBtn').disabled = true;
      $('#onlineHint').textContent = 'در حال اتصال به سرور بازی...';
    }
    updateConnectionLabel(false, automatic ? 'اتصال مجدد...' : 'در حال اتصال');

    let socket;
    try {
      socket = new WebSocket(wsUrl);
      onlineSocket = socket;
    } catch (error) {
      onlineSocket = null;
      if (automatic) scheduleReconnect();
      else {
        showToast('اتصال به سرور برقرار نشد. آدرس سرور را بررسی کن.');
        $('#createRoomBtn').disabled = false;
        $('#joinRoomBtn').disabled = false;
      }
      return;
    }

    // بعضی شبکه‌ها اتصال را در حالت CONNECTING نگه می‌دارند و close/error دیر می‌رسد.
    connectionAttemptTimer = setTimeout(() => {
      if (onlineSocket === socket && socket.readyState === WebSocket.CONNECTING) {
        try { socket.close(4002, 'Connection open timeout'); } catch { /* no-op */ }
      }
    }, 8000);

    socket.addEventListener('open', () => {
      if (onlineSocket !== socket) return;
      stopConnectionAttemptTimer();
      updateConnectionLabel(false, 'در حال تأیید اتاق...');
      startHeartbeat(socket);
      try {
        socket.send(JSON.stringify(request));
        // WebSocket opening is not enough: wait for the server to confirm room membership.
        connectionAttemptTimer = setTimeout(() => {
          if (onlineSocket === socket && !onlineSessionReady) {
            try { socket.close(4002, 'Room handshake timeout'); } catch { /* no-op */ }
          }
        }, 8000);
      } catch {
        try { socket.close(4002, 'Initial request failed'); } catch { /* no-op */ }
      }
    });

    socket.addEventListener('message', event => {
      if (onlineSocket !== socket) return;
      let message;
      try { message = JSON.parse(event.data); } catch { return; }
      handleServerMessage(message);
    });

    socket.addEventListener('close', () => {
      if (onlineSocket !== socket) return;
      onlineSocket = null;
      onlineSessionReady = false;
      stopHeartbeat();
      stopConnectionAttemptTimer();
      if (gameState && !$('#gameScreen').hidden) renderGame();
      updateConnectionLabel(false, isOnline ? 'اتصال مجدد...' : 'اتصال قطع شد');
      if (isOnline) {
        scheduleReconnect();
      } else {
        $('#createRoomBtn').disabled = false;
        $('#joinRoomBtn').disabled = false;
      }
    });

    socket.addEventListener('error', () => {
      if (onlineSocket !== socket) return;
      updateConnectionLabel(false, 'خطای اتصال');
      if (!automatic) {
        $('#onlineHint').textContent = 'اتصال برقرار نشد؛ وضعیت سرور و آدرس را بررسی کن.';
      }
    });
  }

  function sendOnline(type, payload = {}) {
    if (!onlineSocket || onlineSocket.readyState !== WebSocket.OPEN || (isOnline && !onlineSessionReady)) {
      if (isOnline && (!onlineSocket || onlineSocket.readyState !== WebSocket.OPEN)) scheduleReconnect();
      showToast(isOnline ? 'در حال اتصال مجدد؛ پس از اتصال دوباره حرکت کن.' : 'اتصال آنلاین برقرار نیست.');
      return false;
    }
    try {
      onlineSocket.send(JSON.stringify({ type, ...payload }));
      return true;
    } catch {
      try { onlineSocket.close(); } catch { /* no-op */ }
      return false;
    }
  }

  function bindChatKeyboardBehavior() {
    const input = $('#chatInput');
    if (!input) return;

    const updateComposerPosition = () => {
      const inputFocused = document.activeElement === input;
      let keyboardOffset = 0;
      const viewport = window.visualViewport;

      // On browsers that only resize the visual viewport, lift the composer
      // by the part hidden behind the on-screen keyboard. If the layout
      // viewport itself is resized, this naturally remains zero.
      if (inputFocused && viewport) {
        const visibleBottom = viewport.height + viewport.offsetTop;
        keyboardOffset = Math.max(0, window.innerHeight - visibleBottom);
      }

      document.documentElement.style.setProperty(
        '--chat-keyboard-offset',
        `${Math.round(keyboardOffset)}px`
      );
      document.body.classList.toggle('chat-input-focused', inputFocused);
    };

    const settlePosition = () => {
      updateComposerPosition();
      // Some mobile browsers report the new visual viewport in a few steps
      // while the keyboard animation is running.
      [100, 250, 450].forEach(delay => setTimeout(updateComposerPosition, delay));
    };

    input.addEventListener('focus', settlePosition);
    input.addEventListener('blur', updateComposerPosition);
    window.visualViewport?.addEventListener('resize', updateComposerPosition);
    window.visualViewport?.addEventListener('scroll', updateComposerPosition);
    window.addEventListener('resize', updateComposerPosition);
    window.addEventListener('orientationchange', settlePosition);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) settlePosition();
    });

    updateComposerPosition();
  }

  function clearChatMessages() {
    const stack = $('#chatMessageStack');
    if (!stack) return;
    stack.querySelectorAll('.chat-toast-message').forEach(item => clearTimeout(item._removeTimer));
    stack.replaceChildren();
  }

  function addChatMessage(message) {
    if (!message || typeof message.text !== 'string' || !$('#chatMessageStack')) return;
    const stack = $('#chatMessageStack');
    const item = document.createElement('div');
    item.className = 'chat-toast-message';

    const author = document.createElement('span');
    author.className = 'chat-toast-author';
    author.textContent = String(message.senderName || 'بازیکن').slice(0, 20);

    const body = document.createElement('span');
    body.className = 'chat-toast-text';
    body.textContent = message.text.slice(0, 200);

    item.append(author, body);
    stack.insertBefore(item, stack.firstChild);
    item._removeTimer = setTimeout(() => {
      item.remove();
    }, 5000);
  }

  function submitChatMessage(event) {
    event.preventDefault();
    const input = $('#chatInput');
    const text = input.value.trim();
    if (!text) return;
    if (!isOnline || !onlineSessionReady || onlineSocket?.readyState !== WebSocket.OPEN) {
      showToast('برای ارسال پیام، اتصال اتاق باید برقرار باشد.');
      return;
    }
    if (sendOnline('chat', { text: text.slice(0, 200) })) input.value = '';
  }

  function handleServerMessage(message) {
    if (message.type === 'error') {
      if (message.state) gameState = message.state;
      if (message.room) roomData = message.room;
      if (message.message === 'اتاقی با این کد پیدا نشد.') {
        stopConnectionAttemptTimer();
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
        onlineSessionReady = false;
        const saved = readSavedSession();
        const canRecover = Boolean(getRecoveryPayload(saved));
        if (canRecover) {
          updateConnectionLabel(false, 'بازیابی اتاق ناموفق؛ تلاش دوباره');
          showToast('اتاق هنوز در دسترس نیست؛ وضعیت ذخیره‌شده حفظ شده و دوباره تلاش می‌کنیم.');
          try { onlineSocket?.close(4004, 'Room recovery retry'); } catch { /* no-op */ }
        } else {
          isOnline = false;
          stopHeartbeat();
          updateConnectionLabel(false, 'اتاق پیدا نشد');
          try { onlineSocket?.close(4004, 'Room not found'); } catch { /* no-op */ }
          showToast('اتاق در سرور پیدا نشد و نسخهٔ ذخیره‌شده‌ای برای بازیابی وجود ندارد.');
        }
      }
      if (gameState && !$('#gameScreen').hidden) renderGame();
      showToast(message.message || 'خطایی رخ داد.');
      $('#onlineHint').textContent = message.message || 'خطایی رخ داد.';
      $('#lobbyMessage').textContent = message.message || 'خطایی رخ داد.';
      $('#createRoomBtn').disabled = false;
      $('#joinRoomBtn').disabled = false;
      return;
    }
    if (message.type === 'created' || message.type === 'joined') {
      if (!pendingOnlineRequest?.type || pendingOnlineRequest.type !== 'reconnect') clearChatMessages();
      stopConnectionAttemptTimer();
      isOnline = true;
      onlineSessionReady = true;
      reconnectAttempts = 0;
      reconnectNoticeShown = false;
      updateConnectionLabel(true, 'متصل به سرور');
      myPlayerId = message.playerId;
      roomData = message.room;
      isHost = message.isHost === true;
      const savedName = ($('#onlineName').value || roomData.players?.find(player => player.id === myPlayerId)?.name || 'بازیکن').trim().slice(0, 20) || 'بازیکن';
      try {
        const previous = readSavedSession() || {};
        localStorage.setItem('ludoSession', JSON.stringify({ ...previous, code: roomData.code, playerId: myPlayerId, name: savedName, room: roomData, state: gameState || previous.state || null, savedAt: Date.now() }));
      } catch { /* storage is optional */ }
      $('#createRoomBtn').disabled = false;
      $('#joinRoomBtn').disabled = false;
      showScreen('lobby');
      renderLobby();
      persistOnlineSnapshot();
      return;
    }
    if (message.type === 'room') {
      roomData = message.room;
      isHost = roomData?.hostId === myPlayerId;
      renderLobby();
      if (gameState && Array.isArray(roomData?.players)) {
        gameState.players.forEach(statePlayer => {
          const roomPlayer = roomData.players.find(item => item.id === statePlayer.id);
          if (roomPlayer) statePlayer.connected = roomPlayer.connected;
        });
        renderGame();
      }
      persistOnlineSnapshot();
      return;
    }
    if (message.type === 'game') {
      isOnline = true;
      onlineSessionReady = true;
      gameState = message.state;
      if (message.room) roomData = message.room;
      showScreen('game');
      renderGame();
      persistOnlineSnapshot();
      return;
    }
    if (message.type === 'state') {
      gameState = message.state;
      if (message.room) roomData = message.room;
      renderGame();
      persistOnlineSnapshot();
      return;
    }
    if (message.type === 'chat') {
      addChatMessage(message);
      return;
    }
    if (message.type === 'heartbeat') {
      lastHeartbeatAckAt = Date.now();
      if (onlineSessionReady) updateConnectionLabel(true, 'متصل به سرور');
      return;
    }
    if (message.type === 'left') {
      clearTimeout(leaveTimer);
      leaveTimer = null;
      clearOnlineSession();
      returnHome();
    }
  }

  function createRoom() {
    const name = ($('#onlineName').value || 'بازیکن').trim().slice(0, 20) || 'بازیکن';
    const maxPlayers = Math.min(4, Math.max(2, Number($('#roomSize').value) || 4));
    connectForRoom({ type: 'create', name, maxPlayers });
  }

  function joinRoom() {
    const name = ($('#onlineName').value || 'بازیکن').trim().slice(0, 20) || 'بازیکن';
    const code = ($('#joinCode').value || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (code.length !== 6) {
      showToast('کد اتاق باید ۶ حرف یا عدد باشد.');
      return;
    }
    let savedPlayerId = '';
    try {
      const saved = JSON.parse(localStorage.getItem('ludoSession') || 'null');
      if (saved && saved.code === code) savedPlayerId = String(saved.playerId || '');
    } catch { /* ignore malformed local session */ }
    const saved = readSavedSession();
    connectForRoom({
      type: savedPlayerId ? 'reconnect' : 'join',
      name,
      code,
      playerId: savedPlayerId,
      recovery: savedPlayerId && saved?.code === code ? getRecoveryPayload(saved) : undefined
    });
  }

  function renderLobby() {
    if (!roomData) return;
    $('#roomCodeText').textContent = roomData.code;
    const players = roomData.players || [];
    $('#lobbyPlayers').innerHTML = Array.from({ length: roomData.maxPlayers }, (_, index) => {
      const player = players[index];
      const color = colorByIndex(index);
      return player
        ? `<div class="lobby-player"><i style="background:${color.hex}"></i><span>${escapeHtml(player.name)}</span><small>${player.id === roomData.hostId ? 'میزبان' : (player.connected === false ? 'قطع‌شده' : 'آماده')}</small></div>`
        : `<div class="lobby-player"><i style="background:#5b6885"></i><span>جای خالی</span><small>در انتظار</small></div>`;
    }).join('');
    const canStart = isHost && players.length >= 2 && !roomData.started;
    $('#startOnlineBtn').disabled = !canStart;
    $('#startOnlineBtn').textContent = roomData.started ? 'بازی در حال اجراست' : (isHost ? 'شروع بازی' : 'منتظر میزبان');
    $('#lobbyMessage').textContent = roomData.started ? 'بازی شروع شده است.' : (players.length < 2 ? 'برای شروع، حداقل یک بازیکن دیگر باید وارد شود.' : (isHost ? 'همه آماده‌اند؛ می‌توانی بازی را شروع کنی.' : 'بازیکنان حاضرند؛ منتظر شروع میزبان بمان.'));
  }

  function startOnlineGame() {
    if (!isHost) return;
    sendOnline('start');
  }

  function leaveOnlineRoom() {
    if (onlineSocket && onlineSocket.readyState === WebSocket.OPEN) {
      sendOnline('leave');
      clearTimeout(leaveTimer);
      leaveTimer = setTimeout(() => {
        leaveTimer = null;
        clearOnlineSession();
        returnHome();
      }, 1200);
      return;
    }
    clearOnlineSession();
    returnHome();
  }

  function clearOnlineSession() {
    clearTimeout(leaveTimer);
    leaveTimer = null;
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    stopHeartbeat();
    stopConnectionAttemptTimer();
    reconnectAttempts = 0;
    reconnectNoticeShown = false;
    try { localStorage.removeItem('ludoSession'); } catch { /* storage is optional */ }
    isOnline = false;
    onlineSessionReady = false;
    roomData = null;
    myPlayerId = null;
    isHost = false;
    const old = onlineSocket;
    onlineSocket = null;
    if (old) {
      try { old.close(1000, 'Leaving room'); } catch { /* no-op */ }
    }
  }

  function returnHome() {
    clearTimeout(aiTimer);
    gameEpoch += 1;
    gameState = null;
    lastShownWinner = null;
    if (isOnline) clearOnlineSession();
    showScreen('home');
  }

  function handleRoll() {
    if (!gameState || gameState.status !== 'playing') return;
    if (isOnline) {
      if (!onlineSessionReady || onlineSocket?.readyState !== WebSocket.OPEN) {
        showToast('اتصال در حال بازگشت است؛ تاس بعد از اتصال دوباره فعال می‌شود.');
        return;
      }
      sendOnline('roll');
      return;
    }
    const current = gameState.players[gameState.currentPlayer];
    if (current?.isAI || gameState.dice !== null) return;
    gameState = Engine.roll(gameState);
    animateDice();
    if (gameState.dice !== null && Engine.getMovableTokens(gameState).length === 0) {
      gameState = Engine.resolveNoMoves(gameState);
    }
    playSound('dice');
    renderGame();
    maybeRunAI();
  }

  function handleTokenClick(playerIndex, tokenIndex) {
    if (!gameState || playerIndex !== gameState.currentPlayer || gameState.dice === null) return;
    if (isOnline) {
      if (gameState.players[playerIndex]?.id !== myPlayerId) return;
      if (!onlineSessionReady || onlineSocket?.readyState !== WebSocket.OPEN) {
        showToast('اتصال در حال بازگشت است؛ پس از اتصال دوباره مهره را انتخاب کن.');
        return;
      }
      sendOnline('move', { tokenIndex });
      return;
    }
    if (gameState.players[playerIndex]?.isAI) return;
    if (!Engine.getMovableTokens(gameState).includes(tokenIndex)) return;
    gameState = Engine.move(gameState, tokenIndex);
    playSound('move');
    renderGame();
    maybeRunAI();
  }

  function maybeRunAI() {
    clearTimeout(aiTimer);
    if (!gameState || isOnline || gameState.status !== 'playing') return;
    const current = gameState.players[gameState.currentPlayer];
    if (!current?.isAI) return;
    const epoch = gameEpoch;
    aiTimer = setTimeout(() => {
      if (epoch !== gameEpoch || !gameState || isOnline || gameState.status !== 'playing') return;
      if (gameState.dice === null) {
        gameState = Engine.roll(gameState);
        if (gameState.dice === null) {
          renderGame();
          maybeRunAI();
          return;
        }
        if (Engine.getMovableTokens(gameState).length === 0) {
          gameState = Engine.resolveNoMoves(gameState);
          renderGame();
          maybeRunAI();
          return;
        }
        animateDice();
        playSound('dice');
        renderGame();
        aiTimer = setTimeout(() => {
          if (epoch !== gameEpoch || !gameState || gameState.status !== 'playing') return;
          const tokenIndex = chooseAiMove();
          if (tokenIndex >= 0) {
            gameState = Engine.move(gameState, tokenIndex);
            playSound('move');
          }
          renderGame();
          maybeRunAI();
        }, 720);
      } else {
        const tokenIndex = chooseAiMove();
        if (tokenIndex >= 0) gameState = Engine.move(gameState, tokenIndex);
        else gameState = Engine.resolveNoMoves(gameState);
        renderGame();
        maybeRunAI();
      }
    }, 750);
  }

  function chooseAiMove() {
    if (!gameState || gameState.dice === null) return -1;
    const playerIndex = gameState.currentPlayer;
    const die = gameState.dice;
    const options = Engine.getMovableTokens(gameState, playerIndex, die);
    if (!options.length) return -1;
    let bestIndex = options[0];
    let bestScore = -Infinity;
    options.forEach(tokenIndex => {
      const oldProgress = gameState.tokens[playerIndex][tokenIndex];
      const newProgress = oldProgress === 0 ? 1 : oldProgress + die;
      let score = newProgress * 2 + (oldProgress === 0 ? 15 : 0);
      if (Engine.isGoalProgress(newProgress)) score += 140;
      if (newProgress > 0 && newProgress <= 52) {
        const target = Engine.getTrackPosition(playerIndex, newProgress);
        gameState.tokens.forEach((otherTokens, otherPlayer) => {
          if (otherPlayer === playerIndex) return;
          otherTokens.forEach(progress => {
            if (progress > 0 && progress <= 52 && Engine.getTrackPosition(otherPlayer, progress) === target) score += 65;
          });
        });
      }
      if (score > bestScore) { bestScore = score; bestIndex = tokenIndex; }
    });
    return bestIndex;
  }

  function animateDice() {
    const cube = $('#diceCube');
    cube.classList.remove('rolling');
    void cube.offsetWidth;
    cube.classList.add('rolling');
    setTimeout(() => cube.classList.remove('rolling'), 600);
  }

  let audioContext = null;
  function playSound(kind) {
    if (!soundEnabled) return;
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      if (!audioContext) audioContext = new AudioContext();
      if (audioContext.state === 'suspended') audioContext.resume();
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = 'sine';
      oscillator.frequency.value = kind === 'dice' ? 510 : 680;
      gain.gain.setValueAtTime(.055, audioContext.currentTime);
      gain.gain.exponentialRampToValueAtTime(.001, audioContext.currentTime + .12);
      oscillator.connect(gain); gain.connect(audioContext.destination);
      oscillator.start(); oscillator.stop(audioContext.currentTime + .13);
    } catch { /* sound is optional */ }
  }

  function showToast(message) {
    let toast = $('#appToast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'appToast';
      toast.className = 'app-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.remove('visible'), 3200);
  }

  function showModal(emblem, title, bodyHtml, actionLabel, onAction) {
    $('#modalEmblem').textContent = emblem;
    $('#modalTitle').textContent = title;
    $('#modalBody').innerHTML = bodyHtml;
    $('#modalActionBtn').textContent = actionLabel;
    $('#modalLayer').hidden = false;
    $('#modalActionBtn').onclick = () => {
      $('#modalLayer').hidden = true;
      if (typeof onAction === 'function') onAction();
    };
  }

  function closeModal() {
    $('#modalLayer').hidden = true;
  }

  let deferredInstallPrompt = null;

  function isPwaStandalone() {
    return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  }

  function showPwaInstallInstructions() {
    const userAgent = navigator.userAgent || '';
    const isAppleMobile = /iPhone|iPad|iPod/i.test(userAgent)
      || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const body = isAppleMobile
      ? '<p>برای نصب منچ پلاس در آیفون یا آیپد:</p><ul><li>در Safari دکمهٔ «اشتراک‌گذاری» را بزن.</li><li>گزینهٔ «Add to Home Screen» یا «افزودن به صفحهٔ اصلی» را انتخاب کن.</li><li>در پایان «Add» را بزن؛ آیکون منچ پلاس به صفحهٔ اصلی اضافه می‌شود.</li></ul>'
      : '<p>برای نصب منچ پلاس:</p><ul><li>منوی مرورگر (سه‌نقطه) را باز کن.</li><li>گزینهٔ «Install app»، «نصب برنامه» یا «Add to Home Screen» را انتخاب کن.</li><li>در پنجرهٔ تأیید، نصب را بزن.</li></ul><p>در بعضی مرورگرها، گزینهٔ نصب در نوار آدرس یا منوی اشتراک‌گذاری قرار دارد.</p>';
    showModal('📲', 'نصب منچ پلاس', body, 'متوجه شدم', closeModal);
  }

  function setupPwa() {
    const installButton = $('#installPwaBtn');
    if (isPwaStandalone()) {
      installButton.hidden = true;
    } else {
      installButton.addEventListener('click', async () => {
        if (!deferredInstallPrompt) {
          showPwaInstallInstructions();
          return;
        }

        const promptEvent = deferredInstallPrompt;
        deferredInstallPrompt = null;
        try {
          await promptEvent.prompt();
          const choice = await promptEvent.userChoice;
          if (choice?.outcome === 'accepted') {
            installButton.hidden = true;
            showToast('درخواست نصب منچ پلاس ثبت شد.');
          }
        } catch {
          showPwaInstallInstructions();
        }
      });
    }

    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault();
      deferredInstallPrompt = event;
      if (!isPwaStandalone()) installButton.hidden = false;
    });

    window.addEventListener('appinstalled', () => {
      deferredInstallPrompt = null;
      installButton.hidden = true;
      showToast('منچ پلاس با موفقیت نصب شد.');
    });

    if ('serviceWorker' in navigator && window.isSecureContext) {
      navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' })
        .then(registration => registration.update().catch(() => {}))
        .catch(error => console.warn('PWA service worker registration failed:', error));
    }
  }

  function showRules() {
    const body = `<ul>
      <li>برای خارج کردن هر مهره از خانه باید عدد ۶ بیاوری.</li>
      <li>مهره‌ها پس از یک دور حرکت وارد مسیر رنگی خودشان می‌شوند.</li>
      <li>چهار دایرهٔ رنگیِ نزدیک مرکز، خانه‌های مقصد هستند؛ آن‌ها باید به‌ترتیب از بیرون به سمت مرکز و با عدد دقیق پر شوند.</li>
      <li>هر خانهٔ مقصد فقط یک مهره جا دارد و مهره‌ای که به مقصد برسد دیگر حرکت نمی‌کند.</li>
      <li>هیچ خانهٔ امنی وجود ندارد؛ اگر روی هر خانهٔ مسیر حریف فرود بیایی، مهرهٔ او به خانه برمی‌گردد.</li>
      <li>هر بازیکنی که هر چهار خانهٔ مقصد رنگی را با چهار مهره‌اش پر کند، برنده است.</li>
    </ul>`;
    showModal('📜', 'قوانین بازی', body, 'شروع کنیم', closeModal);
    // The modal action handler closes the dialog; keep the game screen visible.
    $('#modalActionBtn').onclick = closeModal;
  }

  function bindEvents() {
    document.querySelectorAll('[data-mode]').forEach(button => {
      button.addEventListener('click', () => startLocalGame(button.dataset.mode));
    });
    $('#createRoomBtn').addEventListener('click', createRoom);
    $('#joinRoomBtn').addEventListener('click', joinRoom);
    $('#joinCode').addEventListener('input', event => { event.target.value = event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); });
    $('#startOnlineBtn').addEventListener('click', startOnlineGame);
    $('#cancelRoomBtn').addEventListener('click', leaveOnlineRoom);
    $('#lobbyBackBtn').addEventListener('click', leaveOnlineRoom);
    $('#copyCodeBtn').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(roomData?.code || ''); showToast('کد اتاق کپی شد.'); }
      catch { showToast(`کد اتاق: ${roomData?.code || ''}`); }
    });
    $('#gameBoard').addEventListener('click', event => {
      const token = event.target.closest('[data-player][data-token]');
      if (!token) return;
      handleTokenClick(Number(token.dataset.player), Number(token.dataset.token));
    });
    $('#rollBtn').addEventListener('click', handleRoll);
    $('#chatForm').addEventListener('submit', submitChatMessage);
    bindChatKeyboardBehavior();
    $('#gameBackBtn').addEventListener('click', () => {
      if (isOnline) leaveOnlineRoom();
      else returnHome();
    });
    $('#newGameBtn').addEventListener('click', () => {
      if (isOnline) leaveOnlineRoom();
      else returnHome();
    });
    $('#rulesBtn').addEventListener('click', showRules);
    $('#modalCloseBtn').addEventListener('click', closeModal);
    $('#modalLayer').addEventListener('click', event => { if (event.target === $('#modalLayer')) closeModal(); });
    $('#soundToggle').addEventListener('click', () => {
      soundEnabled = !soundEnabled;
      $('#soundToggle').textContent = soundEnabled ? '♫' : '♪̸';
      $('#soundToggle').title = soundEnabled ? 'خاموش کردن صدا' : 'روشن کردن صدا';
      showToast(soundEnabled ? 'صدای بازی روشن شد.' : 'صدای بازی خاموش شد.');
    });

    window.addEventListener('offline', () => {
      if (!isOnline) return;
      onlineSessionReady = false;
      updateConnectionLabel(false, 'اینترنت قطع است');
      if (gameState && !$('#gameScreen').hidden) renderGame();
      showToast('اینترنت قطع شد؛ با وصل شدن دوباره، به همین بازی برمی‌گردی.');
    });
    window.addEventListener('online', () => {
      if (isOnline && (!onlineSocket || onlineSocket.readyState !== WebSocket.OPEN)) scheduleReconnect();
      else if (isOnline && onlineSocket?.readyState === WebSocket.OPEN && !onlineSessionReady) {
        try { onlineSocket.close(4002, 'Session not ready'); } catch { /* no-op */ }
      } else if (isOnline && onlineSocket?.readyState === WebSocket.OPEN) {
        sendHeartbeat(onlineSocket);
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || !isOnline) return;
      if (!onlineSocket || onlineSocket.readyState !== WebSocket.OPEN) scheduleReconnect();
      else if (lastHeartbeatAckAt && Date.now() - lastHeartbeatAckAt > HEARTBEAT_TIMEOUT_MS) {
        try { onlineSocket.close(4003, 'Stale connection after resume'); } catch { /* no-op */ }
      } else if (onlineSocket?.readyState === WebSocket.OPEN) {
        sendHeartbeat(onlineSocket);
      }
    });
    window.addEventListener('pageshow', () => {
      if (isOnline && (!onlineSocket || onlineSocket.readyState !== WebSocket.OPEN)) scheduleReconnect();
      else if (isOnline && lastHeartbeatAckAt && Date.now() - lastHeartbeatAckAt > HEARTBEAT_TIMEOUT_MS) {
        try { onlineSocket?.close(4003, 'Stale connection after page restore'); } catch { /* no-op */ }
      } else if (isOnline && onlineSocket?.readyState === WebSocket.OPEN) {
        sendHeartbeat(onlineSocket);
      }
    });
  }

  function initialize() {
    $('#gameBoard').innerHTML = createBoardBase();
    setupPwa();
    bindEvents();
    const wsUrl = getWebSocketUrl();
    if (wsUrl) {
      updateConnectionLabel(true, 'آمادهٔ آنلاین');
      $('#onlineHint').textContent = 'اتصال آنلاین آماده است؛ اتاق بساز یا با کد وارد شو.';
      // A refresh should return this browser to its existing lobby or running match.
      try {
        const saved = readSavedSession();
        if (saved?.code && saved?.playerId) {
          if (saved.name) $('#onlineName').value = saved.name;
          $('#joinCode').value = saved.code;
          $('#onlineHint').textContent = `در حال بازگشت به بازی ${saved.code}...`;
          isOnline = true;
          myPlayerId = saved.playerId;
          roomData = saved.room || null;
          gameState = saved.state || null;
          if (roomData?.code && gameState) {
            showScreen('game');
            renderGame();
          } else if (roomData?.code) {
            showScreen('lobby');
            renderLobby();
          }
          connectForRoom({
            type: 'reconnect',
            code: saved.code,
            playerId: saved.playerId,
            name: saved.name || 'بازیکن',
            recovery: getRecoveryPayload(saved)
          }, { automatic: true });
        }
      } catch {
        try { localStorage.removeItem('ludoSession'); } catch { /* storage is optional */ }
      }
    } else {
      updateConnectionLabel(false, 'بازی آفلاین');
      $('#onlineHint').textContent = 'بازی آفلاین آماده است. برای آنلاین شدن، آدرس سرور را در config.js وارد کن.';
    }
  }

  initialize();
})();
