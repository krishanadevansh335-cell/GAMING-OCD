import { FriendActivity } from '../../features/social/FriendActivity';
import { useDialogs } from '../../components/dialogs/DialogProvider';
import { openUrl } from '@tauri-apps/plugin-opener';
import { AccountSecurityPanel } from './AccountSecurityPanel';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Bell, Hash, MessageCircle, Plus, Search, Send, Shield, UserPlus, Users } from 'lucide-react';
import { communicationService } from '../../services/communicationService';
import { useCommunicationStore } from '../../stores/useCommunicationStore';
import './CommunicationPage.css';

type Community = { id: string; name: string; description: string; owner_id: string };
type Channel = { id: string; name: string; topic: string; category_id: string | null; unread: number };
type Member = { id: string; username: string; display_name: string; role: string };
type Friend = { id: string; requester_id: string; addressee_id: string; state: 'pending'|'accepted'; username: string; display_name: string; online?: boolean };
type SteamMatch = { id: string; username: string; display_name: string };
type FriendLink = { id: string; state: string; expires_at: string };
type PartyInvitation = { id: string; party_id: string; sender_id: string; recipient_id: string; sender_name: string; recipient_name: string; state: string; expires_at: string };

type Conversation = { id: string; kind: string; title: string | null; unread: number; other_names?: string[] };
type Message = { id: string; channel_id: string|null; conversation_id: string|null; author_id: string; username: string; display_name: string; reply_to: string|null; body: string; created_at: string; edited_at: string|null; reactions?: {emoji:string;count:number;mine:boolean}[] };
type Notification = { id: string; kind: string; payload: Record<string, unknown>; created_at: string; read_at: string|null };
type Role = { id: string; name: string; permissions: number; is_default: boolean };
type Category = { id: string; name: string; position: number };
type Invite = { id: string; expires_at: string|null; max_uses: number|null; uses: number; revoked: boolean };
type Report = { id: string; reporter_id: string; reported_user_id: string|null; message_id: string|null; reason: string; status: string };

const card = 'rounded-xl border border-neutral-800 bg-neutral-900/70';
const smallButton = 'rounded-lg border border-neutral-700 px-3 py-2 text-sm text-neutral-200 hover:border-emerald-600 disabled:opacity-40';

export function CommunicationPage({ onConnectAccount }: { onConnectAccount?: () => void }) {
  const dialogs = useDialogs();
  const profile = useCommunicationStore(s => s.profile);
  const connection = useCommunicationStore(s => s.status);
  const [communities, setCommunities] = useState<Community[]>([]);
  const [channels, setChannels] = useState<Channel[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [preferences, setPreferences] = useState<Record<string, boolean>>({});
  const [steamId, setSteamId] = useState<string|null>(null);
  const [steamMatches, setSteamMatches] = useState<SteamMatch[]>([]);
  const [steamCode, setSteamCode] = useState('');
  const [friendCode, setFriendCode] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [friendLinks, setFriendLinks] = useState<FriendLink[]>([]);
  const [partyInvitations, setPartyInvitations] = useState<PartyInvitation[]>([]);
  const [friends, setFriends] = useState<Friend[]>([]);
  const [presence, setPresence] = useState<Record<string, boolean>>({});
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [activeCommunity, setActiveCommunity] = useState<string>('');
  const [activeChannel, setActiveChannel] = useState<string>('');
  const [activeConversation, setActiveConversation] = useState<string>('');
  const [draft, setDraft] = useState('');
  const [communityName, setCommunityName] = useState('');
  const [channelName, setChannelName] = useState('');
  const [channelCategory, setChannelCategory] = useState('');
  const [friendName, setFriendName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [inviteOutput, setInviteOutput] = useState('');
  const [roleName, setRoleName] = useState('');
  const [roleMask, setRoleMask] = useState(96);
  const [permissionRole, setPermissionRole] = useState('');
  const [channelCanView, setChannelCanView] = useState(true);
  const [channelCanSend, setChannelCanSend] = useState(true);
  const [search, setSearch] = useState('');
  const [cursor, setCursor] = useState<string|null>(null);
  const [replyTo, setReplyTo] = useState<string|null>(null);
  const [typingUser, setTypingUser] = useState<string|null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const typingTimer = useRef<number|undefined>(undefined);
  const selectedCommunity = useMemo(() => communities.find(c => c.id === activeCommunity), [communities, activeCommunity]);
  const selectedChannel = useMemo(() => channels.find(c => c.id === activeChannel), [channels, activeChannel]);

  const api = communicationService.api;
  useEffect(() => { setPresence({}); }, [profile?.id]);

  const loadCommunities = useCallback(async () => {
    const data = await api<Community[]>('GET', '/v1/communities');
    setCommunities(data);
    if (!activeCommunity && data[0]) setActiveCommunity(data[0].id);
  }, [api, activeCommunity]);
  const loadSocial = useCallback(async () => {
    const [friendRows, dmRows, notificationRows, reportRows, preferenceRows, partyRows, steam, links] = await Promise.all([
      api<Friend[]>('GET', '/v1/friends'),
      api<Conversation[]>('GET', '/v1/conversations'),
      api<{items: Notification[]}>('GET', '/v1/notifications?unread=true'),
      api<Report[]>('GET', '/v1/reports'),
      api<{kind:string;enabled:boolean}[]>('GET', '/v1/notification-preferences'),
      api<PartyInvitation[]>('GET', '/v1/party-invitations'),
      api<{steam_id:string|null}>('GET', '/v1/steam/link'),
      api<FriendLink[]>('GET', '/v1/friend-links'),
    ]);
    setSteamId(steam.steam_id); setFriendLinks(links);
    setPartyInvitations(partyRows);
    setFriends(friendRows); setConversations(dmRows); setNotifications(notificationRows.items); setReports(reportRows); setPreferences(Object.fromEntries(preferenceRows.map(p=>[p.kind,p.enabled])));
  }, [api]);
  const loadMessages = useCallback(async (channelId: string, conversationId: string, before?: string|null, query = '') => {
    const base = channelId ? `/v1/channels/${channelId}/messages` : `/v1/conversations/${conversationId}/messages`;
    const params = new URLSearchParams(); if (before) params.set('before', before); if (query.trim()) params.set('q', query.trim());
    const result = await api<{items: Message[]; next_before: string|null}>('GET', `${base}${params.size ? `?${params}` : ''}`);
    setMessages(items => before ? [...result.items, ...items] : result.items);
    setCursor(result.next_before);
  }, [api]);

  useEffect(() => {
    if (!profile || connection !== 'connected') return;
    void Promise.all([loadCommunities(), loadSocial()]).catch(e => setError(String(e)));
  }, [profile, connection, loadCommunities, loadSocial]);
  useEffect(() => {
    if (!profile || !activeCommunity || connection !== 'connected') { setChannels([]); return; }
    void Promise.all([
      api<Channel[]>('GET', `/v1/communities/${activeCommunity}/channels`),
      api<Member[]>('GET', `/v1/communities/${activeCommunity}/members`),
      api<Role[]>('GET', `/v1/communities/${activeCommunity}/roles`),
      api<Category[]>('GET', `/v1/communities/${activeCommunity}/categories`),
      api<Invite[]>('GET', `/v1/communities/${activeCommunity}/invites`),
    ]).then(([c,m,r,cats,inv]) => { setChannels(c); setMembers(m); setRoles(r); setCategories(cats); setInvites(inv); setActiveConversation(''); if (!activeChannel && c[0]) setActiveChannel(c[0].id); })
      .catch(e => setError(String(e)));
  }, [profile, connection, activeCommunity, api]);
  useEffect(() => {
    if (!profile || connection !== 'connected') return;
    if (activeChannel) void loadMessages(activeChannel, '', null, search).catch(e => setError(String(e)));
    else if (activeConversation) void loadMessages('', activeConversation, null, search).catch(e => setError(String(e)));
    else setMessages([]);
  }, [profile, connection, activeChannel, activeConversation, search, loadMessages]);
  useEffect(() => {
    if (!profile) return;
    let dispose: (() => void)|undefined; let cancelled = false;
    void communicationService.onEvent(evt => {
      if (evt.type === 'presence' && typeof evt.user_id === 'string' && typeof evt.online === 'boolean') {
        setPresence(current => ({ ...current, [evt.user_id as string]: evt.online as boolean }));
      }
      const event = evt.event as Record<string, unknown>|undefined;
      if (!event) return;
      if (event.type === 'presence_visibility_changed' && typeof event.user_id === 'string' && typeof event.online === 'boolean') {
        setPresence(current => ({ ...current, [event.user_id as string]: event.online as boolean }));
      }
      if (event.type === 'party_invitation' || event.type === 'party_invitation_updated' || event.type === 'friend_link_accepted') void loadSocial().catch(e => setError(String(e)));
      if (event.type === 'typing' && event.channel_id === activeChannel && event.user_id !== profile.id) {
        const member = members.find(m => m.id === event.user_id);
        setTypingUser(member?.display_name ?? 'Someone');
        window.setTimeout(() => setTypingUser(null), 2200);
      }
      if (event.type === 'message_created' || event.type === 'message_updated') {
        const message = event.message as Message;
        const current = activeChannel ? message?.channel_id === activeChannel : message?.conversation_id === activeConversation;
        if (current && message) setMessages(rows => rows.some(row => row.id === message.id) ? rows.map(row => row.id === message.id ? message : row) : [...rows, message]);
        if(event.type==='message_created')void loadSocial().catch(()=>{});
      }
      if (event.type === 'message_deleted') setMessages(rows => rows.filter(row => row.id !== event.message_id));
      if (event.type === 'reaction_added' || event.type === 'reaction_removed') void loadMessages(activeChannel, activeConversation).catch(() => {});
    }).then(unlisten => { if (cancelled) unlisten(); else dispose = unlisten; });
    return () => { cancelled = true; dispose?.(); };
  }, [profile, activeChannel, activeConversation, members, loadMessages]);

  async function action(fn: () => Promise<unknown>) { setBusy(true); setError(''); try { await fn(); } catch (e) { setError(String(e)); } finally { setBusy(false); } }
  async function createCommunity(e: FormEvent) { e.preventDefault(); await action(async () => { const c=await api<Community>('POST','/v1/communities',{name:communityName,description:''}); setCommunityName(''); await loadCommunities(); setActiveCommunity(c.id); }); }
  async function createChannel(e: FormEvent) { e.preventDefault(); if (!activeCommunity) return; await action(async()=>{await api('POST',`/v1/communities/${activeCommunity}/channels`,{name:channelName,topic:'',category_id:channelCategory||null,position:channels.length});setChannelName('');const c=await api<Channel[]>('GET',`/v1/communities/${activeCommunity}/channels`);setChannels(c);if(c.length)setActiveChannel(c[c.length-1].id);}); }
  async function createInvite() { if (!activeCommunity) return; await action(async()=>{const result=await api<{code:string}>('POST',`/v1/communities/${activeCommunity}/invites`,{expires_in_seconds:604800,max_uses:20});setInviteOutput(result.code);setInvites(await api<Invite[]>('GET',`/v1/communities/${activeCommunity}/invites`));}); }
  async function acceptInvite(e:FormEvent) { e.preventDefault(); await action(async()=>{const result=await api<{community_id:string}>('POST',`/v1/invites/${encodeURIComponent(inviteCode.trim())}/accept`);setInviteCode('');await loadCommunities();setActiveCommunity(result.community_id);}); }
  async function createCategory() { if (!activeCommunity) return; const name=await dialogs.prompt('Category name'); if(!name)return; await action(async()=>{await api('POST',`/v1/communities/${activeCommunity}/categories`,{name,position:categories.length});setCategories(await api<Category[]>('GET',`/v1/communities/${activeCommunity}/categories`));}); }
  async function editCommunity() { if(!selectedCommunity)return;const name=await dialogs.prompt('Community name',selectedCommunity.name);if(name===null)return;const description=await dialogs.prompt('Community description',selectedCommunity.description);if(description===null)return;await action(async()=>{await api('PATCH',`/v1/communities/${activeCommunity}`,{name,description});setCommunities(await api<Community[]>('GET','/v1/communities'));}); }
  async function deleteCommunity() { if(!selectedCommunity||selectedCommunity.owner_id!==profile?.id)return;if(!await dialogs.confirm(`Delete ${selectedCommunity.name} and its messages? This cannot be undone.`))return;await action(async()=>{await api('DELETE',`/v1/communities/${activeCommunity}`);setActiveCommunity('');setActiveChannel('');await loadCommunities();}); }
  async function leaveCommunity() { if(!selectedCommunity||!profile||!await dialogs.confirm(`Leave ${selectedCommunity.name}?`))return;await action(async()=>{await api('DELETE',`/v1/communities/${activeCommunity}/members/${profile.id}`);setActiveCommunity('');setActiveChannel('');await loadCommunities();}); }
  async function removeFriend(friendshipId:string) { await action(async()=>{await api('DELETE',`/v1/friends/${friendshipId}`);await loadSocial();}); }
  async function blockFriend(userId:string) { if(!await dialogs.confirm('Block this user? They will no longer be able to message you.'))return;await action(async()=>{await api('POST',`/v1/blocks/${userId}`);await loadSocial();}); }
  async function revokeInvite(inviteId:string) { if(!activeCommunity)return;await action(async()=>{await api('DELETE',`/v1/communities/${activeCommunity}/invites/${inviteId}`);setInvites(await api<Invite[]>('GET',`/v1/communities/${activeCommunity}/invites`));}); }
  async function createRole(e:FormEvent) { e.preventDefault(); if(!activeCommunity)return; await action(async()=>{await api('POST',`/v1/communities/${activeCommunity}/roles`,{name:roleName,permissions:roleMask});setRoleName('');setRoles(await api<Role[]>('GET',`/v1/communities/${activeCommunity}/roles`));}); }
  async function saveChannelPermission(e:FormEvent) { e.preventDefault();if(!activeChannel||!permissionRole)return;await action(()=>api('POST',`/v1/channels/${activeChannel}/permissions`,{role_id:permissionRole,can_view:channelCanView,can_send:channelCanSend})); }
  async function startSteam() { await action(async()=>{const result=await api<{url:string}>('POST','/v1/steam/link/start');const url=new URL(result.url);if(url.origin!=='https://steamcommunity.com'||url.pathname!=='/openid/login')throw new Error('Invalid Steam login URL.');await openUrl(url.href);}); }
  async function confirmSteam(e:FormEvent) { e.preventDefault();await action(async()=>{await api('POST','/v1/steam/link/confirm',{code:steamCode.trim()});setSteamCode('');await loadSocial();}); }
  async function loadSteamFriends() { await action(async()=>{setSteamMatches(await api<SteamMatch[]>('GET','/v1/steam/friends'));}); }
  async function createFriendLink() { await action(async()=>{const result=await api<{url:string}>('POST','/v1/friend-links');setShareUrl(result.url);await loadSocial();}); }
  async function acceptFriendLink(e:FormEvent) { e.preventDefault();await action(async()=>{const raw=friendCode.trim();const code=raw.includes('#')?raw.split('#').pop():raw;await api('POST','/v1/friend-links/accept',{code});setFriendCode('');await loadSocial();}); }
  async function inviteToParty(userId:string) { await action(async()=>{await api('POST','/v1/party-invitations',{recipient_id:userId});await loadSocial();}); }
  async function respondToParty(id:string, response:'accept'|'decline'|'revoke') { await action(async()=>{await api(response==='revoke'?'DELETE':'POST', '/v1/party-invitations/'+id+(response==='revoke'?'':'/'+response));await loadSocial();}); }
  async function createDirect(userId:string) { await action(async()=>{const convo=await api<Conversation>('POST','/v1/conversations',{user_ids:[userId]});setConversations(await api<Conversation[]>('GET','/v1/conversations'));setActiveCommunity('');setActiveChannel('');setActiveConversation(convo.id);}); }
  async function createGroup() { const eligible=friends.filter(f=>f.state==='accepted');if(eligible.length<2){setError('Add at least two friends before creating a group.');return;}const names=await dialogs.prompt('Enter friend usernames separated by commas',eligible.slice(0,2).map(f=>f.username).join(', '));if(!names)return;const chosen=names.split(',').map(n=>eligible.find(f=>f.username.toLowerCase()===n.trim().toLowerCase())).filter((f):f is Friend=>Boolean(f));if(chosen.length<2){setError('Choose at least two accepted friends.');return;}const title=await dialogs.prompt('Group title','Gaming group');if(title===null)return;await action(async()=>{const convo=await api<Conversation>('POST','/v1/conversations',{user_ids:chosen.map(f=>f.requester_id===profile?.id?f.addressee_id:f.requester_id),title});setConversations(await api<Conversation[]>('GET','/v1/conversations'));setActiveCommunity('');setActiveChannel('');setActiveConversation(convo.id);}); }
  async function sendMessage(e:FormEvent) { e.preventDefault(); const body=draft.trim(); if(!body)return; await action(async()=>{const path=activeChannel?`/v1/channels/${activeChannel}/messages`:`/v1/conversations/${activeConversation}/messages`;const message=await api<Message>('POST',path,{body,reply_to:replyTo});setMessages(rows=>rows.some(r=>r.id===message.id)?rows:[...rows,message]);setDraft('');setReplyTo(null);}); }
  async function sendTyping(value:string) { setDraft(value); if (!activeChannel || !value.trim()) return; if(typingTimer.current)window.clearTimeout(typingTimer.current); typingTimer.current=window.setTimeout(()=>{void api('POST',`/v1/channels/${activeChannel}/typing`,{is_typing:true}).catch(()=>{});},500); }
  async function editMessage(message:Message) { const body=await dialogs.prompt('Edit message',message.body);if(body===null||!body.trim())return;await action(async()=>{const updated=await api<Message>('PATCH',`/v1/messages/${message.id}`,{body,reply_to:message.reply_to});setMessages(rows=>rows.map(row=>row.id===updated.id?updated:row));}); }
  async function reportMessage(message:Message) { const reason=await dialogs.prompt('Why are you reporting this message?');if(!reason)return;await action(()=>api('POST','/v1/reports',{message_id:message.id,reason})); }
  async function addFriend(e:FormEvent) { e.preventDefault(); await action(async()=>{await api('POST','/v1/friends',{username:friendName});setFriendName('');await loadSocial();}); }
  async function react(message:Message,emoji='👍') { await action(async()=>{const mine=message.reactions?.some(r=>r.emoji===emoji&&r.mine);await api(mine?'DELETE':'POST',`/v1/messages/${message.id}/reactions`,{emoji});if(activeChannel)await loadMessages(activeChannel,'',null,search);else if(activeConversation)await loadMessages('',activeConversation,null,search);}); }
  async function deleteMessage(message:Message) { if(!await dialogs.confirm('Delete this message?'))return;await action(async()=>{await api('DELETE',`/v1/messages/${message.id}`);setMessages(rows=>rows.filter(row=>row.id!==message.id));}); }
  async function setPreference(kind:string,enabled:boolean) { await action(async()=>{await api('POST','/v1/notification-preferences',{kind,enabled});setPreferences(current=>({...current,[kind]:enabled}));}); }
  async function updateReport(report:Report,status:'reviewing'|'closed') { await action(async()=>{await api('PATCH',`/v1/reports/${report.id}`,{status});setReports(await api<Report[]>('GET','/v1/reports'));}); }
  async function markRead() { if(activeChannel) await api('POST',`/v1/channels/${activeChannel}/read`); else if(activeConversation) await api('POST',`/v1/conversations/${activeConversation}/read`); await loadSocial(); }

  function renderChannel(channel: Channel) {
    return <button key={channel.id} onClick={()=>{setActiveChannel(channel.id);setActiveConversation('');}} className={`gcc-social-channel ${activeChannel===channel.id?'is-active':''}`}>
      <Hash size={14}/><span>{channel.name}</span>{channel.unread>0&&<b>{channel.unread}</b>}
    </button>;
  }

  if (!profile) return <section className={`${card} gcc-social-gate mx-auto max-w-2xl p-8 text-center`}><MessageCircle className="mx-auto mb-3 text-emerald-400"/><h2 className="text-2xl font-bold">Social</h2><p className="mt-2 text-neutral-400">Your game library and launcher work without an online account. Sign in only to use communities and messages.</p><button className="mt-5 rounded-lg bg-emerald-500 px-5 py-3 font-bold text-neutral-950" onClick={onConnectAccount}>Connect online account</button></section>;
  if (connection !== 'connected') return <section className={`${card} gcc-social-gate p-6`}><h2 className="text-2xl font-bold">Social</h2><p className="mt-2 text-amber-300">Communication service: {connection}. Online messaging needs the local communication server and PostgreSQL.</p>{error&&<p role="alert" className="mt-3 text-rose-300">{error}</p>}</section>;

  return <div className="gcc-content-page gcc-social-page">
    <FriendActivity friends={friends} userId={profile.id} />
    <header className="gcc-social-header"><div><p className="gcc-social-kicker">GCC SOCIAL</p><h1>Social</h1><p>Communities and conversations · signed in as @{profile.username}</p></div><div className="gcc-social-connection" role="status"><span/>{connection}</div></header>
    {error&&<p role="alert" className="rounded-lg border border-rose-800 bg-rose-950/30 p-3 text-sm text-rose-300">{error}</p>}
    <div className="gcc-social-grid">
      <aside className="gcc-social-nav">
        <section className={`${card} gcc-social-card p-4`}><h3 className="gcc-social-section-title"><Users size={17}/> Communities <span>{communities.length}</span></h3><div className="space-y-1">{communities.map(c=><button key={c.id} onClick={()=>{setActiveCommunity(c.id);setActiveChannel('');setActiveConversation('');}} className={`gcc-social-community ${activeCommunity===c.id?'is-active':''}`}>{c.name}</button>)}</div><form onSubmit={createCommunity} className="mt-3 flex gap-2"><input aria-label="New community name" value={communityName} onChange={e=>setCommunityName(e.target.value)} placeholder="Create community" maxLength={80} className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-2 text-xs"/><button aria-label="Create community" disabled={busy||!communityName.trim()} className={smallButton}><Plus size={15}/></button></form><form onSubmit={acceptInvite} className="mt-2 flex gap-2"><input aria-label="Invite code" value={inviteCode} onChange={e=>setInviteCode(e.target.value)} placeholder="Join with invite code" className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-2 text-xs"/><button className={smallButton} disabled={busy||!inviteCode.trim()}>Join</button></form></section>
        <section className={`${card} gcc-social-card p-4`}><h3 className="gcc-social-section-title"><Hash size={17}/> Channels {selectedCommunity&&<span>{channels.length}</span>}</h3>{selectedCommunity?<div className="gcc-social-channel-list">{categories.map(category=>{const grouped=channels.filter(channel=>channel.category_id===category.id);return grouped.length>0?<div key={category.id}><p className="gcc-social-category">{category.name}</p>{grouped.map(renderChannel)}</div>:null;})}{channels.filter(channel=>!channel.category_id).map(renderChannel)}{channels.length===0&&<p className="gcc-social-empty">No text channels in this community yet.</p>}</div>:<p className="gcc-social-empty">Select a community to see its channels.</p>}</section>
        <section className={`${card} gcc-social-card p-4`}><h3 className="gcc-social-section-title"><MessageCircle size={17}/> Direct messages <span>{conversations.length}</span></h3><button className={`${smallButton} mb-2 w-full`} onClick={()=>void createGroup()}>New group message</button>{conversations.map(c=><button key={c.id} onClick={()=>{setActiveCommunity('');setActiveChannel('');setActiveConversation(c.id);}} className={`gcc-social-community ${activeConversation===c.id?'is-active':''}`}>{c.title||(c.other_names?.join(', '))||(c.kind==='direct'?'Direct message':'Group message')}{c.unread>0&&<b>{c.unread}</b>}</button>)}</section>
        <section className={`${card} gcc-social-card p-4`}><h3 className="gcc-social-section-title"><UserPlus size={17}/> Friends and requests <span>{friends.length}</span></h3><form onSubmit={addFriend} className="flex gap-2"><input aria-label="Friend username" value={friendName} onChange={e=>setFriendName(e.target.value)} placeholder="Username" className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-2 text-xs"/><button className={smallButton} disabled={busy||!friendName.trim()}>Add</button></form><div className="mt-2 max-h-48 space-y-1 overflow-auto">{friends.map(f=>{const friendId=f.requester_id===profile.id?f.addressee_id:f.requester_id;const online=presence[friendId]??f.online??false;return <div key={f.id} className="flex items-center justify-between gap-2 rounded-lg bg-neutral-950/60 px-2 py-2 text-xs"><span className="gcc-social-friend-name"><span>{f.display_name} <span className="text-neutral-500">@{f.username}</span></span>{f.state==='accepted'&&<small className={online?'is-online':''}><i/>{online?'Online':'Offline'}</small>}</span>{f.state==='pending'&&f.addressee_id===profile.id?<button className="text-emerald-300" onClick={()=>void action(async()=>{await api('POST',`/v1/friends/${f.id}/accept`);await loadSocial();})}>Accept</button>:f.state==='accepted'?<span className="flex gap-2"><button className="text-emerald-300" disabled={busy} onClick={()=>void inviteToParty(friendId)}>Invite</button><button className="text-neutral-400" onClick={()=>void createDirect(friendId)}>Message</button><button className="text-neutral-500" onClick={()=>void removeFriend(f.id)}>Remove</button><button className="text-rose-400" onClick={()=>void blockFriend(friendId)}>Block</button></span>:<span className="text-neutral-500">Pending</span>}</div>})}</div></section>
      </aside>
      <main className={`${card} gcc-social-chat flex flex-col overflow-hidden`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 px-4 py-3"><div><h3 className="font-bold">{activeChannel?`# ${selectedChannel?.name??'channel'}`:activeConversation?'Direct / group message':'Select a channel or conversation'}</h3>{selectedChannel?.topic&&<p className="text-xs text-neutral-500">{selectedChannel.topic}</p>}</div><div className="flex gap-2"><label className="flex items-center gap-2 rounded-lg border border-neutral-800 px-2"><Search size={14}/><input aria-label="Search messages" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search" className="w-28 bg-transparent py-2 text-xs outline-none"/></label><button className={smallButton} onClick={()=>void markRead()}><Bell size={14}/> Mark read</button>{cursor&&<button className={smallButton} onClick={()=>void loadMessages(activeChannel,activeConversation,cursor,search)}>Older</button>}</div></div>
        {messages.length===0?<div className="gcc-social-message-empty flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-sm text-neutral-400"><span className="gcc-panel-state-icon" aria-hidden="true"><MessageCircle size={23}/></span>{activeChannel||activeConversation?'No messages yet. Start the conversation.':'Choose a community channel or a direct message.'}</div>:<div className="flex-1 space-y-3 overflow-y-auto p-4">{messages.map(m=><article key={m.id} className="group rounded-lg px-3 py-2 hover:bg-neutral-800/50"><header className="flex items-baseline gap-2"><b className="text-sm text-emerald-200">{m.display_name}</b><time className="text-[10px] text-neutral-600">{new Date(m.created_at).toLocaleString()}</time>{m.edited_at&&<span className="text-[10px] text-neutral-600">edited</span>}</header>{m.reply_to&&<p className="text-xs text-neutral-500">↳ reply</p>}<p className="whitespace-pre-wrap break-words text-sm text-neutral-200">{m.body}</p>{Boolean(m.reactions?.length)&&<div className="mt-2 flex gap-1">{m.reactions?.map(r=><button key={r.emoji} onClick={()=>void react(m,r.emoji)} className={`rounded border px-2 py-0.5 text-xs ${r.mine?"border-emerald-600 bg-emerald-950/50":"border-neutral-700"}`}>{r.emoji} {r.count}</button>)}</div>}<div className="mt-1 flex flex-wrap gap-2 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"><button className="text-xs text-neutral-400 hover:text-white" onClick={()=>setReplyTo(m.id)}>Reply</button><button className="text-xs text-neutral-400 hover:text-white" onClick={()=>void react(m)}>👍 React</button>{m.author_id===profile.id&&<><button className="text-xs text-neutral-400 hover:text-white" onClick={()=>void editMessage(m)}>Edit</button><button className="text-xs text-rose-300" onClick={()=>void deleteMessage(m)}>Delete</button></>}<button className="text-xs text-neutral-400 hover:text-rose-300" onClick={()=>void reportMessage(m)}>Report</button></div></article>)}</div>}
        {typingUser&&<p className="px-4 pb-1 text-xs text-emerald-300">{typingUser} is typing…</p>}
        {replyTo&&<p className="px-4 text-xs text-neutral-400">Replying to message <button onClick={()=>setReplyTo(null)} className="text-rose-300">cancel</button></p>}
        <form onSubmit={sendMessage} className="flex gap-2 border-t border-neutral-800 p-3"><input aria-label="Message" value={draft} onChange={e=>void sendTyping(e.target.value)} placeholder={activeChannel||activeConversation?'Write a message…':'Select a destination'} disabled={!activeChannel&&!activeConversation||busy} maxLength={4000} className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-3 py-3 text-sm"/><button className="rounded-lg bg-emerald-500 px-4 text-neutral-950 disabled:opacity-40" disabled={busy||!draft.trim()||!activeChannel&&!activeConversation} aria-label="Send message"><Send size={17}/></button></form>
      </main>
      <aside className="gcc-social-details">
        <AccountSecurityPanel />
        <section className={`${card} gcc-social-card p-4`}><h3 className="gcc-social-section-title"><Users size={17}/> {selectedCommunity?.name??'Community tools'}</h3>{selectedCommunity&&<><p className="mb-3 text-xs text-neutral-500">{selectedCommunity.description||'Private community'}</p>{selectedCommunity.owner_id===profile.id?<div className="mb-2 flex gap-2"><button className={`${smallButton} flex-1`} onClick={()=>void editCommunity()}>Edit</button><button className={`${smallButton} flex-1 text-rose-300`} onClick={()=>void deleteCommunity()}>Delete</button></div>:<button className={`${smallButton} mb-2 w-full`} onClick={()=>void leaveCommunity()}>Leave community</button>}<form onSubmit={createChannel} className="mt-3 flex gap-2"><input aria-label="New channel name" value={channelName} onChange={e=>setChannelName(e.target.value)} placeholder="Add text channel" maxLength={64} className="min-w-0 flex-1 rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-2 text-xs"/><button className={smallButton} disabled={busy||!channelName.trim()} aria-label="Add channel"><Plus size={15}/></button></form><select aria-label="Channel category" value={channelCategory} onChange={e=>setChannelCategory(e.target.value)} className="mt-2 w-full rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-2 text-xs"><option value="">No category</option>{categories.map(cat=><option key={cat.id} value={cat.id}>{cat.name}</option>)}</select><button onClick={()=>void createCategory()} className={`${smallButton} mt-2 w-full`}>Add category</button><form onSubmit={saveChannelPermission} className="mt-2 space-y-2 rounded-lg border border-neutral-800 p-2"><select aria-label="Permission role" value={permissionRole} onChange={e=>setPermissionRole(e.target.value)} className="w-full rounded border border-neutral-700 bg-neutral-950 p-2 text-xs"><option value="">Set channel access for role</option>{roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select><div className="flex gap-3 text-[10px]"><label><input type="checkbox" checked={channelCanView} onChange={e=>setChannelCanView(e.target.checked)}/> View</label><label><input type="checkbox" checked={channelCanSend} onChange={e=>setChannelCanSend(e.target.checked)}/> Send</label></div><button className="w-full rounded-lg border border-neutral-700 px-3 py-2 text-sm text-neutral-200 hover:border-emerald-600 disabled:opacity-40" disabled={busy||!activeChannel||!permissionRole}>Save channel permission</button></form><button onClick={()=>void createInvite()} className={`${smallButton} mt-2 w-full`}>Create 7-day invite</button>{inviteOutput&&<div className="mt-2 break-all rounded-lg bg-neutral-950 p-2 text-xs"><span>Invite code: {inviteOutput}</span><button className="ml-2 text-emerald-300" onClick={()=>void navigator.clipboard?.writeText(inviteOutput)}>Copy</button></div>}<div className="mt-2 max-h-28 space-y-1 overflow-auto">{invites.map(i=><div key={i.id} className="flex justify-between text-[10px] text-neutral-500"><span>Invite · {i.uses}/{i.max_uses??'∞'} {i.revoked?'revoked':''}</span>{!i.revoked&&<button className="text-rose-300" onClick={()=>void revokeInvite(i.id)}>Revoke</button>}</div>)}</div></>}</section>
        <section className={`${card} p-4`}><h3 className="mb-2 flex items-center gap-2 font-bold"><Users size={16}/> Members</h3><div className="max-h-52 space-y-1 overflow-auto">{members.map(m=><div key={m.id} className="flex items-center justify-between gap-2 text-xs"><span>{m.display_name} <span className="text-neutral-600">{m.role}</span></span>{selectedCommunity&&m.id!==profile.id&&<select aria-label={`Role for ${m.username}`} value={roles.find(r=>r.name===m.role)?.id??''} onChange={e=>void action(async()=>{await api('POST',`/v1/communities/${activeCommunity}/members/${m.id}/role`,{role_id:e.target.value});setMembers(await api<Member[]>('GET',`/v1/communities/${activeCommunity}/members`));})} className="max-w-24 rounded border border-neutral-800 bg-neutral-950 p-1 text-[10px]"><option value="">Role</option>{roles.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select>}</div>)}</div><form onSubmit={createRole} className="mt-3 space-y-2"><input aria-label="New role name" value={roleName} onChange={e=>setRoleName(e.target.value)} placeholder="Create role" maxLength={32} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-2 text-xs"/><select aria-label="Role permissions" value={roleMask} onChange={e=>setRoleMask(Number(e.target.value))} className="w-full rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-2 text-xs"><option value={96}>Read and send</option><option value={98}>Read, send, invite</option><option value={124}>Member moderation</option><option value={255}>Administrator</option></select><button className={`${smallButton} w-full`} disabled={busy||!roleName.trim()}><Shield size={14}/> Add role</button></form></section>
        <section className={`${card} gcc-social-card p-4`}>
          <h3 className="gcc-social-section-title"><Users size={17}/> Steam and invite links</h3>
          {steamId ? <>
            <p className="text-xs text-neutral-400">Steam linked: {steamId}</p>
            <div className="flex gap-2">
              <button className={smallButton} disabled={busy} onClick={()=>void loadSteamFriends()}>Find linked friends</button>
              <button className={smallButton} disabled={busy} onClick={()=>void action(async()=>{await api('DELETE','/v1/steam/link');setSteamMatches([]);await loadSocial();})}>Unlink</button>
            </div>
            {steamMatches.map(f=><div key={f.id} className="flex justify-between text-xs"><span>{f.display_name} @{f.username}</span><button className="text-emerald-300" onClick={()=>void action(async()=>{await api('POST','/v1/friends',{username:f.username});await loadSocial();})}>Add friend</button></div>)}
          </> : <>
            <button className={smallButton} disabled={busy} onClick={()=>void startSteam()}>Connect Steam</button>
            <form onSubmit={confirmSteam} className="flex gap-2">
              <input className="gcc-control min-w-0 flex-1 py-1.5 text-xs" placeholder="Steam confirmation code" value={steamCode} onChange={e=>setSteamCode(e.target.value)}/>
              <button className={smallButton} disabled={busy||!steamCode.trim()}>Confirm</button>
            </form>
            <p className="text-xs text-neutral-500">Sign in on Steam in your browser, then paste the confirmation code shown there.</p>
          </>}
          <button className={smallButton} disabled={busy} onClick={()=>void createFriendLink()}>Create 24-hour party link</button>
          <p className="text-xs text-neutral-500">Accepting this link adds the recipient as a GCC friend and party member.</p>
          {shareUrl && <div className="break-all text-xs"><p>{shareUrl}</p><button className="text-emerald-300" onClick={()=>void navigator.clipboard.writeText(shareUrl).catch(e=>setError(String(e)))}>Copy link</button></div>}
          {friendLinks.filter(l=>l.state==='active').map(l=><button key={l.id} className="text-left text-xs text-rose-400" onClick={()=>void action(async()=>{await api('DELETE','/v1/friend-links/'+l.id);setShareUrl('');await loadSocial();})}>Revoke invite expiring {new Date(l.expires_at).toLocaleString()}</button>)}
          <form onSubmit={acceptFriendLink} className="flex gap-2">
            <input className="gcc-control min-w-0 flex-1 py-1.5 text-xs" placeholder="Invite link or code" value={friendCode} onChange={e=>setFriendCode(e.target.value)}/>
            <button className={smallButton} disabled={busy||!friendCode.trim()}>Accept</button>
          </form>
        </section>
        <section className={`${card} gcc-social-card p-4`}>
          <h3 className="gcc-social-section-title"><Users size={17}/> Party invitations</h3>
          {partyInvitations.length === 0 && <p className="text-xs text-neutral-500">No party invitations yet.</p>}
          <div className="space-y-2">{partyInvitations.map(i => <div key={i.id} className="rounded-lg bg-neutral-950/60 p-2 text-xs">
            <p>{i.sender_id===profile.id ? 'To @'+i.recipient_name : 'From @'+i.sender_name} · {i.state}</p>
            <p className="text-neutral-500">Expires {new Date(i.expires_at).toLocaleString()}</p>
            {i.state==='pending' && <div className="mt-2 flex gap-2">{i.recipient_id===profile.id ? <>
              <button disabled={busy} className={smallButton} onClick={()=>void respondToParty(i.id,'accept')}>Accept</button>
              <button disabled={busy} className={smallButton} onClick={()=>void respondToParty(i.id,'decline')}>Decline</button>
            </> : <button disabled={busy} className={smallButton} onClick={()=>void respondToParty(i.id,'revoke')}>Revoke</button>}</div>}
          </div>)}</div>
        </section>
        <section className={`${card} p-4`}><h3 className="mb-2 flex items-center gap-2 font-bold"><Bell size={16}/> Notifications <span className="text-xs text-emerald-300">{notifications.length}</span></h3><div className="max-h-36 space-y-1 overflow-auto">{notifications.map(n=><button key={n.id} onClick={()=>void action(async()=>{await api('POST',`/v1/notifications/${n.id}/read`);await loadSocial();})} className="block w-full rounded-lg bg-neutral-950 px-2 py-2 text-left text-xs">{n.kind} · {new Date(n.created_at).toLocaleString()}</button>)}</div><div className="mt-3 border-t border-neutral-800 pt-2 text-xs"><p className="mb-1 text-neutral-500">Notification preferences</p>{['message_created'].map(kind=><label key={kind} className="flex items-center gap-2 text-neutral-300"><input type="checkbox" checked={preferences[kind]??true} onChange={e=>void setPreference(kind,e.target.checked)}/>New messages</label>)}</div></section>
        <section className={`${card} p-4`}><h3 className="mb-2 font-bold">Reports and moderation</h3>{reports.length===0?<p className="text-xs text-neutral-500">No reports available.</p>:<div className="max-h-40 space-y-2 overflow-auto">{reports.map(r=><div key={r.id} className="rounded-lg bg-neutral-950 p-2 text-xs"><p className="text-neutral-300">{r.reason}</p><p className="text-neutral-600">{r.status}</p>{r.status!=='closed'&&<div className="mt-1 flex gap-2"><button className="text-amber-300" onClick={()=>void updateReport(r,'reviewing')}>Review</button><button className="text-emerald-300" onClick={()=>void updateReport(r,'closed')}>Close</button></div>}</div>)}</div>}</section>
      </aside>
    </div>
  </div>;
}
