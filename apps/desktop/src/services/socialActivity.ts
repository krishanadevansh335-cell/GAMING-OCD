import type { Game } from '../types/game';

export type ActivitySettings = {
  share: boolean;
  discord: boolean;
  discordId: string;
  steamAppId: string;
  steamLobbyId: string;
};
export type SharedActivity = { title: string; steam_app_id: string | null; steam_lobby_id: string | null };
const key = 'onyx.social.activity.v1';
const defaults: ActivitySettings = { share: false, discord: false, discordId: '', steamAppId: '', steamLobbyId: '' };
export const numericId = (value: string) => /^[0-9]{1,20}$/.test(value) && BigInt(value) > 0n && BigInt(value) <= 18446744073709551615n;
export function readActivitySettings(): ActivitySettings {
  try { return { ...defaults, ...JSON.parse(localStorage.getItem(key) ?? '{}') }; }
  catch { return defaults; }
}
export function saveActivitySettings(settings: ActivitySettings) {
  localStorage.setItem(key, JSON.stringify(settings));
  window.dispatchEvent(new Event('onyx-activity-settings'));
}
export function activityForGame(game: Game, settings: ActivitySettings): SharedActivity {
  const appId = game.provider_game_id.provider === 'steam' && numericId(game.provider_game_id.external_id)
    ? game.provider_game_id.external_id : null;
  const lobby = appId && appId === settings.steamAppId && numericId(settings.steamLobbyId)
    ? settings.steamLobbyId : null;
  return { title: Array.from(game.title).slice(0, 100).join(''), steam_app_id: appId, steam_lobby_id: lobby };
}
