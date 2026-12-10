// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { beginBroadcastImageUpload, finishBroadcastImageUpload, validateBroadcastImages } from './broadcast-images.server';
import { broadcastMessages, pushLineStaffMessages } from './staff-client';

const origin = 'https://example.supabase.co';
const base = origin + '/storage/v1/object/public/line-images/broadcast/00000000-0000-4000-8000-000000000001';
const image = { url: base + '.png', previewUrl: base + '_preview.jpg' };
vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: vi.fn() }));
afterEach(() => vi.unstubAllEnvs());

it('accepts four same-bucket image pairs and rejects five and foreign or mismatched URLs', () => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', origin);
  expect(validateBroadcastImages(Array(4).fill(image))).toEqual(Array(4).fill(image));
  expect(() => validateBroadcastImages(Array(5).fill(image))).toThrow();
  for (const url of [
    image.url.replace('https:', 'http:'), image.url.replace('example.', 'other.'),
    image.url.replace('line-images/', 'elsewhere/'), image.url + '?x=1', image.url + '\n',
  ]) expect(() => validateBroadcastImages([{ ...image, url }])).toThrow();
  expect(() => validateBroadcastImages([{ ...image, previewUrl: image.url }])).toThrow();
});

it('sends text followed by images in a single multicast and supports text alone', async () => {
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response());
  expect(broadcastMessages('body')).toEqual([{ type: 'text', text: 'body' }]);
  await pushLineStaffMessages(['U1'], broadcastMessages('body', Array(4).fill(image)), { token: 'fake', fetchImpl });
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(JSON.parse(String(fetchImpl.mock.calls[0][1]?.body))).toEqual({
    to: ['U1'],
    messages: [{ type: 'text', text: 'body' }, ...Array(4).fill({
      type: 'image', originalContentUrl: image.url, previewImageUrl: image.previewUrl,
    })],
  });
});

const jpeg = new Blob([Uint8Array.of(255, 216, 255)], { type: 'image/jpeg' });
const png = new Blob([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)], { type: 'image/png' });
const invalid = new Blob(['not an image'], { type: 'image/jpeg' });
const actor = 'employee';
const publicPrefix = origin + '/storage/v1/object/public/line-images/';

function mockStorage(original: Blob, preview: Blob) {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', origin);
  const staging = {
    createSignedUploadUrl: vi.fn(async (path: string) => ({ data: { signedUrl: origin + '/' + path } })),
    download: vi.fn(async (path: string) => ({ data: path.endsWith('_preview.jpg') ? preview : original })),
    remove: vi.fn().mockResolvedValue({}),
  };
  const published = {
    getPublicUrl: (path: string) => ({ data: { publicUrl: publicPrefix + path } }),
    upload: vi.fn().mockResolvedValue({}),
    remove: vi.fn().mockResolvedValue({}),
  };
  vi.mocked(getSupabaseAdmin).mockReturnValue({
    storage: { from: (bucket: string) => bucket === 'line-images-staging' ? staging : published },
  } as unknown as ReturnType<typeof getSupabaseAdmin>);
  return { staging, published };
}

it.each([png, jpeg])('signs both staging paths and publishes valid original and preview bytes', async original => {
  const { staging, published } = mockStorage(original, jpeg);
  const { id, signedUrl, previewSignedUrl } = await beginBroadcastImageUpload(actor, original.type, original.size);
  expect(signedUrl).toMatch(new RegExp(`/[a-f0-9]{64}/${id}$`));
  expect(previewSignedUrl).toBe(signedUrl + '_preview.jpg');
  expect(staging.createSignedUploadUrl).toHaveBeenCalledTimes(2);

  const result = await finishBroadcastImageUpload(actor, id);
  expect(validateBroadcastImages([result])).toEqual([result]);
  expect(published.upload).toHaveBeenNthCalledWith(1, result.previewUrl.slice(publicPrefix.length), jpeg, { contentType: jpeg.type });
  expect(published.upload).toHaveBeenNthCalledWith(2, result.url.slice(publicPrefix.length), original, { contentType: original.type });
  expect(staging.remove).toHaveBeenCalledWith([signedUrl.slice(origin.length + 1), previewSignedUrl.slice(origin.length + 1)]);
});

it.each([
  ['a non-JPEG preview', jpeg, new Blob([png], { type: 'image/jpeg' }), '見本'],
  ['a preview over 1MB', jpeg, new Blob([jpeg, new Uint8Array(999_998)], { type: 'image/jpeg' }), '見本'],
  ['an invalid original', invalid, jpeg, 'JPEG または PNG'],
  ['an original over 10MB', new Blob([jpeg, new Uint8Array(9_999_998)], { type: 'image/jpeg' }), jpeg, '10MB'],
] as const)('rejects %s before publishing', async (_label, original, preview, message) => {
  const { staging, published } = mockStorage(original, preview);
  const id = '00000000-0000-4000-8000-000000000001';
  await expect(finishBroadcastImageUpload(actor, id)).rejects.toThrow(message);
  expect(published.upload).not.toHaveBeenCalled();
  expect(staging.remove).toHaveBeenCalledWith([expect.stringMatching(new RegExp(id + '$')), expect.stringMatching(new RegExp(id + '_preview.jpg$'))]);
});
