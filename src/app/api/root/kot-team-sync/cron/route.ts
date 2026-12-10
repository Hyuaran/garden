import { verifyBearerRequest } from "@/lib/cron-auth";
import { syncTeamsFromKot } from "@/lib/root/kot-team-sync.server";

export const maxDuration = 120;

export async function GET(request: Request) {
  const auth = verifyBearerRequest(request, "CRON_SECRET");
  if (!auth.ok) return Response.json({ error: auth.reason }, { status: auth.status });

  try {
    const dryRun = new URL(request.url).searchParams.get("dry") === "1";
    return Response.json(await syncTeamsFromKot({ dryRun }), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("KOT team sync failed", error);
    return Response.json({ error: "KOT のチームを反映できませんでした。" }, { status: 500 });
  }
}
