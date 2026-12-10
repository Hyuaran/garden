import { afterEach, expect, it, vi } from 'vitest';
import sharp from 'sharp';
import { prepareBroadcastImage, validateBroadcastImages } from './broadcast-images.server';
import { broadcastMessages, pushLineStaffMessages } from './staff-client';

const origin = 'https://example.supabase.co';
const base = origin + '/storage/v1/object/public/line-images/broadcast/00000000-0000-4000-8000-000000000001';
const image = { url: base + '.png', previewUrl: base + '_preview.jpg' };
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

it.each(['png', 'jpeg'] as const)('makes a JPEG preview with a 1024px long edge from %s', async format => {
  const source = await sharp({ create: { width: 1200, height: 600, channels: 3, background: 'red' } })
    .toFormat(format).toBuffer();
  const { preview } = await prepareBroadcastImage(source, 'image/' + format);
  expect(await sharp(preview).metadata()).toMatchObject({ format: 'jpeg', width: 1024, height: 512 });
  expect(preview.length).toBeLessThanOrEqual(1_000_000);
  await expect(prepareBroadcastImage(source, 'image/gif')).rejects.toThrow();
  await expect(prepareBroadcastImage(source, format === 'png' ? 'image/jpeg' : 'image/png')).rejects.toThrow();
});

it('rejects corrupt content and oversized files', async () => {
  await expect(prepareBroadcastImage(Buffer.from('not an image'), 'image/png')).rejects.toThrow();
  await expect(prepareBroadcastImage(Buffer.alloc(10_000_001), 'image/jpeg')).rejects.toThrow('10MB');
});
