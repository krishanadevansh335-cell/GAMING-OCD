export type SocialRoomKind = 'text' | 'voice' | 'dm';

export interface SocialRoom {
  id: string;
  name: string;
  kind: SocialRoomKind;
  members: number;
  temporary?: boolean;
}

export interface SocialMessage {
  id: string;
  author: string;
  initials: string;
  sentAt: string;
  text: string;
  tone: 'violet' | 'cyan' | 'green' | 'orange';
  attachment?: { name: string; detail: string };
}

export interface SocialFriend {
  id: string;
  name: string;
  initials: string;
  status: 'online' | 'playing' | 'offline';
  game?: string;
  tone: string;
}
