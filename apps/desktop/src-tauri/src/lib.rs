mod commands;

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            commands::system::get_system_summary,
            commands::games::list_games,
            commands::games::open_library_game,
            commands::games::launch_game_by_id,
            commands::games::get_gamemode_config,
            commands::games::update_gamemode_config,
            commands::performance::get_performance_metrics,
            commands::performance::get_power_profiles,
            commands::performance::set_power_profile,
            commands::performance::reduce_app_memory,
            commands::streaming::get_obs_status,
            commands::streaming::open_obs,
            commands::rooms::host_room,
            commands::rooms::suggested_room_address,
            commands::rooms::room_exchange,
            commands::rooms::make_room_invite,
            commands::rooms::decode_room_invite,
            commands::rooms::read_room_qr,
            commands::rooms::open_steam_chat,
            commands::rooms::list_steam_friends,
            commands::recording::start_recording_file,
            commands::recording::append_recording_file,
            commands::recording::finish_recording_file,
            commands::audio::get_mumble_status,
            commands::audio::launch_mumble,
            commands::audio::list_audio_devices,
            commands::routing::get_current_os,
            commands::routing::request_os_reboot,
        ])
        .run(tauri::generate_context!())
        .expect("error while running GAMING-OCD desktop application");
}
