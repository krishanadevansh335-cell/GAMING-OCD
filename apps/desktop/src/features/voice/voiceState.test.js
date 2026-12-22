import test from 'node:test';
import assert from 'node:assert/strict';
import { effectiveMicEnabled, nextDeafenState } from './voiceState.js';

test('deafening disables mic and undeafening respects the previous mute state', () => {
  const previouslyMuted = true;
  const deafened = nextDeafenState(false);
  assert.equal(effectiveMicEnabled(previouslyMuted, deafened), false);
  assert.equal(effectiveMicEnabled(previouslyMuted, nextDeafenState(deafened)), false);
});

test('deafening and undeafening restores an unmuted mic', () => {
  const deafened = nextDeafenState(false);
  assert.equal(effectiveMicEnabled(false, deafened), false);
  assert.equal(effectiveMicEnabled(false, nextDeafenState(deafened)), true);
});
