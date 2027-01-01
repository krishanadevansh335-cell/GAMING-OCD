import { describe, expect, it } from 'vitest';
import { initialDeck, newProfile, parseDeck } from '../src/pages/Deck/deckModel';

describe('ONYX Deck layouts', () => {
  it('creates twelve keys with a valid active layout', () => {
    const deck = initialDeck();
    expect(deck.profiles[0].keys).toHaveLength(12);
    expect(deck.active).toBe(deck.profiles[0].id);
  });
  it('persists custom actions and game associations', () => {
    const deck = initialDeck();
    const profile = newProfile('Game night');
    profile.gameId = 'game-1';
    profile.keys[0] = { action: 'launch', value: 'game-1', label: 'Play', color: '#5d9ddc', icon: 'gamepad' };
    deck.profiles.push(profile);
    deck.active = profile.id;
    expect(parseDeck(JSON.stringify(deck))).toEqual(deck);
  });
  it('recovers from invalid or unknown stored actions', () => {
    const deck = initialDeck();
    const corrupt = JSON.stringify(deck).replace('"record"', '"unknown"');
    expect(parseDeck(corrupt).profiles[0].keys[0].action).toBe('record');
    expect(parseDeck('{broken').profiles[0].keys).toHaveLength(12);
  });
});
