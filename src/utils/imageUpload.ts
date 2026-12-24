import type { UploadedMedia } from '../types.ts';
import { apiFetch } from './api.ts';

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const MAX_DIMENSION = 1280;
const JPEG_QUALITY = 0.84;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('تعذر قراءة ملف الصورة.'));
      }
    };
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة من المعرض.'));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('صيغة الصورة غير مدعومة أو الملف تالف.'));
    img.src = src;
  });
}

export async function compressImageToDataUrl(file: File): Promise<{ dataUrl: string; label: string }> {
  if (!ALLOWED_TYPES.has(file.type) && !file.type.startsWith('image/')) {
    throw new Error('يرجى اختيار ملف صورة صالح (JPG, PNG, WEBP, GIF).');
  }
  if (file.size > 15 * 1024 * 1024) {
    throw new Error('حجم الصورة كبير جداً. الحد الأقصى 15 ميجابايت قبل الضغط.');
  }

  const rawDataUrl = await readFileAsDataUrl(file);
  const label = file.name.replace(/\.[^/.]+$/, '').slice(0, 60) || 'صورة من المعرض';

  // Keep animated GIFs untouched if already under 3MB
  if (file.type === 'image/gif' && file.size <= 3 * 1024 * 1024) {
    return { dataUrl: rawDataUrl, label };
  }

  try {
    const img = await loadImage(rawDataUrl);
    let { width, height } = img;
    if (width > MAX_DIMENSION || height > MAX_DIMENSION) {
      const ratio = Math.min(MAX_DIMENSION / width, MAX_DIMENSION / height);
      width = Math.max(1, Math.round(width * ratio));
      height = Math.max(1, Math.round(height * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { dataUrl: rawDataUrl, label };
    }

    ctx.fillStyle = '#FAF8F5';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    const outputType = file.type === 'image/png' && file.size <= 900 * 1024 ? 'image/png' : 'image/jpeg';
    const compressed = canvas.toDataURL(outputType, JPEG_QUALITY);
    return { dataUrl: compressed, label };
  } catch {
    return { dataUrl: rawDataUrl, label };
  }
}

export async function uploadGalleryImage(
  file: File,
  endpoint: '/api/uploads' | '/api/uploads/customer' = '/api/uploads'
): Promise<UploadedMedia> {
  const { dataUrl, label } = await compressImageToDataUrl(file);

  const response = await apiFetch(endpoint, {
    method: 'POST',
    body: JSON.stringify({ dataUrl, label }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.error || 'تعذر رفع الصورة إلى المتجر.');
  }

  return payload.media as UploadedMedia;
}
