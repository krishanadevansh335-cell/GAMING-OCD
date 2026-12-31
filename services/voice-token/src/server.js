import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import { validateTokenRequest } from './validation.js';

try {
  const lines = readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
} catch (error) {
  if (error?.code !== 'ENOENT') throw error;
}

const host = '127.0.0.1';
const port = Number(process.env.TOKEN_SERVICE_PORT || 8787);
const livekitUrl = process.env.LIVEKIT_URL || 'ws://127.0.0.1:7880';
const apiKey = process.env.LIVEKIT_API_KEY;
const apiSecret = process.env.LIVEKIT_API_SECRET;
const voiceRoomNames = ['voice-duo', 'voice-squad'];
const publishSources = [TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE];
if (process.env.GCC_SCREEN_SHARE_AUDIO_POC !== '0') {
  publishSources.push(TrackSource.SCREEN_SHARE_AUDIO);
}

function respond(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' });
  res.end(JSON.stringify(body));
}

const server = createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' });
    return res.end();
  }
  if (req.method === 'GET' && req.url === '/rooms') {
    if (!apiKey || !apiSecret) return respond(res, 503, { error: 'Development token service is not configured.' });
    try {
      const httpUrl = livekitUrl.replace(/^ws:/, 'http:').replace(/^wss:/, 'https:');
      const roomService = new RoomServiceClient(httpUrl, apiKey, apiSecret, { requestTimeout: 3 });
      const activeRooms = await roomService.listRooms(voiceRoomNames);
      const activeNames = new Set(activeRooms.map(room => room.name));
      const rooms = await Promise.all(voiceRoomNames.map(async roomName => {
        if (!activeNames.has(roomName)) return { roomName, participants: [] };
        const participants = await roomService.listParticipants(roomName);
        return { roomName, participants: participants.map(participant => ({ identity: participant.identity, name: participant.name || participant.identity })) };
      }));
      return respond(res, 200, { rooms });
    } catch {
      return respond(res, 503, { error: 'LiveKit server is unavailable.' });
    }
  }
  if (req.method !== 'POST' || req.url !== '/token') return respond(res, 404, { error: 'Not found.' });
  if (!apiKey || !apiSecret) return respond(res, 503, { error: 'Development token service is not configured.' });

  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 8192) return respond(res, 413, { error: 'Request body is too large.' });
  }
  let input;
  try { input = JSON.parse(raw); } catch { return respond(res, 400, { error: 'Request body must be valid JSON.' }); }
  const result = validateTokenRequest(input);
  if (!result.ok) return respond(res, 400, { error: result.error });
  if (!voiceRoomNames.includes(result.roomName)) return respond(res, 403, { error: 'Unknown voice room.' });

  const identity = `${result.participantName.toLowerCase().replace(/[^a-z0-9_-]/g, '-')}-${randomUUID()}`;
  const token = new AccessToken(apiKey, apiSecret, { identity, name: result.participantName, ttl: '10m' });
  token.addGrant({ roomJoin: true, room: result.roomName, canPublishSources: publishSources, canSubscribe: true, canPublishData: false, canUpdateOwnMetadata: true });
  return respond(res, 200, { serverUrl: livekitUrl, token: await token.toJwt(), identity,
    ...(publishSources.includes(TrackSource.SCREEN_SHARE_AUDIO) ? { screenShareAudioPoc: 'NEEL' } : {}),
  });
});

server.listen(port, host, () => console.log(`Development-only voice token service listening at http://${host}:${port}`));
