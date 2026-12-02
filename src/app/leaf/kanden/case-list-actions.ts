"use server";

import { requireSystemView } from "@/lib/auth/view-permission.server";
import type { TableQuery } from "@/app/system/_components/DataTable/DataTable";
import { KANDEN_TABS, type KandenTab } from "@/lib/leaf-kanden/tabs";
import { isCaseYear } from "./cases";
import { readCaseList } from "./case-queries.server";

export async function loadCaseList(years: number[], tab: KandenTab, query: TableQuery, counts = false) {
  try {
    await requireSystemView("leaf-kanden");
    if (!Array.isArray(years) || !Array.from(years).every(isCaseYear) ||
        !KANDEN_TABS.includes(tab)) return null;
    return await readCaseList(years, tab, query, counts === true);
  } catch {
    return null;
  }
}
