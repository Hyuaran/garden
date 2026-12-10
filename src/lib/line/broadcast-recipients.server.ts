import { pushLineStaffMessages } from './staff-client';
import { validateBroadcastText } from './broadcast-messages';
import { chunks, personalize, type Employee } from './tags';

type LineMessages = Parameters<typeof pushLineStaffMessages>[1];

function groupBroadcasts(people: Employee[], ids: string[], messages: LineMessages) {
  if (!messages.some(message => message.type === 'text' && message.text.includes('{名前}'))) {
    return [{ ids, messages }];
  }

  const names = new Map<string, string>();
  for (const person of people) {
    if (person.line_user_id && !names.has(person.line_user_id)) names.set(person.line_user_id, person.name);
  }
  const groups = new Map<string, { ids: string[]; messages: LineMessages }>();
  for (const id of ids) {
    const name = names.get(id) ?? '';
    const personalized = messages.map(message => message.type === 'text'
      ? { ...message, text: personalize(message.text, name) }
      : message);
    try {
      for (const message of personalized) {
        if (message.type === 'text') validateBroadcastText(message.text);
      }
    } catch {
      // 差し込み後の文が送信できない宛先は失敗として記録する。
      continue;
    }
    const key = JSON.stringify(personalized);
    const group = groups.get(key);
    if (group) group.ids.push(id);
    else groups.set(key, { ids: [id], messages: personalized });
  }
  return groups.values();
}

export async function sendBroadcastRecipients(
  people: Employee[],
  ids: string[],
  messages: LineMessages,
) {
  const delivered = new Set<string>();
  for (const group of groupBroadcasts(people, ids, messages)) {
    for (const batch of chunks(group.ids)) {
      try {
        await pushLineStaffMessages(batch, group.messages);
        for (const id of batch) delivered.add(id);
      } catch {
        // LINE の一斉送信は、同じ組の宛先をまとめて失敗として扱う。
      }
    }
  }
  return {
    sent_count: delivered.size,
    failed_count: ids.length - delivered.size,
    recipients: people.map(({ employee_id, name, line_user_id }) => ({
      employee_id, name, ok: delivered.has(line_user_id!),
    })),
  };
}
