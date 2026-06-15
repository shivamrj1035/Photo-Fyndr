use rusqlite::{params, Connection, Result};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Debug, Clone)]
pub struct SearchFilters {
    pub person_name: Option<String>,
    pub folder_id: Option<i32>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub face_count_min: Option<i32>,
    pub face_count_max: Option<i32>,
    pub file_type: Option<String>,
}

#[derive(Serialize, Debug, Clone)]
pub struct ImageSearchResult {
    pub id: i32,
    pub path: String,
    pub folder_id: i32,
    pub hash: String,
    pub file_size: i64,
    pub capture_date: String,
    pub width: i32,
    pub height: i32,
    pub face_count: i32,
}

#[derive(Serialize, Debug, Clone)]
pub struct DuplicateGroup {
    pub hash: String,
    pub images: Vec<ImageSearchResult>,
}

#[derive(Serialize, Debug, Clone)]
pub struct BurstGroup {
    pub key_time: String,
    pub images: Vec<ImageSearchResult>,
}

/// Advanced Search Query Builder
pub fn search_images(conn: &Connection, filters: SearchFilters) -> Result<Vec<ImageSearchResult>> {
    let mut query = String::from(
        "SELECT i.id, i.path, i.folder_id, i.hash, i.file_size, i.capture_date, i.width, i.height,
         (SELECT COUNT(*) FROM faces f WHERE f.image_id = i.id) as face_count
         FROM images i"
    );

    let mut conditions = Vec::new();
    let mut params_vec: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();

    // 1. Filter by Person Name (JOIN with faces and people tables)
    if let Some(ref name) = filters.person_name {
        query.push_str(" JOIN faces f ON f.image_id = i.id JOIN people p ON f.person_id = p.id");
        conditions.push("p.name LIKE ?");
        params_vec.push(Box::new(format!("%{}%", name)));
    }

    // 2. Filter by Folder
    if let Some(folder_id) = filters.folder_id {
        conditions.push("i.folder_id = ?");
        params_vec.push(Box::new(folder_id));
    }

    // 3. Filter by Date Range
    if let Some(ref start) = filters.start_date {
        conditions.push("i.capture_date >= ?");
        params_vec.push(Box::new(start.clone()));
    }
    if let Some(ref end) = filters.end_date {
        conditions.push("i.capture_date <= ?");
        params_vec.push(Box::new(end.clone()));
    }

    // 4. Filter by File Type
    if let Some(ref ext) = filters.file_type {
        conditions.push("i.path LIKE ?");
        params_vec.push(Box::new(format!("%.{}", ext)));
    }

    // Apply conditions
    if !conditions.is_empty() {
        query.push_str(" WHERE ");
        query.push_str(&conditions.join(" AND "));
    }

    // 5. Filter by Face Count (done with HAVING after GROUP BY, or as subquery filter)
    if filters.face_count_min.is_some() || filters.face_count_max.is_some() {
        let mut face_conds = Vec::new();
        if let Some(min) = filters.face_count_min {
            face_conds.push(format!("face_count >= {}", min));
        }
        if let Some(max) = filters.face_count_max {
            face_conds.push(format!("face_count <= {}", max));
        }
        
        // Wrap query in a outer query to filter on calculated face_count
        let wrapped_query = format!(
            "SELECT * FROM ({}) WHERE {}",
            query,
            face_conds.join(" AND ")
        );
        query = wrapped_query;
    }

    // Order by capture date newest first
    query.push_str(" ORDER BY capture_date DESC");

    let mut stmt = conn.prepare(&query)?;
    
    // Convert Vec<Box<ToSql>> to &[&ToSql]
    let ref_params: Vec<&dyn rusqlite::ToSql> = params_vec.iter().map(|b| b.as_ref()).collect();

    let rows = stmt.query_map(&ref_params[..], |row| {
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
    })?;

    let mut results = Vec::new();
    for row in rows {
        results.push(row?);
    }
    
    Ok(results)
}

/// Find Exact Duplicates based on SHA-256 hash
pub fn find_exact_duplicates(conn: &Connection) -> Result<Vec<DuplicateGroup>> {
    // Find hashes that appear more than once
    let query = "
        SELECT i.id, i.path, i.folder_id, i.hash, i.file_size, i.capture_date, i.width, i.height,
        (SELECT COUNT(*) FROM faces f WHERE f.image_id = i.id) as face_count
        FROM images i
        WHERE i.hash IN (SELECT hash FROM images GROUP BY hash HAVING COUNT(*) > 1)
        ORDER BY i.hash, i.id;
    ";

    let mut stmt = conn.prepare(query)?;
    let rows = stmt.query_map([], |row| {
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
    })?;

    let mut groups: Vec<DuplicateGroup> = Vec::new();
    for row in rows {
        let img = row?;
        
        // Find if group already exists for this hash
        if let Some(group) = groups.iter_mut().find(|g| g.hash == img.hash) {
            group.images.push(img);
        } else {
            groups.push(DuplicateGroup {
                hash: img.hash.clone(),
                images: vec![img],
            });
        }
    }

    Ok(groups)
}

/// Find Near-Duplicate Burst Photos (taken within 3 seconds of each other in the same folder)
pub fn find_burst_photos(conn: &Connection) -> Result<Vec<BurstGroup>> {
    // Find photos whose capture date differs by <= 3 seconds from another photo in the same folder
    let query = "
        SELECT a.id, a.path, a.folder_id, a.hash, a.file_size, a.capture_date, a.width, a.height,
        (SELECT COUNT(*) FROM faces f WHERE f.image_id = a.id) as face_count
        FROM images a
        WHERE EXISTS (
            SELECT 1 FROM images b 
            WHERE b.folder_id = a.folder_id 
              AND b.id != a.id
              -- Convert to seconds and check difference <= 3
              AND ABS(strftime('%s', a.capture_date) - strftime('%s', b.capture_date)) <= 3
        )
        ORDER BY a.folder_id, a.capture_date;
    ";

    let mut stmt = conn.prepare(query)?;
    let rows = stmt.query_map([], |row| {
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
    })?;

    let mut groups: Vec<BurstGroup> = Vec::new();
    let mut current_images: Vec<ImageSearchResult> = Vec::new();
    let mut last_time: Option<i64> = None;
    let mut last_folder: Option<i32> = None;

    for row in rows {
        let img = row?;
        let time_sec = chrono::DateTime::parse_from_rfc3339(&img.capture_date)
            .map(|dt| dt.timestamp())
            .unwrap_or(0);

        let is_new_group = match (last_time, last_folder) {
            (Some(lt), Some(lf)) => lf != img.folder_id || (time_sec - lt).abs() > 3,
            _ => true,
        };

        if is_new_group {
            if current_images.len() >= 2 {
                let key_time = current_images[0].capture_date.clone();
                groups.push(BurstGroup {
                    key_time,
                    images: current_images.clone(),
                });
            }
            current_images.clear();
        }

        current_images.push(img.clone());
        last_time = Some(time_sec);
        last_folder = Some(img.folder_id);
    }

    // Push the final group
    if current_images.len() >= 2 {
        let key_time = current_images[0].capture_date.clone();
        groups.push(BurstGroup {
            key_time,
            images: current_images,
        });
    }

    Ok(groups)
}
