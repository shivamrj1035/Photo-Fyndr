use ort::session::Session;
use ort::value::Value;
use image::{RgbImage, Pixel};
use std::path::Path;

pub struct FaceRecognizer {
    session: Session,
}

impl FaceRecognizer {
    pub fn new<P: AsRef<Path>>(model_path: P) -> Result<Self, Box<dyn std::error::Error>> {
        let session = Session::builder()?
            .commit_from_file(model_path)?;
        Ok(Self { session })
    }

    pub fn extract_embedding(&mut self, aligned_img: &RgbImage) -> Result<Vec<f32>, Box<dyn std::error::Error>> {
        let target_size = 112;

        // Prepare flat input data: [1, 3, 112, 112], BGR format, normalized to [-1, 1]
        // Flat vector mapping: (c * H + y) * W + x
        let mut input_data = vec![0.0_f32; 1 * 3 * target_size * target_size];
        let w_stride = target_size;
        let c_stride = target_size * target_size;

        for y in 0..target_size {
            for x in 0..target_size {
                let pixel = aligned_img.get_pixel(x as u32, y as u32);
                
                // InsightFace ArcFace models typically expect BGR input
                input_data[0 * c_stride + y * w_stride + x] = (pixel[2] as f32 - 127.5) / 127.5; // B
                input_data[1 * c_stride + y * w_stride + x] = (pixel[1] as f32 - 127.5) / 127.5; // G
                input_data[2 * c_stride + y * w_stride + x] = (pixel[0] as f32 - 127.5) / 127.5; // R
            }
        }

        // Run inference
        let input_tensor = Value::from_array((vec![1usize, 3, target_size, target_size], input_data))?;
        let outputs = self.session.run(ort::inputs![input_tensor])?;
        
        // Extract flat output slice (Shape is [1, 512])
        let (_, data) = outputs[0].try_extract_tensor::<f32>()?;
        let mut embedding = data.to_vec();

        // L2 normalization of the embedding vector
        let norm = (embedding.iter().map(|&x| x * x).sum::<f32>()).sqrt();
        if norm > 0.0 {
            for val in &mut embedding {
                *val /= norm;
            }
        }

        Ok(embedding)
    }
}
