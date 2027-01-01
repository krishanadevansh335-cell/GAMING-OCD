// Titles only suggest candidates. Provider identities and sessions are never merged.
export function duplicateCandidates(games) {
  const groups = new Map();
  for (const game of games) {
    const key = game.title.normalize('NFKC').toLocaleLowerCase('en-US').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    if (!key) continue;
    const group = groups.get(key) ?? [];
    group.push(game);
    groups.set(key, group);
  }
  return [...groups.values()].filter(group => group.length > 1);
}
