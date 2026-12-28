use super::{authenticated, ApiError, ApiResult, AppState};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
    Json, Router,
};
use serde_json::{json, Value};
use uuid::Uuid;

pub(super) fn router() -> Router<AppState> {
    Router::new()
        .route(
            "/internal/voice/revocations",
            get(pending_revocations).post(ack_revocation),
        )
        .route("/v1/squads", get(list).post(create))
        .route(
            "/v1/squads/{squad}/members/{username}",
            post(add_member).delete(remove_member),
        )
        .route("/v1/squads/{squad}/rooms", post(create_room))
        .route(
            "/v1/squads/{squad}/rooms/{room}/members/{username}",
            post(grant_room).delete(revoke_room),
        )
        .route("/v1/voice/rooms", get(rooms))
        .route("/v1/voice/authorize/{room}", get(authorize))
}

fn internal_voice_auth(headers: &HeaderMap) -> ApiResult<()> {
    use sha2::{Digest, Sha256};
    let secret = std::env::var("VOICE_REVOCATION_SECRET").unwrap_or_default();
    if secret.len() < 32 {
        return Err(ApiError(
            StatusCode::SERVICE_UNAVAILABLE,
            "Voice worker is not configured.",
        ));
    }
    let supplied = headers
        .get(axum::http::header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or("");
    let a = Sha256::digest(secret.as_bytes());
    let b = Sha256::digest(supplied.as_bytes());
    let difference = a
        .iter()
        .zip(b.iter())
        .fold(0u8, |acc, (x, y)| acc | (x ^ y));
    if difference != 0 {
        return Err(ApiError(
            StatusCode::UNAUTHORIZED,
            "Authentication required.",
        ));
    }
    Ok(())
}

async fn pending_revocations(
    State(s): State<AppState>,
    headers: HeaderMap,
) -> ApiResult<Json<Value>> {
    internal_voice_auth(&headers)?;
    let rows: Vec<(i64, Uuid, Uuid, bool)> = sqlx::query_as(
        "SELECT v.id,v.room_id,v.user_id,EXISTS(SELECT 1 FROM voice_room_permissions p WHERE p.room_id=v.room_id AND p.user_id=v.user_id) FROM voice_revocations v ORDER BY v.id LIMIT 50"
    ).fetch_all(&s.db).await.map_err(db_error)?;
    Ok(Json(
        json!({"events": rows.into_iter().map(|(id,room,user,restored)| json!({"id":id.to_string(),"roomId":room,"identity":user,"restored":restored})).collect::<Vec<_>>() }),
    ))
}

async fn ack_revocation(
    State(s): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiResult<Json<Value>> {
    internal_voice_auth(&headers)?;
    let id = body
        .get("id")
        .and_then(Value::as_str)
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|id| *id > 0)
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "Invalid event ID."))?;
    sqlx::query("DELETE FROM voice_revocations WHERE id=$1")
        .bind(id)
        .execute(&s.db)
        .await
        .map_err(db_error)?;
    Ok(Json(json!({"ok":true})))
}

fn db_error(_: sqlx::Error) -> ApiError {
    ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "Voice database unavailable.",
    )
}
fn forbidden() -> ApiError {
    ApiError(StatusCode::FORBIDDEN, "Squad access denied.")
}

async fn require_owner(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    squad: Uuid,
    user: Uuid,
) -> ApiResult<()> {
    let owner: Option<Uuid> =
        sqlx::query_scalar("SELECT owner_id FROM squads WHERE id=$1 FOR UPDATE")
            .bind(squad)
            .fetch_optional(&mut **tx)
            .await
            .map_err(db_error)?;
    if owner != Some(user) {
        return Err(forbidden());
    }
    Ok(())
}

async fn create_room(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(squad): Path<Uuid>,
    Json(body): Json<Value>,
) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &headers).await?;
    let name = body
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if name.is_empty() || name.chars().count() > 64 {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Room name must contain 1–64 characters.",
        ));
    }
    let mut tx = s.db.begin().await.map_err(db_error)?;
    require_owner(&mut tx, squad, user).await?;
    let room = Uuid::new_v4();
    sqlx::query("INSERT INTO voice_rooms(id,squad_id,name) VALUES($1,$2,$3)")
        .bind(room)
        .bind(squad)
        .bind(name)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;
    sqlx::query("INSERT INTO voice_room_permissions(room_id,squad_id,user_id) SELECT $1,squad_id,user_id FROM squad_members WHERE squad_id=$2")
        .bind(room).bind(squad).execute(&mut *tx).await.map_err(db_error)?;
    tx.commit().await.map_err(db_error)?;
    Ok(Json(json!({"id":room,"name":name})))
}

async fn room_permission(
    s: AppState,
    headers: HeaderMap,
    squad: Uuid,
    room: Uuid,
    username: String,
    grant: bool,
) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &headers).await?;
    if username.len() < 3
        || username.len() > 32
        || !username
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "Invalid username."));
    }
    let mut tx = s.db.begin().await.map_err(db_error)?;
    require_owner(&mut tx, squad, user).await?;
    let target: Option<Uuid> = sqlx::query_scalar(
        "SELECT m.user_id FROM squad_members m JOIN users u ON u.id=m.user_id JOIN voice_rooms r ON r.squad_id=m.squad_id WHERE m.squad_id=$1 AND r.id=$2 AND lower(u.username)=lower($3) AND u.disabled_at IS NULL"
    ).bind(squad).bind(room).bind(username).fetch_optional(&mut *tx).await.map_err(db_error)?;
    let target = target.ok_or_else(forbidden)?;
    if !grant && target == user {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "The owner cannot revoke their own room access.",
        ));
    }
    if grant {
        sqlx::query("INSERT INTO voice_room_permissions(room_id,squad_id,user_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING")
            .bind(room).bind(squad).bind(target).execute(&mut *tx).await.map_err(db_error)?;
    } else {
        sqlx::query("DELETE FROM voice_room_permissions WHERE room_id=$1 AND user_id=$2")
            .bind(room)
            .bind(target)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
    }
    tx.commit().await.map_err(db_error)?;
    Ok(Json(json!({"ok":true})))
}
async fn grant_room(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((squad, room, username)): Path<(Uuid, Uuid, String)>,
) -> ApiResult<Json<Value>> {
    room_permission(s, headers, squad, room, username, true).await
}
async fn revoke_room(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((squad, room, username)): Path<(Uuid, Uuid, String)>,
) -> ApiResult<Json<Value>> {
    room_permission(s, headers, squad, room, username, false).await
}

async fn create(
    State(s): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<Value>,
) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &headers).await?;
    let name = body
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .unwrap_or("");
    if name.is_empty() || name.chars().count() > 64 {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Squad name must contain 1–64 characters.",
        ));
    }
    let squad = Uuid::new_v4();
    let mut tx = s.db.begin().await.map_err(db_error)?;
    sqlx::query("INSERT INTO squads(id,name,owner_id) VALUES($1,$2,$3)")
        .bind(squad)
        .bind(name)
        .bind(user)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;
    sqlx::query("INSERT INTO squad_members(squad_id,user_id) VALUES($1,$2)")
        .bind(squad)
        .bind(user)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;
    let room = Uuid::new_v4();
    sqlx::query("INSERT INTO voice_rooms(id,squad_id,name) VALUES($1,$2,'Duo lounge')")
        .bind(room)
        .bind(squad)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;
    sqlx::query("INSERT INTO voice_room_permissions(room_id,squad_id,user_id) VALUES($1,$2,$3)")
        .bind(room)
        .bind(squad)
        .bind(user)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;
    tx.commit().await.map_err(db_error)?;
    Ok(Json(json!({"id":squad,"name":name,"roomId":room})))
}

async fn list(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &headers).await?;
    let rows: Vec<(Uuid, String, Uuid)> = sqlx::query_as(
        "SELECT q.id,q.name,q.owner_id FROM squads q JOIN squad_members m ON m.squad_id=q.id WHERE m.user_id=$1 ORDER BY q.created_at"
    ).bind(user).fetch_all(&s.db).await.map_err(db_error)?;
    Ok(Json(
        json!({"squads": rows.into_iter().map(|(id,name,owner)| json!({"id":id,"name":name,"ownerId":owner})).collect::<Vec<_>>() }),
    ))
}

async fn change_member(
    s: AppState,
    headers: HeaderMap,
    squad: Uuid,
    username: String,
    add: bool,
) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &headers).await?;
    if username.len() < 3
        || username.len() > 32
        || !username
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(ApiError(StatusCode::BAD_REQUEST, "Invalid username."));
    }
    let mut tx = s.db.begin().await.map_err(db_error)?;
    let owner: Option<Uuid> =
        sqlx::query_scalar("SELECT owner_id FROM squads WHERE id=$1 FOR UPDATE")
            .bind(squad)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db_error)?;
    if owner != Some(user) {
        return Err(forbidden());
    }
    let target: Option<Uuid> = sqlx::query_scalar(
        "SELECT id FROM users WHERE lower(username)=lower($1) AND disabled_at IS NULL",
    )
    .bind(username)
    .fetch_optional(&mut *tx)
    .await
    .map_err(db_error)?;
    let target = target.ok_or(ApiError(StatusCode::NOT_FOUND, "User not found."))?;
    if !add && target == user {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "The owner cannot be removed.",
        ));
    }
    if add {
        let inserted = sqlx::query(
            "INSERT INTO squad_members(squad_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
        )
        .bind(squad)
        .bind(target)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?
        .rows_affected();
        if inserted > 0 {
            sqlx::query("INSERT INTO voice_room_permissions(room_id,squad_id,user_id) SELECT id,squad_id,$2 FROM voice_rooms WHERE squad_id=$1 ON CONFLICT DO NOTHING")
                .bind(squad).bind(target).execute(&mut *tx).await.map_err(db_error)?;
        }
    } else {
        sqlx::query("DELETE FROM squad_members WHERE squad_id=$1 AND user_id=$2")
            .bind(squad)
            .bind(target)
            .execute(&mut *tx)
            .await
            .map_err(db_error)?;
    }
    tx.commit().await.map_err(db_error)?;
    Ok(Json(json!({"ok":true})))
}

async fn add_member(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((squad, username)): Path<(Uuid, String)>,
) -> ApiResult<Json<Value>> {
    change_member(s, headers, squad, username, true).await
}
async fn remove_member(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path((squad, username)): Path<(Uuid, String)>,
) -> ApiResult<Json<Value>> {
    change_member(s, headers, squad, username, false).await
}

async fn rooms(State(s): State<AppState>, headers: HeaderMap) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &headers).await?;
    let rows: Vec<(Uuid, Uuid, String)> = sqlx::query_as(
        "SELECT r.id,r.squad_id,r.name FROM voice_rooms r JOIN voice_room_permissions p ON p.room_id=r.id WHERE p.user_id=$1 ORDER BY r.name"
    ).bind(user).fetch_all(&s.db).await.map_err(db_error)?;
    Ok(Json(
        json!({"rooms":rows.into_iter().map(|(id,squad,name)| json!({"id":id,"squadId":squad,"name":name,"roomName":format!("voice-{id}")})).collect::<Vec<_>>() }),
    ))
}

async fn authorize(
    State(s): State<AppState>,
    headers: HeaderMap,
    Path(room): Path<Uuid>,
) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &headers).await?;
    let row: Option<(String,)> = sqlx::query_as(
        "SELECT p.display_name FROM voice_rooms r JOIN voice_room_permissions a ON a.room_id=r.id JOIN profiles p ON p.user_id=a.user_id WHERE r.id=$1 AND a.user_id=$2"
    ).bind(room).bind(user).fetch_optional(&s.db).await.map_err(db_error)?;
    let (name,) = row.ok_or_else(forbidden)?;
    Ok(Json(
        json!({"identity":user,"name":name,"roomName":format!("voice-{room}")}),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{body::Body, http::Request};
    use tower::ServiceExt;

    #[tokio::test]
    async fn voice_routes_require_authentication() {
        let db = sqlx::PgPool::connect_lazy("postgres://test:test@127.0.0.1:1/test").unwrap();
        let (presence, _) = tokio::sync::broadcast::channel(8);
        let app = router().with_state(AppState { db, presence });
        for path in [
            "/v1/squads".to_string(),
            "/v1/voice/rooms".into(),
            format!("/v1/voice/authorize/{}", Uuid::new_v4()),
        ] {
            let response = app
                .clone()
                .oneshot(Request::builder().uri(path).body(Body::empty()).unwrap())
                .await
                .unwrap();
            assert_eq!(response.status(), StatusCode::UNAUTHORIZED);
        }
    }

    #[tokio::test]
    #[ignore = "requires an isolated PostgreSQL database via TEST_DATABASE_URL"]
    async fn membership_and_room_permissions() {
        let db = sqlx::PgPool::connect(&std::env::var("TEST_DATABASE_URL").unwrap())
            .await
            .unwrap();
        sqlx::migrate!().run(&db).await.unwrap();
        let owner = Uuid::new_v4();
        let member = Uuid::new_v4();
        let owner_name = format!("o{}", &owner.simple().to_string()[..20]);
        let member_name = format!("m{}", &member.simple().to_string()[..20]);
        for (id, name) in [(owner, &owner_name), (member, &member_name)] {
            sqlx::query("INSERT INTO users(id,username,password_hash) VALUES($1,$2,'test')")
                .bind(id)
                .bind(name)
                .execute(&db)
                .await
                .unwrap();
            sqlx::query("INSERT INTO profiles(user_id,display_name) VALUES($1,$2)")
                .bind(id)
                .bind(name)
                .execute(&db)
                .await
                .unwrap();
        }
        let (owner_token, _) = super::super::insert_session(&db, owner).await.unwrap();
        let (member_token, _) = super::super::insert_session(&db, member).await.unwrap();
        let (presence, _) = tokio::sync::broadcast::channel(8);
        let app = router().with_state(AppState {
            db: db.clone(),
            presence,
        });
        let request = |method: &str, path: String, token: &str, body: Value| {
            Request::builder()
                .method(method)
                .uri(path)
                .header("authorization", format!("Bearer {token}"))
                .header("content-type", "application/json")
                .body(Body::from(body.to_string()))
                .unwrap()
        };
        let response = app
            .clone()
            .oneshot(request(
                "POST",
                "/v1/squads".into(),
                &owner_token,
                json!({"name":"Test"}),
            ))
            .await
            .unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        let data: Value = serde_json::from_slice(
            &axum::body::to_bytes(response.into_body(), 4096)
                .await
                .unwrap(),
        )
        .unwrap();
        let squad = data["id"].as_str().unwrap();
        let room = data["roomId"].as_str().unwrap();
        let authorize = format!("/v1/voice/authorize/{room}");
        assert_eq!(
            app.clone()
                .oneshot(request(
                    "GET",
                    authorize.clone(),
                    &member_token,
                    Value::Null
                ))
                .await
                .unwrap()
                .status(),
            StatusCode::FORBIDDEN
        );
        let membership = format!("/v1/squads/{squad}/members/{member_name}");
        assert_eq!(
            app.clone()
                .oneshot(request(
                    "POST",
                    membership.clone(),
                    &member_token,
                    Value::Null
                ))
                .await
                .unwrap()
                .status(),
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            app.clone()
                .oneshot(request("POST", membership, &owner_token, Value::Null))
                .await
                .unwrap()
                .status(),
            StatusCode::OK
        );
        assert_eq!(
            app.clone()
                .oneshot(request(
                    "GET",
                    authorize.clone(),
                    &member_token,
                    Value::Null
                ))
                .await
                .unwrap()
                .status(),
            StatusCode::OK
        );
        let permission = format!("/v1/squads/{squad}/rooms/{room}/members/{member_name}");
        assert_eq!(
            app.clone()
                .oneshot(request("DELETE", permission, &owner_token, Value::Null))
                .await
                .unwrap()
                .status(),
            StatusCode::OK
        );
        assert_eq!(
            app.oneshot(request("GET", authorize, &member_token, Value::Null))
                .await
                .unwrap()
                .status(),
            StatusCode::FORBIDDEN
        );
        sqlx::query("DELETE FROM squads WHERE id=$1")
            .bind(Uuid::parse_str(squad).unwrap())
            .execute(&db)
            .await
            .unwrap();
        sqlx::query("DELETE FROM users WHERE id IN ($1,$2)")
            .bind(owner)
            .bind(member)
            .execute(&db)
            .await
            .unwrap();
    }
}
