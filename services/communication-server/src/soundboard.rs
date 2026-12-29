use super::{authenticated, ApiError, ApiResult, AppState};
use axum::{
    extract::{DefaultBodyLimit, Path, Query, State},
    http::{HeaderMap, StatusCode},
    routing::{get, patch, post},
    Json, Router,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use gcc_communication::ServerEvent;
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    io::{Cursor, ErrorKind},
    sync::OnceLock,
    time::Duration,
};
use symphonia::core::{
    codecs::DecoderOptions, errors::Error as AudioError, formats::FormatOptions,
    io::MediaSourceStream, meta::MetadataOptions, probe::Hint,
};
use uuid::Uuid;

const MAX_BYTES: usize = 500_000;
fn bad(message: &'static str) -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, message)
}
fn denied() -> ApiError {
    ApiError(
        StatusCode::FORBIDDEN,
        "Join this voice channel to use its soundboard.",
    )
}
fn unavailable() -> ApiError {
    ApiError(
        StatusCode::SERVICE_UNAVAILABLE,
        "Soundboard service is unavailable.",
    )
}
fn db(_: sqlx::Error) -> ApiError {
    unavailable()
}

pub(super) fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/v1/voice/soundboard/{room}/sounds",
            get(list).merge(post(upload).layer(DefaultBodyLimit::max(700_000))),
        )
        .route(
            "/v1/voice/soundboard/{room}/sounds/{sound}",
            patch(rename).delete(remove),
        )
        .route(
            "/v1/voice/soundboard/{room}/sounds/{sound}/audio",
            get(audio),
        )
        .route(
            "/v1/voice/soundboard/{room}/sounds/{sound}/favorite",
            post(favorite),
        )
        .route(
            "/v1/voice/soundboard/{room}/sounds/{sound}/play",
            post(play),
        )
}

// The voice service queries LiveKit directly. A room permission alone does not
// establish that a user is currently connected.
async fn connected(room: Uuid) -> ApiResult<Vec<Uuid>> {
    let base = std::env::var("VOICE_SERVICE_URL").map_err(|_| unavailable())?;
    let url = reqwest::Url::parse(&base).map_err(|_| unavailable())?;
    let loopback = matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
    if (url.scheme() != "https" && !(loopback && url.scheme() == "http"))
        || !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return Err(unavailable());
    }
    let secret = std::env::var("VOICE_REVOCATION_SECRET").map_err(|_| unavailable())?;
    if secret.len() < 32 {
        return Err(unavailable());
    }
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    let client = CLIENT.get_or_init(|| {
        reqwest::Client::builder()
            .timeout(Duration::from_secs(8))
            .redirect(reqwest::redirect::Policy::none())
            .build()
            .expect("HTTP client")
    });
    #[derive(Deserialize)]
    struct Presence {
        identities: Vec<Uuid>,
    }
    let response = client
        .get(format!(
            "{}/internal/soundboard/participants/{room}",
            base.trim_end_matches('/')
        ))
        .bearer_auth(secret)
        .send()
        .await
        .map_err(|_| unavailable())?;
    if !response.status().is_success() {
        return Err(unavailable());
    }
    Ok(response
        .json::<Presence>()
        .await
        .map_err(|_| unavailable())?
        .identities)
}

async fn access(s: &AppState, headers: &HeaderMap, room: Uuid) -> ApiResult<(Uuid, Uuid)> {
    let user = authenticated(&s.db, headers).await?;
    let squad: Option<Uuid> = sqlx::query_scalar(
        "SELECT r.squad_id FROM voice_rooms r JOIN voice_room_permissions p ON p.room_id=r.id JOIN squad_members m ON m.squad_id=r.squad_id AND m.user_id=p.user_id WHERE r.id=$1 AND p.user_id=$2"
    ).bind(room).bind(user).fetch_optional(&s.db).await.map_err(db)?;
    let squad = squad.ok_or_else(denied)?;
    if !connected(room).await?.contains(&user) {
        return Err(denied());
    }
    Ok((user, squad))
}

fn field(value: &str, max: usize) -> bool {
    !value.trim().is_empty()
        && value.trim() == value
        && value.chars().count() <= max
        && !value.chars().any(char::is_control)
}

// Decode every packet to enforce duration and reject corrupt audio.
fn validate_audio(bytes: &[u8]) -> ApiResult<(&'static str, i32)> {
    if bytes.is_empty() || bytes.len() > MAX_BYTES {
        return Err(bad("Audio must be at most 500 KB."));
    }
    let mime = if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WAVE") {
        "audio/wav"
    } else if bytes.starts_with(b"OggS") {
        "audio/ogg"
    } else if bytes.starts_with(b"ID3")
        || (bytes.len() >= 2 && bytes[0] == 0xff && bytes[1] & 0xe0 == 0xe0)
    {
        "audio/mpeg"
    } else {
        return Err(bad("Use an MP3, WAV or OGG audio file."));
    };
    let stream = MediaSourceStream::new(Box::new(Cursor::new(bytes.to_vec())), Default::default());
    let probed = symphonia::default::get_probe()
        .format(
            &Hint::new(),
            stream,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )
        .map_err(|_| bad("Invalid audio file."))?;
    let mut format = probed.format;
    let track = format
        .default_track()
        .ok_or_else(|| bad("Audio track missing."))?;
    let id = track.id;
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|_| bad("Unsupported audio codec."))?;
    let mut seconds = 0.0f64;
    loop {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(AudioError::IoError(e)) if e.kind() == ErrorKind::UnexpectedEof => break,
            Err(_) => return Err(bad("Invalid audio file.")),
        };
        if packet.track_id() != id {
            continue;
        }
        let decoded = decoder
            .decode(&packet)
            .map_err(|_| bad("Invalid audio data."))?;
        let rate = decoded.spec().rate;
        if rate == 0 {
            return Err(bad("Invalid audio sample rate."));
        }
        seconds += decoded.frames() as f64 / rate as f64;
        if seconds > 10.0 {
            return Err(bad("Audio must be at most 10 seconds."));
        }
    }
    if seconds <= 0.0 {
        return Err(bad("Audio is empty."));
    }
    Ok((mime, (seconds * 1000.0).ceil() as i32))
}

#[derive(Deserialize)]
struct Filters {
    q: Option<String>,
    category: Option<String>,
    favorite: Option<bool>,
    recent: Option<bool>,
    offset: Option<i64>,
}
async fn list(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(room): Path<Uuid>,
    Query(q): Query<Filters>,
) -> ApiResult<Json<Value>> {
    let (user, squad) = access(&s, &headers, room).await?;
    let search = q.q.unwrap_or_default().chars().take(64).collect::<String>();
    let rows: Vec<(Uuid, String, String, String, Uuid, i32, bool, bool)> = sqlx::query_as(
        "SELECT a.id,a.name,a.emoji,a.category,a.uploader_id,a.duration_ms,COALESCE(p.favorite,false),a.uploader_id=$2 OR s.owner_id=$2 FROM soundboard_sounds a JOIN squads s ON s.id=a.squad_id LEFT JOIN soundboard_preferences p ON p.sound_id=a.id AND p.user_id=$2 WHERE a.squad_id=$1 AND strpos(lower(a.name),lower($3))>0 AND ($4::text IS NULL OR a.category=$4) AND (NOT $5 OR COALESCE(p.favorite,false)) AND (NOT $6 OR p.played_at IS NOT NULL) ORDER BY CASE WHEN $6 THEN p.played_at END DESC NULLS LAST,a.created_at DESC,a.id LIMIT 25 OFFSET $7"
    ).bind(squad).bind(user).bind(search).bind(q.category).bind(q.favorite.unwrap_or(false))
      .bind(q.recent.unwrap_or(false)).bind(q.offset.unwrap_or(0).clamp(0, 100)).fetch_all(&s.db).await.map_err(db)?;
    let categories: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT category FROM soundboard_sounds WHERE squad_id=$1 ORDER BY category",
    )
    .bind(squad)
    .fetch_all(&s.db)
    .await
    .map_err(db)?;
    Ok(Json(
        json!({"sounds": rows.into_iter().map(|(id,name,emoji,category,uploader,duration,favorite,editable)|
        json!({"id":id,"name":name,"emoji":emoji,"category":category,"uploader":uploader,"durationMs":duration,"favorite":favorite,"editable":editable})
    ).collect::<Vec<_>>(), "categories":categories}),
    ))
}

#[derive(Deserialize)]
struct Upload {
    name: String,
    emoji: String,
    category: String,
    data: String,
}
async fn upload(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(room): Path<Uuid>,
    Json(input): Json<Upload>,
) -> ApiResult<Json<Value>> {
    let (user, squad) = access(&s, &headers, room).await?;
    if !field(&input.name, 64) || !field(&input.emoji, 16) || !field(&input.category, 32) {
        return Err(bad("Invalid name, emoji or category."));
    }
    if input.data.len() > 666_668 {
        return Err(bad("Audio must be at most 500 KB."));
    }
    let bytes = STANDARD
        .decode(input.data)
        .map_err(|_| bad("Invalid audio encoding."))?;
    let copy = bytes.clone();
    let (mime, duration) = tokio::task::spawn_blocking(move || validate_audio(&copy))
        .await
        .map_err(|_| unavailable())??;
    let hash = Sha256::digest(&bytes).to_vec();
    let mut tx = s.db.begin().await.map_err(db)?;
    // Serialize uploads for this squad, including the capacity check.
    sqlx::query("SELECT id FROM squads WHERE id=$1 FOR UPDATE")
        .bind(squad)
        .execute(&mut *tx)
        .await
        .map_err(db)?;
    let duplicate: bool = sqlx::query_scalar(
        "SELECT EXISTS(SELECT 1 FROM soundboard_sounds WHERE squad_id=$1 AND content_hash=$2)",
    )
    .bind(squad)
    .bind(&hash)
    .fetch_one(&mut *tx)
    .await
    .map_err(db)?;
    if duplicate {
        return Err(ApiError(StatusCode::CONFLICT, "This sound already exists."));
    }
    let count: i64 = sqlx::query_scalar("SELECT count(*) FROM soundboard_sounds WHERE squad_id=$1")
        .bind(squad)
        .fetch_one(&mut *tx)
        .await
        .map_err(db)?;
    if count >= 100 {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "This squad already has 100 sounds.",
        ));
    }
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO soundboard_sounds(id,squad_id,uploader_id,name,emoji,category,content_hash,mime,duration_ms,audio) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)")
        .bind(id).bind(squad).bind(user).bind(input.name).bind(input.emoji).bind(input.category).bind(hash).bind(mime).bind(duration).bind(bytes)
        .execute(&mut *tx).await.map_err(db)?;
    tx.commit().await.map_err(db)?;
    Ok(Json(json!({"id":id})))
}

#[derive(Deserialize)]
struct Rename {
    name: String,
    emoji: String,
    category: String,
}
async fn rename(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((room, sound)): Path<(Uuid, Uuid)>,
    Json(input): Json<Rename>,
) -> ApiResult<Json<Value>> {
    let (user, squad) = access(&s, &headers, room).await?;
    if !field(&input.name, 64) || !field(&input.emoji, 16) || !field(&input.category, 32) {
        return Err(bad("Invalid name, emoji or category."));
    }
    let result = sqlx::query("UPDATE soundboard_sounds a SET name=$4,emoji=$5,category=$6 FROM squads s WHERE a.id=$1 AND a.squad_id=$2 AND s.id=a.squad_id AND (a.uploader_id=$3 OR s.owner_id=$3)")
        .bind(sound).bind(squad).bind(user).bind(input.name).bind(input.emoji).bind(input.category).execute(&s.db).await.map_err(db)?;
    if result.rows_affected() == 0 {
        return Err(denied());
    }
    Ok(Json(json!({"ok":true})))
}
async fn remove(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((room, sound)): Path<(Uuid, Uuid)>,
) -> ApiResult<Json<Value>> {
    let (user, squad) = access(&s, &headers, room).await?;
    let result = sqlx::query("DELETE FROM soundboard_sounds a USING squads s WHERE a.id=$1 AND a.squad_id=$2 AND s.id=a.squad_id AND (a.uploader_id=$3 OR s.owner_id=$3)")
        .bind(sound).bind(squad).bind(user).execute(&s.db).await.map_err(db)?;
    if result.rows_affected() == 0 {
        return Err(denied());
    }
    Ok(Json(json!({"ok":true})))
}
async fn audio(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((room, sound)): Path<(Uuid, Uuid)>,
) -> ApiResult<Json<Value>> {
    let (_, squad) = access(&s, &headers, room).await?;
    let row: Option<(String, Vec<u8>)> =
        sqlx::query_as("SELECT mime,audio FROM soundboard_sounds WHERE id=$1 AND squad_id=$2")
            .bind(sound)
            .bind(squad)
            .fetch_optional(&s.db)
            .await
            .map_err(db)?;
    let (mime, bytes) = row.ok_or(ApiError(StatusCode::NOT_FOUND, "Sound not found."))?;
    Ok(Json(json!({"mime":mime,"data":STANDARD.encode(bytes)})))
}
#[derive(Deserialize)]
struct Favorite {
    favorite: bool,
}
async fn favorite(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((room, sound)): Path<(Uuid, Uuid)>,
    Json(input): Json<Favorite>,
) -> ApiResult<Json<Value>> {
    let (user, squad) = access(&s, &headers, room).await?;
    let result = sqlx::query("INSERT INTO soundboard_preferences(sound_id,user_id,favorite) SELECT id,$2,$3 FROM soundboard_sounds WHERE id=$1 AND squad_id=$4 ON CONFLICT(sound_id,user_id) DO UPDATE SET favorite=EXCLUDED.favorite")
        .bind(sound).bind(user).bind(input.favorite).bind(squad).execute(&s.db).await.map_err(db)?;
    if result.rows_affected() == 0 {
        return Err(ApiError(StatusCode::NOT_FOUND, "Sound not found."));
    }
    Ok(Json(json!({"ok":true})))
}
async fn play(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((room, sound)): Path<(Uuid, Uuid)>,
) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &headers).await?;
    let live = connected(room).await?;
    if !live.contains(&user) {
        return Err(denied());
    }
    let mut tx = s.db.begin().await.map_err(db)?;
    let item: Option<(Uuid,String,i32)> = sqlx::query_as("SELECT a.squad_id,a.emoji,a.duration_ms FROM soundboard_sounds a JOIN voice_rooms r ON r.squad_id=a.squad_id JOIN voice_room_permissions p ON p.room_id=r.id AND p.user_id=$3 WHERE a.id=$1 AND r.id=$2")
        .bind(sound).bind(room).bind(user).fetch_optional(&mut *tx).await.map_err(db)?;
    let (_, emoji, duration_ms) = item.ok_or_else(denied)?;
    let allowed: Vec<Uuid> = sqlx::query_scalar(
        "SELECT user_id FROM voice_room_permissions WHERE room_id=$1 AND user_id=ANY($2)",
    )
    .bind(room)
    .bind(&live)
    .fetch_all(&mut *tx)
    .await
    .map_err(db)?;
    let cooldown = sqlx::query("INSERT INTO soundboard_cooldowns(user_id,played_at) VALUES($1,now()) ON CONFLICT(user_id) DO UPDATE SET played_at=now() WHERE soundboard_cooldowns.played_at <= now()-interval '3 seconds'")
        .bind(user).execute(&mut *tx).await.map_err(db)?;
    if cooldown.rows_affected() == 0 {
        return Err(ApiError(
            StatusCode::TOO_MANY_REQUESTS,
            "Wait 3 seconds before playing another sound.",
        ));
    }
    sqlx::query("INSERT INTO soundboard_preferences(sound_id,user_id,played_at) SELECT $1,unnest($2::uuid[]),now() ON CONFLICT(sound_id,user_id) DO UPDATE SET played_at=EXCLUDED.played_at")
        .bind(sound).bind(&allowed).execute(&mut *tx).await.map_err(db)?;
    tx.commit().await.map_err(db)?;
    let event_id = Uuid::new_v4().to_string();
    let _ = s.presence.send(ServerEvent::Soundboard {
        recipients: allowed.into_iter().map(|id| id.to_string()).collect(),
        room_id: room.to_string(),
        sound_id: sound.to_string(),
        sender_id: user.to_string(),
        event_id: event_id.clone(),
        emoji,
        duration_ms,
    });
    Ok(Json(json!({"eventId":event_id})))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use tokio::sync::broadcast;
    use tower::ServiceExt;

    #[tokio::test]
    async fn soundboard_routes_require_a_session_and_allow_bounded_upload_bodies() {
        let db = sqlx::PgPool::connect_lazy("postgres://gcc:gcc@127.0.0.1:1/test").unwrap();
        let (presence, _) = broadcast::channel(8);
        let app = super::super::build_router(AppState { db, presence });
        let room = Uuid::new_v4();
        let sound = Uuid::new_v4();
        for (method, path, body) in [
            (
                "GET",
                format!("/v1/voice/soundboard/{room}/sounds"),
                String::new(),
            ),
            (
                "POST",
                format!("/v1/voice/soundboard/{room}/sounds/{sound}/play"),
                String::new(),
            ),
            (
                "POST",
                format!("/v1/voice/soundboard/{room}/sounds"),
                json!({"name":"test","emoji":"x","category":"General","data":"A".repeat(20000)})
                    .to_string(),
            ),
        ] {
            let response = app
                .clone()
                .oneshot(
                    Request::builder()
                        .method(method)
                        .uri(path)
                        .header("content-type", "application/json")
                        .body(Body::from(body))
                        .unwrap(),
                )
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        }
    }
    #[test]
    fn validates_pcm_duration_and_size() {
        fn wav(samples: u32) -> Vec<u8> {
            let mut b = Vec::new();
            b.extend(b"RIFF");
            b.extend((36 + samples * 2).to_le_bytes());
            b.extend(b"WAVEfmt ");
            b.extend(16u32.to_le_bytes());
            b.extend(1u16.to_le_bytes());
            b.extend(1u16.to_le_bytes());
            b.extend(8000u32.to_le_bytes());
            b.extend(16000u32.to_le_bytes());
            b.extend(2u16.to_le_bytes());
            b.extend(16u16.to_le_bytes());
            b.extend(b"data");
            b.extend((samples * 2).to_le_bytes());
            b.resize(44 + samples as usize * 2, 0);
            b
        }
        assert_eq!(validate_audio(&wav(8000)).unwrap().1, 1000);
        assert!(validate_audio(&wav(80001)).is_err());
        assert!(validate_audio(b"not audio").is_err());
        assert!(validate_audio(&vec![0; 500001]).is_err());
    }
}
