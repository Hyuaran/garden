export type BroadcastImage = { url: string; previewUrl: string };
export type BroadcastOrder = { images: BroadcastImage[]; text_position: number };

export function validateTextPosition(value: unknown, imageCount: number): number {
  if (value === undefined) return 0;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > imageCount) {
    throw new Error('送る順を確認してください。');
  }
  return value;
}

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
