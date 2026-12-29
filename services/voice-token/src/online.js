import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validRoomId(value) {
  return typeof value === 'string' && uuid.test(value);
}
export function bearerToken(value) {
  return typeof value === 'string' && /^Bearer [a-f0-9]{64}$/.test(value) ? value.slice(7) : null;
}
export function createLimiter(limit = 60, windowMs = 60_000) {
  const entries = new Map();
  return (key, now = Date.now()) => {
    if (entries.size >= 10000) {
      for (const [id, entry] of entries) if (now - entry.start >= windowMs) entries.delete(id);
      if (entries.size >= 10000 && !entries.has(key)) return false;
    }
    let entry = entries.get(key);
    if (!entry || now - entry.start >= windowMs) {
      entry = { start: now, count: 0 };
      entries.set(key, entry);
    }
    return ++entry.count <= limit;
  };
}

function config(env) {
  const url = new URL(env.LIVEKIT_URL || '');
  if (url.protocol !== 'wss:' || !url.hostname.endsWith('.livekit.cloud') || url.username || url.password)
    throw new Error('LIVEKIT_URL must be a LiveKit Cloud wss URL.');
  const key = (env.LIVEKIT_API_KEY || '').trim().replace(/^['"]|['"]$/g, '');
  const secret = (env.LIVEKIT_API_SECRET || '').trim().replace(/^['"]|['"]$/g, '');
  if (!key || !secret) throw new Error('LiveKit credentials are required.');
  const auth = new URL(env.COMMUNICATION_URL || '');
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(auth.hostname);
  if (auth.protocol !== 'https:' && !(loopback && auth.protocol === 'http:'))
    throw new Error('COMMUNICATION_URL must use HTTPS or loopback HTTP.');
  if (auth.username || auth.password || auth.search || auth.hash) throw new Error('Invalid communication URL.');
  return { url: url.origin, key, secret,
    auth: auth.href.replace(/\/$/, ''), origins: new Set((env.VOICE_ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean) ) };
}

// Durable database events are acknowledged only after Cloud revocation succeeds.
export async function processVoiceRevocations({ auth, secret, livekit, fetcher = fetch }) {
  if (!secret || secret.length < 32) throw new Error('Voice revocation secret is required.');
  const request = (path, options = {}) => fetcher(auth + '/internal/voice/revocations', {
    ...options, headers: { authorization: 'Bearer ' + secret, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(8000), redirect: 'error',
  });
  const response = await request('');
  if (!response.ok) throw new Error('Could not read voice revocations.');
  const { events } = await response.json();
  for (const event of events) {
    if (!/^\d+$/.test(event.id) || !validRoomId(event.roomId) || !validRoomId(event.identity))
      throw new Error('Invalid voice revocation event.');
    if (!event.restored) {
      try {
        await livekit.removeParticipant('voice-' + event.roomId, event.identity,
          { revokeTokenTs: BigInt(Math.floor(Date.now() / 1000) + 1) });
      } catch (error) {
        // Cloud revokes the token even when the participant has already left.
        if (error?.code !== 'not_found' || !/participant.*(?:not found|does not exist)/i.test(String(error.message))) throw error;
      }
    }
    const ack = await request('', { method: 'POST', body: JSON.stringify({ id: event.id }) });
    if (!ack.ok) throw new Error('Could not acknowledge voice revocation.');
  }
}

export function createOnlineVoiceServer(env = process.env, workerState = null) {
  const c = config(env);
  const limit = createLimiter();
  const ipLimitValue = Number(env.VOICE_IP_REQUESTS_PER_MINUTE || 60);
  if (!Number.isSafeInteger(ipLimitValue) || ipLimitValue < 1 || ipLimitValue > 100000)
    throw new Error('Invalid voice IP rate limit.');
  const ipLimit = createLimiter(ipLimitValue);
  const diagnosticLimit = createLimiter(1, 30000);
  const livekit = new RoomServiceClient(c.url.replace(/^wss:/, 'https:'), c.key, c.secret);
  return createServer(async (req, res) => {
    const origin = req.headers.origin;
    const headers = { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', vary: 'Origin' };
    if (origin && c.origins.has(origin)) {
      headers['access-control-allow-origin'] = origin;
      headers['access-control-allow-methods'] = 'GET, POST, OPTIONS';
      headers['access-control-allow-headers'] = 'authorization, content-type';
    }
    const reply = (status, body) => { res.writeHead(status, headers); res.end(JSON.stringify(body)); };
    if (origin && !c.origins.has(origin)) return reply(403, { error: 'Origin denied.' });
    if (req.method === 'OPTIONS') return reply(204, {});
    const ip = req.socket.remoteAddress || 'unknown';
    if (!ipLimit(ip)) return reply(429, { error: 'Too many requests.' });
    if (req.method === 'GET' && req.url === '/health') {
      if (workerState && (!workerState.lastSuccess || Date.now() - workerState.lastSuccess > 30000))
        return reply(503, { status: 'revocation-worker-unavailable' });
      return reply(200, { status: 'ok' });
    }
    const presenceRequest = /^\/internal\/soundboard\/participants\/([0-9a-f-]{36})$/i.exec(req.url || '');
    if (req.method === 'GET' && presenceRequest && validRoomId(presenceRequest[1])) {
      const secret = env.VOICE_REVOCATION_SECRET || '';
      const authorization = req.headers.authorization || '';
      const supplied = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
      const digest = value => createHash('sha256').update(value).digest();
      if (secret.length < 32 || !timingSafeEqual(digest(secret), digest(supplied)))
        return reply(401, { error: 'Authentication required.' });
      try {
        const participants = await livekit.listParticipants('voice-' + presenceRequest[1].toLowerCase());
        return reply(200, { identities: participants.map(p => p.identity).filter(validRoomId) });
      } catch (error) {
        if (error?.status === 404 || error?.code === 'not_found') return reply(200, { identities: [] });
        return reply(503, { error: 'Voice presence unavailable.' });
      }
    }
    const session = bearerToken(req.headers.authorization);
    if (!session) return reply(401, { error: 'Authentication required.' });
    const sessionKey = createHash('sha256').update(session).digest('hex');
    if (!limit('session:' + sessionKey)) return reply(429, { error: 'Too many requests.' });
    let stage = 'communication-authorization';
    const authorized = async path => {
      stage = 'communication-authorization';
      const response = await fetch(c.auth + path, {
        headers: { authorization: 'Bearer ' + session }, signal: AbortSignal.timeout(5000), redirect: 'error',
      });
      if (!response.ok) {
        const error = new Error('Authorization failed.');
        error.status = [401, 403, 404].includes(response.status) ? response.status : 503;
        error.upstreamStatus = response.status;
        throw error;
      }
      return response.json();
    };
    try {
      if (req.method === 'GET' && req.url === '/rooms') {
        const { rooms } = await authorized('/v1/voice/rooms');
        stage = 'livekit-room-presence';
        const result = await Promise.all(rooms.map(async room => {
          let participants = [];
          try { participants = (await livekit.listParticipants(room.roomName)).map(p => ({ identity: p.identity, name: p.name || p.identity })); }
          catch (error) { if (error?.status !== 404 && error?.code !== 'not_found') throw error; }
          return { ...room, participants };
        }));
        return reply(200, { rooms: result });
      }
      if (req.method !== 'POST' || req.url !== '/token') return reply(404, { error: 'Not found.' });
      if (workerState && (!workerState.lastSuccess || Date.now() - workerState.lastSuccess > 30000))
        return reply(503, { error: 'Voice access checks are temporarily unavailable.' });
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (Buffer.byteLength(body) > 2048) return reply(413, { error: 'Request too large.' });
      }
      let input;
      try { input = JSON.parse(body); } catch { return reply(400, { error: 'Invalid JSON.' }); }
      if (!validRoomId(input?.roomId)) return reply(400, { error: 'A valid roomId is required.' });
      const grant = await authorized('/v1/voice/authorize/' + input.roomId);
      if (!validRoomId(grant.identity) || grant.roomName !== 'voice-' + input.roomId.toLowerCase() || typeof grant.name !== 'string')
        return reply(503, { error: 'Invalid authorization response.' });
      const token = new AccessToken(c.key, c.secret, { identity: grant.identity, name: grant.name, ttl: '5m' });
      token.addGrant({ roomJoin: true, room: grant.roomName, canSubscribe: true, canPublish: true, canPublishData: false, canUpdateOwnMetadata: true,
        canPublishSources: [TrackSource.CAMERA, TrackSource.MICROPHONE, TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO] });
      return reply(200, { serverUrl: c.url, token: await token.toJwt(), identity: grant.identity });
    } catch (error) {
      // Log only fixed stage names and bounded status codes. Never log tokens,
      // credentials, request headers, URLs, or raw upstream error messages.
      const status = Number.isInteger(error?.status) ? error.status : undefined;
      const code = ['not_found', 'unauthenticated', 'permission_denied', 'unavailable', 'deadline_exceeded'].includes(error?.code)
        ? error.code : undefined;
      const kind = ['AbortError', 'TimeoutError', 'TypeError'].includes(error?.name) ? error.name : undefined;
      const upstreamStatus = Number.isInteger(error?.upstreamStatus) ? error.upstreamStatus : undefined;
      if (diagnosticLimit(JSON.stringify([stage, status, code, kind, upstreamStatus])))
        console.error('Voice request failed', { stage, status, upstreamStatus, code, kind });
      if (stage === 'livekit-room-presence') {
        return reply(503, { error: 'LiveKit room presence is unavailable.' });
      }
      return reply([401, 403, 404].includes(error?.status) ? error.status : 503, { error: 'Voice service request failed.' });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const lines = readFileSync(new URL('../.env', import.meta.url), 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (match && process.env[match[1]] === undefined) process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
    }
  } catch (error) { if (error?.code !== 'ENOENT') throw error; }
  const secret = process.env.VOICE_REVOCATION_SECRET;
  const workerState = secret ? { lastSuccess: 0 } : null;
  const server = createOnlineVoiceServer(process.env, workerState);
  server.requestTimeout = 10_000;
  server.headersTimeout = 10_000;
  const host = process.env.VOICE_BIND_HOST || '127.0.0.1';
  if (host !== '127.0.0.1' && (!secret || secret.length < 32))
    throw new Error('Hosted voice requires VOICE_REVOCATION_SECRET (32 or more characters).');
  if (secret) {
    const c = config(process.env);
    const livekit = new RoomServiceClient(c.url.replace(/^wss:/, 'https:'), c.key, c.secret);
    let running = false;
    const poll = async () => {
      if (running) return;
      running = true;
      try { await processVoiceRevocations({ auth: c.auth, secret, livekit }); workerState.lastSuccess = Date.now(); }
      catch { console.error('Voice revocation worker failed; retrying.'); }
      finally { running = false; }
    };
    void poll();
    setInterval(() => void poll(), 10000).unref();
  }
  server.listen(Number(process.env.VOICE_PORT || process.env.PORT || 8798), host, () => console.log('Online voice service listening.'));
}
