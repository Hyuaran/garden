// KING OF TIME の勤務予定を、Garden の確定シフト（と希望）へ月ごとに写す。実行は Claude だけ。
//   node scripts/shift/import-kot-month.mjs --month 2026-12            … 読むだけ（書き込まない）
//   node scripts/shift/import-kot-month.mjs --month 2026-12 --apply    … 1 つのトランザクションで書き込む
// 対象＝シフトを出す人（shift_person_mode が telema / default の人）。打刻は触らない。
// 写し方：出勤の予定→work（開始・終了）／有休→paid／予定なし・公休・欠勤などの全日休暇→rest。
// 有休は KING OF TIME に入っているので「入力済み」にする。送信状態は「KING OF TIME から取った＝送信済み」（公休・欠勤は skipped＝Garden から消さない）。
import { readFileSync } from "node:fs";
import pg from "pg";

for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = line.match(/^([A-Z_0-9]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
}

const args = process.argv.slice(2);
const month = args[args.indexOf("--month") + 1];
const apply = args.includes("--apply");
if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month ?? "")) throw new Error("--month YYYY-MM を指定してください");
const [y, mo] = month.split("-").map(Number);
const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
const from = `${month}-01`, to = `${month}-${String(lastDay).padStart(2, "0")}`;

function assertReadTime(now = new Date()) {
  const t = now.toLocaleTimeString("en-GB", { timeZone: "Asia/Tokyo", hour12: false }).slice(0, 5);
  if ((t >= "08:30" && t < "10:00") || (t >= "17:30" && t < "18:30"))
    throw new Error("KING OF TIME が止まっている時間です（8:30〜10:00・17:30〜18:30）");
}

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();

async function relay(path) {
  assertReadTime();
  const { rows } = await db.query(
    `insert into system_relay_jobs(kind,request,requested_by,expires_at)
     values('kot',$1,'import-kot-month',now()+interval '60 seconds') returning id`,
    [{ method: "GET", path }],
  );
  const end = Date.now() + 55000;
  while (Date.now() < end) {
    const { rows: [job] } = await db.query("select status,result,error from system_relay_jobs where id=$1", [rows[0].id]);
    if (job.status === "done") return job.result;
    if (["failed", "expired"].includes(job.status)) {
      if (job.error === "kot: JSON を解釈できません") return [];
      throw new Error(job.error || "中継が失敗しました");
    }
    await new Promise(r => setTimeout(r, 1000));
  }
  throw new Error("中継の完了を確認できませんでした");
}

const hhmm = (s) => (typeof s === "string" ? s.slice(11, 16) : null);
const on30 = (t) => /^(0[6-9]|1\d|2[0-3]):(00|30)$/.test(t ?? "");

// 終わりの時刻が無い予定（例：東海林さんの「在宅10.5時」パターン）は、その人の既定の勤務の終わりで補う。
export function toShift(schedule, fallbackEnd = null) {
  const holiday = schedule?.holidaysObtained?.fulltimeHoliday;
  if (holiday) {
    if (holiday.name?.includes("有")) return { day_kind: "paid", kot_status: "sent", label: holiday.name };
    return { day_kind: "rest", kot_status: ["公休", "欠勤"].includes(holiday.name) ? "skipped" : "sent", label: holiday.name };
  }
  if (!schedule?.clockInSchedule) return { day_kind: "rest", kot_status: "sent", label: "予定なし" };
  const start = hhmm(schedule.clockInSchedule);
  const end = hhmm(schedule.clockOutSchedule) ?? fallbackEnd;
  if (!on30(start) || !on30(end) || end <= start)
    return { skip: `開始・終了を写せません（${start ?? "-"}〜${end ?? "-"}）` };
  return { day_kind: "work", start, end, kot_status: "sent" };
}

const { rows: people } = await db.query(
  `select e.employee_id, e.name, e.kot_employee_id, public.shift_person_mode(e.employee_id) as mode
   from root_employees e where public.shift_person_mode(e.employee_id) is not null order by e.employee_id`,
);
const remote = await relay("/employees?includeResigner=true");
const byCode = new Map(remote.map(r => [String(r.code), r]));
const mapped = [], unmatched = [];
for (const p of people) {
  const r = byCode.get(String(p.kot_employee_id ?? ""));
  if (r) mapped.push({ ...p, key: r.key, division: r.divisionCode }); else unmatched.push(p);
}
const days = [];
for (const division of new Set(mapped.map(p => p.division))) {
  const res = await relay(`/daily-schedules?division=${division}&ondivision=true&start=${from}&end=${to}`);
  if (!Array.isArray(res)) throw new Error("予定の形を確認できません");
  days.push(...res);
}
const schedOf = new Map();
for (const d of days) for (const s of d.dailySchedules ?? []) schedOf.set(`${s.employeeKey}|${String(s.date).slice(0, 10)}`, s);

const { rows: defaults } = await db.query("select employee_id, weekday, to_char(end_time,'HH24:MI') end_time from system_shift_default");
const defaultEnd = (id, date) => {
  const day = new Date(date + "T00:00:00Z").getUTCDay();
  return defaults.find(d => d.employee_id === id && d.weekday === day)?.end_time ?? null;
};
const rows = [], skipped = [], summary = {};
for (const p of mapped) {
  const s = (summary[p.name] = { mode: p.mode, work: 0, rest: 0, paid: 0, hours: 0, skip: 0 });
  for (let d = 1; d <= lastDay; d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    const shift = toShift(schedOf.get(`${p.key}|${date}`), defaultEnd(p.employee_id, date));
    if (shift.skip) { skipped.push({ name: p.name, date, reason: shift.skip }); s.skip++; continue; }
    s[shift.day_kind]++;
    if (shift.day_kind === "work") s.hours += (Date.parse(`2000-01-01T${shift.end}`) - Date.parse(`2000-01-01T${shift.start}`)) / 3600000;
    rows.push({ employee_id: p.employee_id, date, ...shift });
  }
}

const { rows: [existing] } = await db.query(
  `select (select count(*) from system_shift_confirmed where work_date between $1 and $2)::int confirmed,
          (select count(*) from system_shift_wish where work_date between $1 and $2)::int wish,
          (select count(*) from system_shift_confirmed where work_date between $1 and $2 and updated_by is not null)::int manager_changed`,
  [from, to],
);
console.log(JSON.stringify({ mode: apply ? "apply" : "dry-run", month, people: people.length, matched: mapped.length,
  unmatched: unmatched.map(p => `${p.employee_id} ${p.name}`), rows: rows.length, skipped, existing }, null, 2));
console.table(Object.entries(summary).map(([name, v]) => ({ name, ...v })));

if (apply) {
  await db.query("begin");
  try {
    const ids = mapped.map(p => p.employee_id);
    await db.query("delete from system_shift_confirmed where work_date between $1 and $2 and employee_id = any($3)", [from, to, ids]);
    await db.query("delete from system_shift_wish where work_date between $1 and $2 and employee_id = any($3)", [from, to, ids]);
    for (const r of rows) {
      await db.query(
        `insert into system_shift_wish(employee_id,work_date,start_time,end_time,day_kind) values($1,$2,$3,$4,$5)`,
        [r.employee_id, r.date, r.start ?? null, r.end ?? null, r.day_kind],
      );
      await db.query(
        `insert into system_shift_confirmed(employee_id,work_date,start_time,end_time,day_kind,kot_status,kot_sent_at,kot_sent_start,kot_sent_end,kot_manual_at)
         values($1,$2,$3,$4,$5,$6,now(),$3,$4,case when $5='paid' then now() end)`,
        [r.employee_id, r.date, r.start ?? null, r.end ?? null, r.day_kind, r.kot_status],
      );
    }
    await db.query(
      `insert into system_shift_month(year_month,confirmed_at,confirmed_by_name) values($1,now(),'KING OF TIME から取得')
       on conflict(year_month) do update set confirmed_at=now(),confirmed_by_name=excluded.confirmed_by_name`,
      [month],
    );
    await db.query("commit");
    console.log("書き込みました");
  } catch (e) {
    await db.query("rollback");
    throw e;
  }
}
await db.end();
