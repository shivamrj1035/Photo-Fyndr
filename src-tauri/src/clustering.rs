/// Compute the dot product between two normalized float slices.
/// Since vectors are normalized to unit length, dot product equals cosine similarity.
pub fn cosine_similarity(a: &[f32], b: &[f32]) -> f32 {
    debug_assert_eq!(a.len(), 512);
    debug_assert_eq!(b.len(), 512);
    a.iter().zip(b.iter()).map(|(x, y)| x * y).sum()
}

/// Cosine distance is 1.0 - Cosine Similarity
pub fn cosine_distance(a: &[f32], b: &[f32]) -> f32 {
    1.0 - cosine_similarity(a, b)
}

/// Simple, robust DBSCAN implementation.
/// Takes a list of (face_id, embedding) pairs, eps threshold (max distance), and min_samples.
/// Returns a list of (face_id, cluster_id) pairs.
/// A cluster_id of -1 represents noise, but if min_samples = 1, there is no noise (every face gets a cluster).
pub fn dbscan(
    faces: &[(i32, Vec<f32>)],
    eps: f32,
    min_samples: usize,
) -> Vec<(i32, i32)> {
    let n = faces.len();
    if n == 0 {
        return Vec::new();
    }

    let mut labels = vec![-1; n]; // -1 represents Unclassified
    let mut visited = vec![false; n];
    let mut cluster_counter = 0;

    // Cache neighborhoods to speed up calculations
    // neighborhoods[i] stores the indices of neighbors for faces[i]
    let mut neighborhoods = Vec::with_capacity(n);
    for i in 0..n {
        let mut neighbors = Vec::new();
        for j in 0..n {
            if cosine_distance(&faces[i].1, &faces[j].1) <= eps {
                neighbors.push(j);
            }
        }
        neighborhoods.push(neighbors);
    }

    for i in 0..n {
        if visited[i] {
            continue;
        }
        visited[i] = true;

        let neighbors = &neighborhoods[i];
        if neighbors.len() < min_samples {
            // Label as Noise for now
            labels[i] = -1;
        } else {
            // Start a new cluster
            let cluster_id = cluster_counter;
            cluster_counter += 1;
            
            expand_cluster(
                i,
                neighbors,
                cluster_id,
                &mut labels,
                &mut visited,
                &neighborhoods,
                min_samples,
            );
        }
    }

    // Map the internal indices back to face database IDs
    faces
        .iter()
        .enumerate()
        .map(|(idx, &(face_id, _))| (face_id, labels[idx]))
        .collect()
}

fn expand_cluster(
    start_node: usize,
    neighbors: &[usize],
    cluster_id: i32,
    labels: &mut [i32],
    visited: &mut [bool],
    neighborhoods: &[Vec<usize>],
    min_samples: usize,
) {
    labels[start_node] = cluster_id;

    let mut queue = neighbors.to_vec();
    let mut q_idx = 0;

    while q_idx < queue.len() {
        let current_node = queue[q_idx];
        q_idx += 1;

        if !visited[current_node] {
            visited[current_node] = true;
            let current_neighbors = &neighborhoods[current_node];
            
            if current_neighbors.len() >= min_samples {
                // Add new neighbors to the queue
                for &neighbor in current_neighbors {
                    if !queue.contains(&neighbor) {
                        queue.push(neighbor);
                    }
                }
            }
        }

        if labels[current_node] == -1 {
            labels[current_node] = cluster_id;
        }
    }
}
