use crate::db::DbPool;
use crate::pipeline::{FacePipeline, ProcessedFace};
use rusqlite::{params, Connection};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::SystemTime;
use tauri::{AppHandle, Emitter};
use chrono::{DateTime, Local, TimeZone, Utc};

#[derive(serde::Serialize, Clone)]
pub struct ScanProgress {
    pub folder_path: String,
    pub total_files: usize,
    pub processed_files: usize,
    pub current_file: String,
    pub status: String,
}

pub struct ImageIndexer {
    pool: DbPool,
    pipeline: Arc<FacePipeline>,
    app_handle: AppHandle,
    cancel_flag: Arc<AtomicBool>,
}

impl ImageIndexer {
    pub fn new(
        pool: DbPool,
        pipeline: Arc<FacePipeline>,
        app_handle: AppHandle,
        cancel_flag: Arc<AtomicBool>,
    ) -> Self {
        Self {
            pool,
            pipeline,
            app_handle,
            cancel_flag,
        }
    }

    /// Recursively scan and index folders
    pub fn scan_folder(&self, folder_id: i32, folder_path: &Path) -> Result<(), Box<dyn std::error::Error>> {
        // Update folder status to scanning
        {
            let conn = self.pool.get()?;
            conn.execute(
                "UPDATE folders SET status = 'scanning' WHERE id = ?",
                params![folder_id],
            )?;
        }

        self.emit_progress(folder_path, 0, 0, "Scanning files...".to_string());

        // Step 1: Collect all image files recursively
        let mut image_files = Vec::new();
        self.collect_files(folder_path, &mut image_files)?;

        let total_files = image_files.len();
        self.emit_progress(folder_path, total_files, 0, "Indexing starting...".to_string());

        // Step 2: Index files
        let mut processed_files = 0;
        for file_path in &image_files {
            if self.cancel_flag.load(Ordering::Relaxed) {
                // Scan cancelled
                let conn = self.pool.get()?;
                conn.execute(
                    "UPDATE folders SET status = 'idle' WHERE id = ?",
                    params![folder_id],
                )?;
                self.emit_progress(folder_path, total_files, processed_files, "Cancelled".to_string());
                return Ok(());
            }

            let file_name = file_path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned();

            self.emit_progress(
                folder_path,
                total_files,
                processed_files,
                file_name.clone(),
            );

            if let Err(e) = self.index_single_image(folder_id, file_path) {
                eprintln!("Error indexing file {:?}: {}", file_path, e);
            }

            processed_files += 1;
        }

        // Update folder status to idle and set scan time
        {
            let conn = self.pool.get()?;
            let now = Utc::now().to_rfc3339();
            conn.execute(
                "UPDATE folders SET status = 'idle', last_scanned_at = ? WHERE id = ?",
                params![now, folder_id],
            )?;
        }

        self.emit_progress(folder_path, total_files, total_files, "Completed".to_string());

        Ok(())
    }

    fn collect_files(&self, dir: &Path, files: &mut Vec<PathBuf>) -> io::Result<()> {
        if self.cancel_flag.load(Ordering::Relaxed) {
            return Ok(());
        }

        if dir.is_dir() {
            for entry in fs::read_dir(dir)? {
                let entry = entry?;
                let path = entry.path();
                if path.is_dir() {
                    self.collect_files(&path, files)?;
                } else if path.is_file() {
                    if let Some(ext) = path.extension() {
                        let ext_str = ext.to_string_lossy().to_lowercase();
                        if ext_str == "jpg" || ext_str == "jpeg" || ext_str == "png" || ext_str == "webp" {
                            files.push(path);
                        } else if ext_str == "heic" || ext_str == "heif" {
                            // HEIC files supported on macOS natively, windows needs extension but we collect it for indexing
                            files.push(path);
                        }
                    }
                }
            }
        }
        Ok(())
    }

    fn index_single_image(&self, folder_id: i32, file_path: &Path) -> Result<(), Box<dyn std::error::Error>> {
        let mut conn = self.pool.get()?;
        let path_str = file_path.to_string_lossy().to_string();

        // Check if image is already indexed and check modified time
        let metadata = fs::metadata(file_path)?;
        let file_size = metadata.len() as i64;
        let modified_time = metadata.modified()?;
        
        let modified_date: DateTime<Local> = modified_time.into();
        let modified_str = modified_date.to_rfc3339();

        let existing = {
            let mut stmt = conn.prepare("SELECT id, modified_at, hash FROM images WHERE path = ?")?;
            stmt.query_row(
                params![path_str],
                |row| Ok((row.get::<_, i32>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?)),
            ).ok()
        };

        if let Some((img_id, existing_mod, _existing_hash)) = existing {
            if existing_mod == modified_str {
                // File unchanged, skip
                return Ok(());
            }
            // File changed, delete old face references and update
            conn.execute("DELETE FROM faces WHERE image_id = ?", params![img_id])?;
            conn.execute("DELETE FROM images WHERE id = ?", params![img_id])?;
        }

        // Calculate file hash
        let hash = calculate_file_hash(file_path)?;

        // Check if another image with the same hash exists
        // (If yes, we can copy the face detections and skip AI execution!)
        let duplicate_id = {
            let mut stmt_hash = conn.prepare("SELECT id FROM images WHERE hash = ? LIMIT 1")?;
            stmt_hash.query_row(params![hash], |row| row.get::<_, i32>(0)).ok()
        };

        let tx = conn.transaction()?;

        // Get dimensions
        let (width, height) = match image::image_dimensions(file_path) {
            Ok((w, h)) => (w as i32, h as i32),
            Err(_) => (0, 0), // fallback for HEIC or failed formats
        };

        // Insert new image
        tx.execute(
            "INSERT INTO images (folder_id, path, hash, file_size, modified_at, capture_date, width, height) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            params![
                folder_id,
                path_str,
                hash,
                file_size,
                modified_str,
                modified_str, // Use modified time as capture date fallback
                width,
                height
            ],
        )?;
        let new_img_id = tx.last_insert_rowid() as i32;

        if let Some(dup_id) = duplicate_id {
            // Duplicate optimization: clone face metadata from matching hash
            let mut stmt_faces = tx.prepare(
                "SELECT box_x, box_y, box_width, box_height, landmarks, embedding, person_id, thumbnail_path, score 
                 FROM faces WHERE image_id = ?"
            )?;
            let face_rows = stmt_faces.query_map(params![dup_id], |row| {
                Ok((
                    row.get::<_, f64>(0)?,
                    row.get::<_, f64>(1)?,
                    row.get::<_, f64>(2)?,
                    row.get::<_, f64>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, Vec<u8>>(5)?,
                    row.get::<_, Option<i32>>(6)?,
                    row.get::<_, String>(7)?,
                    row.get::<_, f64>(8)?,
                ))
            })?;

            for face in face_rows {
                let (box_x, box_y, box_w, box_h, landmarks, embedding, person_id, thumb, score) = face?;
                tx.execute(
                    "INSERT INTO faces (image_id, box_x, box_y, box_width, box_height, landmarks, embedding, person_id, thumbnail_path, score) 
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    params![new_img_id, box_x, box_y, box_w, box_h, landmarks, embedding, person_id, thumb, score],
                )?;
            }
        } else {
            // Run AI Face Pipeline
            if width > 0 && height > 0 {
                let faces = self.pipeline.process_image(file_path)?;
                for face in faces {
                    // Convert landmarks coordinates to JSON string
                    let landmarks_json = serde_json::to_string(&face.landmarks)?;
                    // Convert embedding Vec<f32> to binary BLOB (512 floats * 4 bytes = 2048 bytes)
                    let embedding_blob = f32_vec_to_u8_vec(&face.embedding);

                    tx.execute(
                        "INSERT INTO faces (image_id, box_x, box_y, box_width, box_height, landmarks, embedding, thumbnail_path, score) 
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                        params![
                            new_img_id,
                            face.box_x as f64,
                            face.box_y as f64,
                            face.box_width as f64,
                            face.box_height as f64,
                            landmarks_json,
                            embedding_blob,
                            face.thumbnail_path.to_string_lossy().to_string(),
                            face.score as f64
                        ],
                    )?;
                }
            }
        }

        tx.commit()?;
        Ok(())
    }

    fn emit_progress(&self, folder_path: &Path, total: usize, processed: usize, current: String) {
        let payload = ScanProgress {
            folder_path: folder_path.to_string_lossy().to_string(),
            total_files: total,
            processed_files: processed,
            current_file: current.clone(),
            status: if total == 0 {
                "Idle".to_string()
            } else if processed == total {
                "Completed".to_string()
            } else {
                "Scanning".to_string()
            },
        };
        let _ = self.app_handle.emit("scan-progress", payload);
    }
}

fn calculate_file_hash(path: &Path) -> io::Result<String> {
    let mut file = File::open(path)?;
    let mut hasher = Sha256::new();
    let mut buffer = [0; 8192];
    
    loop {
        let count = file.read(&mut buffer)?;
        if count == 0 {
            break;
        }
        hasher.update(&buffer[..count]);
    }
    
    Ok(format!("{:x}", hasher.finalize()))
}

fn f32_vec_to_u8_vec(v: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(v.len() * 4);
    for &val in v {
        bytes.extend_from_slice(&val.to_ne_bytes());
    }
    bytes
}

pub fn u8_vec_to_f32_vec(v: &[u8]) -> Vec<f32> {
    let mut floats = Vec::with_capacity(v.len() / 4);
    for chunk in v.chunks_exact(4) {
        let mut bytes = [0u8; 4];
        bytes.copy_from_slice(chunk);
        floats.push(f32::from_ne_bytes(bytes));
    }
    floats
}
