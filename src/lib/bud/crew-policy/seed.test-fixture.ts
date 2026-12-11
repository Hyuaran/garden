import { readFileSync } from "node:fs";
import type { PolicyCalc, PolicyPoster } from ".";

const sql = readFileSync("supabase/migrations/20261211000586_bud_crew_policy.sql", "utf8");

export const calc = JSON.parse(sql.split("$calc$")[1]) as PolicyCalc;
export const poster = JSON.parse(sql.split("$poster$")[1]) as PolicyPoster;
