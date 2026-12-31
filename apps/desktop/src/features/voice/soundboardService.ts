import { communicationService } from '../../services/communicationService';

export interface Sound {
  id: string; name: string; emoji: string; category: string; uploader: string;
  durationMs: number; favorite: boolean; editable: boolean;
}
export interface SoundPage { sounds: Sound[]; categories: string[] }
export interface SoundAudio { mime: string; data: string }
const path = (room: string) => '/v1/voice/soundboard/' + encodeURIComponent(room) + '/sounds';
export const soundboardService = {
  list: (room: string, query: URLSearchParams) => communicationService.api<SoundPage>('GET', path(room) + '?' + query),
  upload: (room: string, body: { name: string; emoji: string; category: string; data: string }) =>
    communicationService.api('POST', path(room), body),
  update: (room: string, id: string, body: { name: string; emoji: string; category: string }) =>
    communicationService.api('PATCH', path(room) + '/' + id, body),
  remove: (room: string, id: string) => communicationService.api('DELETE', path(room) + '/' + id),
  favorite: (room: string, id: string, favorite: boolean) => communicationService.api('POST', path(room) + '/' + id + '/favorite', { favorite }),
  play: (room: string, id: string) => communicationService.api('POST', path(room) + '/' + id + '/play'),
  audio: (room: string, id: string) => communicationService.api<SoundAudio>('GET', path(room) + '/' + id + '/audio'),
};

export async function fileBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
