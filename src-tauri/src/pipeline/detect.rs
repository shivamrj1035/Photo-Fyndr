use ort::session::Session;
use ort::value::Value;
use image::{DynamicImage, imageops::FilterType};
use std::path::Path;
use crate::pipeline::align::Point;

#[derive(Debug, Clone)]
pub struct Detection {
    pub x: f32, // Bounding box relative to original image (pixels)
    pub y: f32,
    pub width: f32,
    pub height: f32,
    pub score: f32,
    pub landmarks: [Point; 5],
}

pub struct FaceDetector {
    session: Session,
}

impl FaceDetector {
    pub fn new<P: AsRef<Path>>(model_path: P) -> Result<Self, Box<dyn std::error::Error>> {
        let session = Session::builder()?
            .commit_from_file(model_path)?;
        Ok(Self { session })
    }

    pub fn detect(&mut self, img: &DynamicImage, threshold: f32) -> Result<Vec<Detection>, Box<dyn std::error::Error>> {
        let orig_w = img.width() as f32;
        let orig_h = img.height() as f32;

        // YOLOv8-face standard input size is 640x640
        let target_size = 640;
        let resized = img.resize_exact(target_size, target_size, FilterType::Triangle);
        let rgb_img = resized.to_rgb8();

        // Prepare flat input data: [1, 3, 640, 640], normalized to [0, 1]
        // Flat vector mapping: (c * H + y) * W + x
        let mut input_data = vec![0.0_f32; 1 * 3 * target_size as usize * target_size as usize];
        let w_stride = target_size as usize;
        let c_stride = target_size as usize * target_size as usize;

        for y in 0..target_size as usize {
            for x in 0..target_size as usize {
                let pixel = rgb_img.get_pixel(x as u32, y as u32);
                input_data[0 * c_stride + y * w_stride + x] = pixel[0] as f32 / 255.0; // R
                input_data[1 * c_stride + y * w_stride + x] = pixel[1] as f32 / 255.0; // G
                input_data[2 * c_stride + y * w_stride + x] = pixel[2] as f32 / 255.0; // B
            }
        }

        // Run inference (passing shape and flat vector tuple)
        let input_tensor = Value::from_array((vec![1usize, 3, target_size as usize, target_size as usize], input_data))?;
        let outputs = self.session.run(ort::inputs![input_tensor])?;
        
        // Extract flat output slice
        let (_shape, data) = outputs[0].try_extract_tensor::<f32>()?;
        
        // Output shape: [1, 15, 8400]
        // Rows: cx, cy, w, h, score, lm1_x, lm1_y, lm2_x, lm2_y, lm3_x, lm3_y, lm4_x, lm4_y, lm5_x, lm5_y
        let num_anchors = 8400;
        let mut candidates = Vec::new();

        // Scale factors to map 640x640 coords back to original image dimensions
        let scale_x = orig_w / target_size as f32;
        let scale_y = orig_h / target_size as f32;

        for col in 0..num_anchors {
            let score = data[4 * num_anchors + col];
            if score >= threshold {
                let cx = data[0 * num_anchors + col];
                let cy = data[1 * num_anchors + col];
                let w = data[2 * num_anchors + col];
                let h = data[3 * num_anchors + col];

                let x = (cx - w * 0.5) * scale_x;
                let y = (cy - h * 0.5) * scale_y;
                let width = w * scale_x;
                let height = h * scale_y;

                let mut landmarks = [Point { x: 0.0, y: 0.0 }; 5];
                for l in 0..5 {
                    landmarks[l] = Point {
                        x: data[(5 + l * 2) * num_anchors + col] * scale_x,
                        y: data[(5 + l * 2 + 1) * num_anchors + col] * scale_y,
                    };
                }

                candidates.push(Detection {
                    x,
                    y,
                    width,
                    height,
                    score,
                    landmarks,
                });
            }
        }

        // Apply NMS (Non-Maximum Suppression)
        Ok(apply_nms(candidates, 0.45))
    }
}

fn apply_nms(mut boxes: Vec<Detection>, iou_threshold: f32) -> Vec<Detection> {
    boxes.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    
    let mut kept = Vec::new();
    while !boxes.is_empty() {
        let best = boxes.remove(0);
        
        // Remove overlap boxes
        boxes.retain(|b| calculate_iou(&best, b) < iou_threshold);
        
        kept.push(best);
    }
    kept
}

fn calculate_iou(box_a: &Detection, box_b: &Detection) -> f32 {
    let ax1 = box_a.x;
    let ay1 = box_a.y;
    let ax2 = box_a.x + box_a.width;
    let ay2 = box_a.y + box_a.height;

    let bx1 = box_b.x;
    let by1 = box_b.y;
    let bx2 = box_b.x + box_b.width;
    let by2 = box_b.y + box_b.height;

    let ix1 = ax1.max(bx1);
    let iy1 = ay1.max(by1);
    let ix2 = ax2.min(bx2);
    let iy2 = ay2.min(by2);

    let iw = (ix2 - ix1).max(0.0);
    let ih = (iy2 - iy1).max(0.0);
    let intersection = iw * ih;

    let area_a = box_a.width * box_a.height;
    let area_b = box_b.width * box_b.height;
    let union = area_a + area_b - intersection;

    if union <= 0.0 {
        0.0
    } else {
        intersection / union
    }
}
