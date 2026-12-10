import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { employeeMenuGroup, menuLeader, resolveContacts, roleLabels, type Contact } from "./richmenu";
import { checked } from "./tags.server";
import type { Employee, Tag } from "./tags";

export async function loadLeaderContact(employeeId: string) {
  const db = getSupabaseAdmin();
  const [rolesResult, tagsResult] = await Promise.all([
    db.from("system_line_contact").select("*").in("key", Object.keys(roleLabels)),
    db.from("system_line_tag_member").select("system_line_tag!inner(kind,name)")
      .eq("employee_id", employeeId).in("system_line_tag.kind", ["business", "team"]),
  ]);
  const roles = checked(rolesResult).data as Contact[];
  const tags = checked(tagsResult).data as unknown as { system_line_tag: Pick<Tag, "kind" | "name"> }[];
  const ids = [...new Set([employeeId, ...roles.flatMap(role => role.employee_id ? [role.employee_id] : [])])];
  const people = checked(await db.from("root_employees_with_team")
    .select("employee_id,name,employment_type,hire_date,termination_date,is_active,line_contact_url")
    .is("deleted_at", null).in("employee_id", ids)).data as Employee[];
  const person = people.find(e => e.employee_id === employeeId);
  if (!person) return null;
  const group = employeeMenuGroup(person.employment_type, tags.map(row => row.system_line_tag));
  return menuLeader(group, resolveContacts(roles, people));
}
