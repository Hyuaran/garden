import { validateTextPosition } from './broadcast-images';
import { validateBroadcastImages } from './broadcast-images.server';
import {
  storedBroadcastMessages, validateBroadcastCount, validateBroadcastText, type BroadcastMessage,
} from './broadcast-messages';

export function readBroadcastMessages(input: {
  messages?: unknown; body?: unknown; images?: unknown; text_position?: unknown;
}): BroadcastMessage[] {
  if (input.messages != null) {
    if (!Array.isArray(input.messages)) throw new Error('送信内容を確認してください。');
    validateBroadcastCount(input.messages.length);
    return input.messages.map(message => {
      if (message?.type === 'text') {
        validateBroadcastText(message.text);
        return { type: 'text', text: message.text };
      }
      if (message?.type === 'image') {
        const [image] = validateBroadcastImages([message]);
        return { type: 'image', ...image };
      }
      throw new Error('送信内容を確認してください。');
    });
  }
  const { body } = input;
  validateBroadcastText(body);
  const images = validateBroadcastImages(input.images);
  return storedBroadcastMessages({ body, images, text_position: validateTextPosition(input.text_position, images.length) });
}
