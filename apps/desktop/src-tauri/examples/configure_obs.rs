// Configure an OBS endpoint without placing its password in command arguments.
#[path = "../src/commands/streaming.rs"]
#[allow(dead_code)]
mod streaming;

#[tokio::main]
async fn main() -> Result<(), String> {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 4 {
        return Err("Usage: configure_obs HOST PORT CONFIG_DIRECTORY (password on stdin)".into());
    }
    let host = args[1].clone();
    let port: u16 = args[2].parse().map_err(|_| "Invalid port")?;
    let mut password = String::new();
    std::io::stdin()
        .read_line(&mut password)
        .map_err(|e| e.to_string())?;
    let password = password.trim_end_matches(['\r', '\n']).to_owned();
    streaming::save_obs_password(password.clone(), Some(host.clone()), Some(port))?;
    let dir = std::path::Path::new(&args[3]);
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let config = serde_json::to_vec(&streaming::ObsConnection {
        host: host.clone(),
        port,
    })
    .map_err(|e| e.to_string())?;
    std::fs::write(dir.join("obs-connection.json"), config).map_err(|e| e.to_string())?;
    println!("OBS settings saved. Verifying connection.");
    let overview = streaming::obs_overview(port, password, Some(host)).await?;
    println!(
        "OBS authenticated. Recording: {}, streaming: {}",
        overview.recording_active, overview.streaming_active
    );
    Ok(())
}
