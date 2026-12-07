import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  resolve(process.cwd(), "supabase/migrations/20261207000567_innovera_talk_within_work_span.sql"),
  "utf8",
);

describe("Codex-567 INNOVERA metrics migration", () => {
  it("builds JST work spans by employee and date using both normalized Root names", () => {
    expect(sql).toContain("regexp_replace(e.name, '[[:space:]　]+', '', 'g')");
    expect(sql).toContain("regexp_replace(e.filemaker_employee_name, '[[:space:]　]+', '', 'g')");
    expect(sql).toContain("regexp_replace(h.employee_name, '[[:space:]　]+', '', 'g')");
    expect(sql).toContain("h.call_date between p_from and p_to");
    expect(sql).toContain("group by e.employee_id, h.call_date");
    expect(sql).toContain("((h.call_date + min(h.call_time)) at time zone 'Asia/Tokyo')");
    expect(sql).toContain("((h.call_date + max(coalesce(h.call_ended_time, h.call_time))) at time zone 'Asia/Tokyo')");
  });

  it("limits fixed and daily assignments by call start and leaves the other aggregates intact", () => {
    expect(sql.match(/c.start_time between w.first_call and w.last_call/g)).toHaveLength(2);
    expect(sql.match(/w.call_date = \(c.start_time at time zone 'Asia\/Tokyo'\)::date/g)).toHaveLength(2);
    expect(sql).toContain("coalesce(sum(work_talk_seconds), 0)::bigint as talk_seconds_other");
    expect(sql).toContain("sum(talk_seconds) filter (where call_type in (1,2) and not is_lp)");
    expect(sql).toContain("sum(talk_seconds) filter (where is_lp and call_type in (1,2))");
    expect(sql).toContain("from grouped_calls\n    where is_lp");
  });
});
