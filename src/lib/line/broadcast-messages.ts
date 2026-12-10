import { validateTextPosition, type BroadcastImage } from './broadcast-images';

export type BroadcastMessage = { type: 'text'; text: string } | ({ type: 'image' } & BroadcastImage);
export type BroadcastContentRow = {
  body: string;
  images?: BroadcastImage[];
  text_position?: number;
  messages?: BroadcastMessage[] | null;
};

export const BROADCAST_MESSAGE_LIMIT = 5;
export const BROADCAST_TEXT_LIMIT = 5000;
export const BROADCAST_LIMIT_NOTICE = '1回に送れるのは5件までです。';

export function validateBroadcastCount(count: number) {
  if (count === 0) throw new Error('送信内容を1件以上追加してください。');
  if (count > BROADCAST_MESSAGE_LIMIT) throw new Error(BROADCAST_LIMIT_NOTICE);
}

export function validateBroadcastText(text: unknown): asserts text is string {
  if (typeof text !== 'string' || !text.trim()) throw new Error('空のテキストカードに文章を入力してください。');
  if (text.length > BROADCAST_TEXT_LIMIT) throw new Error('テキストは1件につき5000文字までです。');
}

export function validateBroadcastContent(messages: BroadcastMessage[]) {
  validateBroadcastCount(messages.length);
  for (const message of messages) {
    if (message.type === 'text') validateBroadcastText(message.text);
  }
}

export function storedBroadcastMessages(row: BroadcastContentRow): BroadcastMessage[] {
  if (row.messages != null) return row.messages;
  const messages: BroadcastMessage[] = (row.images ?? []).map(image => ({ type: 'image', ...image }));
  messages.splice(validateTextPosition(row.text_position, messages.length), 0, { type: 'text', text: row.body });
  return messages;
}

export function broadcastColumns(messages: BroadcastMessage[]) {
  return {
    messages,
    body: messages.flatMap(message => message.type === 'text' ? [message.text] : []).join('\n\n'),
    images: messages.flatMap(message => message.type === 'image' ? [{ url: message.url, previewUrl: message.previewUrl }] : []),
  };
}
