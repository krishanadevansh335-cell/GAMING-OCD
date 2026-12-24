import { test } from 'vitest';
import assert from 'node:assert/strict';
import { selectSessionGame, latestCompletedSession } from '../src/services/sessionHubModel.mjs';

const games = [
  { id: 'a', is_installed: true, launch_action: { kind: 'executable' } },
  { id: 'b', is_installed: true, launch_action: { kind: 'store_uri' } },
  { id: 'c', is_installed: false, launch_action: { kind: 'store_uri' } },
];

test('hub follows a running game and excludes uninstalled games', () => {
  assert.equal(selectSessionGame(games, 'a', 'b').id, 'b');
  assert.equal(selectSessionGame(games, 'c', null).id, 'a');
  assert.equal(selectSessionGame([], '', null), null);
});

test('summary selects the latest completed session for the selected game', () => {
  const sessions = [
    { id: 'old', game_id: 'a', status: 'exited', ended_at: '2025-01-01' },
    { id: 'new', game_id: 'a', status: 'exited', ended_at: '2025-02-01' },
    { id: 'other', game_id: 'b', status: 'exited', ended_at: '2025-03-01' },
    { id: 'running', game_id: 'a', status: 'running', ended_at: null },
  ];
  assert.equal(latestCompletedSession(sessions, 'a').id, 'new');
  assert.equal(latestCompletedSession(sessions, 'missing'), null);
});
