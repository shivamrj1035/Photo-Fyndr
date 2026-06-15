use image::{DynamicImage, GenericImageView, ImageBuffer, RgbImage, Pixel};

#[derive(Debug, Clone, Copy, serde::Serialize, serde::Deserialize)]
pub struct Point {
    pub x: f32,
    pub y: f32,
}

pub fn align_face(img: &DynamicImage, landmarks: &[Point; 5]) -> RgbImage {
    // Standard target size for ArcFace input is 112x112
    let target_width = 112;
    let target_height = 112;

    // We align using the two eyes (landmarks[0] is left eye, landmarks[1] is right eye)
    let left_eye = landmarks[0];
    let right_eye = landmarks[1];

    // Source eye center
    let eye_center = Point {
        x: (left_eye.x + right_eye.x) * 0.5,
        y: (left_eye.y + right_eye.y) * 0.5,
    };

    // Angle of eyes relative to horizontal
    let dy = right_eye.y - left_eye.y;
    let dx = right_eye.x - left_eye.x;
    let angle = dy.atan2(dx);

    // Source eye distance
    let eye_dist = (dx * dx + dy * dy).sqrt();

    // Target positions in 112x112 frame
    // Left eye target: (38.0, 48.0), Right eye target: (74.0, 48.0)
    // Target eye distance = 36.0 pixels
    let target_eye_dist = 36.0;
    let target_eye_center = Point { x: 56.0, y: 48.0 };

    // Scale factor
    let scale = target_eye_dist / eye_dist;

    let cos_a = angle.cos();
    let sin_a = angle.sin();

    let mut aligned_img = ImageBuffer::new(target_width, target_height);

    for ty in 0..target_height {
        for tx in 0..target_width {
            // Translate target point to origin relative to target eye center
            let dx_target = tx as f32 - target_eye_center.x;
            let dy_target = ty as f32 - target_eye_center.y;

            // Scale target point
            let sx_target = dx_target / scale;
            let sy_target = dy_target / scale;

            // Rotate back to source coordinate system
            // x_src = cos(a)*x - sin(a)*y + center_x
            // y_src = sin(a)*x + cos(a)*y + center_y
            let rx = cos_a * sx_target - sin_a * sy_target;
            let ry = sin_a * sx_target + cos_a * sy_target;

            let src_x = rx + eye_center.x;
            let src_y = ry + eye_center.y;

            // Bilinear interpolation
            let pixel = bilinear_interpolate(img, src_x, src_y);
            aligned_img.put_pixel(tx, ty, pixel);
        }
    }

    aligned_img
}

fn bilinear_interpolate(img: &DynamicImage, x: f32, y: f32) -> image::Rgb<u8> {
    let w = img.width() as f32;
    let h = img.height() as f32;

    // Out of bounds - fill black
    if x < 0.0 || x >= w - 1.0 || y < 0.0 || y >= h - 1.0 {
        return image::Rgb([0, 0, 0]);
    }

    let x0 = x.floor() as u32;
    let y0 = y.floor() as u32;
    let x1 = x0 + 1;
    let y1 = y0 + 1;

    let tx = x - x0 as f32;
    let ty = y - y0 as f32;

    let p00 = img.get_pixel(x0, y0).to_rgb();
    let p10 = img.get_pixel(x1, y0).to_rgb();
    let p01 = img.get_pixel(x0, y1).to_rgb();
    let p11 = img.get_pixel(x1, y1).to_rgb();

    let mut rgb = [0u8; 3];
    for i in 0..3 {
        let val = (1.0 - tx) * (1.0 - ty) * p00[i] as f32
            + tx * (1.0 - ty) * p10[i] as f32
            + (1.0 - tx) * ty * p01[i] as f32
            + tx * ty * p11[i] as f32;
        rgb[i] = val.clamp(0.0, 255.0) as u8;
    }

    image::Rgb(rgb)
}
