'use client';

import { useRef, useState } from 'react';
import { LINE_IMAGE_LIMIT, LINE_IMAGE_TYPES, validateLineImageFile, type BroadcastImage } from '@/lib/line/broadcast-images';
import { ActionButton, ActionRow, FormRow, ResultMessage } from '../forms/_components/form-kit';
import spinnerStyles from '../_components/UpdatedStamp/updated-stamp.module.css';

export function BroadcastImagePreviews({ images, onRemove }: {
  images?: BroadcastImage[];
  onRemove?: (index: number) => void;
}) {
  if (!images?.length) return null;
  return <ActionRow>{images.map((image, index) =>
    <div key={index} style={{ position: 'relative' }}>
      {/* The Storage thumbnail is already resized for display. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image.previewUrl} alt={`画像 ${index + 1}`} width={72} height={72} style={{ objectFit: 'contain' }} />
      {onRemove && <ActionButton aria-label={`画像 ${index + 1} を外す`} onClick={() => onRemove(index)}
        style={{ position: 'absolute', top: 0, right: 0, minHeight: 0, padding: '0 5px' }}>×</ActionButton>}
    </div>
  )}</ActionRow>;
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

export function BroadcastImageFields({ images, disabled, uploading, onUploading, onChange }: {
  images: BroadcastImage[];
  disabled: boolean;
  uploading: boolean;
  onUploading: (uploading: boolean) => void;
  onChange: (images: BroadcastImage[]) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const locked = disabled || uploading;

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
        const { id, signedUrl } = await uploadAction<{ id: string; signedUrl: string }>({
          action: 'imageUploadStart', type: file.type, size: file.size,
        });
        const response = await fetch(signedUrl, {
          method: 'PUT', body: file, headers: { 'Content-Type': file.type },
          signal: AbortSignal.timeout(30_000),
        });
        if (!response.ok) throw new Error('画像をアップロードできませんでした。');
        next.push(await uploadAction<BroadcastImage>({ action: 'imageUploadFinish', id }));
        onChange([...next]);
      }
    } catch (cause) {
      setError(cause instanceof Error && cause.name === 'Error' ? cause.message : '画像をアップロードできませんでした。');
    } finally {
      onUploading(false);
    }
  }

  return <FormRow label="画像">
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
    <BroadcastImagePreviews images={images} onRemove={locked ? undefined : index => {
      setError('');
      onChange(images.filter((_, current) => current !== index));
    }} />
  </FormRow>;
}
