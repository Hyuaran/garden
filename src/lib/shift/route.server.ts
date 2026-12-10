import { requireViewEmployee } from "@/lib/auth/system-view-api.server";
import { verifyLiffEmployee } from "@/lib/line/liff-verify.server";
import { loadLeaderContact } from "@/lib/line/leader-contact.server";
import { myShift, teamShift, ShiftError } from "./service.server";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import {
  resolveCanView,
  type ViewPermission,
} from "@/lib/auth/view-permission";
import type { GardenRole } from "@/app/root/_constants/types";
import { pushKotPerson } from "./kot-push.server";
export async function shiftRoute(
  request: Request,
  action: string,
  liff = false,
) {
  try {
    const change = action === "my" && request.method === "POST";
    const myView = change || (request.method === "GET" &&
      new URL(request.url).searchParams.get("view") === "confirmed")
      ? "confirmed" : "mine";
    const employee = liff
      ? await verifyLiffEmployee(
          request.headers.get("authorization")?.replace(/^Bearer /i, ""),
        )
      : await requireViewEmployee(
          "system-shift",
          action === "my" ? myView : "team",
          action === "my" ? "employee" : "manager",
        );
    if (employee instanceof Response) return employee;
    if (!employee)
      return Response.json(
        { error: "閲覧権限がありません。" },
        { status: 403 },
      );
    if (liff) {
      const admin = getSupabaseAdmin();
      const [role, permissions] = await Promise.all([
        admin
          .from("root_employees")
          .select("garden_role")
          .eq("employee_id", employee.employee_id)
          .single(),
        admin
          .from("system_view_permissions")
          .select("*")
          .eq("page_key", "system-shift"),
      ]);
      if (role.error || permissions.error)
        throw new ShiftError("閲覧設定を確認できませんでした。", 503);
      if (
        !resolveCanView(
          permissions.data as ViewPermission[],
          "system-shift",
          myView,
          {
            employeeId: employee.employee_id,
            role: role.data.garden_role as GardenRole,
          },
        )
      )
        throw new ShiftError("閲覧権限がありません。", 403);
    }
    const body = request.method === "GET" ? {} : await request.json().catch(() => null);
    if (
      !body ||
      typeof body !== "object" ||
      (request.method === "PUT" && !Array.isArray(body.rows))
    )
      throw new ShiftError("シフトを入力してください。");
    if (change) {
      const { submitShiftChange } = await import("./change.server");
      return Response.json(await submitShiftChange(employee.employee_id, body), {
        headers: { "Cache-Control": "no-store" },
      });
    }
    const month =
      new URL(request.url).searchParams.get("month") || body.month || "";
    if (action === "kot") {
      if (typeof body.employee_id !== "string")
        throw new ShiftError("対象者を確認してください。");
      const { employees } = await import("./service.server");
      if (
        !(await employees()).some(
          (person) => person.employee_id === body.employee_id,
        )
      ) {
        throw new ShiftError("対象者を確認してください。");
      }
      return Response.json(
        await pushKotPerson(month, body.employee_id, employee.employee_id),
        {
          headers: { "Cache-Control": "no-store" },
        },
      );
    }
    const headers = { "Cache-Control": "no-store" };
    if (action === "my") {
      const result = await myShift(
        employee.employee_id,
        month,
        request.method === "PUT" ? body.rows : undefined,
        body.note,
        myView,
      );
      if (request.method === "GET") {
        const leader = myView === "confirmed" && "confirmation" in result && result.confirmation
          ? await loadLeaderContact(employee.employee_id)
          : null;
        return Response.json({ ...result, leader }, { headers });
      }
      return Response.json(result, { headers });
    }
    const result = await teamShift(
      month,
      action,
      body,
      employee as { employee_id: string; name: string; userId: string },
    );
    return Response.json(result, { headers });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : "処理できませんでした。",
      },
      {
        status: error instanceof ShiftError ? error.status : 400,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }
}
