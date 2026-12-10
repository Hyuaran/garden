import { pushLineStaffMessages } from './staff-client';
import { chunks, type Employee } from './tags';

export async function sendBroadcastRecipients(
  people: Employee[],
  ids: string[],
  messages: Parameters<typeof pushLineStaffMessages>[1],
) {
  const delivered = new Set<string>();
  for (const batch of chunks(ids)) {
    try {
      await pushLineStaffMessages(batch, messages);
      for (const id of batch) delivered.add(id);
    } catch {
      // LINE の一斉送信は、同じ組の宛先をまとめて失敗として扱う。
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
