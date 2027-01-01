import { describe, expect, it } from 'vitest';
import { duplicateCandidates } from '../src/services/duplicateGames.mjs';

describe('duplicate suggestions', () => {
  it('groups normalized titles without merging provider identities', () => {
    const games = [
      { id: 'steam', title: 'Example: Game' },
      { id: 'epic', title: 'example game' },
      { id: 'other', title: 'Example Game 2' },
    ];
    expect(duplicateCandidates(games)).toEqual([[games[0], games[1]]]);
  });
  it('handles Unicode and ignores empty titles', () => {
    const games = [{ id: 'a', title: ' ＡＢＣ ' }, { id: 'b', title: 'abc' }, { id: 'c', title: '---' }];
    expect(duplicateCandidates(games)).toEqual([[games[0], games[1]]]);
    expect(duplicateCandidates([{ title: '' }, { title: '---' }])).toEqual([]);
  });
});
