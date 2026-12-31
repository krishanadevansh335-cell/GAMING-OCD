import test from 'node:test';
import assert from 'node:assert/strict';
import { validateTokenRequest } from '../src/validation.js';

test('accepts valid room and trims participant name', () => {
  assert.deepEqual(validateTokenRequest({ roomName: 'voice-duo', participantName: ' Player One ' }), { ok: true, roomName: 'voice-duo', participantName: 'Player One' });
});

test('rejects invalid room names and participant names', () => {
  assert.equal(validateTokenRequest({ roomName: '../private', participantName: 'Player' }).ok, false);
  assert.equal(validateTokenRequest({ roomName: 'room', participantName: ' ' }).ok, false);
  assert.equal(validateTokenRequest(null).ok, false);
});
