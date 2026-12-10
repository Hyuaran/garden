"use client";
import { useEffect, useState, useRef } from "react";
import LiffLoading from "@/app/liff/_components/LiffLoading";
import DoneOverlay from "@/app/system/_components/DoneOverlay/DoneOverlay";
import {
  formStyles,
  RadioGroup,
  SubmitButton,
  ResultMessage,
  TextArea,
} from "@/app/system/forms/_components/form-kit";
import {
  closedMessage,
  deadline,
  monthDays,
  shiftSummary,
  stamp,
  type ShiftDay,
  type DefaultOption,
} from "@/lib/shift/rules";
import ShiftDays from "./ShiftDays";
import DefaultShiftDays from "./DefaultShiftDays";
import ConfirmedShiftDays, { type ConfirmedDay } from "./ConfirmedShiftDays";
import type { LeaderContact } from "@/lib/line/richmenu";

export type MyData = {
  leader?: LeaderContact | null;
  eligible: boolean;
  submit_months?: { month: string; editable: boolean }[];
  confirmed_months?: { month: string }[];
  mode?: "telema" | "default";
  message?: string;
  defaults?: ShiftDay[];
  options?: DefaultOption[];
  wish?: ShiftDay[];
  confirmed?: ConfirmedDay[];
  submissions?: { submitted_at: string; note?: string | null }[];
  holidays?: string[];
  editable?: boolean;
  confirmation?: { confirmed_at: string; confirmed_by_name: string } | null;
};
export function shiftMonths() {
  const current = new Date()
    .toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" })
    .slice(0, 7);
  const d = new Date(current + "-01T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + 1);
  return { current, next: d.toISOString().slice(0, 7) };
}
type ShiftView = "mine" | "confirmed";
type MonthChoice = { month: string; view: ShiftView };

function combinedMonths(data: MyData): MonthChoice[] {
  const months = new Map<string, ShiftView>();
  for (const { month } of data.submit_months ?? []) months.set(month, "mine");
  for (const { month } of data.confirmed_months ?? []) months.set(month, "confirmed");
  return [...months.keys()].sort().map(month => ({ month, view: months.get(month)! }));
}

function MyShiftPanel({
  endpoint = "/api/system/shift/my",
  token,
  initial,
  title,
  view: tabView,
}: {
  view?: ShiftView;
  endpoint?: string;
  token?: string;
  initial?: MyData;
  /** タブや画面の見出しが無い入口だけ渡す */
  title?: string;
}) {
  const pending = useRef(false);
  const shown = useRef(Boolean(tabView && initial));
  const [tabMonth, setTabMonth] = useState("");
  const [requestedChoice, setRequestedChoice] = useState<MonthChoice>();
  const [selection, setSelection] = useState<{ months: MonthChoice[]; choice?: MonthChoice }>();
  const month = tabView ? tabMonth : selection?.choice?.month ?? "";
  const view = tabView ?? selection?.choice?.view ?? "mine";
  const [data, setData] = useState<MyData | null>(tabView ? initial ?? null : null),
    [rows, setRows] = useState<ConfirmedDay[]>([]),
    [note, setNote] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(false);
  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    async function read({ month, view }: MonthChoice): Promise<MyData> {
      const query = new URLSearchParams({ view, month });
      const r = await fetch(endpoint + "?" + query, {
        headers: token ? { Authorization: "Bearer " + token } : {},
        cache: "no-store",
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "読み込めませんでした。");
      return d;
    }
    async function load() {
      const { current } = shiftMonths();
      const request: MonthChoice = tabView
        ? { view: tabView, month: tabMonth || current }
        : requestedChoice ?? { view: "confirmed", month: current };
      let d = await read(request);
      if (!active) return;
      let choice: MonthChoice | undefined;
      if (tabView) {
        const available = tabView === "confirmed" ? d.confirmed_months : d.submit_months;
        const selected = available?.some(row => row.month === tabMonth);
        if (available?.length && !selected) {
          setTabMonth(available[0].month);
          return;
        }
        if (selected) choice = request;
      } else {
        const months = combinedMonths(d);
        const preferredMonth = requestedChoice?.month ?? current;
        choice = months.find(row => row.month === preferredMonth) ?? months[0];
        if (choice && (choice.month !== request.month || choice.view !== request.view)) {
          d = await read(choice);
          if (!active) return;
        }
        setSelection({ months, choice });
      }
      setData(d);
      setNote(d.submissions?.[0]?.note || "");
      if (!choice) {
        setRows([]);
        return;
      }
      const { month, view } = choice;
      const source: ConfirmedDay[] = (view === "confirmed" ? d.confirmed : d.wish) || [];
      setRows(monthDays(month).map(work_date => {
        const row = source.find(day => day.work_date === work_date);
        return {
          ...row,
          work_date,
          start_time: row?.start_time?.slice(0, 5) || null,
          end_time: view === "confirmed" || d.mode === "default"
            ? row?.end_time?.slice(0, 5) ?? null : undefined,
        };
      }));
    }
    void load().catch((e) => {
      if (active) setError(e.message);
    });
    return () => {
      active = false;
    };
  }, [endpoint, token, tabMonth, tabView, requestedChoice]);
  async function submit() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const r = await fetch(endpoint + "?view=" + view + "&month=" + month, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify({ rows, note }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "提出できませんでした。");
      setData(d);
      setDone(true);
      setTimeout(() => setDone(false), 1200);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  if (data?.eligible === false) return <p>シフトの提出はありません。</p>;
  // 対象の人か分かるまで、カレンダーや月の選択を仮に描かない（描き直しでちらつくため）。
  if (!data && !shown.current)
    return (
      <section style={{ minHeight: 560 }} aria-busy="true">
        {error ? <ResultMessage>{error}</ResultMessage> : <LiffLoading />}
      </section>
    );
  shown.current = true;
  const months = tabView
    ? ((tabView === "confirmed" ? data?.confirmed_months : data?.submit_months) ?? [])
        .map(({ month }) => ({ month, view: tabView }))
    : selection?.months ?? [];
  const labels = months.map(row => {
    const label = `${Number(row.month.slice(5))}月`;
    if (tabView) return label + "のシフト";
    return label + (row.view === "confirmed" ? "（確定）" : "（提出）");
  });
  const fixed = view === "confirmed";
  const ready = Boolean(data) && months.length > 0 && !(data?.message && !fixed);
  const holidays = data?.mode === "default" ? [] : data?.holidays;
  const canSubmit = !fixed && Boolean(data?.editable);
  return (
    <section className={formStyles.shiftPanel} style={{ minHeight: 560 }}>
      {title && <h2>{title}</h2>}
      <div className={formStyles.shiftTopRow}>
        {months.length > 1 && (
          <RadioGroup
            name="shift-month"
            label="表示する月"
            options={labels}
            value={labels[months.findIndex(row => row.month === (data ? month : requestedChoice?.month ?? month))]}
            onChange={(v) => {
              if (!pending.current) {
                setData(null);
                const selected = months[labels.indexOf(v)];
                if (tabView) setTabMonth(selected.month);
                else setRequestedChoice(selected);
              }
            }}
          />
        )}
        {ready && !fixed ? (
          <p>
            提出の締切：{stamp(deadline(month))}　状態：
            {data?.submissions?.[0]
              ? "提出済み（" + stamp(data.submissions[0].submitted_at) + "）"
              : "未提出"}
          </p>
        ) : ready && data?.confirmation?.confirmed_at ? (
          <p>{"確定：" + stamp(data.confirmation.confirmed_at)}</p>
        ) : null}
      </div>
      <ResultMessage>{error}</ResultMessage>
      {!data ? (
        <LiffLoading />
      ) : months.length === 0 ? (
        <p>{!tabView ? "シフトはまだありません。" : fixed ? "確定したシフトはまだありません。" : "提出するシフトはありません。"}</p>
      ) : data.message && !fixed ? <p>{data.message}</p> : (
        <>
          {!fixed && !data.editable && <p>{closedMessage}</p>}
          {!tabView && fixed && <p>日を押すとシフトを変更できます。</p>}
          {fixed ? (
            <ConfirmedShiftDays key={month} rows={rows} confirmed={Boolean(data.confirmation)}
              mode={data.mode} defaults={data.defaults} options={data.options} holidays={holidays ?? []}
              endpoint={endpoint} token={token} leader={data.leader}
              onChange={row => setRows(previous => previous.map(day => day.work_date === row.work_date ? row : day))}
            />
          ) : data.mode === "default" ? (
            <DefaultShiftDays
              options={data.options}
              rows={rows}
              defaults={data.defaults}
              onChange={setRows}
              disabled={busy || fixed || !data.editable}
              showSummary={!canSubmit}
            />
          ) : (
            <ShiftDays
              rows={rows}
              onChange={setRows}
              disabled={busy || fixed || !data.editable}
              holidays={data.holidays}
              showSummary={!canSubmit}
            />
          )}
          {!fixed && (
            <div className={formStyles.shiftNote}>
              <label>
                備考
                <TextArea
                  aria-label="備考"
                  value={note}
                  maxLength={500}
                  readOnly={fixed || !data.editable}
                  disabled={busy}
                  rows={3}
                  onChange={(event) => setNote(event.target.value)}
                />
              </label>
              {canSubmit && (
                <p>
                  {data.mode === "default"
                    ? "ほかの時間を希望する場合は、備考に記入してください。"
                    : "18:30 以降の開始を希望する場合は、備考に記入してください。"}
                </p>
              )}
            </div>
          )}
          {!fixed && (
            <SubmitButton
              busy={busy}
              disabled={!data.editable}
              onClick={() => void submit()}
            >
              {canSubmit ? `${shiftSummary(rows, holidays)} にて提出する` : "提出する"}
            </SubmitButton>
          )}
        </>
      )}
      {done && <DoneOverlay title="提出しました" />}
    </section>
  );
}

export default function MyShift(props: {
  endpoint?: string;
  token?: string;
  initial?: MyData;
  title?: string;
  view?: ShiftView;
}) {
  return <MyShiftPanel key={props.view} {...props} />;
}
