'use client';

import { useEffect, useRef, useState } from 'react';
import { LINE_IMAGE_TYPES, LINE_PREVIEW_MAX_BYTES, validateLineImageFile, type BroadcastImage } from '@/lib/line/broadcast-images';
import { BROADCAST_LIMIT_NOTICE, BROADCAST_MESSAGE_LIMIT, BROADCAST_TEXT_LIMIT, type BroadcastMessage } from '@/lib/line/broadcast-messages';
import { ActionButton, ActionRow, FixedValue, FormRow, TextArea, formStyles } from '../forms/_components/form-kit';
import spinnerStyles from '../_components/UpdatedStamp/updated-stamp.module.css';

export type DraftMessage = BroadcastMessage & { fileName?: string };

function Thumbnail({ image, number }: { image: BroadcastImage; number: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={image.previewUrl} alt={`画像 ${number}`} width={72} height={72} style={{ objectFit: 'contain' }} />;
}

/** 送信内容の画像：押すと画面いっぱいに大きく出す（押すか Esc で閉じる） */
function ZoomableThumbnail({ image, number }: { image: BroadcastImage; number: number }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    // 確認の小窓（ブラウザの dialog）より上に出すため、拡大も dialog で開く。Esc は一番上の拡大だけを閉じる
    if (open) ref.current?.showModal();
  }, [open]);
  return <>
    <button type="button" aria-label={`画像 ${number}を拡大する`} title="押すと拡大します" onClick={() => setOpen(true)}
      style={{ padding: 0, border: 0, background: 'none', cursor: 'zoom-in' }}>
      <Thumbnail image={image} number={number} />
    </button>
    {open && <dialog ref={ref} aria-label={`画像 ${number}`} onClose={event => { event.stopPropagation(); setOpen(false); }} onCancel={event => event.stopPropagation()} onKeyDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); ref.current?.close(); }}
      style={{ width: '100vw', height: '100vh', maxWidth: 'none', maxHeight: 'none', margin: 0, padding: 0, border: 0, background: 'rgba(0,0,0,.8)', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'zoom-out', overflow: 'hidden' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={image.url} alt={`画像 ${number}`} style={{ maxWidth: '92vw', maxHeight: '92vh', objectFit: 'contain', background: '#fff' }} />
    </dialog>}
  </>;
}

export function BroadcastTitle({ title, body }: { title: string; body: string }) {
  return <div>{title}{body && <small style={{
    display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden', whiteSpace: 'normal',
  }}>{body.replace(/\s+/g, ' ')}</small>}</div>;
}

export function BroadcastContent({ messages }: { messages: BroadcastMessage[] }) {
  return <FormRow label="送信内容">
    <ol aria-label="送信カード">
      {messages.map((message, index) => <li key={index}>
        <strong>{message.type === 'text' ? 'テキスト' : '画像'}</strong>
        {message.type === 'text'
          ? <FixedValue><span style={{ whiteSpace: 'pre-wrap' }}>{message.text}</span></FixedValue>
          : <div><ZoomableThumbnail image={message} number={index + 1} /></div>}
      </li>)}
    </ol>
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

export function BroadcastMessageFields({ label = '送信内容', messages, disabled, uploading, onUploading, onChange, onError }: {
  label?: string;
  messages: DraftMessage[];
  disabled: boolean;
  uploading: boolean;
  onUploading: (uploading: boolean) => void;
  onChange: (messages: DraftMessage[]) => void;
  onError: (message: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const locked = disabled || uploading;
  const full = messages.length >= BROADCAST_MESSAGE_LIMIT;

  function move(from: number, to: number) {
    const next = [...messages];
    const [message] = next.splice(from, 1);
    next.splice(to, 0, message);
    onChange(next);
  }

  async function upload(file: File) {
    if (locked || full) return;
    onError('');
    onUploading(true);
    try {
      validateLineImageFile(file.type, file.size);
      const preview = await makePreview(file);
      const { id, signedUrl, previewSignedUrl } = await uploadAction<{ id: string; signedUrl: string; previewSignedUrl: string }>({
        action: 'imageUploadStart', type: file.type, size: file.size,
      });
      await uploadToStaging(signedUrl, file);
      await uploadToStaging(previewSignedUrl, preview);
      const image = await uploadAction<BroadcastImage>({ action: 'imageUploadFinish', id });
      onChange([...messages, { type: 'image', ...image, fileName: file.name }]);
    } catch (cause) {
      onError(cause instanceof Error && cause.name === 'Error' ? cause.message : '画像をアップロードできませんでした。');
    } finally {
      onUploading(false);
    }
  }

  return <FormRow label={label} required>
    <ol aria-label="送信カード" style={{ listStyle: 'none', padding: 0 }}>
      {messages.map((message, index) => <li key={index} className={formStyles.panel}>
        <strong>{index + 1}　{message.type === 'text' ? 'テキスト' : '画像'}</strong>
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', marginTop: 6 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {message.type === 'text' ? <>
              <TextArea required aria-label={index === 0 && messages.length === 1 ? '送信内容' : `テキスト ${index + 1}`}
                disabled={locked} value={message.text} maxLength={BROADCAST_TEXT_LIMIT}
                onChange={event => {
                  const text = event.currentTarget.value;
                  onChange(messages.map((item, current) => current === index ? { type: 'text', text } : item));
                }} />
              <div style={{ textAlign: 'right' }}>{message.text.length}／{BROADCAST_TEXT_LIMIT}</div>
            </> : <ActionRow><Thumbnail image={message} number={index + 1} /><div>
              {message.fileName && <div>{message.fileName}</div>}
              JPEG・PNG／10MBまで
            </div></ActionRow>}
          </div>
          <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
            <ActionButton aria-label="上へ移動" title="上へ移動" disabled={locked || index === 0} onClick={() => move(index, index - 1)}>↑</ActionButton>
            <ActionButton aria-label="下へ移動" title="下へ移動" disabled={locked || index === messages.length - 1} onClick={() => move(index, index + 1)}>↓</ActionButton>
            <ActionButton aria-label="削除" title="削除" disabled={locked || messages.length === 1}
              onClick={() => onChange(messages.filter((_, current) => current !== index))}>
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block' }}>
                <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 10v6m4-6v6" />
              </svg>
            </ActionButton>
          </div>
        </div>
      </li>)}
    </ol>
    <input ref={input} type="file" aria-label="画像ファイル" hidden accept={LINE_IMAGE_TYPES.join(',')}
      disabled={locked || full} onChange={event => {
        const file = event.currentTarget.files?.[0];
        event.currentTarget.value = '';
        if (file) void upload(file);
      }} />
    <ActionRow>
      <ActionButton disabled={locked || full} onClick={() => onChange([...messages, { type: 'text', text: '' }])}>＋ テキストを追加</ActionButton>
      <ActionButton disabled={locked || full} onClick={() => input.current?.click()}>＋ 画像を追加</ActionButton>
      {full && <span>{BROADCAST_LIMIT_NOTICE}</span>}
      {uploading && <span role="status" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
        <svg className={spinnerStyles.busy} aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
          <path d="M8 2a6 6 0 1 1-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
        画像をアップロード中…
      </span>}
    </ActionRow>
  </FormRow>;
}
