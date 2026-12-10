import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { pushLineStaff } from "@/lib/line/staff-client";

export type SendBlock = {
  shift: string;
  employeeNumbers: string[];
  message: string;
};

type EmployeeLineRow = {
  employee_id?: string | null;
  employee_number?: string | null;
  name?: string | null;
  line_user_id?: string | null;
  line_link_source?: string | null;
};

export async function loadEmployees(employeeNumbers: string[]) {
  const numbers = [...new Set(employeeNumbers)];
  if (numbers.length === 0) return new Map<string, EmployeeLineRow>();
  const { data, error } = await getSupabaseAdmin()
    .from("root_employees")
    .select("employee_id,employee_number,name,line_user_id,line_link_source")
    .in("employee_number", numbers)
    .eq("is_active", true)
    .is("deleted_at", null);
  if (error) throw error;
  return new Map((data ?? []).map((row) => [String(row.employee_number ?? ""), row as EmployeeLineRow]));
}

export function isShukkinLineLinked(employee?: EmployeeLineRow) {
  return Boolean(employee?.line_user_id && employee.line_link_source !== "unfollowed");
}

export async function sendShukkinLineBlocks({
  workDate, blocks, actor, employeeMap,
}: {
  workDate: string;
  blocks: SendBlock[];
  actor: string;
  employeeMap: Awaited<ReturnType<typeof loadEmployees>>;
}) {
  const client = getSupabaseAdmin();
  const sentAt = new Date().toISOString();
  const sent: Array<{ employeeNumber: string; name: string; shift: string }> = [];
  const unlinked: Array<{ employeeNumber: string; name: string; shift: string; reason: "unlinked" | "blocked" }> = [];
  const failed: Array<{ employeeNumber: string; name: string; shift: string; error: string }> = [];

  for (const block of blocks) {
    const deliverable: EmployeeLineRow[] = [];
    const blockUnlinked: EmployeeLineRow[] = [];
    for (const employeeNumber of block.employeeNumbers) {
      const employee = employeeMap.get(employeeNumber) ?? { employee_number: employeeNumber, name: "" };
      if (!isShukkinLineLinked(employee)) blockUnlinked.push(employee);
      else deliverable.push(employee);
    }

    async function record(employee: EmployeeLineRow, status: "unlinked" | "sent" | "failed", error?: string) {
      const result = await client.from("system_line_staff_message").insert({
        work_date: workDate,
        shift: block.shift,
        employee_id: employee.employee_id ?? null,
        employee_number: String(employee.employee_number ?? ""),
        line_user_id: employee.line_user_id ?? null,
        message: block.message,
        status,
        ...(error === undefined ? {} : { error }),
        sent_by_employee_id: actor,
        sent_at: sentAt,
      });
      if (result.error) throw result.error;
    }

    for (const employee of blockUnlinked) {
      const reason = employee.line_link_source === "unfollowed" ? "blocked" : "unlinked";
      unlinked.push({ employeeNumber: String(employee.employee_number ?? ""), name: String(employee.name ?? ""), shift: block.shift, reason });
      await record(employee, "unlinked", reason === "blocked" ? "ブロック中" : "未紐づけ");
    }

    if (!deliverable.length) continue;
    let pushError: string | undefined;
    try {
      await pushLineStaff(deliverable.map((employee) => String(employee.line_user_id)), block.message);
    } catch (error) {
      pushError = error instanceof Error ? error.message : String(error);
    }
    for (const employee of deliverable) {
      const recipient = { employeeNumber: String(employee.employee_number ?? ""), name: String(employee.name ?? ""), shift: block.shift };
      if (pushError === undefined) {
        sent.push(recipient);
        await record(employee, "sent");
      } else {
        failed.push({ ...recipient, error: pushError });
        await record(employee, "failed", pushError);
      }
    }
  }

  return { ok: failed.length === 0, sent, unlinked, failed, sentAt };
}
