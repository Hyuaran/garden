// TimeTree にしか無い案件（source=timetree）の空いているお客様名・管理番号・営業を、TimeTree の予定から埋める（2026-12-02）
// 使い方：npx tsx scripts/leaf-kanden-orders/fill-timetree-fields.ts --events <予定の json> [--apply]
//   予定の json＝[{ "id": "<予定ID>", "t": "<タイトル>", "n": "<メモ>" }]（README の sync で取った予定をそのまま縮めたもの）
//   --apply が無いときは試すだけ（最後に取り消す）
// 入っている値は書き換えない。管理番号は、ほかの案件が同じ番号を持っていれば入れない（二重になるため・件数を出す）
import { loadEnvConfig } from "@next/env";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { Client } from "pg";
import { parseTimeTreeEvent } from "./timetree-fields.core";

// 営業の名前（TimeTree のタイトルの先頭に書く名字）
const SALES = ["熊野", "佐藤", "竹中", "西口", "萩尾", "山根", "宮本", "辻", "斉藤", "斎藤", "湯浅", "田中", "大谷",
  "神田", "瀧", "井上", "槙", "中野", "桐井", "藤木", "樋口", "鳴田", "角崎", "上西", "木村", "三好", "高橋", "福井",
  "河野", "松井", "溝端", "芝本", "上田", "宮永"];

type Row = { id: string; e: string; kanri_no: string | null; customer_name: string | null; sales_name: string | null };

async function main() {
  const { values } = parseArgs({ options: { events: { type: "string" }, apply: { type: "boolean" } } });
  if (!values.events) throw new Error("--events <予定の json> を指定してください");
  const events = JSON.parse(await readFile(values.events, "utf8")) as Array<{ id: string; t?: string; n?: string }>;
  const byId = new Map(events.map((event) => [event.id, event]));

  loadEnvConfig(process.cwd(), false, { info() {}, error() {} });
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  await db.connect();
  try {
    await db.query("begin");
    const { rows } = await db.query<Row>(`select id, timetree_event_id e, kanri_no, customer_name, sales_name
      from public.leaf_kanden_orders where source = 'timetree' and timetree_event_id is not null`);
    const taken = new Set((await db.query<{ kanri_no: string }>(
      "select distinct kanri_no from public.leaf_kanden_orders where kanri_no is not null")).rows.map((row) => row.kanri_no));
    const counts = { name: 0, kanri: 0, sales: 0, kanriTaken: 0, noEvent: 0 };
    for (const row of rows) {
      const event = byId.get(row.e);
      if (!event) { counts.noEvent++; continue; }
      const parsed = parseTimeTreeEvent({ title: event.t ?? "", note: event.n ?? "" }, SALES);
      const name = !row.customer_name?.trim() && parsed.name ? parsed.name : null;
      let kanri: string | null = null;
      if (!row.kanri_no && parsed.kanriNo) {
        if (taken.has(parsed.kanriNo)) counts.kanriTaken++;
        else { kanri = parsed.kanriNo; taken.add(kanri); }
      }
      // 営業名に丸数字などが混ざって入っているもの（➅➆河野・辻󠄀）を、名前だけにそろえる
      const sales = parsed.sales && SALES.includes(parsed.sales) && row.sales_name !== parsed.sales &&
        (!row.sales_name || !SALES.includes(row.sales_name)) ? parsed.sales : null;
      if (!name && !kanri && !sales) continue;
      await db.query(`update public.leaf_kanden_orders set
          customer_name = coalesce($2, customer_name), kanri_no = coalesce($3, kanri_no),
          kanri_no_raw = case when $3::text is null then kanri_no_raw else coalesce(kanri_no_raw, $3) end,
          sales_name = coalesce($4, sales_name), flow_updated_at = clock_timestamp()
        where id = $1`, [row.id, name, kanri, sales]);
      if (name) counts.name++;
      if (kanri) counts.kanri++;
      if (sales) counts.sales++;
    }
    await db.query(values.apply ? "commit" : "rollback");
    console.log(`${values.apply ? "反映" : "試し（取り消し済み）"}：TimeTree 案件 ${rows.length} 件中 お客様名 ${counts.name}・管理番号 ${counts.kanri}・営業 ${counts.sales} 件を埋めた。` +
      `管理番号がほかの案件と重なるため入れない ${counts.kanriTaken} 件・予定が見つからない ${counts.noEvent} 件`);
  } catch (error) {
    await db.query("rollback").catch(() => undefined);
    throw error;
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "処理に失敗しました");
  process.exitCode = 1;
});
