mod app_menu;
mod backup;
mod connections;
mod output;
mod secrets;
mod ssh;
mod ssh_config;
mod windows;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_process::init())
        .manage(ssh::SshState::default())
        .manage(ssh::TunnelState::default())
        .manage(ssh::SftpState::default())
        .manage(ssh::EditState::default())
        .setup(|app| {
            #[cfg(desktop)]
            app.handle()
                .plugin(tauri_plugin_updater::Builder::new().build())?;
            #[cfg(target_os = "macos")]
            {
                app_menu::install(app.handle(), "en")?;
                windows::open_main(app.handle())?;
            }
            if let Ok(root) = ssh::edit::edits_root(app.handle()) {
                ssh::edit::clean_stale_edits(&root);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_menu::set_menu_locale,
            windows::open_settings_window,
            connections::load_connections,
            connections::save_connections,
            ssh_config::import_ssh_config,
            ssh_config::list_private_keys,
            backup::write_backup,
            backup::read_backup,
            output::write_output,
            output::append_output,
            ssh::session::ssh_connect,
            ssh::session::ssh_write,
            ssh::session::ssh_resize,
            ssh::session::ssh_close,
            ssh::session::ssh_answer_host_key,
            ssh::session::ssh_answer_auth_prompt,
            ssh::tunnels::tunnel_start,
            ssh::tunnels::tunnel_stop,
            ssh::sftp::sftp_home,
            ssh::sftp::sftp_list,
            ssh::sftp::sftp_create_dir,
            ssh::sftp::sftp_rename,
            ssh::sftp::sftp_delete,
            ssh::sftp::sftp_upload,
            ssh::sftp::sftp_download,
            ssh::sftp::sftp_cancel,
            ssh::edit::sftp_edit_open,
            ssh::edit::sftp_edit_resolve,
            ssh::edit::sftp_edit_stop
        ])
        .run(tauri::generate_context!())
        .expect("failed to start SSHelf");
}
