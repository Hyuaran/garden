import { systemViewResponse } from "@/lib/auth/view-permission.server";
import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { requireEmployee } from "@/app/system/mypage/_lib/submission-server";
import { syncSubmissionToKintone } from "@/app/system/mypage/_lib/submission-kintone.server";
import { getCurrentProfile, insertProfileHistoryIfChanged, todayJst } from "@/app/root/_lib/profile-history.server";
import { isValidCommuteFare, type SubmissionRow } from "@/app/system/mypage/_lib/submission-types";

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const viewDenied = await systemViewResponse("system-mypage", "", true);
  if (viewDenied) return viewDenied;

  const employee = await requireEmployee();
  if (!employee) return NextResponse.json({ ok: false }, { status: 401 });
  const { id } = await params;
  const body = await request.json().catch(() => null);
  const admin = getSupabaseAdmin();
  const { data } = await admin.from("system_mypage_submissions").select("*")
    .eq("id", id).eq("employee_id", employee.employee_id).maybeSingle();

  if (!data || data.submission_type !== "commute_route" || data.status !== "awaiting_employee") {
    return NextResponse.json({ ok: false, error: "この届出は操作できません。" }, { status: 409 });
  }
  if (body?.action === "withdraw") {
    await admin.from("system_mypage_submissions").update({ status: "withdrawn" }).eq("id", id);
    return NextResponse.json({ ok: true });
  }
  if (body?.action !== "accept" || typeof data.proposed_one_way !== "number") {
    return NextResponse.json({ ok: false }, { status: 400 });
  }

  const current = await getCurrentProfile(admin, employee.employee_id, true);
  const currentCommute = current.commute?.payload ?? {};
  const payload = data.payload as Record<string, unknown>;
  const { fromStation, toStation, station, fare, effectiveDate, note } = payload;
  const hasRoute = typeof fromStation === "string" && typeof toStation === "string";
  const nearestStation = typeof station === "string" ? station : String(currentCommute.nearest_station ?? "");

  await insertProfileHistoryIfChanged(admin, {
    employee_id: employee.employee_id,
    category: "commute",
    payload: {
      one_way: data.proposed_one_way,
      round_trip: data.proposed_one_way * 2,
      monthly_cap: typeof employee.commute_monthly_cap === "number" ? employee.commute_monthly_cap : null,
      nearest_station: hasRoute ? fromStation : nearestStation,
      route: hasRoute ? `${fromStation} → ${toStation}` : String(currentCommute.route ?? ""),
      paid: currentCommute.paid ?? null,
      ...(hasRoute ? { fromStation, toStation, fare: isValidCommuteFare(fare) ? Number(fare) : null, effectiveDate, note: note ?? "" } : {}),
    },
    source: "submission",
    source_ref: id,
    effective_from: todayJst(),
    recorded_by: String(employee.employee_number ?? employee.employee_id),
  });
  await admin.from("root_employees").update({ commute_daily_allowance: data.proposed_one_way * 2 })
    .eq("employee_id", employee.employee_id);

  const sync = await syncSubmissionToKintone(data as SubmissionRow, {
    name: String(employee.name),
    kot_employee_id: employee.kot_employee_id ? String(employee.kot_employee_id) : null,
    commute_monthly_cap: typeof employee.commute_monthly_cap === "number" ? employee.commute_monthly_cap : null,
  });
  await admin.from("system_mypage_submissions").update({
    status: "confirmed",
    handled_at: new Date().toISOString(),
    kintone_status: sync.status,
    kintone_note: sync.note,
  }).eq("id", id);
  return NextResponse.json({ ok: true });
}
