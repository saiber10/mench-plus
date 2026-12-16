'use strict';
const assert = require('node:assert/strict');
const Engine = require('../public/game-engine');

const initial = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
assert.equal(initial.players.length, 2);
assert.equal(Engine.getMovableTokens(initial).length, 0);

let state = Engine.roll(initial, 5);
assert.equal(state.dice, 5);
assert.deepEqual(Engine.getMovableTokens(state), []);
state = Engine.resolveNoMoves(state);
assert.equal(state.currentPlayer, 1);
assert.equal(state.dice, null);

state = Engine.roll(state, 6);
assert.deepEqual(Engine.getMovableTokens(state), [0, 1, 2, 3]);
state = Engine.move(state, 0);
assert.equal(state.tokens[1][0], 1);
assert.equal(state.currentPlayer, 1); // six grants another turn
assert.equal(state.dice, null);

state = Engine.roll(state, 6);
state = Engine.move(state, 1);
assert.equal(state.tokens[1][1], 1);
assert.equal(state.consecutiveSixes, 2);
state = Engine.roll(state, 6);
assert.equal(state.dice, null);
assert.equal(state.currentPlayer, 0); // third six loses the turn
assert.equal(state.consecutiveSixes, 0);

// A non-six move advances the turn.
state = Engine.roll(state, 6);
state = Engine.move(state, 2);
state = Engine.roll(state, 2);
state = Engine.move(state, 2);
assert.equal(state.currentPlayer, 1);

// Exact finish: no move can overshoot the final square.
const almostDone = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
almostDone.tokens[0][0] = 57;
almostDone.currentPlayer = 0;
let finishTry = Engine.roll(almostDone, 2);
assert.deepEqual(Engine.getMovableTokens(finishTry), []);
finishTry = Engine.resolveNoMoves(finishTry);
assert.equal(finishTry.currentPlayer, 1);
finishTry = Engine.roll(finishTry, 6);
assert.deepEqual(Engine.getMovableTokens(finishTry), [0, 1, 2, 3]);

// There are no safe squares: a token on a formerly safe square can be captured.
const captureState = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
captureState.tokens[0][0] = 11;
captureState.tokens[1][0] = 51; // Both tokens meet on former safe index 19 after the move.
captureState.currentPlayer = 0;
let captureMove = Engine.roll(captureState, 1);
captureMove = Engine.move(captureMove, 0);
assert.equal(captureMove.tokens[0][0], 12);
assert.equal(captureMove.tokens[1][0], 0);
assert.equal(captureMove.currentPlayer, 0); // capture grants another turn

// A disconnected current player can be skipped by the online server.
const disconnectedState = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
const skippedState = Engine.skipTurn(disconnectedState, 'بازیکن قطع شد.');
assert.equal(skippedState.currentPlayer, 1);
assert.equal(skippedState.lastEvent, 'بازیکن قطع شد.');

const winnerState = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
winnerState.tokens[0] = [58, 58, 58, 57];
winnerState.currentPlayer = 0;
let winnerMove = Engine.roll(winnerState, 1);
winnerMove = Engine.move(winnerMove, 3);
assert.equal(winnerMove.status, 'finished');
assert.equal(winnerMove.winner, 0);

console.log('Engine tests passed.');
