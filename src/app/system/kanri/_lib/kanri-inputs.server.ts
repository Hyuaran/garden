import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { monthRange } from "./kanri-core";
import type { KanriManualInputs } from "./calc/kanri-sheet";

export function validYearMonth(value: string) {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function emptyInputs(): KanriManualInputs {
  return { hoursByTeamByDate: {}, openRateByTeamByProduct: {} };
}

function previousMonthDefaults(inputs: KanriManualInputs): KanriManualInputs {
  const fieldSalesWeights = inputs.fieldSales?.weights ?? inputs.monthlySettings?.fieldSalesWeights;
  return {
    ...emptyInputs(),
    monthlySettings: inputs.monthlySettings,
    fieldSales: fieldSalesWeights ? { weights: fieldSalesWeights } : undefined,
  };
}

export function validInputs(value: unknown): value is KanriManualInputs {
  if (!value || typeof value !== "object") return false;
  const input = value as Partial<KanriManualInputs>;
  return typeof input.hoursByTeamByDate === "object" && typeof input.openRateByTeamByProduct === "object";
}

function previousYearMonth(yearMonth: string) {
  const [year, month] = yearMonth.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 2, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export async function latestRunForMonth(yearMonth: string) {
  const { start, end } = monthRange(`${yearMonth}-01`);
  return getSupabaseAdmin()
    .from("system_kanri_run")
    .select("id,target_date,finished_at,created_at")
    .gte("target_date", start)
    .lte("target_date", end)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
}

async function runsForMonth(yearMonth: string) {
  const { start, end } = monthRange(`${yearMonth}-01`);
  return getSupabaseAdmin()
    .from("system_kanri_run")
    .select("id,target_date,finished_at,created_at")
    .gte("target_date", start)
    .lte("target_date", end)
    .order("created_at", { ascending: false })
    .limit(50);
}

async function latestInputsForMonth(yearMonth: string) {
  const runResult = await runsForMonth(yearMonth);
  if (runResult.error) return { data: null, error: runResult.error };

  const runs = runResult.data ?? [];
  if (runs.length === 0) return { data: null, error: null };

  const inputResult = await getSupabaseAdmin()
    .from("system_kanri_result")
    .select("run_id,grid,calculated_at")
    .eq("sheet", "inputs")
    .in("run_id", runs.map((run) => run.id))
    .order("calculated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (inputResult.error) return { data: null, error: inputResult.error };

  const run = runs.find((item) => item.id === inputResult.data?.run_id) ?? null;
  return {
    data: inputResult.data ? { inputs: inputResult.data.grid as KanriManualInputs, run } : null,
    error: null,
  };
}

export async function inputsWithPreviousSettings(yearMonth: string) {
  const current = await latestInputsForMonth(yearMonth);
  if (current.error || current.data) return current;
  const previous = await latestInputsForMonth(previousYearMonth(yearMonth));
  if (previous.error) return previous;
  return {
    data: previous.data?.inputs.monthlySettings || previous.data?.inputs.fieldSales?.weights
      ? { inputs: previousMonthDefaults(previous.data.inputs), run: null }
      : null,
    error: null,
  };
}

