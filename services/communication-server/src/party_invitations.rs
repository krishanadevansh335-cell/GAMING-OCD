use crate::{authenticated, ApiError, ApiResult, AppState};
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
    Json, Router,
};
use gcc_communication::ServerEvent;
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::Row;
use uuid::Uuid;

#[cfg(test)]
mod tests {
    use super::*;
    use tower::ServiceExt;

    #[tokio::test]
    #[ignore = "requires an isolated PostgreSQL database via TEST_DATABASE_URL"]
    async fn invitations_require_friends_and_persist_responses() {
        let db =
            sqlx::PgPool::connect(&std::env::var("TEST_DATABASE_URL").expect("TEST_DATABASE_URL"))
                .await
                .unwrap();
        sqlx::migrate!().run(&db).await.unwrap();
        async fn account(db: &sqlx::PgPool) -> (Uuid, String) {
            let id = Uuid::new_v4();
            let name = format!("party_{}", &id.simple().to_string()[..12]);
            sqlx::query(
                "INSERT INTO users(id,username,email,password_hash) VALUES($1,$2,$3,'test-hash')",
            )
            .bind(id)
            .bind(&name)
            .bind(format!("{name}@example.test"))
            .execute(db)
            .await
            .unwrap();
            (id, crate::insert_session(db, id).await.unwrap().0)
        }
        let (sender, sender_token) = account(&db).await;
        let (recipient, recipient_token) = account(&db).await;
        let (events, _) = tokio::sync::broadcast::channel(32);
        let app = crate::build_router(AppState::new(db.clone(), events));
        async fn request(
            app: &Router,
            token: &str,
            method: &str,
            path: &str,
            body: Value,
        ) -> (StatusCode, Value) {
            let response = app
                .clone()
                .oneshot(
                    axum::http::Request::builder()
                        .method(method)
                        .uri(path)
                        .header("authorization", format!("Bearer {token}"))
                        .header("content-type", "application/json")
                        .body(axum::body::Body::from(body.to_string()))
                        .unwrap(),
                )
                .await
                .unwrap();
            let status = response.status();
            let bytes = axum::body::to_bytes(response.into_body(), 1_000_000)
                .await
                .unwrap();
            (
                status,
                serde_json::from_slice(&bytes).unwrap_or(Value::Null),
            )
        }
        let body = json!({"recipient_id":recipient});
        assert_eq!(
            request(
                &app,
                &sender_token,
                "POST",
                "/v1/party-invitations",
                body.clone()
            )
            .await
            .0,
            StatusCode::FORBIDDEN
        );
        sqlx::query("INSERT INTO friendships(id,requester_id,addressee_id,state) VALUES($1,$2,$3,'accepted')")
            .bind(Uuid::new_v4()).bind(sender).bind(recipient).execute(&db).await.unwrap();
        let (status, invite) =
            request(&app, &sender_token, "POST", "/v1/party-invitations", body).await;
        assert_eq!(status, StatusCode::CREATED);
        let id = invite["invitation_id"].as_str().unwrap();
        let party = invite["party_id"].as_str().unwrap();
        let voice_path = format!("/v1/parties/{party}/voice-token");
        assert_eq!(
            request(&app, &recipient_token, "POST", &voice_path, Value::Null)
                .await
                .0,
            StatusCode::FORBIDDEN
        );
        assert_eq!(
            request(
                &app,
                &sender_token,
                "POST",
                &format!("/v1/party-invitations/{id}/accept"),
                Value::Null
            )
            .await
            .0,
            StatusCode::FORBIDDEN
        );
        let (status, list) = request(
            &app,
            &recipient_token,
            "GET",
            "/v1/party-invitations",
            Value::Null,
        )
        .await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(list[0]["state"], "pending");
        assert_eq!(
            request(
                &app,
                &recipient_token,
                "POST",
                &format!("/v1/party-invitations/{id}/accept"),
                Value::Null
            )
            .await
            .0,
            StatusCode::NO_CONTENT
        );
        assert_eq!(
            request(
                &app,
                &recipient_token,
                "POST",
                &format!("/v1/party-invitations/{id}/decline"),
                Value::Null
            )
            .await
            .0,
            StatusCode::CONFLICT
        );
        let members: i64 =
            sqlx::query_scalar("SELECT count(*) FROM gaming_party_members WHERE party_id=$1")
                .bind(Uuid::parse_str(invite["party_id"].as_str().unwrap()).unwrap())
                .fetch_one(&db)
                .await
                .unwrap();
        assert_eq!(members, 2);
        let (status, parties) =
            request(&app, &recipient_token, "GET", "/v1/parties", Value::Null).await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(parties[0]["id"], party);
        sqlx::query("DELETE FROM users WHERE id=$1 OR id=$2")
            .bind(sender)
            .bind(recipient)
            .execute(&db)
            .await
            .unwrap();
    }
}

fn db_error(_: sqlx::Error) -> ApiError {
    ApiError(
        StatusCode::INTERNAL_SERVER_ERROR,
        "Could not update party invitations.",
    )
}

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route("/v1/party-invitations", get(list).post(create))
        .route("/v1/party-invitations/{id}/accept", post(accept))
        .route("/v1/party-invitations/{id}/decline", post(decline))
        .route("/v1/party-invitations/{id}", axum::routing::delete(revoke))
}

#[derive(Deserialize)]
struct CreateInput {
    recipient_id: Uuid,
}

fn publish(s: &AppState, recipient: Uuid, event: Value) {
    let _ = s.presence.send(ServerEvent::Social {
        recipients: vec![recipient.to_string()],
        event,
    });
}

async fn create(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(input): Json<CreateInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let sender = authenticated(&s.db, &h).await?;
    crate::security::limit(&s.db, "party_invite_create", &sender.to_string(), 20, 600).await?;
    if sender == input.recipient_id {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "You cannot invite yourself.",
        ));
    }
    let mut tx = s.db.begin().await.map_err(db_error)?;
    let allowed = sqlx::query("SELECT 1 FROM friendships f WHERE f.state='accepted' AND ((f.requester_id=$1 AND f.addressee_id=$2) OR (f.requester_id=$2 AND f.addressee_id=$1)) AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=$2) OR (b.blocker_id=$2 AND b.blocked_id=$1))")
        .bind(sender).bind(input.recipient_id).fetch_optional(&mut *tx).await.map_err(db_error)?;
    if allowed.is_none() {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "Only accepted, unblocked friends can be invited.",
        ));
    }
    let party: Uuid = sqlx::query_scalar("INSERT INTO gaming_parties(id,owner_id) VALUES($1,$2) ON CONFLICT(owner_id) DO UPDATE SET owner_id=EXCLUDED.owner_id RETURNING id")
        .bind(Uuid::new_v4()).bind(sender).fetch_one(&mut *tx).await.map_err(db_error)?;
    sqlx::query(
        "INSERT INTO gaming_party_members(party_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    )
    .bind(party)
    .bind(sender)
    .execute(&mut *tx)
    .await
    .map_err(db_error)?;
    if sqlx::query("SELECT 1 FROM gaming_party_members WHERE party_id=$1 AND user_id=$2")
        .bind(party)
        .bind(input.recipient_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(db_error)?
        .is_some()
    {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "This friend is already in your party.",
        ));
    }
    sqlx::query("UPDATE party_invitations SET state='expired',resolved_at=now() WHERE party_id=$1 AND state='pending' AND expires_at<=now()")
        .bind(party).execute(&mut *tx).await.map_err(db_error)?;
    let invite = Uuid::new_v4();
    let inserted = sqlx::query("INSERT INTO party_invitations(id,party_id,sender_id,recipient_id,expires_at) VALUES($1,$2,$3,$4,now()+interval '10 minutes') ON CONFLICT DO NOTHING RETURNING id")
        .bind(invite).bind(party).bind(sender).bind(input.recipient_id).fetch_optional(&mut *tx).await.map_err(db_error)?;
    if inserted.is_none() {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "An invitation is already pending.",
        ));
    }
    let event = json!({"type":"party_invitation","invitation_id":invite,"party_id":party,"sender_id":sender});
    sqlx::query(
        "INSERT INTO notifications(id,user_id,kind,payload) VALUES($1,$2,'party_invitation',$3)",
    )
    .bind(Uuid::new_v4())
    .bind(input.recipient_id)
    .bind(&event)
    .execute(&mut *tx)
    .await
    .map_err(db_error)?;
    tx.commit().await.map_err(db_error)?;
    publish(&s, input.recipient_id, event.clone());
    Ok((StatusCode::CREATED, Json(event)))
}

async fn list(State(s): State<AppState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    let user = authenticated(&s.db, &h).await?;
    let rows = sqlx::query("SELECT i.id,i.party_id,i.sender_id,i.recipient_id,CASE WHEN i.state='pending' AND i.expires_at<=now() THEN 'expired' ELSE i.state END AS state, i.expires_at::text AS expires_at, u.username AS sender_name, r.username AS recipient_name FROM party_invitations i JOIN users u ON u.id=i.sender_id JOIN users r ON r.id=i.recipient_id WHERE i.sender_id=$1 OR i.recipient_id=$1 ORDER BY i.created_at DESC LIMIT 100")
        .bind(user).fetch_all(&s.db).await.map_err(db_error)?;
    Ok(Json(Value::Array(rows.iter().map(|r| json!({
        "id":r.get::<Uuid,_>("id"),"party_id":r.get::<Uuid,_>("party_id"),
        "sender_id":r.get::<Uuid,_>("sender_id"),"recipient_id":r.get::<Uuid,_>("recipient_id"),
        "sender_name":r.get::<String,_>("sender_name"),"recipient_name":r.get::<String,_>("recipient_name"),
        "state":r.get::<String,_>("state"),"expires_at":r.get::<String,_>("expires_at")
    })).collect())))
}

async fn resolve(
    s: AppState,
    h: HeaderMap,
    id: Uuid,
    state: &'static str,
) -> ApiResult<StatusCode> {
    let user = authenticated(&s.db, &h).await?;
    crate::security::limit(&s.db, "party_invite_resolve", &user.to_string(), 60, 600).await?;
    let mut tx = s.db.begin().await.map_err(db_error)?;
    let row = sqlx::query("SELECT party_id,sender_id,recipient_id,state,expires_at>now() AS valid FROM party_invitations WHERE id=$1 AND (sender_id=$2 OR recipient_id=$2) FOR UPDATE")
        .bind(id).bind(user).fetch_optional(&mut *tx).await.map_err(db_error)?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "Invitation not found."))?;
    let sender: Uuid = row.get("sender_id");
    let recipient: Uuid = row.get("recipient_id");
    let party: Uuid = row.get("party_id");
    if (state == "revoked" && user != sender) || (state != "revoked" && user != recipient) {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "You cannot change this invitation.",
        ));
    }
    if row.get::<String, _>("state") != "pending" || !row.get::<bool, _>("valid") {
        return Err(ApiError(
            StatusCode::CONFLICT,
            "Invitation has expired or was already resolved.",
        ));
    }
    if state == "accepted" {
        let allowed = sqlx::query("SELECT 1 FROM friendships f WHERE f.state='accepted' AND ((f.requester_id=$1 AND f.addressee_id=$2) OR (f.requester_id=$2 AND f.addressee_id=$1)) AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=$2) OR (b.blocker_id=$2 AND b.blocked_id=$1))")
            .bind(sender).bind(recipient).fetch_optional(&mut *tx).await.map_err(db_error)?;
        if allowed.is_none() {
            return Err(ApiError(
                StatusCode::FORBIDDEN,
                "This friendship is no longer available.",
            ));
        }
        sqlx::query("INSERT INTO gaming_party_members(party_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING")
            .bind(party).bind(recipient).execute(&mut *tx).await.map_err(db_error)?;
    }
    sqlx::query("UPDATE party_invitations SET state=$2,resolved_at=now() WHERE id=$1")
        .bind(id)
        .bind(state)
        .execute(&mut *tx)
        .await
        .map_err(db_error)?;
    let other = if user == sender { recipient } else { sender };
    let event = json!({"type":"party_invitation_updated","invitation_id":id,"party_id":party,"state":state});
    sqlx::query("INSERT INTO notifications(id,user_id,kind,payload) VALUES($1,$2,'party_invitation_updated',$3)")
        .bind(Uuid::new_v4()).bind(other).bind(&event).execute(&mut *tx).await.map_err(db_error)?;
    tx.commit().await.map_err(db_error)?;
    publish(&s, other, event);
    Ok(StatusCode::NO_CONTENT)
}

async fn accept(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    resolve(s, h, id, "accepted").await
}
async fn decline(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    resolve(s, h, id, "declined").await
}
async fn revoke(
    State(s): State<AppState>,
    h: HeaderMap,
    Path(id): Path<Uuid>,
) -> ApiResult<StatusCode> {
    resolve(s, h, id, "revoked").await
}
