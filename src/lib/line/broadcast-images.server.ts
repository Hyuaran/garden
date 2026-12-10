import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { LINE_IMAGE_BUCKET, LINE_IMAGE_LIMIT, validateLineImageFile, type BroadcastImage } from './broadcast-images';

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
  const { data, error } = await getSupabaseAdmin().storage.from(STAGING_BUCKET)
    .createSignedUploadUrl(stagingPath(actor, id));
  if (error || !data) throw new Error('画像のアップロードを開始できませんでした。');
  return { id, signedUrl: data.signedUrl };
}

export async function prepareBroadcastImage(bytes: Buffer, contentType: unknown) {
  const type = validateLineImageFile(contentType, bytes.length);
  const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const jpeg = bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  if (type === 'image/png' ? !png : !jpeg) {
    throw new Error('JPEG または PNG の画像を選んでください。');
  }
  let preview: Buffer;
  try {
    preview = await sharp(bytes)
      .timeout({ seconds: 10 })
      .rotate()
      .resize(1024, 1024, { fit: 'inside' })
      .flatten({ background: 'white' })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch {
    throw new Error('画像を読み込めませんでした。');
  }
  if (preview.length > 1_000_000) throw new Error('画像の見本を作成できませんでした。');
  return { type, extension: png ? 'png' : 'jpg', preview };
}

export async function finishBroadcastImageUpload(actor: string, id: unknown): Promise<BroadcastImage> {
  if (typeof id !== 'string' || id.length !== 36 || !uuidPattern.test(id)) throw new Error('画像を選び直してください。');
  const storage = getSupabaseAdmin().storage;
  const staging = storage.from(STAGING_BUCKET);
  const path = stagingPath(actor, id);
  const { data, error } = await staging.download(path, {}, { signal: AbortSignal.timeout(15_000) });
  if (error || !data) throw new Error('アップロードした画像を読み込めませんでした。');
  try {
    validateLineImageFile(data.type, data.size);
    const bytes = Buffer.from(await data.arrayBuffer());
    const { type, extension, preview } = await prepareBroadcastImage(bytes, data.type);
    const bucket = storage.from(LINE_IMAGE_BUCKET);
    const base = `broadcast/${randomUUID()}`;
    const originalPath = `${base}.${extension}`;
    const previewPath = `${base}_preview.jpg`;
    const image = {
      url: bucket.getPublicUrl(originalPath).data.publicUrl,
      previewUrl: bucket.getPublicUrl(previewPath).data.publicUrl,
    };
    validateBroadcastImages([image]);
    try {
      if ((await bucket.upload(previewPath, preview, { contentType: 'image/jpeg' })).error ||
          (await bucket.upload(originalPath, bytes, { contentType: type })).error) {
        throw new Error('画像を保存できませんでした。');
      }
    } catch (cause) {
      await bucket.remove([originalPath, previewPath]).catch(() => {});
      throw cause;
    }
    return image;
  } finally {
    await staging.remove([path]).catch(() => {});
  }
}
