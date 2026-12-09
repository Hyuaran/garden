import { verifyBearerRequest } from "@/lib/cron-auth";
import { sendPendingShiftChanges } from "@/lib/shift/change.server";

export const maxDuration = 300;

export async function GET(request: Request) {
  const auth = verifyBearerRequest(request, "CRON_SECRET");
  if (!auth.ok) return Response.json({ error: auth.reason }, { status: auth.status });
  try {
    return Response.json(await sendPendingShiftChanges());
  } catch {
    return Response.json({ error: "シフトの変更を送信できませんでした。" }, { status: 500 });
  }
}
