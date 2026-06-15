pub mod detect;
pub mod align;
pub mod recognize;

use detect::FaceDetector;
use align::{align_face, Point};
use recognize::FaceRecognizer;

use image::DynamicImage;
use std::path::{Path, PathBuf};
use std::fs::{self, File};
use std::io;
use std::sync::Mutex;
use uuid::Uuid;

pub struct FacePipeline {
    detector: Mutex<FaceDetector>,
    recognizer: Mutex<FaceRecognizer>,
    thumbnails_dir: PathBuf,
}

#[derive(Debug, Clone)]
pub struct ProcessedFace {
    pub box_x: f32, // Normalized coords
    pub box_y: f32,
    pub box_width: f32,
    pub box_height: f32,
    pub landmarks: [Point; 5],
    pub embedding: Vec<f32>,
    pub thumbnail_path: PathBuf,
    pub score: f32,
}

impl FacePipeline {
    pub fn init(app_data_dir: &Path) -> Result<Self, Box<dyn std::error::Error>> {
        let models_dir = app_data_dir.join("models");
        let thumbnails_dir = app_data_dir.join("thumbnails");

        fs::create_dir_all(&models_dir)?;
        fs::create_dir_all(&thumbnails_dir)?;

        let detector_path = models_dir.join("yolov8n-face.onnx");
        let recognizer_path = models_dir.join("w600k_mbf.onnx");

        // Download models if they don't exist
        if !detector_path.exists() {
            println!("Downloading face detection model...");
            download_file(
                "https://huggingface.co/deepghs/yolo-face/resolve/main/yolov8n-face/model.onnx",
                &detector_path,
            )?;
        }

        if !recognizer_path.exists() {
            println!("Downloading face recognition model...");
            download_file(
                "https://huggingface.co/deepghs/insightface/resolve/main/buffalo_s/w600k_mbf.onnx",
                &recognizer_path,
            )?;
        }

        println!("FacePipeline::init: Starting detector initialization...");
        let detector = FaceDetector::new(detector_path)?;
        println!("FacePipeline::init: Detector initialized successfully. Starting recognizer...");
        let recognizer = FaceRecognizer::new(recognizer_path)?;
        println!("FacePipeline::init: Recognizer initialized successfully.");

        Ok(Self {
            detector: Mutex::new(detector),
            recognizer: Mutex::new(recognizer),
            thumbnails_dir,
        })
    }

    pub fn process_image<P: AsRef<Path>>(&self, img_path: P) -> Result<Vec<ProcessedFace>, Box<dyn std::error::Error>> {
        let img = image::ImageReader::open(&img_path)?.decode()?;
        let orig_w = img.width() as f32;
        let orig_h = img.height() as f32;

        if orig_w == 0.0 || orig_h == 0.0 {
            return Err("Empty image dimensions".into());
        }

        // Run detection with mut lock
        let detections = {
            let mut detector = self.detector.lock().map_err(|e| format!("Detector lock poisoned: {}", e))?;
            detector.detect(&img, 0.5)?
        };

        let mut processed_faces = Vec::new();

        for det in detections {
            // Check bounding box sanity
            let x = det.x.max(0.0);
            let y = det.y.max(0.0);
            let w = det.width.min(orig_w - x);
            let h = det.height.min(orig_h - y);
            
            // Ignore extremely low-quality or tiny detections
            if w < 16.0 || h < 16.0 {
                continue;
            }

            // Align face using the 5 landmarks
            let aligned = align_face(&img, &det.landmarks);

            // Generate face embedding with mut lock
            let embedding = {
                let mut recognizer = self.recognizer.lock().map_err(|e| format!("Recognizer lock poisoned: {}", e))?;
                recognizer.extract_embedding(&aligned)?
            };

            // Save aligned face thumbnail
            let thumb_filename = format!("{}.jpg", Uuid::new_v4());
            let thumb_path = self.thumbnails_dir.join(&thumb_filename);
            
            // Save thumbnail as JPEG
            aligned.save_with_format(&thumb_path, image::ImageFormat::Jpeg)?;

            // Normalized bounding boxes relative to original image size
            let box_x = x / orig_w;
            let box_y = y / orig_h;
            let box_width = w / orig_w;
            let box_height = h / orig_h;

            processed_faces.push(ProcessedFace {
                box_x,
                box_y,
                box_width,
                box_height,
                landmarks: det.landmarks,
                embedding,
                thumbnail_path: thumb_path,
                score: det.score,
            });
        }

        Ok(processed_faces)
    }
}

fn download_file(url: &str, dest: &Path) -> Result<(), Box<dyn std::error::Error>> {
    let mut response = reqwest::blocking::get(url)?;
    if !response.status().is_success() {
        return Err(format!("Failed to download file: HTTP {}", response.status()).into());
    }

    let mut dest_file = File::create(dest)?;
    io::copy(&mut response, &mut dest_file)?;
    
    Ok(())
}
