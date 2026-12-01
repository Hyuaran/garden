// FileMaker の受注 CSV（ホストPCの probe4 で読み出したもの）を取り込み直す。TimeTree から入れた案件と同じ管理番号は 1 件にまとまる（migration 557）。
// 使い方：npx tsx scripts/leaf-kanden-orders/reimport-fm-merge.mts <CSV>（試し・取り消し）／ <CSV> real（本番に反映）
import { readFileSync } from "node:fs";
import pg from "pg";
import { convertOrder, parseOrderCsv } from "./import-fm-csv.core.ts";
for (const l of readFileSync(".env.local","utf8").split(/\r?\n/)) { const m=l.match(/^([A-Z_]+)=(.*)$/); if(m && !process.env[m[1]]) process.env[m[1]]=m[2].replace(/^"|"$/g,""); }
const real = process.argv[3] === "real";
const startedAt = new Date().toISOString();
const rows = parseOrderCsv(readFileSync(process.argv[2],"utf8")).map(r=>({...convertOrder(r), imported_at: startedAt}));
const c = new pg.Client({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false}}); await c.connect();
const stat = async () => (await c.query(`select count(*) total, count(*) filter (where source='timetree') tt, count(*) filter (where source='filemaker' and timetree_event_id is not null) merged from leaf_kanden_orders`)).rows[0];
const st = async () => (await c.query(`select computed_status s, count(*) from leaf_kanden_orders group by 1 order by 1`)).rows.map(r=>r.s+":"+r.count).join(" ");
console.log("前", JSON.stringify(await stat()), await st());
await c.query("begin");
try {
  await c.query(readFileSync("supabase/migrations/20261201000557_leaf_kanden_import_merge_timetree.sql","utf8").replace(/^begin;|commit;\s*$/gm,""));
  for (let o=0;o<rows.length;o+=1000) await c.query("select public.leaf_kanden_import_orders($1::jsonb)",[JSON.stringify(rows.slice(o,o+1000))]);
  console.log("後", JSON.stringify(await stat()), await st());
  const dup = (await c.query(`select count(*) from leaf_kanden_orders t join leaf_kanden_orders f on f.kanri_no=t.kanri_no and f.source='filemaker' where t.source='timetree'`)).rows[0].count;
  console.log("TTとFMの二重", dup);
  if (real) { await c.query("insert into leaf_kanden_import_runs(source, rows, started_at, finished_at) values ('filemaker',$1,$2,now())",[rows.length,startedAt]); await c.query("commit"); console.log("本番に反映しました"); }
  else { await c.query("rollback"); console.log("取り消しました"); }
} catch(e) { await c.query("rollback"); throw e; }
await c.end();
