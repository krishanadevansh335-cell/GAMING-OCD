import { invoke, isTauri } from '@tauri-apps/api/core';
import { readAudioPreferences } from './audioPreferences';

export interface Participant { id: string; name: string; stream?: MediaStream }
interface Session { room: string; peer: string; peers: Participant[] }
interface EventMessage {
  type: 'joined' | 'left' | 'signal';
  peer: string;
  name?: string;
  data?: { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit };
}
interface PeerConnection {
  pc: RTCPeerConnection;
  makingOffer: boolean;
  ignoreOffer: boolean;
  candidates: RTCIceCandidateInit[];
  screenSenders: RTCRtpSender[];
  audio: HTMLAudioElement;
}

function call<T>(command: string, args: Record<string, unknown>): Promise<T> {
  if (!isTauri()) return Promise.reject(new Error('Voice rooms require the desktop app.'));
  return invoke<T>(command, args);
}

export class RoomClient {
  private connections = new Map<string, PeerConnection>();
  private people = new Map<string, Participant>();
  private timer?: ReturnType<typeof setTimeout>;
  private session?: Session;
  private endpoint = '';
  private microphone?: MediaStream;
  private screen?: MediaStream;
  private closed = false;
  private deafened = false;
  private devices = readAudioPreferences();

  constructor(private update: (people: Participant[]) => void, private error: (message: string) => void) {}

  private async exchange<T>(request: Record<string, unknown>): Promise<T> {
    return call<T>('room_exchange', { endpoint: this.endpoint, request });
  }

  async host(name: string, advertisedEndpoint: string) {
    const session = await call<Session>('host_room', { name });
    this.endpoint = 'http://127.0.0.1:47831';
    await this.start(session);
    return call<{ code: string; qr: string }>('make_room_invite', { endpoint: advertisedEndpoint, room: session.room });
  }

  async join(name: string, code: string) {
    const invite = await call<{ endpoint: string; room: string }>('decode_room_invite', { code });
    this.endpoint = invite.endpoint;
    const session = await this.exchange<Session>({ action: 'join', room: invite.room, name });
    await this.start(session);
    return call<{ code: string; qr: string }>('make_room_invite', { endpoint: invite.endpoint, room: session.room });
  }

  private async start(session: Session) {
    this.session = session;
    try {
      this.microphone = await navigator.mediaDevices.getUserMedia({ audio: {
        ...(this.devices.input ? { deviceId: { exact: this.devices.input } } : {}),
        echoCancellation: true, noiseSuppression: true, autoGainControl: true,
      } });
      for (const person of session.peers) {
        this.people.set(person.id, person);
        this.connection(person.id);
      }
      this.publish();
      void this.poll();
    } catch (error) {
      await this.close();
      throw error;
    }
  }

  private publish() { this.update([...this.people.values()]); }

  private async signal(target: string, data: object) {
    if (!this.session || this.closed) return;
    await this.exchange({ action: 'signal', room: this.session.room, peer: this.session.peer, target, data });
  }

  private connection(id: string): PeerConnection {
    const existing = this.connections.get(id);
    if (existing) return existing;
    const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] });
    const audio = new Audio();
    audio.autoplay = true;
    audio.muted = this.deafened;
    if (this.devices.output && 'setSinkId' in audio) {
      const output = audio as HTMLAudioElement & { setSinkId: (id: string) => Promise<void> };
      void output.setSinkId(this.devices.output).catch(e => this.error(`Could not select voice output: ${String(e)}`));
    }
    const peer: PeerConnection = { pc, makingOffer: false, ignoreOffer: false, candidates: [], screenSenders: [], audio };
    this.connections.set(id, peer);
    this.microphone?.getTracks().forEach(track => pc.addTrack(track, this.microphone!));
    this.screen?.getTracks().forEach(track => {
      peer.screenSenders.push(pc.addTrack(track, this.screen!));
    });
    pc.onicecandidate = event => {
      if (event.candidate) void this.signal(id, { candidate: event.candidate.toJSON() }).catch(e => this.error(String(e)));
    };
    pc.ontrack = event => {
      if (event.track.kind === 'audio') {
        const stream = audio.srcObject instanceof MediaStream ? audio.srcObject : new MediaStream();
        stream.addTrack(event.track);
        audio.srcObject = stream;
        void audio.play().catch(() => this.error('Audio playback was blocked. Rejoin the room to enable it.'));
      } else {
        const person = this.people.get(id) ?? { id, name: 'Player' };
        this.people.set(id, { ...person, stream: new MediaStream([event.track]) });
        event.track.onended = () => {
          const current = this.people.get(id);
          if (current) { delete current.stream; this.publish(); }
        };
        this.publish();
      }
    };
    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription) await this.signal(id, { description: pc.localDescription.toJSON() });
      } catch (e) { if (!this.closed) this.error(String(e)); }
      finally { peer.makingOffer = false; }
    };
    return peer;
  }

  private async handle(event: EventMessage) {
    if (event.type === 'joined') {
      this.people.set(event.peer, { id: event.peer, name: event.name ?? 'Player' });
      this.publish();
      return;
    }
    if (event.type === 'left') {
      const peer = this.connections.get(event.peer);
      if (peer) { peer.pc.close(); peer.audio.pause(); peer.audio.srcObject = null; }
      this.connections.delete(event.peer);
      this.people.delete(event.peer);
      this.publish();
      return;
    }
    if (!event.data) return;
    const peer = this.connection(event.peer);
    const { pc } = peer;
    const { description, candidate } = event.data;
    if (description) {
      const collision = description.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
      const polite = (this.session?.peer ?? '') > event.peer;
      peer.ignoreOffer = !polite && collision;
      if (peer.ignoreOffer) return;
      await pc.setRemoteDescription(description);
      for (const ice of peer.candidates.splice(0)) await pc.addIceCandidate(ice);
      if (description.type === 'offer') {
        await pc.setLocalDescription();
        if (pc.localDescription) await this.signal(event.peer, { description: pc.localDescription.toJSON() });
      }
    } else if (candidate && !peer.ignoreOffer) {
      if (pc.remoteDescription) await pc.addIceCandidate(candidate);
      else peer.candidates.push(candidate);
    }
  }

  private async poll() {
    if (!this.session || this.closed) return;
    try {
      const result = await this.exchange<{ events: EventMessage[] }>({
        action: 'poll', room: this.session.room, peer: this.session.peer,
      });
      for (const event of result.events) {
        try { await this.handle(event); } catch (e) { this.error(String(e)); }
      }
    } catch (e) { this.error(`Room connection: ${String(e)}`); }
    if (!this.closed) this.timer = setTimeout(() => void this.poll(), 1000);
  }

  mute(muted: boolean) { this.microphone?.getAudioTracks().forEach(track => { track.enabled = !muted; }); }
  deafen(deafened: boolean) {
    this.deafened = deafened;
    this.connections.forEach(peer => { peer.audio.muted = deafened; });
  }

  async shareScreen(onStop: () => void) {
    if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('Screen capture is unavailable in this desktop runtime.');
    const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
    this.screen = stream;
    for (const peer of this.connections.values()) {
      stream.getTracks().forEach(track => peer.screenSenders.push(peer.pc.addTrack(track, stream)));
    }
    stream.getVideoTracks()[0].onended = () => { this.stopScreen(); onStop(); };
  }

  stopScreen() {
    if (!this.screen) return;
    this.screen.getTracks().forEach(track => track.stop());
    this.screen = undefined;
    for (const peer of this.connections.values()) {
      peer.screenSenders.splice(0).forEach(sender => peer.pc.removeTrack(sender));
    }
  }

  async close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.stopScreen();
    this.microphone?.getTracks().forEach(track => track.stop());
    this.connections.forEach(peer => { peer.pc.close(); peer.audio.pause(); peer.audio.srcObject = null; });
    this.connections.clear();
    this.people.clear();
    this.publish();
    if (this.session) {
      try { await this.exchange({ action: 'leave', room: this.session.room, peer: this.session.peer }); } catch { /* Relay may be offline. */ }
    }
  }
}

export const roomCommands = {
  openSteamChat: (steamId: string) => call<void>('open_steam_chat', { steamId }),
  steamFriends: (apiKey: string, steamId: string) => call<{ steamid: string; personaname: string }[]>('list_steam_friends', { apiKey, steamId }),
  invite: (endpoint: string, room: string) => call<{ code: string; qr: string }>('make_room_invite', { endpoint, room }),
  readQr: (width: number, height: number, grayscale: number[]) => call<string>('read_room_qr', { width, height, grayscale }),
  suggestedAddress: () => call<string>('suggested_room_address', {}),
};
