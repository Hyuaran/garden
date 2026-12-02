import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { TableQuery } from "@/app/system/_components/DataTable/DataTable";
import type { KandenTab } from "@/lib/leaf-kanden/tabs";
import { fiscalYear, type CaseList } from "./cases";

export async function readCaseList(years: number[], tab: KandenTab, query: TableQuery, counts: boolean) {
  const { data, error } = await getSupabaseAdmin().rpc("leaf_kanden_case_page", {
    p_years: years.length ? years : [fiscalYear(new Date())], p_tab: tab, p_query: query, p_counts: counts,
  });
  if (error) throw error;
  return data as CaseList;
}
