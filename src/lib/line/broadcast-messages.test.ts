import { expect, it, vi } from 'vitest';
import { broadcastMessages } from './staff-client';
import { readBroadcastMessages } from './broadcast-messages.server';
import { broadcastColumns, type BroadcastMessage } from './broadcast-messages';

vi.mock('@/lib/supabase/admin', () => ({ getSupabaseAdmin: vi.fn() }));

it('混在した4枚のカードを同じ順でLINEの形式に変換する', () => {
  const first = { url: 'first.png', previewUrl: 'first-preview.jpg' };
  const second = { url: 'second.jpg', previewUrl: 'second-preview.jpg' };
  expect(broadcastMessages([
    { type: 'text', text: 'はじめに' },
    { type: 'image', ...first },
    { type: 'text', text: '続いて' },
    { type: 'image', ...second },
  ])).toEqual([
    { type: 'text', text: 'はじめに' },
    { type: 'image', originalContentUrl: first.url, previewImageUrl: first.previewUrl },
    { type: 'text', text: '続いて' },
    { type: 'image', originalContentUrl: second.url, previewImageUrl: second.previewUrl },
  ]);
});

it.each([
  [Array.from({ length: 6 }, (): BroadcastMessage => ({ type: 'text', text: '文' })), '5件まで'],
  [[{ type: 'text', text: ' \n　' }] satisfies BroadcastMessage[], '空のテキストカード'],
])('件数超過・空のカードをAPIの受け取りとLINEへの変換の両方で拒否する', (messages, error) => {
  expect(() => readBroadcastMessages({ messages })).toThrow(error);
  expect(() => broadcastMessages(messages)).toThrow(error);
});

it('画像だけの5件を受け取り、検索用の本文は空にする', () => {
  const origin = 'https://example.supabase.co';
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', origin);
  try {
    const images = Array.from({ length: 5 }, (_, index) => {
      const base = origin + '/storage/v1/object/public/line-images/broadcast/00000000-0000-4000-8000-00000000000' + index;
      return { url: base + '.png', previewUrl: base + '_preview.jpg' };
    });
    const messages = readBroadcastMessages({ messages: images.map(image => ({ type: 'image', ...image })) });
    expect(broadcastColumns(messages)).toEqual({ messages, images, body: '' });
    expect(broadcastMessages(messages)).toHaveLength(5);
  } finally {
    vi.unstubAllEnvs();
  }
});
