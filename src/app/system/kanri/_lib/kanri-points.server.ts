import "server-only";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { loadPoints } from "@/app/soil/product-points/server";
import { soilPointMasters } from "./soil-points";
import { monthRange } from "./kanri-core";
export async function loadKanriPoints(month: string) {
    const admin = getSupabaseAdmin();
    if (month < "2026-11")
        return admin.from("system_kanri_point_master").select("product,kintone_names,category,coefficient,unit_price,sort_order,active").eq("active", true).order("sort_order", { ascending: true });
    try {
        const { start, end } = monthRange(month + "-01");
        const rows = (await loadPoints(admin)).filter(row => row.start_date <= end);
        const masters = soilPointMasters(rows.filter(row => !row.end_date || row.end_date >= start));
        // 実績月より前に受注した案件も受注日当時の点数で判定する。
        for (const master of masters) {
            master.soilRows = rows.filter(row => row.product === master.product);
        }
        return { data: masters, error: null };
    }
    catch (error) {
        return { data: null, error };
    }
}
