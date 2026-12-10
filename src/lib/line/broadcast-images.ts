export type BroadcastImage = { url: string; previewUrl: string };

export const LINE_IMAGE_BUCKET = 'line-images';
export const LINE_IMAGE_LIMIT = 4;
export const LINE_IMAGE_MAX_BYTES = 10_000_000;
export const LINE_PREVIEW_MAX_BYTES = 1_000_000;
export const LINE_IMAGE_TYPES = ['image/jpeg', 'image/png'] as const;

export function validateLineImageFile(type: unknown, size: unknown) {
  if (type !== 'image/jpeg' && type !== 'image/png') {
    throw new Error('JPEG または PNG の画像を選んでください。');
  }
  if (typeof size !== 'number' || !Number.isInteger(size) || size < 1 || size > LINE_IMAGE_MAX_BYTES) {
    throw new Error('画像は1枚10MBまでです。');
  }
  return type;
}
