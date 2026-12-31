//! Authenticated community, friendship, messaging, and notification API.
//! Every resource lookup is scoped to the requesting user's server-side membership.
use crate::{authenticated, ApiError, ApiResult, AppState};
use axum::{
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    routing::{get, post},
    Json, Router,
};
use gcc_communication::ServerEvent;
use rand::{rngs::OsRng, RngCore};
use serde::Deserialize;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use sqlx::{postgres::PgRow, PgPool, Row};
use uuid::Uuid;

const READ: i64 = 1 << 6;
const SEND: i64 = 1 << 5;
const INVITE: i64 = 1 << 1;
const MANAGE_COMMUNITY: i64 = 1;
const MANAGE_CHANNELS: i64 = 1 << 2;
const MANAGE_MESSAGES: i64 = 1 << 3;
const MANAGE_MEMBERS: i64 = 1 << 4;
const MANAGE_ROLES: i64 = 1 << 7;

pub(crate) fn routes() -> Router<AppState> {
    Router::new()
        .route(
            "/v1/communities",
            get(list_communities).post(create_community),
        )
        .route(
            "/v1/communities/{community_id}",
            get(get_community)
                .patch(update_community)
                .delete(delete_community),
        )
        .route("/v1/communities/{community_id}/members", get(list_members))
        .route(
            "/v1/communities/{community_id}/members/{user_id}",
            axum::routing::delete(remove_member),
        )
        .route(
            "/v1/communities/{community_id}/members/{user_id}/role",
            post(set_member_role),
        )
        .route(
            "/v1/communities/{community_id}/roles",
            get(list_roles).post(create_role),
        )
        .route(
            "/v1/communities/{community_id}/categories",
            get(list_categories).post(create_category),
        )
        .route(
            "/v1/categories/{category_id}",
            axum::routing::patch(update_category).delete(delete_category),
        )
        .route(
            "/v1/communities/{community_id}/channels",
            get(list_channels).post(create_channel),
        )
        .route(
            "/v1/communities/{community_id}/invites",
            get(list_invites).post(create_invite),
        )
        .route(
            "/v1/communities/{community_id}/invites/{invite_id}",
            axum::routing::delete(revoke_invite),
        )
        .route("/v1/invites/{code}/accept", post(accept_invite))
        .route(
            "/v1/channels/{channel_id}",
            axum::routing::patch(update_channel).delete(delete_channel),
        )
        .route(
            "/v1/channels/{channel_id}/permissions",
            post(set_channel_permission),
        )
        .route(
            "/v1/channels/{channel_id}/messages",
            get(list_channel_messages).post(send_channel_message),
        )
        .route("/v1/channels/{channel_id}/typing", post(post_typing))
        .route("/v1/channels/{channel_id}/read", post(mark_channel_read))
        .route(
            "/v1/messages/{message_id}",
            axum::routing::patch(edit_message).delete(delete_message),
        )
        .route(
            "/v1/messages/{message_id}/reactions",
            post(add_reaction).delete(remove_reaction),
        )
        .route("/v1/friends", get(list_friends).post(request_friend))
        .route("/v1/friends/{friendship_id}/accept", post(accept_friend))
        .route(
            "/v1/friends/{friendship_id}",
            axum::routing::delete(remove_friend),
        )
        .route(
            "/v1/blocks/{user_id}",
            post(block_user).delete(unblock_user),
        )
        .route(
            "/v1/conversations",
            get(list_conversations).post(create_conversation),
        )
        .route(
            "/v1/conversations/{conversation_id}/messages",
            get(list_dm_messages).post(send_dm),
        )
        .route(
            "/v1/conversations/{conversation_id}/read",
            post(mark_dm_read),
        )
        .route("/v1/reports", post(create_report).get(list_reports))
        .route(
            "/v1/reports/{report_id}",
            axum::routing::patch(update_report),
        )
        .route("/v1/notifications", get(list_notifications))
        .route(
            "/v1/notifications/{notification_id}/read",
            post(mark_notification_read),
        )
        .route(
            "/v1/notification-preferences",
            get(get_notification_preferences).post(set_notification_preference),
        )
}

fn id(raw: &str) -> ApiResult<Uuid> {
    Uuid::parse_str(raw).map_err(|_| ApiError(StatusCode::BAD_REQUEST, "Invalid resource ID."))
}
fn validate_text(value: &str, min: usize, max: usize, error: &'static str) -> ApiResult<()> {
    let size = value.trim().chars().count();
    if size < min || size > max {
        Err(ApiError(StatusCode::BAD_REQUEST, error))
    } else {
        Ok(())
    }
}
async fn user(db: &PgPool, headers: &HeaderMap) -> ApiResult<Uuid> {
    authenticated(db, headers).await
}

pub(crate) async fn can_see_presence(
    db: &PgPool,
    viewer: Uuid,
    target: Uuid,
) -> Result<bool, sqlx::Error> {
    if viewer == target {
        return Ok(false);
    }
    sqlx::query_scalar::<_, bool>(
        r#"
        SELECT EXISTS (
            SELECT 1
            FROM friendships f
            WHERE f.state = 'accepted'
              AND ((f.requester_id = $1 AND f.addressee_id = $2)
                OR (f.requester_id = $2 AND f.addressee_id = $1))
        )
        AND NOT EXISTS (
            SELECT 1
            FROM user_blocks b
            WHERE (b.blocker_id = $1 AND b.blocked_id = $2)
               OR (b.blocker_id = $2 AND b.blocked_id = $1)
        )
        AND COALESCE((SELECT share_presence FROM privacy_settings WHERE user_id=$2), true)
        "#,
    )
    .bind(viewer)
    .bind(target)
    .fetch_one(db)
    .await
}

async fn role_permissions(
    db: &PgPool,
    community: Uuid,
    user: Uuid,
) -> ApiResult<(Uuid, i64, Uuid)> {
    let row = sqlx::query("SELECT m.role_id,r.permissions,c.owner_id FROM community_members m JOIN community_roles r ON r.id=m.role_id JOIN communities c ON c.id=m.community_id WHERE m.community_id=$1 AND m.user_id=$2")
        .bind(community).bind(user).fetch_optional(db).await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not check community membership."))?
        .ok_or(ApiError(StatusCode::FORBIDDEN, "Community membership is required."))?;
    Ok((
        row.get("role_id"),
        row.get("permissions"),
        row.get("owner_id"),
    ))
}
async fn require_community(
    db: &PgPool,
    community: Uuid,
    user: Uuid,
    permission: i64,
) -> ApiResult<Uuid> {
    let (role, bits, owner) = role_permissions(db, community, user).await?;
    if owner != user && bits & permission != permission {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "Community permission is required.",
        ));
    }
    Ok(role)
}
async fn can_channel(
    db: &PgPool,
    channel: Uuid,
    user: Uuid,
    permission: i64,
) -> ApiResult<(Uuid, Uuid)> {
    let row = sqlx::query("SELECT community_id FROM community_channels WHERE id=$1")
        .bind(channel)
        .fetch_optional(db)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not load channel."))?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "Channel not found."))?;
    let community: Uuid = row.get("community_id");
    let (role, bits, owner) = role_permissions(db, community, user).await?;
    let override_row = sqlx::query(
        "SELECT can_view,can_send FROM channel_role_permissions WHERE channel_id=$1 AND role_id=$2",
    )
    .bind(channel)
    .bind(role)
    .fetch_optional(db)
    .await
    .map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not check channel permissions.",
        )
    })?;
    let mut allowed = bits & permission == permission;
    if let Some(over) = override_row {
        if permission == SEND {
            if let Some(value) = over.try_get::<Option<bool>, _>("can_send").ok().flatten() {
                allowed = value;
            }
        } else if permission == READ {
            if let Some(value) = over.try_get::<Option<bool>, _>("can_view").ok().flatten() {
                allowed = value;
            }
        }
    }
    if owner != user && !allowed {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "Channel permission is required.",
        ));
    }
    Ok((community, role))
}
fn community_json(row: &PgRow) -> Value {
    json!({"id":row.get::<Uuid,_>("id"),"name":row.get::<String,_>("name"),"description":row.get::<String,_>("description"),"owner_id":row.get::<Uuid,_>("owner_id"),"created_at":row.get::<chrono::DateTime<chrono::Utc>,_>("created_at")})
}

async fn list_communities(State(s): State<AppState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    let u = user(&s.db, &h).await?;
    let rows=sqlx::query("SELECT c.id,c.name,c.description,c.owner_id,c.created_at FROM communities c JOIN community_members m ON m.community_id=c.id WHERE m.user_id=$1 ORDER BY c.created_at").bind(u).fetch_all(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not list communities."))?;
    Ok(Json(Value::Array(
        rows.iter().map(community_json).collect(),
    )))
}
#[derive(Deserialize)]
struct CommunityInput {
    name: String,
    #[serde(default)]
    description: String,
}
async fn create_community(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(input): Json<CommunityInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let u = user(&s.db, &h).await?;
    validate_text(
        &input.name,
        1,
        80,
        "Community name must contain 1–80 characters.",
    )?;
    validate_text(
        &input.description,
        0,
        1000,
        "Community description is too long.",
    )?;
    let cid = Uuid::new_v4();
    let default = Uuid::new_v4();
    let admin = Uuid::new_v4();
    let mut tx = s.db.begin().await.map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not create community.",
        )
    })?;
    sqlx::query("INSERT INTO communities(id,owner_id,name,description) VALUES($1,$2,$3,$4)")
        .bind(cid)
        .bind(u)
        .bind(input.name.trim())
        .bind(input.description.trim())
        .execute(&mut *tx)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not create community.",
            )
        })?;
    sqlx::query("INSERT INTO community_roles(id,community_id,name,permissions,is_default) VALUES($1,$2,'member',$3,true),($4,$2,'admin',255,false)").bind(default).bind(cid).bind(READ|SEND|INVITE).bind(admin).execute(&mut *tx).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not create community roles."))?;
    sqlx::query("INSERT INTO community_members(community_id,user_id,role_id) VALUES($1,$2,$3)")
        .bind(cid)
        .bind(u)
        .bind(admin)
        .execute(&mut *tx)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not add community owner.",
            )
        })?;
    let channel = Uuid::new_v4();
    sqlx::query("INSERT INTO community_channels(id,community_id,name) VALUES($1,$2,'general')")
        .bind(channel)
        .bind(cid)
        .execute(&mut *tx)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not create default channel.",
            )
        })?;
    tx.commit().await.map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save community.",
        )
    })?;
    Ok((
        StatusCode::CREATED,
        Json(
            json!({"id":cid,"name":input.name.trim(),"description":input.description.trim(),"owner_id":u,"created_at":chrono::Utc::now()}),
        ),
    ))
}
async fn get_community(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    require_community(&s.db, c, u, READ).await?;
    let row =
        sqlx::query("SELECT id,name,description,owner_id,created_at FROM communities WHERE id=$1")
            .bind(c)
            .fetch_one(&s.db)
            .await
            .map_err(|_| ApiError(StatusCode::NOT_FOUND, "Community not found."))?;
    Ok(Json(community_json(&row)))
}
async fn update_community(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<CommunityInput>,
) -> ApiResult<Json<Value>> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    require_community(&s.db, c, u, MANAGE_COMMUNITY).await?;
    validate_text(
        &input.name,
        1,
        80,
        "Community name must contain 1–80 characters.",
    )?;
    validate_text(
        &input.description,
        0,
        1000,
        "Community description is too long.",
    )?;
    sqlx::query("UPDATE communities SET name=$1,description=$2,updated_at=now() WHERE id=$3")
        .bind(input.name.trim())
        .bind(input.description.trim())
        .bind(c)
        .execute(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not update community.",
            )
        })?;
    get_community(State(s), Path(raw), h).await
}
async fn delete_community(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    let row = sqlx::query("SELECT owner_id FROM communities WHERE id=$1")
        .bind(c)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not delete community.",
            )
        })?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "Community not found."))?;
    if row.get::<Uuid, _>("owner_id") != u {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "Only the owner can delete this community.",
        ));
    }
    sqlx::query("DELETE FROM communities WHERE id=$1")
        .bind(c)
        .execute(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not delete community.",
            )
        })?;
    Ok(StatusCode::NO_CONTENT)
}

async fn list_members(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    require_community(&s.db, c, u, READ).await?;
    let rows=sqlx::query("SELECT u.id,u.username,p.display_name,r.name AS role FROM community_members m JOIN users u ON u.id=m.user_id JOIN profiles p ON p.user_id=u.id JOIN community_roles r ON r.id=m.role_id WHERE m.community_id=$1 ORDER BY lower(p.display_name)").bind(c).fetch_all(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not list members."))?;
    Ok(Json(Value::Array(rows.iter().map(|r|json!({"id":r.get::<Uuid,_>("id"),"username":r.get::<String,_>("username"),"display_name":r.get::<String,_>("display_name"),"role":r.get::<String,_>("role")})).collect())))
}
async fn remove_member(
    State(s): State<AppState>,
    Path((community_raw, user_raw)): Path<(String, String)>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let community = id(&community_raw)?;
    let target = id(&user_raw)?;
    let actor = user(&s.db, &h).await?;
    let owner = sqlx::query("SELECT owner_id FROM communities WHERE id=$1")
        .bind(community)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not check community.",
            )
        })?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "Community not found."))?
        .get::<Uuid, _>("owner_id");
    if owner == target {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "The community owner cannot leave or be removed. Delete the community to close it.",
        ));
    }
    if actor != target {
        require_community(&s.db, community, actor, MANAGE_MEMBERS).await?;
    }
    let removed = sqlx::query("DELETE FROM community_members WHERE community_id=$1 AND user_id=$2")
        .bind(community)
        .bind(target)
        .execute(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not remove community member.",
            )
        })?;
    if removed.rows_affected() == 0 {
        return Err(ApiError(
            StatusCode::NOT_FOUND,
            "Community member not found.",
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize)]
struct RoleInput {
    name: String,
    permissions: i64,
}
async fn list_roles(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    require_community(&s.db, c, u, READ).await?;
    let rows=sqlx::query("SELECT id,name,permissions,is_default FROM community_roles WHERE community_id=$1 ORDER BY name").bind(c).fetch_all(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not list roles."))?;
    Ok(Json(Value::Array(rows.iter().map(|r|json!({"id":r.get::<Uuid,_>("id"),"name":r.get::<String,_>("name"),"permissions":r.get::<i64,_>("permissions"),"is_default":r.get::<bool,_>("is_default")})).collect())))
}
async fn create_role(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<RoleInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    require_community(&s.db, c, u, MANAGE_ROLES).await?;
    validate_text(
        &input.name,
        1,
        32,
        "Role name must contain 1–32 characters.",
    )?;
    if input.permissions < 0 || input.permissions > 255 {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Role permission mask is invalid.",
        ));
    }
    let (_, actor_permissions, owner_id) = role_permissions(&s.db, c, u).await?;
    if owner_id != u && input.permissions & !actor_permissions != 0 {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "You cannot grant permissions you do not have.",
        ));
    }
    let rid = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO community_roles(id,community_id,name,permissions) VALUES($1,$2,$3,$4)",
    )
    .bind(rid)
    .bind(c)
    .bind(input.name.trim())
    .bind(input.permissions)
    .execute(&s.db)
    .await
    .map_err(|_| ApiError(StatusCode::CONFLICT, "Role name is unavailable."))?;
    Ok((
        StatusCode::CREATED,
        Json(
            json!({"id":rid,"name":input.name.trim(),"permissions":input.permissions,"is_default":false}),
        ),
    ))
}
#[derive(Deserialize)]
struct SetRole {
    role_id: String,
}
async fn set_member_role(
    State(s): State<AppState>,
    Path((cr, ur)): Path<(String, String)>,
    h: HeaderMap,
    Json(input): Json<SetRole>,
) -> ApiResult<StatusCode> {
    let c = id(&cr)?;
    let target = id(&ur)?;
    let role = id(&input.role_id)?;
    let u = user(&s.db, &h).await?;
    require_community(&s.db, c, u, MANAGE_ROLES).await?;
    let new_permissions =
        sqlx::query("SELECT permissions FROM community_roles WHERE id=$1 AND community_id=$2")
            .bind(role)
            .bind(c)
            .fetch_optional(&s.db)
            .await
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not check role."))?
            .ok_or(ApiError(StatusCode::NOT_FOUND, "Role not found."))?;
    let (_, actor_permissions, owner_id) = role_permissions(&s.db, c, u).await?;
    if owner_id != u && new_permissions.get::<i64, _>("permissions") & !actor_permissions != 0 {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "You cannot assign a role with permissions you do not have.",
        ));
    }
    if sqlx::query("SELECT 1 FROM communities WHERE id=$1 AND owner_id=$2")
        .bind(c)
        .bind(target)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not protect community owner.",
            )
        })?
        .is_some()
    {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "The community owner role cannot be changed.",
        ));
    }
    if sqlx::query("SELECT 1 FROM community_members WHERE community_id=$1 AND user_id=$2")
        .bind(c)
        .bind(target)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not check membership.",
            )
        })?
        .is_none()
    {
        return Err(ApiError(StatusCode::NOT_FOUND, "Role not found."));
    }
    let updated =
        sqlx::query("UPDATE community_members SET role_id=$1 WHERE community_id=$2 AND user_id=$3")
            .bind(role)
            .bind(c)
            .bind(target)
            .execute(&s.db)
            .await
            .map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not update member role.",
                )
            })?;
    if updated.rows_affected() == 0 {
        return Err(ApiError(
            StatusCode::NOT_FOUND,
            "Community member not found.",
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct CategoryInput {
    name: String,
    #[serde(default)]
    position: i32,
}
async fn list_categories(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    require_community(&s.db, c, u, READ).await?;
    let rows=sqlx::query("SELECT id,name,position FROM channel_categories WHERE community_id=$1 ORDER BY position,name").bind(c).fetch_all(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not list categories."))?;
    Ok(Json(Value::Array(rows.iter().map(|r|json!({"id":r.get::<Uuid,_>("id"),"name":r.get::<String,_>("name"),"position":r.get::<i32,_>("position")})).collect())))
}
async fn create_category(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<CategoryInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    require_community(&s.db, c, u, MANAGE_CHANNELS).await?;
    validate_text(
        &input.name,
        1,
        64,
        "Category name must contain 1–64 characters.",
    )?;
    let cid = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO channel_categories(id,community_id,name,position) VALUES($1,$2,$3,$4)",
    )
    .bind(cid)
    .bind(c)
    .bind(input.name.trim())
    .bind(input.position)
    .execute(&s.db)
    .await
    .map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not create category.",
        )
    })?;
    Ok((
        StatusCode::CREATED,
        Json(json!({"id":cid,"name":input.name.trim(),"position":input.position})),
    ))
}
async fn update_category(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<CategoryInput>,
) -> ApiResult<StatusCode> {
    let category = id(&raw)?;
    let actor = user(&s.db, &h).await?;
    validate_text(
        &input.name,
        1,
        64,
        "Category name must contain 1–64 characters.",
    )?;
    let row = sqlx::query("SELECT community_id FROM channel_categories WHERE id=$1")
        .bind(category)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not load category.",
            )
        })?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "Category not found."))?;
    require_community(&s.db, row.get("community_id"), actor, MANAGE_CHANNELS).await?;
    sqlx::query("UPDATE channel_categories SET name=$1,position=$2 WHERE id=$3")
        .bind(input.name.trim())
        .bind(input.position)
        .bind(category)
        .execute(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not update category.",
            )
        })?;
    Ok(StatusCode::NO_CONTENT)
}
async fn delete_category(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let category = id(&raw)?;
    let actor = user(&s.db, &h).await?;
    let row = sqlx::query("SELECT community_id FROM channel_categories WHERE id=$1")
        .bind(category)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not load category.",
            )
        })?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "Category not found."))?;
    require_community(&s.db, row.get("community_id"), actor, MANAGE_CHANNELS).await?;
    sqlx::query("DELETE FROM channel_categories WHERE id=$1")
        .bind(category)
        .execute(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not delete category.",
            )
        })?;
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize)]
struct ChannelInput {
    name: String,
    #[serde(default)]
    topic: String,
    category_id: Option<String>,
    #[serde(default)]
    position: i32,
}
async fn list_channels(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    require_community(&s.db, c, u, READ).await?;
    let rows=sqlx::query("SELECT c.id,c.name,c.topic,c.category_id,c.position,(SELECT count(*) FROM messages msg WHERE msg.channel_id=c.id AND msg.deleted_at IS NULL AND msg.author_id<>$2 AND msg.created_at>coalesce((SELECT mr.last_read_at FROM message_reads mr WHERE mr.user_id=$2 AND mr.channel_id=c.id),c.created_at)) AS unread FROM community_channels c JOIN communities community ON community.id=c.community_id JOIN community_members m ON m.community_id=c.community_id AND m.user_id=$2 JOIN community_roles r ON r.id=m.role_id LEFT JOIN channel_role_permissions cp ON cp.channel_id=c.id AND cp.role_id=r.id WHERE c.community_id=$1 AND (community.owner_id=$2 OR coalesce(cp.can_view,(r.permissions & $3)=$3)) ORDER BY c.position,c.name").bind(c).bind(u).bind(READ).fetch_all(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not list channels."))?;
    Ok(Json(Value::Array(rows.iter().map(|r|json!({"id":r.get::<Uuid,_>("id"),"name":r.get::<String,_>("name"),"topic":r.get::<String,_>("topic"),"category_id":r.get::<Option<Uuid>,_>("category_id"),"position":r.get::<i32,_>("position"),"unread":r.get::<i64,_>("unread")})).collect())))
}
async fn create_channel(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<ChannelInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    require_community(&s.db, c, u, MANAGE_CHANNELS).await?;
    validate_text(
        &input.name,
        1,
        64,
        "Channel name must contain 1–64 characters.",
    )?;
    validate_text(&input.topic, 0, 512, "Channel topic is too long.")?;
    let category = input.category_id.as_deref().map(id).transpose()?;
    if let Some(cat) = category {
        if sqlx::query("SELECT 1 FROM channel_categories WHERE id=$1 AND community_id=$2")
            .bind(cat)
            .bind(c)
            .fetch_optional(&s.db)
            .await
            .map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not check category.",
                )
            })?
            .is_none()
        {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "Category is not in this community.",
            ));
        }
    }
    let cid = Uuid::new_v4();
    sqlx::query("INSERT INTO community_channels(id,community_id,category_id,name,topic,position) VALUES($1,$2,$3,$4,$5,$6)").bind(cid).bind(c).bind(category).bind(input.name.trim()).bind(input.topic.trim()).bind(input.position).execute(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not create channel."))?;
    Ok((
        StatusCode::CREATED,
        Json(
            json!({"id":cid,"community_id":c,"category_id":category,"name":input.name.trim(),"topic":input.topic.trim(),"position":input.position}),
        ),
    ))
}
async fn update_channel(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<ChannelInput>,
) -> ApiResult<Json<Value>> {
    let ch = id(&raw)?;
    let u = user(&s.db, &h).await?;
    let (c, _) = can_channel(&s.db, ch, u, MANAGE_CHANNELS).await?;
    validate_text(
        &input.name,
        1,
        64,
        "Channel name must contain 1–64 characters.",
    )?;
    validate_text(&input.topic, 0, 512, "Channel topic is too long.")?;
    let cat = input.category_id.as_deref().map(id).transpose()?;
    if let Some(cat) = cat {
        if sqlx::query("SELECT 1 FROM channel_categories WHERE id=$1 AND community_id=$2")
            .bind(cat)
            .bind(c)
            .fetch_optional(&s.db)
            .await
            .map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not check category.",
                )
            })?
            .is_none()
        {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "Category is not in this community.",
            ));
        }
    }
    sqlx::query(
        "UPDATE community_channels SET name=$1,topic=$2,category_id=$3,position=$4 WHERE id=$5",
    )
    .bind(input.name.trim())
    .bind(input.topic.trim())
    .bind(cat)
    .bind(input.position)
    .bind(ch)
    .execute(&s.db)
    .await
    .map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not update channel.",
        )
    })?;
    Ok(Json(
        json!({"id":ch,"community_id":c,"category_id":cat,"name":input.name.trim(),"topic":input.topic.trim(),"position":input.position}),
    ))
}
async fn delete_channel(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let ch = id(&raw)?;
    let u = user(&s.db, &h).await?;
    can_channel(&s.db, ch, u, MANAGE_CHANNELS).await?;
    sqlx::query("DELETE FROM community_channels WHERE id=$1")
        .bind(ch)
        .execute(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not delete channel.",
            )
        })?;
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize)]
struct PermissionInput {
    role_id: String,
    can_view: Option<bool>,
    can_send: Option<bool>,
}
async fn set_channel_permission(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<PermissionInput>,
) -> ApiResult<StatusCode> {
    let ch = id(&raw)?;
    let role = id(&input.role_id)?;
    let u = user(&s.db, &h).await?;
    let (c, _) = can_channel(&s.db, ch, u, MANAGE_ROLES).await?;
    let (_, actor_permissions, owner_id) = role_permissions(&s.db, c, u).await?;
    if owner_id != u
        && ((input.can_view == Some(true) && actor_permissions & READ == 0)
            || (input.can_send == Some(true) && actor_permissions & SEND == 0))
    {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "You cannot grant channel access you do not have.",
        ));
    }
    if sqlx::query("SELECT 1 FROM community_roles WHERE id=$1 AND community_id=$2")
        .bind(role)
        .bind(c)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not check role."))?
        .is_none()
    {
        return Err(ApiError(StatusCode::NOT_FOUND, "Role not found."));
    }
    sqlx::query("INSERT INTO channel_role_permissions(channel_id,role_id,can_view,can_send) VALUES($1,$2,$3,$4) ON CONFLICT(channel_id,role_id) DO UPDATE SET can_view=EXCLUDED.can_view,can_send=EXCLUDED.can_send").bind(ch).bind(role).bind(input.can_view).bind(input.can_send).execute(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not update channel permissions."))?;
    Ok(StatusCode::NO_CONTENT)
}

fn message_json(r: &PgRow) -> Value {
    json!({"id":r.get::<Uuid,_>("id"),"channel_id":r.try_get::<Option<Uuid>,_>("channel_id").ok().flatten(),"conversation_id":r.try_get::<Option<Uuid>,_>("conversation_id").ok().flatten(),"author_id":r.get::<Uuid,_>("author_id"),"username":r.get::<String,_>("username"),"display_name":r.get::<String,_>("display_name"),"reply_to":r.try_get::<Option<Uuid>,_>("reply_to").ok().flatten(),"body":r.get::<String,_>("body"),"created_at":r.get::<chrono::DateTime<chrono::Utc>,_>("created_at"),"edited_at":r.try_get::<Option<chrono::DateTime<chrono::Utc>>,_>("edited_at").ok().flatten(),"reactions":[]})
}
async fn page_messages_with_reactions(
    db: &PgPool,
    user_id: Uuid,
    rows: &[PgRow],
) -> ApiResult<Vec<Value>> {
    let ids: Vec<Uuid> = rows.iter().map(|row| row.get("id")).collect();
    let reaction_rows = if ids.is_empty() {
        Vec::new()
    } else {
        sqlx::query("SELECT message_id,emoji,count(*) AS count,bool_or(user_id=$2) AS mine FROM message_reactions WHERE message_id=ANY($1) GROUP BY message_id,emoji ORDER BY emoji")
            .bind(&ids)
            .bind(user_id)
            .fetch_all(db)
            .await
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not load message reactions."))?
    };
    let mut reactions = std::collections::HashMap::<Uuid, Vec<Value>>::new();
    for reaction in reaction_rows {
        reactions
            .entry(reaction.get("message_id"))
            .or_default()
            .push(json!({
                "emoji": reaction.get::<String, _>("emoji"),
                "count": reaction.get::<i64, _>("count"),
                "mine": reaction.get::<bool, _>("mine")
            }));
    }
    Ok(rows
        .iter()
        .rev()
        .map(|row| {
            let mut message = message_json(row);
            message["reactions"] = json!(reactions
                .remove(&row.get::<Uuid, _>("id"))
                .unwrap_or_default());
            message
        })
        .collect())
}
#[derive(Deserialize)]
struct MessageInput {
    body: String,
    reply_to: Option<String>,
}
#[derive(Deserialize)]
struct PageQuery {
    before: Option<String>,
    q: Option<String>,
    limit: Option<i64>,
}
fn page_args(
    q: &PageQuery,
) -> ApiResult<(Option<chrono::DateTime<chrono::Utc>>, Option<String>, i64)> {
    let before = q
        .before
        .as_deref()
        .map(|v| {
            v.parse()
                .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "Invalid before timestamp."))
        })
        .transpose()?;
    let query =
        q.q.as_deref()
            .map(str::trim)
            .filter(|v| !v.is_empty())
            .map(str::to_owned);
    if query.as_ref().is_some_and(|v| v.len() > 128) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Search query is too long.",
        ));
    }
    Ok((before, query, q.limit.unwrap_or(50).clamp(1, 100)))
}
async fn list_channel_messages(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    Query(q): Query<PageQuery>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let ch = id(&raw)?;
    let u = user(&s.db, &h).await?;
    can_channel(&s.db, ch, u, READ).await?;
    let (before, search, limit) = page_args(&q)?;
    let rows=sqlx::query("SELECT m.id,m.channel_id,m.conversation_id,m.author_id,m.reply_to,m.body,m.created_at,m.edited_at,u.username,p.display_name FROM messages m JOIN users u ON u.id=m.author_id JOIN profiles p ON p.user_id=u.id WHERE m.channel_id=$1 AND m.deleted_at IS NULL AND ($2::timestamptz IS NULL OR m.created_at<$2) AND ($3::text IS NULL OR to_tsvector('simple',m.body) @@ plainto_tsquery('simple',$3)) ORDER BY m.created_at DESC,m.id DESC LIMIT $4").bind(ch).bind(before).bind(search).bind(limit).fetch_all(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not load messages."))?;
    let items = page_messages_with_reactions(&s.db, u, &rows).await?;
    Ok(Json(
        json!({"items":items,"next_before":rows.first().map(|r|r.get::<chrono::DateTime<chrono::Utc>,_>("created_at")).map(|t|t.to_rfc3339())}),
    ))
}
async fn send_channel_message(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<MessageInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let ch = id(&raw)?;
    let u = user(&s.db, &h).await?;
    let (_, role) = can_channel(&s.db, ch, u, SEND).await?;
    validate_text(
        &input.body,
        1,
        4000,
        "Message must contain 1–4000 characters.",
    )?;
    let reply = input.reply_to.as_deref().map(id).transpose()?;
    if let Some(r) = reply {
        if sqlx::query(
            "SELECT 1 FROM messages WHERE id=$1 AND channel_id=$2 AND deleted_at IS NULL",
        )
        .bind(r)
        .bind(ch)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not validate reply.",
            )
        })?
        .is_none()
        {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "Reply target is not in this channel.",
            ));
        }
    }
    if sqlx::query("SELECT 1 FROM community_members m JOIN community_channels c ON c.community_id=m.community_id WHERE c.id=$1 AND m.role_id=$2").bind(ch).bind(role).fetch_optional(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not validate channel."))?.is_none(){return Err(ApiError(StatusCode::FORBIDDEN,"Channel membership is required."));}
    let mid = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO messages(id,channel_id,author_id,reply_to,body) VALUES($1,$2,$3,$4,$5)",
    )
    .bind(mid)
    .bind(ch)
    .bind(u)
    .bind(reply)
    .bind(input.body.trim())
    .execute(&s.db)
    .await
    .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not send message."))?;
    let row=sqlx::query("SELECT m.id,m.channel_id,m.conversation_id,m.author_id,m.reply_to,m.body,m.created_at,m.edited_at,u.username,p.display_name FROM messages m JOIN users u ON u.id=m.author_id JOIN profiles p ON p.user_id=u.id WHERE m.id=$1").bind(mid).fetch_one(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not load sent message."))?;
    let message = message_json(&row);
    publish_channel(&s, ch, json!({"type":"message_created","message":message})).await;
    Ok((StatusCode::CREATED, Json(message)))
}
async fn mark_channel_read(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let ch = id(&raw)?;
    let u = user(&s.db, &h).await?;
    can_channel(&s.db, ch, u, READ).await?;
    sqlx::query("INSERT INTO message_reads(user_id,channel_id,last_read_at) VALUES($1,$2,now()) ON CONFLICT(user_id,channel_id,conversation_id) DO UPDATE SET last_read_at=now()").bind(u).bind(ch).execute(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not mark channel read."))?;
    Ok(StatusCode::NO_CONTENT)
}

async fn edit_message(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<MessageInput>,
) -> ApiResult<Json<Value>> {
    let mid = id(&raw)?;
    let u = user(&s.db, &h).await?;
    validate_text(
        &input.body,
        1,
        4000,
        "Message must contain 1–4000 characters.",
    )?;
    let row=sqlx::query("SELECT channel_id,conversation_id,author_id FROM messages WHERE id=$1 AND deleted_at IS NULL").bind(mid).fetch_optional(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not load message."))?.ok_or(ApiError(StatusCode::NOT_FOUND,"Message not found."))?;
    let author: Uuid = row.get("author_id");
    let channel: Option<Uuid> = row.get("channel_id");
    let conversation: Option<Uuid> = row.get("conversation_id");
    if let Some(ch) = channel {
        can_channel(&s.db, ch, u, READ).await?;
    } else if let Some(convo) = conversation {
        conversation_member(&s.db, convo, u).await?;
    }
    if author != u {
        if let Some(ch) = channel {
            can_channel(&s.db, ch, u, MANAGE_MESSAGES).await?;
        } else {
            return Err(ApiError(
                StatusCode::FORBIDDEN,
                "You can only edit your own direct messages.",
            ));
        }
    }
    sqlx::query("UPDATE messages SET body=$1,edited_at=now() WHERE id=$2")
        .bind(input.body.trim())
        .bind(mid)
        .execute(&s.db)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not edit message."))?;
    let row=sqlx::query("SELECT m.id,m.channel_id,m.conversation_id,m.author_id,m.reply_to,m.body,m.created_at,m.edited_at,u.username,p.display_name FROM messages m JOIN users u ON u.id=m.author_id JOIN profiles p ON p.user_id=u.id WHERE m.id=$1").bind(mid).fetch_one(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not load edited message."))?;
    let message = message_json(&row);
    if let Some(ch) = row.get::<Option<Uuid>, _>("channel_id") {
        publish_channel(&s, ch, json!({"type":"message_updated","message":message})).await;
    } else if let Some(c) = row.get::<Option<Uuid>, _>("conversation_id") {
        publish_conversation(&s, c, json!({"type":"message_updated","message":message})).await;
    }
    Ok(Json(message))
}
async fn delete_message(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let mid = id(&raw)?;
    let u = user(&s.db, &h).await?;
    let row =
        sqlx::query("SELECT channel_id,conversation_id,author_id FROM messages WHERE id=$1 AND deleted_at IS NULL")
            .bind(mid)
            .fetch_optional(&s.db)
            .await
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not load message."))?
            .ok_or(ApiError(StatusCode::NOT_FOUND, "Message not found."))?;
    let author: Uuid = row.get("author_id");
    let channel: Option<Uuid> = row.get("channel_id");
    let conversation: Option<Uuid> = row.get("conversation_id");
    if let Some(ch) = channel {
        can_channel(&s.db, ch, u, READ).await?;
    } else if let Some(convo) = conversation {
        conversation_member(&s.db, convo, u).await?;
    }
    if author != u {
        if let Some(ch) = channel {
            can_channel(&s.db, ch, u, MANAGE_MESSAGES).await?;
        } else {
            return Err(ApiError(
                StatusCode::FORBIDDEN,
                "You can only delete your own direct messages.",
            ));
        }
    }
    sqlx::query("UPDATE messages SET deleted_at=now(),body='[deleted]' WHERE id=$1")
        .bind(mid)
        .execute(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not delete message.",
            )
        })?;
    let event = json!({"type":"message_deleted","message_id":mid});
    if let Some(ch) = row.get::<Option<Uuid>, _>("channel_id") {
        publish_channel(&s, ch, event).await;
    } else if let Some(c) = row.get::<Option<Uuid>, _>("conversation_id") {
        publish_conversation(&s, c, event).await;
    }
    Ok(StatusCode::NO_CONTENT)
}
#[derive(Deserialize)]
struct ReactionInput {
    emoji: String,
}
async fn reaction(
    State(s): State<AppState>,
    h: HeaderMap,
    raw: String,
    input: ReactionInput,
    add: bool,
) -> ApiResult<StatusCode> {
    let mid = id(&raw)?;
    let u = user(&s.db, &h).await?;
    validate_text(
        &input.emoji,
        1,
        32,
        "Reaction must contain 1–32 characters.",
    )?;
    let row = sqlx::query(
        "SELECT channel_id,conversation_id FROM messages WHERE id=$1 AND deleted_at IS NULL",
    )
    .bind(mid)
    .fetch_optional(&s.db)
    .await
    .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not load message."))?
    .ok_or(ApiError(StatusCode::NOT_FOUND, "Message not found."))?;
    if let Some(ch) = row.get::<Option<Uuid>, _>("channel_id") {
        can_channel(&s.db, ch, u, READ).await?;
    } else {
        let convo: Uuid = row.get("conversation_id");
        if sqlx::query("SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2")
            .bind(convo)
            .bind(u)
            .fetch_optional(&s.db)
            .await
            .map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not check conversation.",
                )
            })?
            .is_none()
        {
            return Err(ApiError(
                StatusCode::FORBIDDEN,
                "Conversation membership is required.",
            ));
        }
    }
    if add {
        sqlx::query("INSERT INTO message_reactions(message_id,user_id,emoji) VALUES($1,$2,$3) ON CONFLICT DO NOTHING").bind(mid).bind(u).bind(input.emoji.trim()).execute(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not add reaction."))?;
    } else {
        sqlx::query(
            "DELETE FROM message_reactions WHERE message_id=$1 AND user_id=$2 AND emoji=$3",
        )
        .bind(mid)
        .bind(u)
        .bind(input.emoji.trim())
        .execute(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not remove reaction.",
            )
        })?;
    }
    let event = json!({"type":if add {"reaction_added"} else {"reaction_removed"},"message_id":mid,"user_id":u,"emoji":input.emoji.trim()});
    if let Some(ch) = row.get::<Option<Uuid>, _>("channel_id") {
        publish_channel(&s, ch, event).await;
    } else if let Some(c) = row.get::<Option<Uuid>, _>("conversation_id") {
        publish_conversation(&s, c, event).await;
    }
    Ok(StatusCode::NO_CONTENT)
}
async fn add_reaction(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<ReactionInput>,
) -> ApiResult<StatusCode> {
    reaction(State(s), h, raw, input, true).await
}
async fn remove_reaction(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<ReactionInput>,
) -> ApiResult<StatusCode> {
    reaction(State(s), h, raw, input, false).await
}

#[derive(Deserialize)]
struct FriendInput {
    username: String,
}
async fn request_friend(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(input): Json<FriendInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let u = user(&s.db, &h).await?;
    crate::security::limit(&s.db, "friend_request", &u.to_string(), 30, 600).await?;
    validate_text(
        &input.username,
        3,
        32,
        "Username must contain 3–32 characters.",
    )?;
    let row = sqlx::query("SELECT id FROM users WHERE lower(username)=lower($1)")
        .bind(input.username.trim())
        .fetch_optional(&s.db)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not find user."))?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "User not found."))?;
    let target: Uuid = row.get("id");
    if target == u {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "You cannot add yourself.",
        ));
    }
    if sqlx::query("SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)").bind(u).bind(target).fetch_optional(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not check blocks."))?.is_some(){return Err(ApiError(StatusCode::FORBIDDEN,"Friend request is unavailable."));}
    let inserted=sqlx::query("INSERT INTO friendships(id,requester_id,addressee_id,state) VALUES($1,$2,$3,'pending') ON CONFLICT(requester_id,addressee_id) DO UPDATE SET state=CASE WHEN friendships.state='blocked' THEN 'blocked' ELSE friendships.state END,updated_at=now() RETURNING id,requester_id,addressee_id,state").bind(Uuid::new_v4()).bind(u).bind(target).fetch_one(&s.db).await.map_err(|_|ApiError(StatusCode::CONFLICT,"Could not create friend request."))?;
    Ok((
        StatusCode::CREATED,
        Json(
            json!({"id":inserted.get::<Uuid,_>("id"),"requester_id":u,"addressee_id":target,"state":inserted.get::<String,_>("state")}),
        ),
    ))
}
async fn list_friends(State(s): State<AppState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    let u = user(&s.db, &h).await?;
    let rows=sqlx::query("SELECT f.id,f.requester_id,f.addressee_id,f.state,other.username,p.display_name,coalesce(ps.share_presence,true) AS share_presence FROM friendships f JOIN users other ON other.id=CASE WHEN f.requester_id=$1 THEN f.addressee_id ELSE f.requester_id END JOIN profiles p ON p.user_id=other.id LEFT JOIN privacy_settings ps ON ps.user_id=other.id WHERE (f.requester_id=$1 OR f.addressee_id=$1) AND f.state<>'blocked' ORDER BY f.updated_at DESC").bind(u).fetch_all(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not list friends."))?;
    let online_users = s.online_users();
    Ok(Json(Value::Array(
        rows.iter()
            .map(|row| {
                let requester_id = row.get::<Uuid, _>("requester_id");
                let addressee_id = row.get::<Uuid, _>("addressee_id");
                let other_id = if requester_id == u {
                    addressee_id
                } else {
                    requester_id
                };
                json!({
                    "id": row.get::<Uuid, _>("id"),
                    "requester_id": requester_id,
                    "addressee_id": addressee_id,
                    "state": row.get::<String, _>("state"),
                    "username": row.get::<String, _>("username"),
                    "display_name": row.get::<String, _>("display_name"),
                    "online": row.get::<String, _>("state") == "accepted" && row.get::<bool,_>("share_presence") && online_users.contains(&other_id),
                })
            })
            .collect(),
    )))
}
async fn accept_friend(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let f = id(&raw)?;
    let u = user(&s.db, &h).await?;
    let result=sqlx::query("UPDATE friendships SET state='accepted',updated_at=now() WHERE id=$1 AND addressee_id=$2 AND state='pending'").bind(f).bind(u).execute(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not accept friend request."))?;
    if result.rows_affected() == 0 {
        return Err(ApiError(
            StatusCode::NOT_FOUND,
            "Pending friend request not found.",
        ));
    }
    Ok(StatusCode::NO_CONTENT)
}
async fn remove_friend(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let f = id(&raw)?;
    let u = user(&s.db, &h).await?;
    sqlx::query("DELETE FROM friendships WHERE id=$1 AND (requester_id=$2 OR addressee_id=$2)")
        .bind(f)
        .bind(u)
        .execute(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not remove friend.",
            )
        })?;
    Ok(StatusCode::NO_CONTENT)
}
async fn block_user(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let other = id(&raw)?;
    let u = user(&s.db, &h).await?;
    if other == u {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "You cannot block yourself.",
        ));
    }
    let mut tx =
        s.db.begin()
            .await
            .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not block user."))?;
    sqlx::query(
        "INSERT INTO user_blocks(blocker_id,blocked_id) VALUES($1,$2) ON CONFLICT DO NOTHING",
    )
    .bind(u)
    .bind(other)
    .execute(&mut *tx)
    .await
    .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not block user."))?;
    sqlx::query("DELETE FROM friendships WHERE (requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1)").bind(u).bind(other).execute(&mut *tx).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not update friend list."))?;
    tx.commit()
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not save block."))?;
    Ok(StatusCode::NO_CONTENT)
}
async fn unblock_user(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let other = id(&raw)?;
    let u = user(&s.db, &h).await?;
    sqlx::query("DELETE FROM user_blocks WHERE blocker_id=$1 AND blocked_id=$2")
        .bind(u)
        .bind(other)
        .execute(&s.db)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not unblock user."))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct ConversationInput {
    user_ids: Vec<String>,
    title: Option<String>,
}
async fn create_conversation(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(input): Json<ConversationInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let u = user(&s.db, &h).await?;
    if input.user_ids.is_empty() || input.user_ids.len() > 15 {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "A conversation must include 1–15 other users.",
        ));
    }
    let mut ids = vec![u];
    for raw in input.user_ids {
        let other = id(&raw)?;
        if other == u || ids.contains(&other) {
            continue;
        }
        if sqlx::query("SELECT 1 FROM friendships f WHERE f.state='accepted' AND ((f.requester_id=$1 AND f.addressee_id=$2) OR (f.requester_id=$2 AND f.addressee_id=$1)) AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=$2) OR (b.blocker_id=$2 AND b.blocked_id=$1))").bind(u).bind(other).fetch_optional(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not check friendship."))?.is_none(){return Err(ApiError(StatusCode::FORBIDDEN,"Direct and group messages require accepted, unblocked friends."));}
        ids.push(other);
    }
    if ids.len() < 2 {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Choose at least one other user.",
        ));
    }
    let kind = if ids.len() == 2 { "direct" } else { "group" };
    if kind == "group" {
        if let Some(ref title) = input.title {
            validate_text(title, 1, 80, "Group title must contain 1–80 characters.")?;
        }
    }
    let cid = Uuid::new_v4();
    let mut tx = s.db.begin().await.map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not create conversation.",
        )
    })?;
    sqlx::query("INSERT INTO conversations(id,kind,title,created_by) VALUES($1,$2,$3,$4)")
        .bind(cid)
        .bind(kind)
        .bind(input.title.as_deref())
        .bind(u)
        .execute(&mut *tx)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not create conversation.",
            )
        })?;
    for member in &ids {
        sqlx::query("INSERT INTO conversation_members(conversation_id,user_id) VALUES($1,$2)")
            .bind(cid)
            .bind(member)
            .execute(&mut *tx)
            .await
            .map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not add conversation member.",
                )
            })?;
    }
    tx.commit().await.map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not save conversation.",
        )
    })?;
    Ok((
        StatusCode::CREATED,
        Json(json!({"id":cid,"kind":kind,"title":input.title,"user_ids":ids})),
    ))
}
async fn list_conversations(State(s): State<AppState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    let u = user(&s.db, &h).await?;
    let rows = sqlx::query(
        r#"
        SELECT c.id, c.kind, c.title, c.created_at,
               ARRAY(
                   SELECT p.display_name
                   FROM conversation_members other_members
                   JOIN profiles p ON p.user_id = other_members.user_id
                   WHERE other_members.conversation_id = c.id
                     AND other_members.user_id <> $1
                   ORDER BY p.display_name
               ) AS other_names,
               (
                   SELECT count(*)
                   FROM messages m
                   WHERE m.conversation_id = c.id
                     AND m.deleted_at IS NULL
                     AND m.created_at > coalesce(cm.last_read_at, cm.joined_at)
               ) AS unread
        FROM conversations c
        JOIN conversation_members cm ON cm.conversation_id = c.id
        WHERE cm.user_id = $1
          AND NOT EXISTS (
              SELECT 1
              FROM conversation_members blocked_member
              JOIN user_blocks b
                ON (b.blocker_id = $1 AND b.blocked_id = blocked_member.user_id)
                OR (b.blocker_id = blocked_member.user_id AND b.blocked_id = $1)
              WHERE c.kind = 'direct'
                AND blocked_member.conversation_id = c.id
                AND blocked_member.user_id <> $1
          )
        ORDER BY c.created_at DESC
        "#,
    )
    .bind(u)
    .fetch_all(&s.db)
    .await
    .map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not list conversations.",
        )
    })?;
    Ok(Json(Value::Array(
        rows.iter()
            .map(|row| {
                json!({
                    "id": row.get::<Uuid, _>("id"),
                    "kind": row.get::<String, _>("kind"),
                    "title": row.get::<Option<String>, _>("title"),
                    "created_at": row.get::<chrono::DateTime<chrono::Utc>, _>("created_at"),
                    "unread": row.get::<i64, _>("unread"),
                    "other_names": row.get::<Vec<String>, _>("other_names"),
                })
            })
            .collect(),
    )))
}
async fn conversation_member(db: &PgPool, c: Uuid, u: Uuid) -> ApiResult<()> {
    let member =
        sqlx::query("SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND user_id=$2")
            .bind(c)
            .bind(u)
            .fetch_optional(db)
            .await
            .map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not check conversation membership.",
                )
            })?
            .is_some();
    if !member {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "Conversation membership is required.",
        ));
    }
    if sqlx::query("SELECT 1 FROM conversations c WHERE c.id=$1 AND c.kind='direct' AND EXISTS (SELECT 1 FROM conversation_members cm JOIN user_blocks b ON (b.blocker_id=$2 AND b.blocked_id=cm.user_id) OR (b.blocker_id=cm.user_id AND b.blocked_id=$2) WHERE cm.conversation_id=c.id AND cm.user_id<>$2)")
        .bind(c)
        .bind(u)
        .fetch_optional(db)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not check conversation blocks."))?
        .is_some()
    {
        return Err(ApiError(StatusCode::FORBIDDEN, "Direct messages are unavailable while either user has blocked the other."));
    }
    Ok(())
}
async fn list_dm_messages(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    Query(q): Query<PageQuery>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    conversation_member(&s.db, c, u).await?;
    let (before, search, limit) = page_args(&q)?;
    let rows=sqlx::query("SELECT m.id,m.channel_id,m.conversation_id,m.author_id,m.reply_to,m.body,m.created_at,m.edited_at,u.username,p.display_name FROM messages m JOIN users u ON u.id=m.author_id JOIN profiles p ON p.user_id=u.id WHERE m.conversation_id=$1 AND m.deleted_at IS NULL AND ($2::timestamptz IS NULL OR m.created_at<$2) AND ($3::text IS NULL OR to_tsvector('simple',m.body) @@ plainto_tsquery('simple',$3)) ORDER BY m.created_at DESC,m.id DESC LIMIT $4").bind(c).bind(before).bind(search).bind(limit).fetch_all(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not load messages."))?;
    let items = page_messages_with_reactions(&s.db, u, &rows).await?;
    Ok(Json(
        json!({"items":items,"next_before":rows.first().map(|r|r.get::<chrono::DateTime<chrono::Utc>,_>("created_at")).map(|t|t.to_rfc3339())}),
    ))
}
async fn send_dm(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<MessageInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    conversation_member(&s.db, c, u).await?;
    validate_text(
        &input.body,
        1,
        4000,
        "Message must contain 1–4000 characters.",
    )?;
    if sqlx::query("SELECT 1 FROM conversation_members cm JOIN user_blocks b ON (b.blocker_id=cm.user_id AND b.blocked_id=$1) OR (b.blocked_id=cm.user_id AND b.blocker_id=$1) WHERE cm.conversation_id=$2 AND cm.user_id<>$1").bind(u).bind(c).fetch_optional(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not check conversation blocks."))?.is_some(){return Err(ApiError(StatusCode::FORBIDDEN,"A conversation member has blocked this account."));}
    let reply = input.reply_to.as_deref().map(id).transpose()?;
    if let Some(r) = reply {
        if sqlx::query(
            "SELECT 1 FROM messages WHERE id=$1 AND conversation_id=$2 AND deleted_at IS NULL",
        )
        .bind(r)
        .bind(c)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not validate reply.",
            )
        })?
        .is_none()
        {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "Reply target is not in this conversation.",
            ));
        }
    }
    let mid = Uuid::new_v4();
    sqlx::query(
        "INSERT INTO messages(id,conversation_id,author_id,reply_to,body) VALUES($1,$2,$3,$4,$5)",
    )
    .bind(mid)
    .bind(c)
    .bind(u)
    .bind(reply)
    .bind(input.body.trim())
    .execute(&s.db)
    .await
    .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not send message."))?;
    let row=sqlx::query("SELECT m.id,m.channel_id,m.conversation_id,m.author_id,m.reply_to,m.body,m.created_at,m.edited_at,u.username,p.display_name FROM messages m JOIN users u ON u.id=m.author_id JOIN profiles p ON p.user_id=u.id WHERE m.id=$1").bind(mid).fetch_one(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not load sent message."))?;
    let message = message_json(&row);
    publish_conversation(&s, c, json!({"type":"message_created","message":message})).await;
    Ok((StatusCode::CREATED, Json(message)))
}
async fn mark_dm_read(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    conversation_member(&s.db, c, u).await?;
    sqlx::query("UPDATE conversation_members SET last_read_at=now() WHERE conversation_id=$1 AND user_id=$2").bind(c).bind(u).execute(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not mark conversation read."))?;
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Deserialize)]
struct InviteInput {
    expires_in_seconds: Option<i64>,
    max_uses: Option<i32>,
}
fn invite_hash(code: &str) -> Vec<u8> {
    Sha256::digest(code.as_bytes()).to_vec()
}
async fn create_invite(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<InviteInput>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    crate::security::limit(&s.db, "community_invite_create", &u.to_string(), 30, 600).await?;
    require_community(&s.db, c, u, INVITE).await?;
    if input
        .expires_in_seconds
        .is_some_and(|v| !(60..=2_592_000).contains(&v))
        || input.max_uses.is_some_and(|v| !(1..=1000).contains(&v))
    {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Invite expiry or use limit is invalid.",
        ));
    }
    let mut bytes = [0u8; 24];
    OsRng.fill_bytes(&mut bytes);
    let code = bytes.iter().map(|b| format!("{b:02x}")).collect::<String>();
    let iid = Uuid::new_v4();
    let expiry = input
        .expires_in_seconds
        .map(|n| chrono::Utc::now() + chrono::Duration::seconds(n));
    sqlx::query("INSERT INTO community_invites(id,code_hash,community_id,created_by,expires_at,max_uses) VALUES($1,$2,$3,$4,$5,$6)").bind(iid).bind(invite_hash(&code)).bind(c).bind(u).bind(expiry).bind(input.max_uses).execute(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not create invite."))?;
    Ok((
        StatusCode::CREATED,
        Json(
            json!({"id":iid,"code":code,"community_id":c,"expires_at":expiry,"max_uses":input.max_uses,"uses":0}),
        ),
    ))
}
async fn list_invites(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let c = id(&raw)?;
    let u = user(&s.db, &h).await?;
    require_community(&s.db, c, u, INVITE).await?;
    let rows=sqlx::query("SELECT id,expires_at,max_uses,uses,revoked_at,created_at FROM community_invites WHERE community_id=$1 ORDER BY created_at DESC").bind(c).fetch_all(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not list invites."))?;
    Ok(Json(Value::Array(rows.iter().map(|r|json!({"id":r.get::<Uuid,_>("id"),"expires_at":r.get::<Option<chrono::DateTime<chrono::Utc>>,_>("expires_at"),"max_uses":r.get::<Option<i32>,_>("max_uses"),"uses":r.get::<i32,_>("uses"),"revoked":r.get::<Option<chrono::DateTime<chrono::Utc>>,_>("revoked_at").is_some(),"created_at":r.get::<chrono::DateTime<chrono::Utc>,_>("created_at")})).collect())))
}
async fn accept_invite(
    State(s): State<AppState>,
    Path(code): Path<String>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let u = user(&s.db, &h).await?;
    crate::security::limit(&s.db, "community_invite_accept", &u.to_string(), 60, 600).await?;
    if code.len() != 48 {
        return Err(ApiError(
            StatusCode::NOT_FOUND,
            "Invite is invalid or expired.",
        ));
    }
    let hash = invite_hash(&code);
    let mut tx = s.db.begin().await.map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not accept invite.",
        )
    })?;
    let row=sqlx::query("SELECT i.id,i.community_id,r.id AS role_id FROM community_invites i JOIN community_roles r ON r.community_id=i.community_id AND r.is_default WHERE i.code_hash=$1 AND i.revoked_at IS NULL AND (i.expires_at IS NULL OR i.expires_at>now()) AND (i.max_uses IS NULL OR i.uses<i.max_uses) FOR UPDATE OF i").bind(hash).fetch_optional(&mut *tx).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not accept invite."))?.ok_or(ApiError(StatusCode::NOT_FOUND,"Invite is invalid or expired."))?;
    let c: Uuid = row.get("community_id");
    let rid: Uuid = row.get("role_id");
    sqlx::query("INSERT INTO community_members(community_id,user_id,role_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING").bind(c).bind(u).bind(rid).execute(&mut *tx).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not join community."))?;
    sqlx::query("UPDATE community_invites SET uses=uses+1 WHERE id=$1")
        .bind(row.get::<Uuid, _>("id"))
        .execute(&mut *tx)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not update invite usage.",
            )
        })?;
    tx.commit().await.map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not join community.",
        )
    })?;
    Ok(Json(json!({"community_id":c,"joined":true})))
}

async fn create_report(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(input): Json<Value>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let u = user(&s.db, &h).await?;
    let reported = input
        .get("reported_user_id")
        .and_then(Value::as_str)
        .map(id)
        .transpose()?;
    let message = input
        .get("message_id")
        .and_then(Value::as_str)
        .map(id)
        .transpose()?;
    let reason = input.get("reason").and_then(Value::as_str).unwrap_or("");
    validate_text(
        reason,
        3,
        1000,
        "Report reason must contain 3–1000 characters.",
    )?;
    if reported.is_none() && message.is_none() {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Report must identify a user or message.",
        ));
    }
    if let Some(target) = reported {
        if target == u {
            return Err(ApiError(
                StatusCode::BAD_REQUEST,
                "You cannot report yourself.",
            ));
        }
        if sqlx::query("SELECT 1 FROM users WHERE id=$1")
            .bind(target)
            .fetch_optional(&s.db)
            .await
            .map_err(|_| {
                ApiError(
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Could not check reported user.",
                )
            })?
            .is_none()
        {
            return Err(ApiError(StatusCode::NOT_FOUND, "Reported user not found."));
        }
    }
    if let Some(target_message) = message {
        let row = sqlx::query(
            "SELECT channel_id,conversation_id FROM messages WHERE id=$1 AND deleted_at IS NULL",
        )
        .bind(target_message)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not check reported message.",
            )
        })?
        .ok_or(ApiError(
            StatusCode::NOT_FOUND,
            "Reported message not found.",
        ))?;
        if let Some(channel) = row.get::<Option<Uuid>, _>("channel_id") {
            can_channel(&s.db, channel, u, READ).await?;
        } else if let Some(conversation) = row.get::<Option<Uuid>, _>("conversation_id") {
            conversation_member(&s.db, conversation, u).await?;
        }
    }
    let rid = Uuid::new_v4();
    sqlx::query("INSERT INTO moderation_reports(id,reporter_id,reported_user_id,message_id,reason) VALUES($1,$2,$3,$4,$5)").bind(rid).bind(u).bind(reported).bind(message).bind(reason.trim()).execute(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not submit report."))?;
    Ok((StatusCode::CREATED, Json(json!({"id":rid,"status":"open"}))))
}
async fn list_reports(State(s): State<AppState>, h: HeaderMap) -> ApiResult<Json<Value>> {
    let u = user(&s.db, &h).await?;
    let rows=sqlx::query("SELECT r.id,r.reporter_id,r.reported_user_id,r.message_id,r.reason,r.status,r.created_at FROM moderation_reports r WHERE r.reporter_id=$1 OR EXISTS(SELECT 1 FROM messages m JOIN community_channels c ON c.id=m.channel_id JOIN community_members cm ON cm.community_id=c.community_id JOIN community_roles cr ON cr.id=cm.role_id WHERE m.id=r.message_id AND cm.user_id=$1 AND (cr.permissions & $2)=$2) ORDER BY r.created_at DESC LIMIT 100").bind(u).bind(MANAGE_MEMBERS).fetch_all(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not list reports."))?;
    Ok(Json(Value::Array(rows.iter().map(|r|json!({"id":r.get::<Uuid,_>("id"),"reporter_id":r.get::<Uuid,_>("reporter_id"),"reported_user_id":r.get::<Option<Uuid>,_>("reported_user_id"),"message_id":r.get::<Option<Uuid>,_>("message_id"),"reason":r.get::<String,_>("reason"),"status":r.get::<String,_>("status"),"created_at":r.get::<chrono::DateTime<chrono::Utc>,_>("created_at")})).collect())))
}
#[derive(Deserialize)]
struct ReportUpdate {
    status: String,
}
async fn update_report(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<ReportUpdate>,
) -> ApiResult<StatusCode> {
    let rid = id(&raw)?;
    let u = user(&s.db, &h).await?;
    if !["open", "reviewing", "closed"].contains(&input.status.as_str()) {
        return Err(ApiError(
            StatusCode::BAD_REQUEST,
            "Report status is invalid.",
        ));
    }
    let row = sqlx::query("SELECT message_id FROM moderation_reports WHERE id=$1")
        .bind(rid)
        .fetch_optional(&s.db)
        .await
        .map_err(|_| ApiError(StatusCode::INTERNAL_SERVER_ERROR, "Could not load report."))?
        .ok_or(ApiError(StatusCode::NOT_FOUND, "Report not found."))?;
    let message: Option<Uuid> = row.get("message_id");
    let Some(mid) = message else {
        return Err(ApiError(
            StatusCode::FORBIDDEN,
            "This report has no community moderation scope.",
        ));
    };
    let comm=sqlx::query("SELECT c.community_id FROM messages m JOIN community_channels c ON c.id=m.channel_id WHERE m.id=$1").bind(mid).fetch_optional(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not check report scope."))?.ok_or(ApiError(StatusCode::FORBIDDEN,"This report has no community moderation scope."))?;
    require_community(&s.db, comm.get("community_id"), u, MANAGE_MEMBERS).await?;
    sqlx::query("UPDATE moderation_reports SET status=$1 WHERE id=$2")
        .bind(&input.status)
        .bind(rid)
        .execute(&s.db)
        .await
        .map_err(|_| {
            ApiError(
                StatusCode::INTERNAL_SERVER_ERROR,
                "Could not update report.",
            )
        })?;
    Ok(StatusCode::NO_CONTENT)
}

async fn list_notifications(
    State(s): State<AppState>,
    Query(q): Query<std::collections::HashMap<String, String>>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let u = user(&s.db, &h).await?;
    let unread = q.get("unread").is_some_and(|v| v == "true");
    let rows=sqlx::query("SELECT id,kind,payload,created_at,read_at FROM notifications WHERE user_id=$1 AND ($2=false OR read_at IS NULL) ORDER BY created_at DESC LIMIT 100").bind(u).bind(unread).fetch_all(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not list notifications."))?;
    Ok(Json(
        json!({"items":rows.iter().map(|r|json!({"id":r.get::<Uuid,_>("id"),"kind":r.get::<String,_>("kind"),"payload":r.get::<Value,_>("payload"),"created_at":r.get::<chrono::DateTime<chrono::Utc>,_>("created_at"),"read_at":r.get::<Option<chrono::DateTime<chrono::Utc>>,_>("read_at")})).collect::<Vec<_>>(),"unread":rows.iter().filter(|r|r.get::<Option<chrono::DateTime<chrono::Utc>>,_>("read_at").is_none()).count()}),
    ))
}
async fn mark_notification_read(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let n = id(&raw)?;
    let u = user(&s.db, &h).await?;
    sqlx::query(
        "UPDATE notifications SET read_at=coalesce(read_at,now()) WHERE id=$1 AND user_id=$2",
    )
    .bind(n)
    .bind(u)
    .execute(&s.db)
    .await
    .map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not update notification.",
        )
    })?;
    Ok(StatusCode::NO_CONTENT)
}
async fn get_notification_preferences(
    State(s): State<AppState>,
    h: HeaderMap,
) -> ApiResult<Json<Value>> {
    let u = user(&s.db, &h).await?;
    let rows = sqlx::query(
        "SELECT kind,enabled FROM notification_preferences WHERE user_id=$1 ORDER BY kind",
    )
    .bind(u)
    .fetch_all(&s.db)
    .await
    .map_err(|_| {
        ApiError(
            StatusCode::INTERNAL_SERVER_ERROR,
            "Could not list notification preferences.",
        )
    })?;
    Ok(Json(Value::Array(
        rows.iter()
            .map(|r| json!({"kind":r.get::<String,_>("kind"),"enabled":r.get::<bool,_>("enabled")}))
            .collect(),
    )))
}
#[derive(Deserialize)]
struct PreferenceInput {
    kind: String,
    enabled: bool,
}
async fn set_notification_preference(
    State(s): State<AppState>,
    h: HeaderMap,
    Json(input): Json<PreferenceInput>,
) -> ApiResult<StatusCode> {
    let u = user(&s.db, &h).await?;
    validate_text(
        &input.kind,
        1,
        48,
        "Notification kind must contain 1–48 characters.",
    )?;
    sqlx::query("INSERT INTO notification_preferences(user_id,kind,enabled) VALUES($1,$2,$3) ON CONFLICT(user_id,kind) DO UPDATE SET enabled=EXCLUDED.enabled").bind(u).bind(input.kind.trim()).bind(input.enabled).execute(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not save notification preference."))?;
    Ok(StatusCode::NO_CONTENT)
}

async fn revoke_invite(
    State(s): State<AppState>,
    Path((community_raw, invite_raw)): Path<(String, String)>,
    h: HeaderMap,
) -> ApiResult<StatusCode> {
    let c = id(&community_raw)?;
    let invite = id(&invite_raw)?;
    let u = user(&s.db, &h).await?;
    require_community(&s.db, c, u, INVITE).await?;
    sqlx::query("UPDATE community_invites SET revoked_at=coalesce(revoked_at,now()) WHERE id=$1 AND community_id=$2").bind(invite).bind(c).execute(&s.db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not revoke invite."))?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) async fn typing_event(
    db: &PgPool,
    user_id: Uuid,
    channel_id: &str,
    is_typing: bool,
) -> ApiResult<ServerEvent> {
    let channel = id(channel_id)?;
    can_channel(db, channel, user_id, SEND).await?;
    let rows=sqlx::query("SELECT m.user_id FROM community_members m JOIN community_channels c ON c.community_id=m.community_id JOIN communities community ON community.id=c.community_id JOIN community_roles r ON r.id=m.role_id LEFT JOIN channel_role_permissions cp ON cp.channel_id=c.id AND cp.role_id=r.id WHERE c.id=$1 AND (community.owner_id=m.user_id OR coalesce(cp.can_view,(r.permissions & $2)=$2))").bind(channel).bind(READ).fetch_all(db).await.map_err(|_|ApiError(StatusCode::INTERNAL_SERVER_ERROR,"Could not route typing event."))?;
    Ok(ServerEvent::Social {
        recipients: rows
            .iter()
            .map(|r| r.get::<Uuid, _>("user_id").to_string())
            .collect(),
        event: json!({"type":"typing","channel_id":channel,"user_id":user_id,"is_typing":is_typing}),
    })
}

#[derive(Deserialize)]
struct TypingInput {
    is_typing: bool,
}
async fn post_typing(
    State(s): State<AppState>,
    Path(raw): Path<String>,
    h: HeaderMap,
    Json(input): Json<TypingInput>,
) -> ApiResult<StatusCode> {
    let u = user(&s.db, &h).await?;
    let event = typing_event(&s.db, u, &raw, input.is_typing).await?;
    let _ = s.presence.send(event);
    Ok(StatusCode::NO_CONTENT)
}

async fn publish_channel(s: &AppState, channel: Uuid, event: Value) {
    let recipients: Vec<String> = sqlx::query("SELECT m.user_id FROM community_members m JOIN community_channels c ON c.community_id=m.community_id JOIN communities community ON community.id=c.community_id JOIN community_roles r ON r.id=m.role_id LEFT JOIN channel_role_permissions cp ON cp.channel_id=c.id AND cp.role_id=r.id WHERE c.id=$1 AND (community.owner_id=m.user_id OR coalesce(cp.can_view,(r.permissions & $2)=$2))").bind(channel).bind(READ).fetch_all(&s.db).await.unwrap_or_default().iter().map(|r|r.get::<Uuid,_>("user_id").to_string()).collect();
    notify_message_recipients(s, &recipients, &event).await;
    let _ = s.presence.send(ServerEvent::Social { recipients, event });
}
async fn publish_conversation(s: &AppState, conversation: Uuid, event: Value) {
    let recipients: Vec<String> = sqlx::query("SELECT cm.user_id FROM conversation_members cm JOIN conversations c ON c.id=cm.conversation_id WHERE cm.conversation_id=$1 AND NOT EXISTS (SELECT 1 FROM conversation_members other JOIN user_blocks b ON (b.blocker_id=cm.user_id AND b.blocked_id=other.user_id) OR (b.blocker_id=other.user_id AND b.blocked_id=cm.user_id) WHERE c.kind='direct' AND other.conversation_id=cm.conversation_id AND other.user_id<>cm.user_id)")
        .bind(conversation)
        .fetch_all(&s.db)
        .await
        .unwrap_or_default()
        .iter()
        .map(|r| r.get::<Uuid, _>("user_id").to_string())
        .collect();
    notify_message_recipients(s, &recipients, &event).await;
    let _ = s.presence.send(ServerEvent::Social { recipients, event });
}

async fn notify_message_recipients(s: &AppState, recipients: &[String], event: &Value) {
    let Some(author) = event.pointer("/message/author_id").and_then(Value::as_str) else {
        return;
    };
    let kind = event
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or("message");
    for recipient in recipients
        .iter()
        .filter(|recipient| recipient.as_str() != author)
    {
        let Ok(recipient) = Uuid::parse_str(recipient) else {
            continue;
        };
        let _ = sqlx::query("INSERT INTO notifications(id,user_id,kind,payload) SELECT $1,$2,$3,$4 WHERE coalesce((SELECT enabled FROM notification_preferences WHERE user_id=$2 AND kind=$3),true)")
            .bind(Uuid::new_v4()).bind(recipient).bind(kind).bind(event.clone()).execute(&s.db).await;
    }
}
