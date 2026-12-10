import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { ShukkinGroup, ShukkinMember } from "./shukkin";

const SELECT_COLUMNS = "employee_number,group_name,sort_order,active,display_name";

async function employeeDetailsByNumber(client: ReturnType<typeof getSupabaseAdmin>, employeeNumbers: string[]) {
  const numbers = [...new Set(employeeNumbers)].filter(Boolean);
  if (numbers.length === 0) return new Map<string, { name: string; employmentType: string }>();
  const { data, error } = await client
    .from("root_employees")
    .select("employee_number,name,employment_type")
    .in("employee_number", numbers);
  if (error) throw error;
  return new Map((data ?? []).map((row) => {
    const item = row as { employee_number: string; name: string | null; employment_type?: string | null };
    return [item.employee_number, { name: String(item.name ?? ""), employmentType: String(item.employment_type ?? "") }];
  }));
}

function shapeRows(rows: unknown[], employeeDetails: Map<string, { name: string; employmentType: string }>) {
  return rows.map((row) => {
    const item = row as {
      employee_number: string;
      group_name: ShukkinGroup;
      sort_order: number;
      active: boolean;
      display_name?: string | null;
    };
    const detail = employeeDetails.get(item.employee_number);
    return {
      employeeNumber: item.employee_number,
      name: detail?.name ?? "",
      displayName: String(item.display_name ?? ""),
      employmentType: detail?.employmentType ?? "",
      groupName: item.group_name,
      sortOrder: item.sort_order,
      active: item.active,
    };
  });
}

async function activeMemberRows(client: ReturnType<typeof getSupabaseAdmin>) {
  return client
    .from("system_shukkin_member")
    .select(SELECT_COLUMNS)
    .eq("active", true)
    .order("group_name", { ascending: true })
    .order("sort_order", { ascending: true });
}

export async function readShukkinMembers(client = getSupabaseAdmin()): Promise<ShukkinMember[]> {
  const { data, error } = await activeMemberRows(client);
  if (error) throw error;
  const rows = data ?? [];
  const details = await employeeDetailsByNumber(client, rows.map((row) => String(row.employee_number ?? "")));
  return shapeRows(rows, details);
}
