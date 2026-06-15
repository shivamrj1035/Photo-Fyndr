use crate::db::DbPool;
use crate::pipeline::{FacePipeline, ProcessedFace};
use crate::watcher::FolderWatcherManager;
use crate::indexer::ImageIndexer;
use crate::clustering::{dbscan, cosine_distance};
use crate::search::{self, SearchFilters, ImageSearchResult, DuplicateGroup, BurstGroup};

use rusqlite::{params, Connection};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::fs;
use serde::{Serialize, Deserialize};
use tauri::State;

pub struct AppState {
    pub pool: DbPool,
    pub pipeline: Arc<FacePipeline>,
    pub watcher_manager: FolderWatcherManager,
    pub cancel_flag: Arc<AtomicBool>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Folder {
    pub id: i32,
    pub path: String,
    pub added_at: String,
    pub last_scanned_at: Option<String>,
    pub status: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct Person {
    pub id: i32,
    pub name: Option<String>,
    pub cover_face_id: Option<i32>,
    pub cover_thumbnail_path: Option<String>,
    pub photo_count: i32,
    pub last_seen: String,
}

#[derive(Serialize, Clone, Debug)]
pub struct DashboardStats {
    pub total_folders: i32,
    pub total_images: i32,
    pub total_faces: i32,
    pub total_people: i32,
    pub unidentified_faces: i32,
    pub duplicate_groups: i32,
}

// ----------------------------------------------------
// 1. System & Dialog Commands
// ----------------------------------------------------

#[tauri::command]
pub async fn select_directory() -> Result<Option<String>, String> {
    let result = rfd::FileDialog::new().pick_folder();
    match result {
        Some(path_buf) => Ok(Some(path_buf.to_string_lossy().to_string())),
        None => Ok(None),
    }
}

#[tauri::command]
pub async fn get_dashboard_stats(state: State<'_, AppState>) -> Result<DashboardStats, String> {
    let conn = state.pool.get().map_err(|e| e.to_string())?;

    let total_folders: i32 = conn.query_row("SELECT COUNT(*) FROM folders", [], |row| row.get(0)).unwrap_or(0);
    let total_images: i32 = conn.query_row("SELECT COUNT(*) FROM images", [], |row| row.get(0)).unwrap_or(0);
    let total_faces: i32 = conn.query_row("SELECT COUNT(*) FROM faces", [], |row| row.get(0)).unwrap_or(0);
    let total_people: i32 = conn.query_row("SELECT COUNT(*) FROM people", [], |row| row.get(0)).unwrap_or(0);
    let unidentified_faces: i32 = conn.query_row("SELECT COUNT(*) FROM faces WHERE person_id IS NULL", [], |row| row.get(0)).unwrap_or(0);
    
    // Calculate duplicate groups count
    let duplicate_groups: i32 = conn.query_row(
        "SELECT COUNT(DISTINCT hash) FROM images GROUP BY hash HAVING COUNT(*) > 1",
        [],
        |row| row.get(0),
    ).unwrap_or(0);

    Ok(DashboardStats {
        total_folders,
        total_images,
        total_faces,
        total_people,
        unidentified_faces,
        duplicate_groups,
    })
}

// ----------------------------------------------------
// 2. Folder Scanning Commands
// ----------------------------------------------------

#[tauri::command]
pub async fn get_folders(state: State<'_, AppState>) -> Result<Vec<Folder>, String> {
    let conn = state.pool.get().map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare("SELECT id, path, added_at, last_scanned_at, status FROM folders ORDER BY id")
        .map_err(|e| e.to_string())?;
    
    let rows = stmt.query_map([], |row| {
        Ok(Folder {
            id: row.get(0)?,
            path: row.get(1)?,
            added_at: row.get(2)?,
            last_scanned_at: row.get(3)?,
            status: row.get(4)?,
        })
    }).map_err(|e| e.to_string())?;

    let mut folders = Vec::new();
    for row in rows {
        folders.push(row.map_err(|e| e.to_string())?);
    }
    Ok(folders)
}

#[tauri::command]
pub async fn add_folder(state: State<'_, AppState>, path: String) -> Result<Folder, String> {
    let conn = state.pool.get().map_err(|e| e.to_string())?;
    
    // Check if duplicate path
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM folders WHERE path = ?)",
        params![path],
        |row| row.get(0),
    ).unwrap_or(false);

    if exists {
        return Err("Folder is already added.".to_string());
    }

    conn.execute(
        "INSERT INTO folders (path, status) VALUES (?, 'idle')",
        params![path],
    ).map_err(|e| e.to_string())?;

    let folder_id = conn.last_insert_rowid() as i32;

    let folder = conn.query_row(
        "SELECT id, path, added_at, last_scanned_at, status FROM folders WHERE id = ?",
        params![folder_id],
        |row| Ok(Folder {
            id: row.get(0)?,
            path: row.get(1)?,
            added_at: row.get(2)?,
            last_scanned_at: row.get(3)?,
            status: row.get(4)?,
        }),
    ).map_err(|e| e.to_string())?;

    // Setup active filesystem watch
    let _ = state.watcher_manager.watch_folder(PathBuf::from(&path));

    // Start background scan async
    let state_clone = state.pool.clone();
    let pipe_clone = state.pipeline.clone();
    let app_handle = state.watcher_manager.app_handle.clone();
    let cancel_flag = state.cancel_flag.clone();
    let path_buf = PathBuf::from(path);

    tokio::spawn(async move {
        cancel_flag.store(false, Ordering::Relaxed);
        let indexer = ImageIndexer::new(state_clone, pipe_clone, app_handle, cancel_flag);
        if let Err(e) = indexer.scan_folder(folder_id, &path_buf) {
            eprintln!("Background scan failed: {}", e);
        }
    });

    Ok(folder)
}

#[tauri::command]
pub async fn remove_folder(state: State<'_, AppState>, id: i32) -> Result<(), String> {
    let conn = state.pool.get().map_err(|e| e.to_string())?;
    
    let path_str: String = conn.query_row(
        "SELECT path FROM folders WHERE id = ?",
        params![id],
        |row| row.get(0),
    ).map_err(|e| e.to_string())?;

    // Unwatch the filesystem
    state.watcher_manager.unwatch_folder(Path::new(&path_str));

    // Cascade deletes automatically thanks to SQLite ON DELETE CASCADE
    conn.execute("DELETE FROM folders WHERE id = ?", params![id]).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn cancel_scan(state: State<'_, AppState>) -> Result<(), String> {
    state.cancel_flag.store(true, Ordering::Relaxed);
    Ok(())
}

// ----------------------------------------------------
// 3. Face Gallery & Clustering Commands
// ----------------------------------------------------

#[tauri::command]
pub async fn get_people(state: State<'_, AppState>) -> Result<Vec<Person>, String> {
    let conn = state.pool.get().map_err(|e| e.to_string())?;
    
    // Query people clusters with covers, photo counts, and last seen date
    let query = "
        SELECT p.id, p.name, p.cover_face_id, f.thumbnail_path,
        COUNT(DISTINCT i.id) as photo_count,
        MAX(i.capture_date) as last_seen
        FROM people p
        JOIN faces f ON f.person_id = p.id
        JOIN images i ON f.image_id = i.id
        GROUP BY p.id
        ORDER BY photo_count DESC, p.id;
    ";

    let mut stmt = conn.prepare(query).map_err(|e| e.to_string())?;
    let rows = stmt.query_map([], |row| {
        Ok(Person {
            id: row.get(0)?,
            name: row.get(1)?,
            cover_face_id: row.get(2)?,
            cover_thumbnail_path: row.get(3)?,
            photo_count: row.get(4)?,
            last_seen: row.get(5)?,
        })
    }).map_err(|e| e.to_string())?;

    let mut people = Vec::new();
    for row in rows {
        people.push(row.map_err(|e| e.to_string())?);
    }
    Ok(people)
}

#[tauri::command]
pub async fn get_person_timeline(
    state: State<'_, AppState>,
    person_id: i32,
    sort_order: String, // "newest", "oldest"
) -> Result<Vec<ImageSearchResult>, String> {
    let conn = state.pool.get().map_err(|e| e.to_string())?;
    
    let order_clause = if sort_order.to_lowercase() == "oldest" {
        "ORDER BY i.capture_date ASC"
    } else {
        "ORDER BY i.capture_date DESC"
    };

    let query = format!("
        SELECT i.id, i.path, i.folder_id, i.hash, i.file_size, i.capture_date, i.width, i.height,
        (SELECT COUNT(*) FROM faces WHERE image_id = i.id) as face_count
        FROM images i
        JOIN faces f ON f.image_id = i.id
        WHERE f.person_id = ?
        GROUP BY i.id
        {}
    ", order_clause);

    let mut stmt = conn.prepare(&query).map_err(|e| e.to_string())?;
    let rows = stmt.query_map(params![person_id], |row| {
        Ok(ImageSearchResult {
            id: row.get(0)?,
            path: row.get(1)?,
            folder_id: row.get(2)?,
            hash: row.get(3)?,
            file_size: row.get(4)?,
            capture_date: row.get(5)?,
            width: row.get(6)?,
            height: row.get(7)?,
            face_count: row.get(8)?,
        })
    }).map_err(|e| e.to_string())?;

    let mut results = Vec::new();
    for row in rows {
        results.push(row.map_err(|e| e.to_string())?);
    }
    Ok(results)
}

#[tauri::command]
pub async fn rename_person(state: State<'_, AppState>, id: i32, name: String) -> Result<(), String> {
    let conn = state.pool.get().map_err(|e| e.to_string())?;
    let name_val = if name.trim().is_empty() { None } else { Some(name.trim()) };
    
    conn.execute(
        "UPDATE people SET name = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
        params![name_val, id],
    ).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn merge_people(state: State<'_, AppState>, target_id: i32, merge_id: i32) -> Result<(), String> {
    let mut conn = state.pool.get().map_err(|e| e.to_string())?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // Update all faces pointing to merge_id to target_id
    tx.execute(
        "UPDATE faces SET person_id = ? WHERE person_id = ?",
        params![target_id, merge_id],
    ).map_err(|e| e.to_string())?;

    // Delete the merged person
    tx.execute("DELETE FROM people WHERE id = ?", params![merge_id]).map_err(|e| e.to_string())?;

    tx.commit().map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn run_clustering_manually(state: State<'_, AppState>, eps: f32) -> Result<String, String> {
    let mut conn = state.pool.get().map_err(|e| e.to_string())?;
    
    // 1. Fetch all faces and their embeddings
    let faces = {
        let mut stmt = conn.prepare("SELECT id, embedding FROM faces").map_err(|e| e.to_string())?;
        let rows = stmt.query_map([], |row| {
            Ok((row.get::<_, i32>(0)?, row.get::<_, Vec<u8>>(1)?))
        }).map_err(|e| e.to_string())?;

        let mut faces_vec = Vec::new();
        for row in rows {
            let (id, blob) = row.map_err(|e| e.to_string())?;
            let floats = crate::indexer::u8_vec_to_f32_vec(&blob);
            faces_vec.push((id, floats));
        }
        faces_vec
    };

    if faces.is_empty() {
        return Ok("No faces found to cluster.".to_string());
    }

    // 2. Run DBSCAN clustering (min_samples = 1 to group everything)
    let cluster_results = dbscan(&faces, eps, 1);

    // 3. Update DB in a single transaction
    let tx = conn.transaction().map_err(|e| e.to_string())?;

    // Clear old people clusters
    tx.execute("DELETE FROM people", []).map_err(|e| e.to_string())?;

    // Group face IDs by cluster labels
    let mut clusters: std::collections::HashMap<i32, Vec<i32>> = std::collections::HashMap::new();
    for (face_id, label) in cluster_results {
        clusters.entry(label).or_default().push(face_id);
    }

    // Insert new people and assign faces
    for (label, face_ids) in clusters {
        if label == -1 {
            continue; // Skip noise, although with min_samples=1 it shouldn't happen
        }

        // Insert new person
        tx.execute(
            "INSERT INTO people (name) VALUES (NULL)",
            [],
        ).map_err(|e| e.to_string())?;
        let person_id = tx.last_insert_rowid() as i32;

        // Update faces
        for face_id in &face_ids {
            tx.execute(
                "UPDATE faces SET person_id = ? WHERE id = ?",
                params![person_id, face_id],
            ).map_err(|e| e.to_string())?;
        }

        // Set cover face ID to the one with the highest confidence detector score
        let best_face_id: i32 = tx.query_row(
            "SELECT id FROM faces WHERE person_id = ? ORDER BY score DESC LIMIT 1",
            params![person_id],
            |row| row.get(0),
        ).map_err(|e| e.to_string())?;

        tx.execute(
            "UPDATE people SET cover_face_id = ? WHERE id = ?",
            params![best_face_id, person_id],
        ).map_err(|e| e.to_string())?;
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok("Face clustering completed successfully.".to_string())
}

// ----------------------------------------------------
// 4. Advanced Search & Duplicates Commands
// ----------------------------------------------------

#[tauri::command]
pub async fn search_photos(state: State<'_, AppState>, filters: SearchFilters) -> Result<Vec<ImageResult>, String> {
    let conn = state.pool.get().map_err(|e| e.to_string())?;
    let search_results = search::search_images(&conn, filters).map_err(|e| e.to_string())?;
    
    // Map ImageSearchResult to ImageResult (adding standard clickable file schema)
    let results = search_results.into_iter().map(|img| {
        ImageResult {
            id: img.id,
            path: img.path,
            hash: img.hash,
            file_size: img.file_size,
            capture_date: img.capture_date,
            width: img.width,
            height: img.height,
            face_count: img.face_count,
        }
    }).collect();

    Ok(results)
}

#[derive(Serialize, Clone)]
pub struct ImageResult {
    pub id: i32,
    pub path: String,
    pub hash: String,
    pub file_size: i64,
    pub capture_date: String,
    pub width: i32,
    pub height: i32,
    pub face_count: i32,
}

#[tauri::command]
pub async fn get_exact_duplicates(state: State<'_, AppState>) -> Result<Vec<DuplicateGroup>, String> {
    let conn = state.pool.get().map_err(|e| e.to_string())?;
    search::find_exact_duplicates(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_burst_photos(state: State<'_, AppState>) -> Result<Vec<BurstGroup>, String> {
    let conn = state.pool.get().map_err(|e| e.to_string())?;
    search::find_burst_photos(&conn).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_photo(state: State<'_, AppState>, id: i32) -> Result<(), String> {
    let conn = state.pool.get().map_err(|e| e.to_string())?;
    
    let path_str: String = conn.query_row(
        "SELECT path FROM images WHERE id = ?",
        params![id],
        |row| row.get(0),
    ).map_err(|e| e.to_string())?;

    let file_path = Path::new(&path_str);
    if file_path.exists() {
        // Move to Recycle Bin or Delete physically from disk
        fs::remove_file(file_path).map_err(|e| format!("Failed to delete file from disk: {}", e))?;
    }

    // Cascade deletes will clean up the database records for this image (including its faces)
    conn.execute("DELETE FROM images WHERE id = ?", params![id]).map_err(|e| e.to_string())?;
    Ok(())
}

// ----------------------------------------------------
// 5. Export Commands
// ----------------------------------------------------

#[tauri::command]
pub async fn export_person(
    state: State<'_, AppState>,
    person_id: i32,
    dest_dir: String,
) -> Result<String, String> {
    let conn = state.pool.get().map_err(|e| e.to_string())?;
    let dest_path = Path::new(&dest_dir);
    if !dest_path.exists() {
        fs::create_dir_all(dest_path).map_err(|e| format!("Failed to create destination folder: {}", e))?;
    }

    // Query all images for this person
    let mut stmt = conn.prepare("
        SELECT DISTINCT i.path FROM images i
        JOIN faces f ON f.image_id = i.id
        WHERE f.person_id = ?
    ").map_err(|e| e.to_string())?;
    
    let rows = stmt.query_map(params![person_id], |row| row.get::<_, String>(0))
        .map_err(|e| e.to_string())?;

    let mut copied_count = 0;
    let mut fail_count = 0;

    for row in rows {
        let src_path_str = row.map_err(|e| e.to_string())?;
        let src_path = Path::new(&src_path_str);
        if src_path.exists() {
            if let Some(file_name) = src_path.file_name() {
                let target_file = dest_path.join(file_name);
                match fs::copy(src_path, target_file) {
                    Ok(_) => copied_count += 1,
                    Err(_) => fail_count += 1,
                }
            }
        }
    }

    Ok(format!("Successfully exported {} photos. Fails: {}.", copied_count, fail_count))
}
