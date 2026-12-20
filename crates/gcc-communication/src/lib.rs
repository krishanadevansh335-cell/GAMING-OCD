use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Profile {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub created_at: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct AuthResponse {
    pub token: String,
    pub expires_at: String,
    pub profile: Profile,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Credentials {
    pub username: String,
    pub password: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ProfileUpdate {
    pub display_name: String,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientEvent {
    Authenticate { token: String },
    Heartbeat,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerEvent {
    Authenticated { user_id: String },
    Presence { user_id: String, online: bool },
    HeartbeatAck,
    Error { code: String, message: String },
}

#[derive(Clone)]
pub struct CommunicationClient {
    base_url: String,
    http: reqwest::Client,
}

impl CommunicationClient {
    pub fn new(base_url: impl Into<String>) -> Self {
        Self {
            base_url: base_url.into().trim_end_matches('/').to_owned(),
            http: reqwest::Client::new(),
        }
    }

    pub async fn register(&self, credentials: &Credentials) -> Result<AuthResponse, String> {
        self.auth("register", credentials).await
    }
    pub async fn login(&self, credentials: &Credentials) -> Result<AuthResponse, String> {
        self.auth("login", credentials).await
    }
    async fn auth(&self, path: &str, credentials: &Credentials) -> Result<AuthResponse, String> {
        self.http
            .post(format!("{}/v1/auth/{path}", self.base_url))
            .json(credentials)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .error_for_status()
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())
    }
    pub async fn profile(&self, token: &str) -> Result<Profile, String> {
        self.http
            .get(format!("{}/v1/me", self.base_url))
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .error_for_status()
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())
    }
    pub async fn update_profile(
        &self,
        token: &str,
        update: &ProfileUpdate,
    ) -> Result<Profile, String> {
        self.http
            .patch(format!("{}/v1/me", self.base_url))
            .bearer_auth(token)
            .json(update)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .error_for_status()
            .map_err(|e| e.to_string())?
            .json()
            .await
            .map_err(|e| e.to_string())
    }
    pub async fn logout(&self, token: &str) -> Result<(), String> {
        self.http
            .post(format!("{}/v1/auth/logout", self.base_url))
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| e.to_string())?
            .error_for_status()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    pub fn websocket_url(&self) -> String {
        format!(
            "{}/v1/events",
            self.base_url
                .replace("https://", "wss://")
                .replace("http://", "ws://")
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn websocket_scheme_follows_http_scheme() {
        assert_eq!(
            CommunicationClient::new("http://localhost:47832/").websocket_url(),
            "ws://localhost:47832/v1/events"
        );
        assert_eq!(
            CommunicationClient::new("https://example.test").websocket_url(),
            "wss://example.test/v1/events"
        );
    }
}
