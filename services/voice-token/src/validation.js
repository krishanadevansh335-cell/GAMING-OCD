export function validateTokenRequest(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, error: 'Request body must be an object.' };
  }
  const { roomName, participantName } = value;
  if (typeof roomName !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(roomName)) {
    return { ok: false, error: 'roomName must be 1–64 letters, numbers, underscores, or hyphens.' };
  }
  if (typeof participantName !== 'string' || participantName.trim().length < 1 || participantName.trim().length > 48) {
    return { ok: false, error: 'participantName must contain 1–48 characters.' };
  }
  return { ok: true, roomName, participantName: participantName.trim() };
}
