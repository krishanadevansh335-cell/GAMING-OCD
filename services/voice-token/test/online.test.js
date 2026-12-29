import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { bearerToken, createLimiter, createOnlineVoiceServer, validRoomId, processVoiceRevocations } from '../src/online.js';

test('revocations are acknowledged only after Cloud removal succeeds', async () => {
  const event = { id: '1', roomId: '11111111-1111-4111-8111-111111111111', identity: '22222222-2222-4222-8222-222222222222', restored: false };
  const calls = [];
  const fetcher = async (_url, options) => {
    calls.push(options.method || 'GET');
    return Response.json(options.method === 'POST' ? { ok: true } : { events: [event] });
  };
  const livekit = { removeParticipant: async (room, identity, options) => {
    assert.equal(room, 'voice-' + event.roomId);
    assert.equal(identity, event.identity);
    assert.equal(typeof options.revokeTokenTs, 'bigint');
    calls.push('remove');
  } };
  const config = { auth: 'http://127.0.0.1', secret: 'x'.repeat(32), livekit, fetcher };
  await processVoiceRevocations(config);
  assert.deepEqual(calls, ['GET', 'remove', 'POST']);
  calls.length = 0;
  await assert.rejects(processVoiceRevocations({ ...config, livekit: { removeParticipant: async () => { throw new Error('offline'); } } }));
  assert.deepEqual(calls, ['GET']);
  calls.length = 0;
  await assert.rejects(processVoiceRevocations({ ...config, livekit: { removeParticipant: async () => {
    throw Object.assign(new Error('Unknown endpoint'), { code: 'not_found', status: 404 });
  } } }));
  assert.deepEqual(calls, ['GET']);
  calls.length = 0;
  await processVoiceRevocations({ ...config, livekit: { removeParticipant: async () => {
    throw Object.assign(new Error('participant does not exist'), { code: 'not_found' });
  } } });
  assert.deepEqual(calls, ['GET', 'POST']);
});

test('validates identifiers and session format', () => {
  assert.equal(validRoomId('../admin'), false);
  assert.equal(bearerToken('Bearer short'), null);
  assert.equal(bearerToken('Bearer ' + 'a'.repeat(64)), 'a'.repeat(64));
});

test('limits requests and resets after the window', () => {
  const limit = createLimiter(2, 100);
  assert.equal(limit('a', 0), true);
  assert.equal(limit('a', 1), true);
  assert.equal(limit('a', 2), false);
  assert.equal(limit('a', 100), true);
});

test('only issues room-scoped tokens for server-authorized sessions', async () => {
  const room = '11111111-1111-4111-8111-111111111111';
  const user = '22222222-2222-4222-8222-222222222222';
  const session = 'a'.repeat(64);
  const fetchReal = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.authorization, 'Bearer ' + session);
    assert.equal(url, 'http://127.0.0.1:47832/v1/voice/authorize/' + room);
    return new Response(JSON.stringify({ identity: user, name: 'Player', roomName: 'voice-' + room }));
  };
  const server = createOnlineVoiceServer({ LIVEKIT_URL: 'wss://test.livekit.cloud',
    LIVEKIT_API_KEY: 'test-key', LIVEKIT_API_SECRET: 'test-secret-at-least-32-characters-long',
    COMMUNICATION_URL: 'http://127.0.0.1:47832' });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/token';
  try {
    assert.equal((await fetchReal(url, { method: 'POST' })).status, 401);
    const request = { method: 'POST', headers: { authorization: 'Bearer ' + session, 'content-type': 'application/json' }, body: JSON.stringify({ roomId: room }) };
    assert.equal((await fetchReal(url, { ...request, headers: { ...request.headers, origin: 'https://evil.example' } })).status, 403);
    assert.equal((await fetchReal(url, { ...request, body: '{"roomId":"invalid"}' })).status, 400);
    const response = await fetchReal(url, request);
    assert.equal(response.status, 200);
    const result = await response.json();
    const claims = JSON.parse(Buffer.from(result.token.split('.')[1], 'base64url').toString());
    assert.equal(claims.sub, user);
    assert.equal(claims.video.room, 'voice-' + room);
    assert.equal(claims.video.roomJoin, true);
    assert.equal(claims.video.canPublishData, false);
    assert.notEqual(claims.video.roomAdmin, true);
    assert.deepEqual(claims.video.canPublishSources, ['camera', 'microphone', 'screen_share', 'screen_share_audio']);
    assert.ok(claims.exp - claims.nbf <= 310);
    globalThis.fetch = async () => new Response('{}', { status: 403 });
    assert.equal((await fetchReal(url, request)).status, 403);
  } finally {
    globalThis.fetch = fetchReal;
    server.close();
    await once(server, 'close');
  }
});

test('returns 503 instead of forwarding 401 when livekit room presence fails', async () => {
  const room = '11111111-1111-4111-8111-111111111111';
  const session = 'b'.repeat(64);
  const fetchReal = globalThis.fetch;
  const server = createOnlineVoiceServer({
    LIVEKIT_URL: 'wss://example.livekit.cloud',
    LIVEKIT_API_KEY: ' "devkey" ',
    LIVEKIT_API_SECRET: ' "secret-value-at-least-32-chars-long" ',
    COMMUNICATION_URL: 'https://comm.example.test',
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    globalThis.fetch = async target => {
      const targetUrl = typeof target === 'string' ? target : target.url;
      if (targetUrl.startsWith('https://comm.example.test/v1/voice/rooms')) {
        return new Response(JSON.stringify({ rooms: [{ id: room, roomName: 'voice-' + room }] }), { status: 200 });
      }
      if (targetUrl.startsWith('https://example.livekit.cloud/')) {
        return new Response('Unauthorized', { status: 401 });
      }
      return new Response('{}', { status: 404 });
    };
    const response = await fetchReal(`http://127.0.0.1:${port}/rooms`, {
      headers: { authorization: 'Bearer ' + session },
    });
    assert.equal(response.status, 503);
  } finally {
    globalThis.fetch = fetchReal;
    server.close();
    await once(server, 'close');
  }
});
