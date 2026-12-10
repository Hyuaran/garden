import { createHash, randomUUID } from 'node:crypto';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { LINE_IMAGE_BUCKET, LINE_IMAGE_LIMIT, LINE_PREVIEW_MAX_BYTES, validateLineImageFile, type BroadcastImage } from './broadcast-images';

const STAGING_BUCKET = 'line-images-staging';
const UUID = '[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}';
const originalPath = new RegExp(`^(${UUID})\\.(jpg|png)$`);
const uuidPattern = new RegExp(`^${UUID}$`);

export function validateBroadcastImages(value: unknown): BroadcastImage[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > LINE_IMAGE_LIMIT) {
    throw new Error('画像は4枚までです。');
  }
  if (!value.length) return [];
  const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').origin;
  const prefix = `${origin}/storage/v1/object/public/${LINE_IMAGE_BUCKET}/broadcast/`;
  return value.map(image => {
    const match = typeof image?.url === 'string' && image.url.startsWith(prefix)
      ? originalPath.exec(image.url.slice(prefix.length)) : null;
    if (!origin.startsWith('https://') || !match || image.url !== prefix + match[0] ||
        image.previewUrl !== `${prefix}${match[1]}_preview.jpg`) {
      throw new Error('画像を選び直してください。');
    }
    return { url: image.url, previewUrl: image.previewUrl };
  });
}

function stagingPath(actor: string, id: string) {
  return `${createHash('sha256').update(actor).digest('hex')}/${id}`;
}

export async function beginBroadcastImageUpload(actor: string, type: unknown, size: unknown) {
  validateLineImageFile(type, size);
  const id = randomUUID();
  const staging = getSupabaseAdmin().storage.from(STAGING_BUCKET);
  const path = stagingPath(actor, id);
  const [original, preview] = await Promise.all([
    staging.createSignedUploadUrl(path),
    staging.createSignedUploadUrl(`${path}_preview.jpg`),
  ]);
  if (original.error || !original.data || preview.error || !preview.data) {
    throw new Error('画像のアップロードを開始できませんでした。');
  }
  return { id, signedUrl: original.data.signedUrl, previewSignedUrl: preview.data.signedUrl };
}

const JPEG_HEADER = Buffer.from([255, 216, 255]);
const PNG_HEADER = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export async function finishBroadcastImageUpload(actor: string, id: unknown): Promise<BroadcastImage> {
  if (typeof id !== 'string' || id.length !== 36 || !uuidPattern.test(id)) throw new Error('画像を選び直してください。');
  const storage = getSupabaseAdmin().storage;
  const staging = storage.from(STAGING_BUCKET);
  const path = stagingPath(actor, id);
  const previewStagingPath = `${path}_preview.jpg`;
  try {
    const options = { signal: AbortSignal.timeout(15_000) };
    const original = await staging.download(path, {}, options);
    if (original.error || !original.data) throw new Error('アップロードした画像を読み込めませんでした。');
    const type = validateLineImageFile(original.data.type, original.data.size);
    const header = type === 'image/png' ? PNG_HEADER : JPEG_HEADER;
    if (!Buffer.from(await original.data.slice(0, header.length).arrayBuffer()).equals(header)) {
      throw new Error('JPEG または PNG の画像を選んでください。');
    }
    const preview = await staging.download(previewStagingPath, {}, options);
    if (preview.error || !preview.data) throw new Error('アップロードした画像を読み込めませんでした。');
    if (preview.data.type !== 'image/jpeg' || preview.data.size > LINE_PREVIEW_MAX_BYTES ||
        !Buffer.from(await preview.data.slice(0, JPEG_HEADER.length).arrayBuffer()).equals(JPEG_HEADER)) {
      throw new Error('画像の見本を作成できませんでした。');
    }
    const bucket = storage.from(LINE_IMAGE_BUCKET);
    const base = `broadcast/${randomUUID()}`;
    const originalPath = `${base}.${type === 'image/png' ? 'png' : 'jpg'}`;
    const previewPath = `${base}_preview.jpg`;
    const image = {
      url: bucket.getPublicUrl(originalPath).data.publicUrl,
      previewUrl: bucket.getPublicUrl(previewPath).data.publicUrl,
    };
    validateBroadcastImages([image]);
    try {
      if ((await bucket.upload(previewPath, preview.data, { contentType: 'image/jpeg' })).error ||
          (await bucket.upload(originalPath, original.data, { contentType: type })).error) {
        throw new Error('画像を保存できませんでした。');
      }
    } catch (cause) {
      await bucket.remove([originalPath, previewPath]).catch(() => {});
      throw cause;
    }
    return image;
  } finally {
    await staging.remove([path, previewStagingPath]).catch(() => {});
  }
}
