use base64::{engine::general_purpose::STANDARD, Engine};

/// Report whether this build contains a usable update trust key.
#[tauri::command]
pub fn updater_is_configured(app: tauri::AppHandle) -> bool {
    let key = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|value| value.get("pubkey"))
        .and_then(|value| value.as_str());
    key.is_some_and(valid_public_key)
}

fn valid_public_key(key: &str) -> bool {
    STANDARD
        .decode(key)
        .ok()
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .is_some_and(|text| minisign_verify::PublicKey::decode(&text).is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_missing_and_placeholder_keys() {
        assert!(!valid_public_key(""));
        assert!(!valid_public_key("PUBLIC_UPDATER_KEY_PLACEHOLDER"));
        let key = STANDARD.encode("untrusted comment: minisign public key\nRWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3");
        assert!(valid_public_key(&key));
    }
}
