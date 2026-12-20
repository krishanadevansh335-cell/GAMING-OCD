use axum::{extract::State, http::StatusCode, routing::post, Json, Router};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use qrcode::{render::svg, QrCode};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{Mutex, OnceLock},
    time::{Duration, Instant},
};
use uuid::Uuid;

#[derive(Deserialize, Serialize)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum RoomRequest {
    Create {
        name: String,
    },
    Join {
        room: String,
        name: String,
    },
    Poll {
        room: String,
        peer: String,
    },
    Signal {
        room: String,
        peer: String,
        target: String,
        data: Value,
    },
    Leave {
        room: String,
        peer: String,
    },
}

struct Peer {
    name: String,
    seen: Instant,
    events: Vec<Value>,
}
type Rooms = HashMap<String, HashMap<String, Peer>>;
static ROOMS: OnceLock<Mutex<Rooms>> = OnceLock::new();
static SERVER: tokio::sync::Mutex<bool> = tokio::sync::Mutex::const_new(false);

#[tauri::command]
pub fn suggested_room_address() -> String {
    "http://127.0.0.1:47831".into()
}

fn exchange(request: RoomRequest) -> Result<Value, String> {
    let mut rooms = ROOMS
        .get_or_init(Default::default)
        .lock()
        .map_err(|e| e.to_string())?;
    for peers in rooms.values_mut() {
        let expired: Vec<_> = peers
            .iter()
            .filter(|(_, p)| p.seen.elapsed() > Duration::from_secs(30))
            .map(|(id, _)| id.clone())
            .collect();
        for id in expired {
            peers.remove(&id);
            for peer in peers.values_mut() {
                peer.events.push(json!({"type":"left","peer":id}));
            }
        }
    }
    rooms.retain(|_, peers| !peers.is_empty());
    match request {
        RoomRequest::Create { name } => {
            if rooms.len() >= 100 {
                return Err("Room limit reached.".into());
            }
            let room = Uuid::new_v4().to_string();
            let peer = Uuid::new_v4().to_string();
            rooms.insert(
                room.clone(),
                HashMap::from([(
                    peer.clone(),
                    Peer {
                        name: display_name(name),
                        seen: Instant::now(),
                        events: vec![],
                    },
                )]),
            );
            Ok(json!({"room":room,"peer":peer,"peers":[]}))
        }
        RoomRequest::Join { room, name } => {
            let peers = rooms.get_mut(&room).ok_or("Room not found or expired.")?;
            if peers.len() >= 8 {
                return Err("Room is full.".into());
            }
            let id = Uuid::new_v4().to_string();
            let name = display_name(name);
            let existing: Vec<_> = peers
                .iter()
                .map(|(id, p)| json!({"id":id,"name":p.name}))
                .collect();
            for peer in peers.values_mut() {
                peer.events
                    .push(json!({"type":"joined","peer":id,"name":name}));
            }
            peers.insert(
                id.clone(),
                Peer {
                    name,
                    seen: Instant::now(),
                    events: vec![],
                },
            );
            Ok(json!({"room":room,"peer":id,"peers":existing}))
        }
        RoomRequest::Poll { room, peer } => {
            let p = rooms
                .get_mut(&room)
                .and_then(|r| r.get_mut(&peer))
                .ok_or("Room session expired.")?;
            p.seen = Instant::now();
            Ok(json!({"events":std::mem::take(&mut p.events)}))
        }
        RoomRequest::Signal {
            room,
            peer,
            target,
            data,
        } => {
            let peers = rooms.get_mut(&room).ok_or("Room not found.")?;
            if !peers.contains_key(&peer) {
                return Err("Room session expired.".into());
            }
            let recipient = peers.get_mut(&target).ok_or("Participant left the room.")?;
            if recipient.events.len() >= 256 {
                return Err("Participant queue is full.".into());
            }
            recipient
                .events
                .push(json!({"type":"signal","peer":peer,"data":data}));
            Ok(json!({"ok":true}))
        }
        RoomRequest::Leave { room, peer } => {
            if let Some(peers) = rooms.get_mut(&room) {
                peers.remove(&peer);
                for p in peers.values_mut() {
                    p.events.push(json!({"type":"left","peer":peer}));
                }
                if peers.is_empty() {
                    rooms.remove(&room);
                }
            }
            Ok(json!({"ok":true}))
        }
    }
}

fn display_name(name: String) -> String {
    let name: String = name.trim().chars().take(32).collect();
    if name.is_empty() {
        "Player".into()
    } else {
        name
    }
}

async fn relay_handler(
    State(()): State<()>,
    Json(request): Json<RoomRequest>,
) -> Result<Json<Value>, (StatusCode, String)> {
    exchange(request)
        .map(Json)
        .map_err(|e| (StatusCode::BAD_REQUEST, e))
}

#[tauri::command]
pub async fn host_room(name: String) -> Result<Value, String> {
    let mut running = SERVER.lock().await;
    if !*running {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:47831")
            .await
            .map_err(|e| format!("Could not start the room relay: {e}"))?;
        let app = Router::new()
            .route("/exchange", post(relay_handler))
            .with_state(());
        tauri::async_runtime::spawn(async move {
            let _ = axum::serve(listener, app).await;
        });
        *running = true;
    }
    exchange(RoomRequest::Create { name })
}

#[tauri::command]
pub async fn room_exchange(endpoint: String, request: RoomRequest) -> Result<Value, String> {
    let base = reqwest::Url::parse(&endpoint).map_err(|_| "Invalid relay address.")?;
    if !matches!(base.scheme(), "http" | "https") {
        return Err("Invalid relay address.".into());
    }
    let url = base
        .join("/exchange")
        .map_err(|_| "Invalid relay address.")?;
    let response = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| e.to_string())?
        .post(url)
        .json(&request)
        .send()
        .await
        .map_err(|e| format!("Could not reach the room relay: {e}"))?;
    if !response.status().is_success() {
        return Err(response
            .text()
            .await
            .unwrap_or_else(|_| "Room request failed.".into()));
    }
    response.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn make_room_invite(endpoint: String, room: String) -> Result<Value, String> {
    let url = reqwest::Url::parse(&endpoint).map_err(|_| "Invalid relay address.")?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Invalid relay address.".into());
    }
    let code = format!("GOC1.{}.{}", URL_SAFE_NO_PAD.encode(endpoint), room);
    let qr = QrCode::new(code.as_bytes())
        .map_err(|e| e.to_string())?
        .render::<svg::Color>()
        .min_dimensions(200, 200)
        .build();
    Ok(json!({"code":code,"qr":qr}))
}

#[tauri::command]
pub fn decode_room_invite(code: String) -> Result<Value, String> {
    let parts: Vec<_> = code.trim().split('.').collect();
    if parts.len() != 3 || parts[0] != "GOC1" {
        return Err("Invalid room code.".into());
    }
    let endpoint = String::from_utf8(
        URL_SAFE_NO_PAD
            .decode(parts[1])
            .map_err(|_| "Invalid room code.")?,
    )
    .map_err(|_| "Invalid room code.")?;
    let url = reqwest::Url::parse(&endpoint).map_err(|_| "Invalid relay address.")?;
    if !matches!(url.scheme(), "http" | "https") || Uuid::parse_str(parts[2]).is_err() {
        return Err("Invalid room code.".into());
    }
    Ok(json!({"endpoint":endpoint,"room":parts[2]}))
}

#[tauri::command]
pub fn read_room_qr(width: usize, height: usize, grayscale: Vec<u8>) -> Result<String, String> {
    if width == 0
        || height == 0
        || width > 1600
        || height > 1600
        || grayscale.len() != width * height
    {
        return Err("Invalid QR image dimensions.".into());
    }
    let mut decoder = quircs::Quirc::default();
    for code in decoder.identify(width, height, &grayscale).flatten() {
        if let Ok(data) = code.decode() {
            if let Ok(text) = String::from_utf8(data.payload) {
                if text.starts_with("GOC1.") {
                    return Ok(text);
                }
            }
        }
    }
    Err("No GAMING-OCD room QR code was found.".into())
}

#[tauri::command]
pub fn open_steam_chat(app: tauri::AppHandle, steam_id: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    if steam_id.len() != 17 || !steam_id.bytes().all(|c| c.is_ascii_digit()) {
        return Err("Enter a 17-digit Steam ID.".into());
    }
    app.opener()
        .open_url(format!("steam://friends/message/{steam_id}"), None::<&str>)
        .map_err(|e| e.to_string())
}

#[derive(Deserialize)]
struct FriendList {
    friends: Vec<SteamFriendId>,
}
#[derive(Deserialize)]
struct SteamFriendId {
    steamid: String,
}
#[derive(Deserialize, Serialize)]
pub struct SteamFriend {
    steamid: String,
    personaname: String,
}

#[tauri::command]
pub async fn list_steam_friends(
    api_key: String,
    steam_id: String,
) -> Result<Vec<SteamFriend>, String> {
    if api_key.trim().is_empty()
        || steam_id.len() != 17
        || !steam_id.bytes().all(|c| c.is_ascii_digit())
    {
        return Err("Enter a Steam Web API key and your 17-digit Steam ID.".into());
    }
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|_| "Could not initialize Steam connection.")?;
    let mut url = reqwest::Url::parse("https://api.steampowered.com/ISteamUser/GetFriendList/v1/")
        .map_err(|_| "Invalid Steam endpoint.")?;
    url.query_pairs_mut()
        .append_pair("key", api_key.trim())
        .append_pair("steamid", &steam_id)
        .append_pair("relationship", "friend");
    let response = client
        .get(url)
        .send()
        .await
        .map_err(|_| "Could not reach Steam.")?;
    if !response.status().is_success() {
        return Err("Steam could not return friends. Check the key and profile visibility.".into());
    }
    let data: Value = response
        .json()
        .await
        .map_err(|_| "Invalid Steam response.")?;
    let list: FriendList = serde_json::from_value(data["friendslist"].clone())
        .map_err(|_| "Steam did not return a visible friends list.")?;
    let mut friends = Vec::new();
    for batch in list.friends.chunks(100) {
        let ids = batch
            .iter()
            .map(|f| f.steamid.as_str())
            .collect::<Vec<_>>()
            .join(",");
        let mut url =
            reqwest::Url::parse("https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/")
                .map_err(|_| "Invalid Steam endpoint.")?;
        url.query_pairs_mut()
            .append_pair("key", api_key.trim())
            .append_pair("steamids", &ids);
        let response = client
            .get(url)
            .send()
            .await
            .map_err(|_| "Could not reach Steam.")?;
        if !response.status().is_success() {
            return Err("Could not load Steam friend names.".into());
        }
        let data: Value = response
            .json()
            .await
            .map_err(|_| "Invalid Steam response.")?;
        let players: Vec<SteamFriend> = serde_json::from_value(data["response"]["players"].clone())
            .map_err(|_| "Invalid Steam friend response.")?;
        friends.extend(players);
    }
    friends.sort_by(|a, b| {
        a.personaname
            .to_lowercase()
            .cmp(&b.personaname.to_lowercase())
    });
    Ok(friends)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn participants_exchange_signals_and_leave() {
        let host = exchange(RoomRequest::Create {
            name: "Host".into(),
        })
        .unwrap();
        let room = host["room"].as_str().unwrap().to_owned();
        let host_id = host["peer"].as_str().unwrap().to_owned();
        let guest = exchange(RoomRequest::Join {
            room: room.clone(),
            name: "Guest".into(),
        })
        .unwrap();
        let guest_id = guest["peer"].as_str().unwrap().to_owned();
        assert_eq!(guest["peers"][0]["id"], host_id);
        exchange(RoomRequest::Signal {
            room: room.clone(),
            peer: guest_id.clone(),
            target: host_id.clone(),
            data: json!({"description":{"type":"offer"}}),
        })
        .unwrap();
        let events = exchange(RoomRequest::Poll {
            room: room.clone(),
            peer: host_id.clone(),
        })
        .unwrap();
        assert_eq!(events["events"][0]["type"], "joined");
        assert_eq!(events["events"][1]["type"], "signal");
        exchange(RoomRequest::Leave {
            room: room.clone(),
            peer: guest_id,
        })
        .unwrap();
        exchange(RoomRequest::Leave {
            room,
            peer: host_id,
        })
        .unwrap();
    }
}
