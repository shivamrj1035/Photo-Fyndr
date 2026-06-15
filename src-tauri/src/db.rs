use rusqlite::{params, Connection, Result};
use r2d2::Pool;
use r2d2_sqlite::SqliteConnectionManager;
use std::path::PathBuf;
use std::fs;

pub type DbPool = Pool<SqliteConnectionManager>;

pub fn init_db(app_data_dir: PathBuf) -> Result<DbPool> {
    // Ensure the directories exist
    fs::create_dir_all(&app_data_dir).map_err(|e| {
        rusqlite::Error::ToSqlConversionFailure(Box::new(e))
    })?;

    let db_path = app_data_dir.join("photo_organizer.db");
    
    // Set up connection manager and configure pool
    let manager = SqliteConnectionManager::file(&db_path);
    let pool = Pool::builder()
        .max_size(10) // Allow up to 10 concurrent connections
        .build(manager)
        .map_err(|e| rusqlite::Error::ToSqlConversionFailure(Box::new(e)))?;

    // Perform migrations / schema setup on a test connection
    let mut conn = pool.get().map_err(|e| {
        rusqlite::Error::ToSqlConversionFailure(Box::new(e))
    })?;
    
    setup_schema(&mut conn)?;

    Ok(pool)
}

fn setup_schema(conn: &mut Connection) -> Result<()> {
    // Enable Write-Ahead Logging for concurrency and foreign key constraints
    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA foreign_keys = ON;
         PRAGMA synchronous = NORMAL;"
    )?;

    // Create Tables
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS folders (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            path TEXT UNIQUE NOT NULL,
            added_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            last_scanned_at DATETIME,
            status TEXT NOT NULL DEFAULT 'idle'
         );

         CREATE TABLE IF NOT EXISTS images (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            folder_id INTEGER NOT NULL REFERENCES folders(id) ON DELETE CASCADE,
            path TEXT UNIQUE NOT NULL,
            hash TEXT NOT NULL,
            file_size INTEGER NOT NULL,
            modified_at DATETIME NOT NULL,
            capture_date DATETIME,
            width INTEGER NOT NULL,
            height INTEGER NOT NULL,
            metadata TEXT,
            indexed_at DATETIME DEFAULT CURRENT_TIMESTAMP
         );

         CREATE TABLE IF NOT EXISTS people (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT, -- NULL means unnamed
            cover_face_id INTEGER, -- Reference to faces(id) set later
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
         );

         CREATE TABLE IF NOT EXISTS faces (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            image_id INTEGER NOT NULL REFERENCES images(id) ON DELETE CASCADE,
            box_x REAL NOT NULL,
            box_y REAL NOT NULL,
            box_width REAL NOT NULL,
            box_height REAL NOT NULL,
            landmarks TEXT NOT NULL, -- JSON coordinate list
            embedding BLOB NOT NULL, -- 512 float32 embedding
            person_id INTEGER REFERENCES people(id) ON DELETE SET NULL,
            thumbnail_path TEXT NOT NULL,
            score REAL NOT NULL
         );"
    )?;

    // Create foreign key reference for people(cover_face_id) to faces(id) after tables exist
    // SQLite allows circular references but we don't strictly enforce ON DELETE RESTRICT on it to avoid complex deletions.
    
    // Create indices to speed up queries
    conn.execute_batch(
        "CREATE INDEX IF NOT EXISTS idx_images_folder ON images(folder_id);
         CREATE INDEX IF NOT EXISTS idx_images_hash ON images(hash);
         CREATE INDEX IF NOT EXISTS idx_faces_image ON faces(image_id);
         CREATE INDEX IF NOT EXISTS idx_faces_person ON faces(person_id);
         CREATE INDEX IF NOT EXISTS idx_people_name ON people(name) WHERE name IS NOT NULL;"
    )?;

    Ok(())
}
