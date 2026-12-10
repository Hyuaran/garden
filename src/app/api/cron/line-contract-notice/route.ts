import { verifyBearerRequest } from '@/lib/cron-auth';
import { runContractNotice } from '@/lib/line/contract-notice.server';

export const maxDuration = 120;

// 毎日 14:00 JST（05:00 UTC）に呼び出す。
export async function GET(request: Request) {
  const auth = verifyBearerRequest(request, 'CRON_SECRET');
  if (!auth.ok) return Response.json({ error: auth.reason }, { status: auth.status });

  const params = new URL(request.url).searchParams;
  const dryRun = params.get('dry') === '1';
  const date = params.get('date');
  let now = new Date();
  if (dryRun && date !== null) {
    now = new Date(`${date}T14:00:00+09:00`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Tokyo' }) !== date) {
      return Response.json({ error: '日付を確認してください。' }, { status: 400 });
    }
  }

  try {
    return Response.json(await runContractNotice({ now, dryRun }));
  } catch {
    return Response.json({ error: '雇用契約書のお知らせを自動で送れませんでした。' }, { status: 500 });
  }
}
