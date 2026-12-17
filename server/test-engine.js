'use strict';
const assert = require('node:assert/strict');
const Engine = require('../public/game-engine');

const initial = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
assert.equal(initial.players.length, 2);
assert.equal(Engine.getMovableTokens(initial).length, 0);
assert.deepEqual(Engine.START_INDEX, [0, 13, 26, 39]);
assert.equal(Engine.getTrackPosition(0, 1), 0);
assert.equal(Engine.getTrackPosition(0, 52), 51);
assert.equal(Engine.getTrackPosition(1, 1), 13);
assert.equal(Engine.getTrackPosition(2, 1), 26);
assert.equal(Engine.getTrackPosition(3, 1), 39);
assert.equal(Engine.FINISH_PROGRESS, 56);
assert.equal(Engine.GOAL_START_PROGRESS, 53);
assert.equal(Engine.GOAL_SLOT_COUNT, 4);
assert.deepEqual([52, 53, 54, 55, 56, 57].map(Engine.isGoalProgress), [false, true, true, true, true, false]);

// A six brings a piece out of its base; ordinary movement advances the shared route.
let state = Engine.roll(initial, 5);
assert.equal(state.dice, 5);
assert.deepEqual(Engine.getMovableTokens(state), []);
state = Engine.resolveNoMoves(state);
assert.equal(state.currentPlayer, 1);
state = Engine.roll(state, 6);
assert.deepEqual(Engine.getMovableTokens(state), [0, 1, 2, 3]);
state = Engine.move(state, 0);
assert.equal(state.tokens[1][0], 1);
assert.equal(state.currentPlayer, 1);

// Three consecutive sixes lose the turn.
state = Engine.roll(state, 6);
state = Engine.move(state, 1);
assert.equal(state.tokens[1][1], 1);
assert.equal(state.consecutiveSixes, 2);
state = Engine.roll(state, 6);
assert.equal(state.dice, null);
assert.equal(state.currentPlayer, 0);
assert.equal(state.consecutiveSixes, 0);

// A non-six move advances the turn.
state = Engine.roll(state, 6);
state = Engine.move(state, 2);
state = Engine.roll(state, 2);
state = Engine.move(state, 2);
assert.equal(state.currentPlayer, 1);

// Exact landing is required; a token cannot move beyond the four goal circles.
const almostGoal = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
almostGoal.tokens[0][0] = 52; // Last main-track square before the four goal circles.
almostGoal.currentPlayer = 0;
let overshoot = Engine.roll(almostGoal, 5);
assert.deepEqual(Engine.getMovableTokens(overshoot), []);
overshoot = Engine.resolveNoMoves(overshoot);
assert.equal(overshoot.currentPlayer, 1);

const blockedSixState = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
blockedSixState.tokens[0] = [53, 54, 55, 52];
blockedSixState.currentPlayer = 0;
let blockedSix = Engine.roll(blockedSixState, 6);
assert.deepEqual(Engine.getMovableTokens(blockedSix), []);
blockedSix = Engine.resolveNoMoves(blockedSix);
assert.equal(blockedSix.dice, null);
assert.equal(blockedSix.currentPlayer, 0); // A six with no move keeps the same turn available.
blockedSix = Engine.roll(blockedSix, 4);
assert.deepEqual(Engine.getMovableTokens(blockedSix), []); // Occupied goal cells block passing through them.

// Each goal circle can contain only one of the owner's tokens.
const occupiedGoal = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
occupiedGoal.tokens[0] = [53, 0, 0, 52];
assert.equal(Engine.getMovableTokens(occupiedGoal, 0, 1).includes(3), false); // 53 is already occupied.
assert.deepEqual(Engine.getMovableTokens(occupiedGoal, 0, 2), []); // Cannot pass through occupied 53 to reach 54.
assert.equal(Engine.getMovableTokens(occupiedGoal, 0, 3).includes(3), false); // Cannot jump over the next empty goal.
assert.equal(Engine.getMovableTokens(occupiedGoal, 0, 6).includes(0), false); // Cannot overshoot the last goal cell.

// A token already in the colored destination lane can continue toward the center.
const advancingGoal = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
advancingGoal.tokens[0] = [53, 0, 0, 0];
assert.deepEqual(Engine.getMovableTokens(advancingGoal, 0, 1), [0]);
let advanceOne = Engine.roll(advancingGoal, 1);
advanceOne = Engine.move(advanceOne, 0);
assert.equal(advanceOne.tokens[0][0], 54);
assert.equal(advanceOne.status, 'playing');

// Destination movement cannot land on an occupied cell or jump the next free cell.
const occupiedAhead = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
occupiedAhead.tokens[0] = [53, 55, 0, 0];
assert.deepEqual(Engine.getMovableTokens(occupiedAhead, 0, 1), [0, 1]); // Both can advance one cell into an empty destination.
assert.deepEqual(Engine.getMovableTokens(occupiedAhead, 0, 2), []); // Cannot land on occupied 55 or overshoot.

// Filling all four distinct colored goal circles wins the game.
const winnerState = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
winnerState.tokens[0] = [54, 55, 56, 52];
winnerState.currentPlayer = 0;
let winningMove = Engine.roll(winnerState, 1);
assert.deepEqual(Engine.getMovableTokens(winningMove), [3]);
winningMove = Engine.move(winningMove, 3);
assert.deepEqual(winningMove.tokens[0], [54, 55, 56, 53]);
assert.equal(winningMove.status, 'finished');
assert.equal(winningMove.winner, 0);
assert.equal(winningMove.dice, null);

// There are no safe squares: a token on another player's starting square can be captured.
const captureState = Engine.createGame([{ name: 'A' }, { name: 'B' }]);
captureState.tokens[0][0] = 11;
captureState.tokens[1][0] = 51;
captureState.currentPlayer = 0;
let captureMove = Engine.roll(captureState, 1);
captureMove = Engine.move(captureMove, 0);
assert.equal(captureMove.tokens[0][0], 12);
assert.equal(captureMove.tokens[1][0], 0);
assert.equal(captureMove.currentPlayer, 0);

const startCaptureState = Engine.createGame([{ name: 'Red' }, { name: 'Green' }]);
startCaptureState.tokens[0][0] = 1;
startCaptureState.tokens[1][0] = 39;
startCaptureState.currentPlayer = 1;
let startCapture = Engine.roll(startCaptureState, 1);
startCapture = Engine.move(startCapture, 0);
assert.equal(startCapture.tokens[0][0], 0);
assert.equal(startCapture.tokens[1][0], 40);

console.log('Engine tests passed.');
