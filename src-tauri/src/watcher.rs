use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicBool, Ordering};
use tokio::sync::mpsc;
use crate::db::DbPool;
use crate::indexer::ImageIndexer;
use crate::pipeline::FacePipeline;
use tauri::AppHandle;

pub struct FolderWatcherManager {
    pool: DbPool,
    pipeline: Arc<FacePipeline>,
    pub app_handle: AppHandle,
    watchers: Arc<Mutex<HashMap<PathBuf, RecommendedWatcher>>>,
    event_tx: mpsc::UnboundedSender<PathBuf>,
}

impl FolderWatcherManager {
    pub fn new(pool: DbPool, pipeline: Arc<FacePipeline>, app_handle: AppHandle) -> Self {
        let (event_tx, mut event_rx) = mpsc::unbounded_channel::<PathBuf>();
        
        let pool_clone = pool.clone();
        let pipeline_clone = pipeline.clone();
        let app_handle_clone = app_handle.clone();

        // Spawn a background task to handle newly added files
        tokio::spawn(async move {
            let cancel_flag = Arc::new(AtomicBool::new(false));
            let indexer = ImageIndexer::new(
                pool_clone.clone(),
                pipeline_clone.clone(),
                app_handle_clone.clone(),
                cancel_flag,
            );

            while let Some(file_path) = event_rx.recv().await {
                // Wait briefly for file write to complete
                tokio::time::sleep(std::time::Duration::from_millis(500)).await;

                // Check if file is valid image format
                if let Some(ext) = file_path.extension() {
                    let ext_str = ext.to_string_lossy().to_lowercase();
                    if ["jpg", "jpeg", "png", "webp", "heic", "heif"].contains(&ext_str.as_str()) {
                        // Find folder_id from database based on file path prefix
                        let path_str = file_path.to_string_lossy().to_string();
                        if let Ok(conn) = pool_clone.get() {
                            let folder_info: Result<(i32, String), _> = conn.query_row(
                                "SELECT id, path FROM folders WHERE ? LIKE path || '%'",
                                [path_str],
                                |row| Ok((row.get(0)?, row.get(1)?)),
                            );

                            if let Ok((folder_id, _)) = folder_info {
                                println!("Live watcher: indexing new file {:?}", file_path);
                                // Index the file (this will run detection & extraction)
                                let _ = indexer.scan_folder(folder_id, Path::new(&file_path.parent().unwrap()));
                            }
                        }
                    }
                }
            }
        });

        Self {
            pool,
            pipeline,
            app_handle,
            watchers: Arc::new(Mutex::new(HashMap::new())),
            event_tx,
        }
    }

    /// Start watching a folder
    pub fn watch_folder(&self, path: PathBuf) -> Result<(), Box<dyn std::error::Error>> {
        let mut watchers = self.watchers.lock().unwrap();
        if watchers.contains_key(&path) {
            return Ok(()); // Already watching
        }

        let event_tx = self.event_tx.clone();
        let path_clone = path.clone();

        let mut watcher = RecommendedWatcher::new(
            move |res: Result<Event, notify::Error>| {
                if let Ok(event) = res {
                    // Only process file creation events
                    if let EventKind::Create(_) = event.kind {
                        for path in event.paths {
                            let _ = event_tx.send(path);
                        }
                    }
                }
            },
            notify::Config::default(),
        )?;

        watcher.watch(&path, RecursiveMode::Recursive)?;
        watchers.insert(path_clone, watcher);
        println!("Started watching: {:?}", path);
        Ok(())
    }

    /// Stop watching a folder
    pub fn unwatch_folder(&self, path: &Path) {
        let mut watchers = self.watchers.lock().unwrap();
        if let Some(mut watcher) = watchers.remove(path) {
            let _ = watcher.unwatch(path);
            println!("Stopped watching: {:?}", path);
        }
    }
}
