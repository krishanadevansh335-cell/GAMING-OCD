/** @typedef {'disconnected'|'connecting'|'connected'|'reconnecting'} VoiceConnectionStatus */

/** @param {boolean} muted @param {boolean} deafened */
export function effectiveMicEnabled(muted, deafened) {
  return !muted && !deafened;
}

/** @param {boolean} deafened */
export function nextDeafenState(deafened) {
  return !deafened;
}
