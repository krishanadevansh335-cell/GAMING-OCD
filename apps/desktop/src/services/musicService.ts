import { invoke, isTauri } from '@tauri-apps/api/core';

export type MusicProvider = 'local' | 'navidrome';

export interface MusicTrack {
  id: string;
  provider: MusicProvider;
  title: string;
  artist: string;
  album: string;
  duration_ms: number | null;
  format: string;
  cover_id: string | null;
}

export interface NavidromePublicConfig {
  server_url: string;
  username: string;
  has_api_key: boolean;
}

export interface NavidromeTestResult {
  ok: boolean;
  server_version: string | null;
  api_version: string | null;
  extensions: string[];
  message: string;
}

export interface MusicFolderRecord {
  id: number;
  path: string;
  added_at: string;
}

export interface MusicPlaylistItemRecord {
  playlist_id: number;
  position: number;
  provider: MusicProvider;
  track_id: string;
  title: string;
  artist: string;
  album: string;
  duration_ms: number | null;
}

export interface MusicPlaylistRecord {
  id: number;
  name: string;
  provider: string;
  created_at: string;
  items: MusicPlaylistItemRecord[];
}

export interface RemotePlaylistSummary {
  id: string;
  name: string;
  track_count: number;
  duration_ms: number | null;
  cover_id: string | null;
}

export interface MusicSearchResult {
  local: MusicTrack[];
  navidrome: MusicTrack[];
  navidrome_error: string | null;
}

function desktopInvoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri()) {
    return Promise.reject(new Error('Music library is available in the desktop app.'));
  }
  return invoke<T>(command, args);
}

export const musicService = {
  getNavidromeConfig: () => desktopInvoke<NavidromePublicConfig>('music_get_navidrome_config'),
  saveNavidromeConfig: (serverUrl: string, username: string, apiKey: string) =>
    desktopInvoke<NavidromePublicConfig>('music_save_navidrome_config', {
      serverUrl,
      username,
      apiKey,
    }),
  clearNavidromeSecret: () => desktopInvoke<void>('music_clear_navidrome_secret'),
  testNavidrome: () => desktopInvoke<NavidromeTestResult>('music_test_navidrome'),
  search: (query: string, includeNavidrome: boolean) =>
    desktopInvoke<MusicSearchResult>('music_search', { query, includeNavidrome }),
  listNavidromePlaylists: () =>
    desktopInvoke<RemotePlaylistSummary[]>('music_list_navidrome_playlists'),
  getNavidromePlaylistTracks: (playlistId: string) =>
    desktopInvoke<MusicTrack[]>('music_get_navidrome_playlist_tracks', { playlistId }),
  listFolders: () => desktopInvoke<MusicFolderRecord[]>('music_list_folders'),
  addFolder: (path: string) => desktopInvoke<MusicFolderRecord>('music_add_folder', { path }),
  removeFolder: (folderId: number) =>
    desktopInvoke<void>('music_remove_folder', { folderId }),
  scanFolders: () => desktopInvoke<number>('music_scan_folders'),
  listLocalTracks: (query?: string) =>
    desktopInvoke<MusicTrack[]>('music_list_local_tracks', { query }),
  listPlaylists: () => desktopInvoke<MusicPlaylistRecord[]>('music_list_playlists'),
  createPlaylist: (name: string, provider = 'local') =>
    desktopInvoke<MusicPlaylistRecord>('music_create_playlist', { name, provider }),
  deletePlaylist: (playlistId: number) =>
    desktopInvoke<void>('music_delete_playlist', { playlistId }),
  addPlaylistItem: (playlistId: number, track: MusicTrack) =>
    desktopInvoke<void>('music_add_playlist_item', {
      playlistId,
      provider: track.provider,
      trackId: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      durationMs: track.duration_ms,
    }),
  removePlaylistItem: (playlistId: number, position: number) =>
    desktopInvoke<void>('music_remove_playlist_item', { playlistId, position }),
  getStreamUrl: (provider: MusicProvider, trackId: string) =>
    desktopInvoke<string>('music_get_stream_url', { provider, trackId }),
  getCoverUrl: (provider: MusicProvider, coverId: string) =>
    desktopInvoke<string>('music_get_cover_url', { provider, coverId }),
};
