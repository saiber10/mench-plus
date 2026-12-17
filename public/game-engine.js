(function (root, factory) {
  const engine = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = engine;
  root.LudoEngine = engine;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const COLORS = [
    { id: 'red', name: 'قرمز', hex: '#ff596d' },
    { id: 'green', name: 'سبز', hex: '#35c98b' },
    { id: 'yellow', name: 'زرد', hex: '#ffc64b' },
    { id: 'blue', name: 'آبی', hex: '#5995ff' }
  ];
  const START_INDEX = [0, 13, 26, 39];
  // Progress 53..56 are exactly four final goal slots, filled in order toward the center.
  const GOAL_START_PROGRESS = 53;
  const FINISH_PROGRESS = 56;
  const GOAL_SLOT_COUNT = 4;

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function createGame(playerConfigs) {
    if (!Array.isArray(playerConfigs) || playerConfigs.length < 2 || playerConfigs.length > 4) {
      throw new Error('بازی باید بین ۲ تا ۴ بازیکن داشته باشد.');
    }
    const players = playerConfigs.map((p, index) => ({
      id: String(p.id || `player-${index + 1}`),
      name: String(p.name || `بازیکن ${index + 1}`).slice(0, 20),
      color: COLORS[index].id,
      colorName: COLORS[index].name,
      isAI: Boolean(p.isAI),
      connected: p.connected !== false
    }));
    return {
      players,
      tokens: players.map(() => [0, 0, 0, 0]),
      currentPlayer: 0,
      dice: null,
      lastRoll: null,
      consecutiveSixes: 0,
      winner: null,
      status: 'playing',
      turnNumber: 1,
      lastEvent: 'بازی شروع شد؛ برای پرتاب تاس آماده‌اید؟'
    };
  }

  function trackIndex(playerIndex, progress) {
    if (progress < 1 || progress > 52) return null;
    return (START_INDEX[playerIndex] + progress - 1) % 52;
  }

  function isGoalProgress(progress) {
    return Number.isInteger(progress) && progress >= GOAL_START_PROGRESS && progress <= FINISH_PROGRESS;
  }

  function getMovableTokens(state, playerIndex = state.currentPlayer, die = state.dice) {
    if (!state || state.status !== 'playing' || die == null) return [];
    const pieces = state.tokens[playerIndex] || [];
    const movable = [];
    pieces.forEach((progress, tokenIndex) => {
      if (progress === 0) {
        if (die === 6) movable.push(tokenIndex);
        return;
      }
      const target = progress + die;
      if (target > FINISH_PROGRESS) return;

      // Four destination cells are traversable, not parking spots: a token may
      // continue toward the center on later turns, but may not skip or share a cell.
      if (target >= GOAL_START_PROGRESS) {
        const nextGoal = [53, 54, 55, 56].find(goal =>
          goal > progress && !pieces.some((other, otherIndex) => otherIndex !== tokenIndex && other === goal)
        );
        const firstGoal = progress < GOAL_START_PROGRESS
          ? [53, 54, 55, 56].find(goal => !pieces.some((other, otherIndex) => otherIndex !== tokenIndex && other === goal))
          : nextGoal;
        if (target !== firstGoal) return;
        const blockedBetween = pieces.some((other, otherIndex) =>
          otherIndex !== tokenIndex && other >= Math.max(progress + 1, GOAL_START_PROGRESS) && other < target
        );
        if (blockedBetween) return;
      }
      movable.push(tokenIndex);
    });
    return movable;
  }

  function nextPlayer(state) {
    state.currentPlayer = (state.currentPlayer + 1) % state.players.length;
    state.turnNumber += 1;
  }

  function roll(state, forcedValue) {
    const next = clone(state);
    if (next.status !== 'playing' || next.dice !== null) return next;
    const die = Number.isInteger(forcedValue) ? forcedValue : Math.floor(Math.random() * 6) + 1;
    if (die < 1 || die > 6) return next;
    next.lastRoll = die;

    if (die === 6) {
      next.consecutiveSixes += 1;
      if (next.consecutiveSixes >= 3) {
        const name = next.players[next.currentPlayer].name;
        next.consecutiveSixes = 0;
        next.dice = null;
        next.lastEvent = `${name} سه بار پیاپی ۶ آورد؛ نوبتش از دست رفت.`;
        nextPlayer(next);
        return next;
      }
    } else {
      next.consecutiveSixes = 0;
    }

    next.dice = die;
    next.lastEvent = `${next.players[next.currentPlayer].name} عدد ${die} آورد.`;
    return next;
  }

  function resolveNoMoves(state) {
    const next = clone(state);
    if (next.dice == null) return next;
    const playerName = next.players[next.currentPlayer].name;
    const wasSix = next.dice === 6;
    next.dice = null;
    if (wasSix) {
      next.lastEvent = `${playerName} مهره‌ای برای حرکت نداشت؛ به‌خاطر آوردن ۶ دوباره تاس می‌ریزد.`;
    } else {
      next.lastEvent = `${playerName} امکان حرکت نداشت؛ نوبت بعدی.`;
      next.consecutiveSixes = 0;
      nextPlayer(next);
    }
    return next;
  }


  function move(state, tokenIndex) {
    const next = clone(state);
    if (next.status !== 'playing' || next.dice == null) return next;
    const playerIndex = next.currentPlayer;
    const die = next.dice;
    if (!getMovableTokens(next, playerIndex, die).includes(tokenIndex)) return next;

    const oldProgress = next.tokens[playerIndex][tokenIndex];
    const newProgress = oldProgress === 0 ? 1 : oldProgress + die;
    next.tokens[playerIndex][tokenIndex] = newProgress;

    let captured = false;
    const enteredGoal = isGoalProgress(newProgress);
    const finished = newProgress === FINISH_PROGRESS;
    if (enteredGoal) {
      next.lastEvent = `${next.players[playerIndex].name} مهره را به خانهٔ ${newProgress - GOAL_START_PROGRESS + 1} از مسیر پایانی رساند.`;
    } else {
      const landedOn = trackIndex(playerIndex, newProgress);
      if (landedOn !== null) {
        next.tokens.forEach((otherTokens, otherPlayer) => {
          if (otherPlayer === playerIndex) return;
          otherTokens.forEach((progress, otherToken) => {
            if (progress > 0 && progress <= 52 && trackIndex(otherPlayer, progress) === landedOn) {
              next.tokens[otherPlayer][otherToken] = 0;
              captured = true;
            }
          });
        });
      }
      if (captured) next.lastEvent = `${next.players[playerIndex].name} مهرهٔ حریف را زد!`;
      else next.lastEvent = `${next.players[playerIndex].name} مهرهٔ ${tokenIndex + 1} را حرکت داد.`;
    }

    const allFinished = next.tokens[playerIndex].every(isGoalProgress);
    if (allFinished) {
      next.status = 'finished';
      next.winner = playerIndex;
      next.dice = null;
      next.lastEvent = `🏆 ${next.players[playerIndex].name} برندهٔ بازی شد!`;
      return next;
    }

    const bonusTurn = die === 6 || captured || enteredGoal;
    next.dice = null;
    if (!bonusTurn) {
      next.consecutiveSixes = 0;
      nextPlayer(next);
    } else if (die !== 6) {
      next.consecutiveSixes = 0;
    }
    return next;
  }

  function getTrackPosition(playerIndex, progress) {
    const index = trackIndex(playerIndex, progress);
    return index === null ? null : index;
  }

  function getPlayerColor(playerIndex) {
    return COLORS[playerIndex] || COLORS[0];
  }


  return {
    COLORS,
    START_INDEX,
    FINISH_PROGRESS,
    GOAL_START_PROGRESS,
    GOAL_SLOT_COUNT,
    isGoalProgress,
    createGame,
    roll,
    move,
    getMovableTokens,
    resolveNoMoves,
    getTrackPosition,
    getPlayerColor
  };
});
