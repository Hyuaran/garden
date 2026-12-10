'use client';

import { useRef, useState } from 'react';
import { LINE_IMAGE_LIMIT, LINE_IMAGE_TYPES, LINE_PREVIEW_MAX_BYTES, validateLineImageFile, type BroadcastImage, type BroadcastOrder } from '@/lib/line/broadcast-images';
import { ActionButton, ActionRow, FixedValue, FormRow, ResultMessage } from '../forms/_components/form-kit';
import spinnerStyles from '../_components/UpdatedStamp/updated-stamp.module.css';

function orderedItems(images: BroadcastImage[], textPosition: number) {
  const items = [...images] as (BroadcastImage | null)[];
  items.splice(textPosition, 0, null);
  return items;
}

function Thumbnail({ image, number }: { image: BroadcastImage; number: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={image.previewUrl} alt={`画像 ${number}`} width={72} height={72} style={{ objectFit: 'contain' }} />;
}

export function BroadcastContent({ body, images = [], text_position = 0 }: {
  body: string;
  images?: BroadcastImage[];
  text_position?: number;
}) {
  return <FormRow label="送信内容">
    {orderedItems(images, text_position).map((image, index) => image
      ? <div key={index}><Thumbnail image={image} number={index < text_position ? index + 1 : index} /></div>
      : <FixedValue key="text"><span style={{ whiteSpace: 'pre-wrap' }}>{body}</span></FixedValue>)}
  </FormRow>;
}

async function uploadAction<T>(payload: object): Promise<T> {
  const response = await fetch('/api/system/line/manage', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45_000),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || '画像をアップロードできませんでした。');
  return result;
}

async function makePreview(file: File) {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => {
    throw new Error('画像を読み込めませんでした。');
  });
  const canvas = document.createElement('canvas');
  try {
    const scale = 1024 / Math.max(bitmap.width, bitmap.height);
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('画像を読み込めませんでした。');
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
  for (const quality of [0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1]) {
    const preview = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (preview?.type !== 'image/jpeg') break;
    if (preview.size <= LINE_PREVIEW_MAX_BYTES) return preview;
  }
  throw new Error('画像の見本を作成できませんでした。');
}

async function uploadToStaging(url: string, image: Blob) {
  const response = await fetch(url, {
    method: 'PUT', body: image, headers: { 'Content-Type': image.type },
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error('画像をアップロードできませんでした。');
}

export function BroadcastImageFields({ body, images, text_position, disabled, uploading, onUploading, onChange }: BroadcastOrder & {
  body: string;
  disabled: boolean;
  uploading: boolean;
  onUploading: (uploading: boolean) => void;
  onChange: (order: BroadcastOrder) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const locked = disabled || uploading;
  const items = orderedItems(images, text_position);
  const characters = Array.from(body.trim().replace(/\s+/g, ' '));
  const snippet = characters.slice(0, 30).join('') + (characters.length > 30 ? '…' : '');

  function changeOrder(next: (BroadcastImage | null)[]) {
    onChange({
      images: next.filter(image => image !== null),
      text_position: next.indexOf(null),
    });
  }

  function move(from: number, to: number) {
    const next = [...items];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    changeOrder(next);
  }

  async function upload(files: File[]) {
    if (!files.length || locked) return;
    setError('');
    if (images.length + files.length > LINE_IMAGE_LIMIT) {
      setError('画像は4枚までです。');
      return;
    }
    try {
      for (const file of files) validateLineImageFile(file.type, file.size);
    } catch (cause) {
      setError((cause as Error).message);
      return;
    }
    onUploading(true);
    const next = [...images];
    try {
      for (const file of files) {
        const preview = await makePreview(file);
        const { id, signedUrl, previewSignedUrl } = await uploadAction<{ id: string; signedUrl: string; previewSignedUrl: string }>({
          action: 'imageUploadStart', type: file.type, size: file.size,
        });
        await uploadToStaging(signedUrl, file);
        await uploadToStaging(previewSignedUrl, preview);
        next.push(await uploadAction<BroadcastImage>({ action: 'imageUploadFinish', id }));
        onChange({ images: [...next], text_position });
      }
    } catch (cause) {
      setError(cause instanceof Error && cause.name === 'Error' ? cause.message : '画像をアップロードできませんでした。');
    } finally {
      onUploading(false);
    }
  }

  return <><FormRow label="画像">
    <input ref={input} type="file" aria-label="画像ファイル" hidden multiple accept={LINE_IMAGE_TYPES.join(',')}
      disabled={locked || images.length >= LINE_IMAGE_LIMIT} onChange={event => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = '';
        void upload(files);
      }} />
    <ActionRow>
      <ActionButton disabled={locked || images.length >= LINE_IMAGE_LIMIT} onClick={() => input.current?.click()}>画像を選ぶ</ActionButton>
      <span>JPEG・PNG／1枚10MBまで／4枚まで</span>
      {uploading && <span role="status" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <svg className={spinnerStyles.busy} aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
          <path d="M8 2a6 6 0 1 1-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        画像をアップロード中…
      </span>}
    </ActionRow>
    {error && <ResultMessage>{error}</ResultMessage>}
  </FormRow>
    {images.length > 0 && <FormRow label="送る順">
      <ol aria-label="送る順">
        {items.map((image, index) => {
          const number = index < text_position ? index + 1 : index;
          return <li key={image ? image.url : 'text'}>
            <ActionRow>
              <span>{image ? '画像' : '文章'}</span>
              {image ? <><Thumbnail image={image} number={number} /><span>画像 {number}</span></> : <span>{snippet}</span>}
              <ActionButton aria-label="上へ移動" disabled={locked || index === 0} onClick={() => move(index, index - 1)}>↑</ActionButton>
              <ActionButton aria-label="下へ移動" disabled={locked || index === items.length - 1} onClick={() => move(index, index + 1)}>↓</ActionButton>
              {image && <ActionButton aria-label="外す" disabled={locked} onClick={() => {
                setError('');
                changeOrder(items.filter((_, current) => current !== index));
              }}>×</ActionButton>}
            </ActionRow>
          </li>;
        })}
      </ol>
    </FormRow>}
  </>;
}
