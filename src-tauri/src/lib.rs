pub mod db;
pub mod indexer;
pub mod watcher;
pub mod pipeline;
pub mod clustering;
pub mod search;
pub mod commands;

use std::sync::Arc;
use std::sync::atomic::AtomicBool;
use std::path::PathBuf;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            // Locate App Data Directory (platform specific local app data)
            let app_data_dir = app.path().app_data_dir().unwrap_or_else(|_| {
                dirs::data_local_dir()
                    .unwrap_or_else(|| PathBuf::from("."))
                    .join("FaceOrganizer")
            });

            println!("App data directory: {:?}", app_data_dir);

            // Initialize database connection pool and run migrations
            let pool = db::init_db(app_data_dir.clone())
                .expect("Failed to initialize SQLite database");

            // Initialize local AI inference pipeline (downloads models if not present)
            let pipeline = Arc::new(
                pipeline::FacePipeline::init(&app_data_dir)
                    .expect("Failed to initialize face processing pipeline")
            );

            // Initialize live folder watcher manager
            let watcher_manager = watcher::FolderWatcherManager::new(
                pool.clone(),
                pipeline.clone(),
                app.handle().clone(),
            );

            // Restore watches for folders already saved in the database
            if let Ok(conn) = pool.get() {
                if let Ok(mut stmt) = conn.prepare("SELECT path FROM folders") {
                    if let Ok(rows) = stmt.query_map([], |row| row.get::<_, String>(0)) {
                        for row in rows {
                            if let Ok(path_str) = row {
                                let _ = watcher_manager.watch_folder(PathBuf::from(path_str));
                            }
                        }
                    }
                }
            }

            // Register global application state inside Tauri container
            app.manage(commands::AppState {
                pool,
                pipeline,
                watcher_manager,
                cancel_flag: Arc::new(AtomicBool::new(false)),
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::select_directory,
            commands::get_dashboard_stats,
            commands::get_folders,
            commands::add_folder,
            commands::remove_folder,
            commands::cancel_scan,
            commands::get_people,
            commands::get_person_timeline,
            commands::rename_person,
            commands::merge_people,
            commands::run_clustering_manually,
            commands::search_photos,
            commands::get_exact_duplicates,
            commands::get_burst_photos,
            commands::delete_photo,
            commands::export_person,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
