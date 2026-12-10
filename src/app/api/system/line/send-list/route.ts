import { NextResponse } from 'next/server';
import { buildSendList, type BroadcastLog, type StaffMessageLog } from '@/lib/line/send-list';
import { checked, requireLineAdmin } from '@/lib/line/tags.server';
import { getSupabaseAdmin } from '@/lib/supabase/admin';

const pageSize = 1000;

async function readPages<T>(read: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = checked(await read(from, from + pageSize - 1)).data ?? [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

export async function GET() {
  try {
    if (!await requireLineAdmin('send-list')) return NextResponse.json({}, { status: 403 });
    const db = getSupabaseAdmin();
    const now = new Date();
    const since = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();
    const [broadcasts, messages, tags] = await Promise.all([
      readPages<BroadcastLog>((from, to) => db.from('system_line_broadcast')
        .select('id,sent_at,scheduled_at,created_by,title,tag_ids,recipient_count,sent_count,failed_count,recipients,body,images,text_position,messages')
        .gte('sent_at', since).lte('sent_at', now.toISOString()).order('sent_at', { ascending: false }).order('id').range(from, to)),
      readPages<StaffMessageLog>((from, to) => db.from('system_line_staff_message')
        .select('id,sent_at,work_date,shift,employee_id,employee_number,message,status,sent_by_employee_id')
        .in('status', ['sent', 'failed']).gte('sent_at', since).lte('sent_at', now.toISOString())
        .order('sent_at', { ascending: false }).order('id').range(from, to)),
      readPages<{ id: string; name: string }>((from, to) => db.from('system_line_tag')
        .select('id,name').order('id').range(from, to)),
    ]);
    const ids = [...new Set(messages.flatMap(row => row.employee_id ? [row.employee_id] : []))];
    const names = new Map<string, string>();
    for (let from = 0; from < ids.length; from += 100) {
      const people = checked(await db.from('root_employees').select('employee_id,name')
        .in('employee_id', ids.slice(from, from + 100))).data ?? [];
      for (const person of people) names.set(person.employee_id, person.name);
    }
    return NextResponse.json({
      rows: buildSendList(broadcasts, messages, names, new Map(tags.map(tag => [tag.id, tag.name]))),
      updatedAt: now.toISOString(),
    });
  } catch {
    return NextResponse.json({ error: '送信一覧を取得できませんでした。' }, { status: 500 });
  }
}
