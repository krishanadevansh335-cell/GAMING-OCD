use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct Profile {
    pub id: String,
    pub username: String,
    pub display_name: String,
    pub created_at: String,
    #[serde(default)]
    pub needs_username: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
pub struct AuthResponse {
    pub token: String,
    pub expires_at: String,
    pub profile: Profile,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Credentials {
    pub email_or_username: String,
    pub password: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Registration {
    pub username: String,
    pub email: String,
    pub password: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ProfileUpdate {
    pub display_name: Option<String>,
    pub username: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ClientEvent {
    Authenticate { token: String },
    Heartbeat,
    Typing { channel_id: String, is_typing: bool },
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum ServerEvent {
    Authenticated {
        user_id: String,
    },
    Presence {
        user_id: String,
        online: bool,
    },
    HeartbeatAck,
    Soundboard {
        #[serde(skip_serializing, default)]
        recipients: Vec<String>,
        room_id: String,
        sound_id: String,
        sender_id: String,
        event_id: String,
        emoji: String,
        duration_ms: i32,
    },
    Social {
        #[serde(skip_serializing, default)]
        recipients: Vec<String>,
        event: serde_json::Value,
    },
    Error {
        code: String,
        message: String,
    },
}

#[derive(Clone)]
pub struct CommunicationClient {
    base_url: String,
    http: reqwest::Client,
}

impl CommunicationClient {
    pub fn new(base_url: impl Into<String>) -> Self {
        let base_url = base_url.into().trim_end_matches('/').to_owned();
        let loopback = reqwest::Url::parse(&base_url)
            .ok()
            .is_some_and(|url| matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]")));
        let builder = reqwest::Client::builder()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(std::time::Duration::from_secs(20));
        // Local services must not be routed through a system or environment proxy.
        let builder = if loopback {
            builder.no_proxy()
        } else {
            builder
        };
        Self {
            base_url,
            http: builder
                .build()
                .expect("communication HTTP client initialization failed"),
        }
    }

    pub async fn register(&self, credentials: &Registration) -> Result<AuthResponse, String> {
        self.auth("register", credentials).await
    }
    pub async fn login(&self, credentials: &Credentials) -> Result<AuthResponse, String> {
        let url = format!("{}/v1/auth/login", self.base_url);
        let response = self
            .http
            .post(&url)
            .json(credentials)
            .send()
            .await
            .map_err(|e| request_error(&url, e))?;
        checked(response)
            .await?
            .json()
            .await
            .map_err(|e| format!("Invalid communication service response: {e}"))
    }
    pub async fn google_login(&self, id_token: &str, nonce: &str) -> Result<AuthResponse, String> {
        let url = format!("{}/v1/auth/google", self.base_url);
        let response = self.http.post(&url).json(&serde_json::json!({"id_token": id_token, "nonce": nonce}))
            .send().await.map_err(|e| request_error(&url, e))?;
        checked(response).await?.json().await
            .map_err(|e| format!("Invalid communication service response: {e}"))
    }
    async fn auth(&self, path: &str, credentials: &Registration) -> Result<AuthResponse, String> {
        let url = format!("{}/v1/auth/{path}", self.base_url);
        let response = self
            .http
            .post(&url)
            .json(credentials)
            .send()
            .await
            .map_err(|e| request_error(&url, e))?;
        checked(response)
            .await?
            .json()
            .await
            .map_err(|e| format!("Invalid communication service response: {e}"))
    }
    pub async fn profile(&self, token: &str) -> Result<Profile, String> {
        let url = format!("{}/v1/me", self.base_url);
        let response = self
            .http
            .get(&url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| request_error(&url, e))?;
        checked(response)
            .await?
            .json()
            .await
            .map_err(|e| format!("Invalid communication service response: {e}"))
    }
    pub async fn update_profile(
        &self,
        token: &str,
        update: &ProfileUpdate,
    ) -> Result<Profile, String> {
        let url = format!("{}/v1/me", self.base_url);
        let response = self
            .http
            .patch(&url)
            .bearer_auth(token)
            .json(update)
            .send()
            .await
            .map_err(|e| request_error(&url, e))?;
        checked(response)
            .await?
            .json()
            .await
            .map_err(|e| format!("Invalid communication service response: {e}"))
    }
    pub async fn logout(&self, token: &str) -> Result<(), String> {
        let url = format!("{}/v1/auth/logout", self.base_url);
        let response = self
            .http
            .post(&url)
            .bearer_auth(token)
            .send()
            .await
            .map_err(|e| request_error(&url, e))?;
        checked(response).await?;
        Ok(())
    }
    pub async fn request_json(
        &self,
        method: &str,
        path: &str,
        token: &str,
        body: Option<serde_json::Value>,
    ) -> Result<serde_json::Value, String> {
        if !path.starts_with("/v1/") || path.contains("..") || path.len() > 2048 {
            return Err("Invalid communication API path.".into());
        }
        let method = reqwest::Method::from_bytes(method.as_bytes())
            .map_err(|_| "Invalid communication API method.")?;
        if ![
            reqwest::Method::GET,
            reqwest::Method::POST,
            reqwest::Method::PATCH,
            reqwest::Method::DELETE,
        ]
        .contains(&method)
        {
            return Err("Unsupported communication API method.".into());
        }
        let url = format!("{}{path}", self.base_url);
        let mut request = self.http.request(method, &url).bearer_auth(token);
        if let Some(value) = body {
            request = request.json(&value);
        }
        let response = request.send().await.map_err(|e| request_error(&url, e))?;
        let response = checked(response).await?;
        if response.status() == reqwest::StatusCode::NO_CONTENT {
            return Ok(serde_json::Value::Null);
        }
        response
            .json()
            .await
            .map_err(|e| format!("Invalid communication service response: {e}"))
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

fn request_error(url: &str, error: reqwest::Error) -> String {
    if error.is_connect() || error.is_timeout() {
        let local = reqwest::Url::parse(url)
            .ok()
            .is_some_and(|url| matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]")));
        if local {
            return "The account service is offline. For local development, run pnpm communication:dev, then try again.".into();
        }
        format!("The account service is unavailable. Check your connection and try again.")
    } else {
        format!("Communication service request failed: {error}")
    }
}

async fn checked(response: reqwest::Response) -> Result<reqwest::Response, String> {
    if response.status().is_success() {
        return Ok(response);
    }
    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    Err(format_api_error(status, &body))
}

fn format_api_error(status: reqwest::StatusCode, body: &str) -> String {
    let detail = serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|value| {
            value
                .get("error")
                .and_then(serde_json::Value::as_str)
                .map(str::to_owned)
        })
        .filter(|message| !message.is_empty())
        .unwrap_or_else(|| {
            status
                .canonical_reason()
                .unwrap_or("Request failed")
                .to_owned()
        });
    format!("HTTP {status}: {detail}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    #[ignore = "requires the local communication service on port 47832"]
    async fn live_registration_validation_reaches_local_service() {
        let error = CommunicationClient::new("http://127.0.0.1:47832")
            .register(&Registration {
                username: "x".into(),
                email: "invalid".into(),
                password: "x".into(),
            })
            .await
            .unwrap_err();
        assert!(error.contains("HTTP 400"), "{error}");
    }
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

    #[test]
    fn api_errors_include_the_server_validation_message() {
        assert_eq!(
            format_api_error(
                reqwest::StatusCode::BAD_REQUEST,
                r#"{"error":"Password must contain 8–128 characters."}"#
            ),
            "HTTP 400 Bad Request: Password must contain 8–128 characters."
        );
    }

    #[tokio::test]
    async fn unavailable_service_error_has_local_startup_guidance() {
        let client = CommunicationClient::new("http://127.0.0.1:9");
        let error = client
            .login(&Credentials {
                email_or_username: "player".into(),
                password: "not-a-real-password".into(),
            })
            .await
            .unwrap_err();
        assert!(error.contains("pnpm communication:dev"));
    }
}
