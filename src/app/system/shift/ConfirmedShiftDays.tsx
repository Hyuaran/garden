"use client";
import { useRef, useState } from "react";
import {
  ActionButton, FieldLabel, FormDialog, RadioGroup, ResultMessage,
  SelectField, SubmitButton, TextField, formStyles,
} from "@/app/system/forms/_components/form-kit";
import {
  canChangeShift, changeResult, shiftChangeDate, shiftChangeTime,
  unavailableShiftChange, type ChangeStatus,
} from "@/lib/shift/change";
import { shiftSummary, startOptions, weekend, type DefaultOption, type ShiftDay } from "@/lib/shift/rules";
import ShiftCalendar, { ShiftDayLabel } from "./ShiftCalendar";
import styles from "./shift-change.module.css";

export type ConfirmedDay = ShiftDay & { updated_at?: string };
type Props = {
  rows: ConfirmedDay[];
  confirmed: boolean;
  endpoint: string;
  token?: string;
  mode?: "telema" | "default";
  holidays: string[];
  defaults?: ShiftDay[];
  options?: DefaultOption[];
  onChange: (row: ConfirmedDay) => void;
};
type Choice = { start: string; end: string; label?: string };
type Selection = { row: ConfirmedDay; choices: Choice[] };

export default function ConfirmedShiftDays(props: Props) {
  const { rows, confirmed, mode, holidays, defaults, options } = props;
  const [selection, setSelection] = useState<Selection | null>(null);
  const [message, setMessage] = useState("");
  const [success, setSuccess] = useState(false);

  function open(row: ConfirmedDay) {
    const date = row.work_date;
    const base = defaults?.find(day => day.work_date === date);
    const candidates: Choice[] = mode === "default" ? [
      ...(base?.start_time && base.end_time ? [{ start: base.start_time, end: base.end_time, label: "既定の勤務" }] : []),
      ...(weekend(date) ? [] : (options ?? []).map(option => ({
        start: option.start_time.slice(0, 5), end: option.end_time.slice(0, 5), label: option.label,
      }))),
    ] : startOptions(date).map(start => ({ start, end: "21:00" }));
    const choices = candidates.filter(choice => canChangeShift(confirmed, row, choice.start));
    if (!row.updated_at || !canChangeShift(confirmed, row) ||
        (!row.start_time && !choices.length && !canChangeShift(confirmed, row, null))) {
      setSuccess(false);
      setMessage(unavailableShiftChange);
      return;
    }
    setMessage("");
    setSelection({ row, choices });
  }

  return <>
    <ResultMessage success={success}>{message}</ResultMessage>
    <ShiftCalendar firstDate={rows[0]?.work_date} wide={mode === "default"}>
      {rows.map(row => {
        const holiday = holidays.includes(row.work_date);
        const date = shiftChangeDate(row.work_date);
        return <div className={[
          formStyles.shiftDay, weekend(row.work_date) ? formStyles.shiftWeekend : "",
          holiday ? formStyles.shiftClosed : "",
        ].join(" ")} key={row.work_date}>
          <ActionButton className={styles.day} aria-label={date + "のシフトを変更する"} onClick={() => open(row)}>
            <ShiftDayLabel date={row.work_date} longLabel={date} />
            <span>{holiday && !row.start_time && row.day_kind !== "paid"
              ? "定休日" : shiftChangeTime(row.day_kind, row.start_time, row.end_time)}</span>
          </ActionButton>
        </div>;
      })}
    </ShiftCalendar>
    <p>{shiftSummary(rows, holidays.filter(date => !rows.some(row => row.work_date === date && row.start_time)))}</p>
    {selection && <ChangeDialog {...selection} endpoint={props.endpoint} token={props.token}
      teamHoliday={holidays.includes(selection.row.work_date)} defaultMode={mode === "default"}
      onClose={() => setSelection(null)}
      onSaved={(row, status, error, resume) => {
        props.onChange(row);
        if (status !== "failed") setSelection(null);
        setSuccess(status !== "failed");
        setMessage(changeResult(status, error, resume));
      }} />}
  </>;
}

function ChangeDialog({ row, choices, endpoint, token, teamHoliday, defaultMode, onClose, onSaved }: Selection & {
  endpoint: string;
  token?: string;
  teamHoliday: boolean;
  defaultMode: boolean;
  onClose: () => void;
  onSaved: (row: ConfirmedDay, status: ChangeStatus, error: string | null, resume: string | null) => void;
}) {
  const current = choices.findIndex(choice => choice.start === row.start_time?.slice(0, 5) &&
    choice.end === (row.end_time?.slice(0, 5) ?? "21:00"));
  const [kind, setKind] = useState(row.start_time && choices.length ? "出勤" : "休み");
  // 今のシフトに合う勤務が無いときは、別の時刻を勝手に選ばない（選んでください）
  const [index, setIndex] = useState(current);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [savedFailure, setSavedFailure] = useState(false);
  const sending = useRef(false);
  const choice = choices[index];

  async function submit() {
    if (sending.current || savedFailure) return;
    if (kind === "出勤" && !choice) {
      setError(defaultMode ? "勤務時間を選んでください。" : "開始時刻を選んでください。");
      return;
    }
    if (!reason.trim()) {
      setError("理由を入力してください。");
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    try {
      const work = kind === "出勤";
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
        body: JSON.stringify({
          work_date: row.work_date, expected: row.updated_at,
          kind: work ? "work" : "rest", start: work ? choice?.start : null,
          end: work ? choice?.end : null, reason,
        }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error || "シフトを変更できませんでした。");
        return;
      }
      if (result.status === "failed") {
        setSavedFailure(true);
        setError(changeResult(result.status, result.kot_error));
      }
      onSaved(result.row, result.status, result.kot_error, result.resume);
    } catch {
      setError("シフトを変更できませんでした。");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <FormDialog size="sm" className={styles.dialog}
    title={shiftChangeDate(row.work_date) + "のシフトを変更する"}
    dismissible={!busy} onClose={onClose}
    actions={savedFailure ? <ActionButton onClick={onClose}>閉じる</ActionButton> :
      <SubmitButton busy={busy} onClick={() => void submit()}>変更する</SubmitButton>}>
    <ResultMessage>{error}</ResultMessage>
    {!savedFailure && <>
    <p>今のシフト：{shiftChangeTime(row.day_kind, row.start_time, row.end_time)}</p>
    <RadioGroup name="shift-change-kind" label="変更後" options={choices.length ? ["出勤", "休み"] : ["休み"]}
      value={kind} onChange={setKind} disabled={busy} />
    {kind === "出勤" && <div className={styles.times}>
      <SelectField aria-label={defaultMode ? "勤務時間" : "開始時刻"} value={index < 0 ? "" : String(index)} disabled={busy}
        onChange={event => { if (event.target.value !== "") setIndex(Number(event.target.value)); }}>
        {choices.map(({ start, end, label }, i) =>
          <option value={i} key={i}>{defaultMode ? [label, start + "〜" + end].filter(Boolean).join(" ") : start}</option>)}
      </SelectField>
      {!defaultMode && <><span>〜</span><SelectField aria-label="終了時刻" value="21:00" disabled>
        <option value="21:00">21:00</option></SelectField></>}
    </div>}
    <FieldLabel label="理由" required>
      <TextField aria-label="理由" required maxLength={200} value={reason} disabled={busy}
        onChange={event => setReason(event.target.value)} />
    </FieldLabel>
    {kind === "出勤" && teamHoliday && <p className={styles.warning}>
      この日はテレマの定休日です。チームで稼働が決まっている場合だけ変更してください。
    </p>}
    {kind === "休み" && <p>休みにすると、管理表のときに KING OF TIME で欠勤の入力が必要になります。</p>}
    </>}
  </FormDialog>;
}
