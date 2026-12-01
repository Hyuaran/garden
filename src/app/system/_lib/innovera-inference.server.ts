import type { SupabaseClient } from "@supabase/supabase-js";

export async function inferInnoveraDailyExtension(client: SupabaseClient, date: string, logPrefix: string) {
  try {
    const { error } = await client.rpc("system_innovera_infer_daily_extension", {
      p_from: date,
      p_to: date,
    });
    if (error) throw error;
  } catch (error) {
    console.warn(`[${logPrefix}] INNOVERA daily extension inference failed`, { date, error });
  }
}
