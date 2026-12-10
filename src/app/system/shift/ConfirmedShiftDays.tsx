"use client";
import { useRef, useState } from "react";
import {
  ActionButton, FieldLabel, FormDialog, RadioGroup, ResultMessage,
  SelectField, SubmitButton, TextField, formStyles,
} from "@/app/system/forms/_components/form-kit";
import {
  absenceNotice, canChangeShift, jstClock, shiftChangeDate, shiftChangeDialogResult, shiftChangeTime,
  unavailableShiftChange, type ChangeStatus,
} from "@/lib/shift/change";
import { shiftSummary, startOptions, weekend, type DefaultOption, type ShiftDay } from "@/lib/shift/rules";
import type { LeaderContact } from "@/lib/line/richmenu";
import ShiftCalendar, { ShiftDayLabel } from "./ShiftCalendar";
import styles from "./shift-change.module.css";

export type ConfirmedDay = ShiftDay & { updated_at?: string };
type Props = {
  rows: ConfirmedDay[];
  confirmed: boolean;
  endpoint: string;
  token?: string;
  leader?: LeaderContact | null;
  mode?: "telema" | "default";
  holidays: string[];
  defaults?: ShiftDay[];
  options?: DefaultOption[];
  onChange: (row: ConfirmedDay) => void;
};
type Choice = { start: string; end: string; label?: string };
type Selection = { row: ConfirmedDay; choices: Choice[] | null };
type SavedChange = { row: ConfirmedDay; status: ChangeStatus; kot_error: string | null; resume: string | null };

export default function ConfirmedShiftDays(props: Props) {
  const { rows, confirmed, mode, holidays, defaults, options } = props;
  const [selection, setSelection] = useState<Selection | null>(null);

  function availableChoices(row: ConfirmedDay, now: Date) {
    if (!row.updated_at || !canChangeShift(confirmed, row, undefined, now)) return null;
    const date = row.work_date;
    const base = defaults?.find(day => day.work_date === date);
    const candidates: Choice[] = mode === "default" ? [
      ...(base?.start_time && base.end_time ? [{ start: base.start_time, end: base.end_time, label: "既定の勤務" }] : []),
      ...(weekend(date) ? [] : (options ?? []).map(option => ({
        start: option.start_time.slice(0, 5), end: option.end_time.slice(0, 5), label: option.label,
      }))),
    ] : startOptions(date).map(start => ({ start, end: "21:00" }));
    const choices = candidates.filter(choice => canChangeShift(confirmed, row, choice.start, now));
    return !row.start_time && !choices.length && !canChangeShift(confirmed, row, null, now) ? null : choices;
  }

  const now = new Date();
  const today = jstClock(now).date;
  const close = () => setSelection(null);
  return <>
    <ShiftCalendar firstDate={rows[0]?.work_date} wide={mode === "default"}>
      {rows.map(row => {
        const holiday = holidays.includes(row.work_date);
        const closed = holiday && !row.start_time && row.day_kind !== "paid";
        const date = shiftChangeDate(row.work_date);
        const unavailable = !confirmed || !row.updated_at || row.work_date < today ||
          (row.work_date === today && availableChoices(row, now) === null);
        return <div className={[
          formStyles.shiftDay, weekend(row.work_date) ? formStyles.shiftWeekend : "",
          holiday ? formStyles.shiftClosed : "",
          unavailable ? styles.unavailable : "",
        ].join(" ")} key={row.work_date}>
          <ActionButton className={styles.dayLeft} aria-label={date + "のシフトを変更する"}
            onClick={() => setSelection({ row, choices: availableChoices(row, new Date()) })}>
            <ShiftDayLabel date={row.work_date} longLabel={date} />
            <span className={closed ? undefined : styles.dayTime}>
              {closed ? "定休日" : shiftChangeTime(row.day_kind, row.start_time, row.end_time)}
            </span>
          </ActionButton>
        </div>;
      })}
    </ShiftCalendar>
    <p>{shiftSummary(rows, holidays.filter(date => !rows.some(row => row.work_date === date && row.start_time)))}</p>
    {selection && (selection.choices === null
      ? <FormDialog size="sm" className={styles.dialog}
          title={shiftChangeDate(selection.row.work_date) + "のシフト変更"} onClose={close}
          actions={<ActionButton onClick={close}>閉じる</ActionButton>}>
          <p>{unavailableShiftChange}</p>
          <p>{confirmed ? "過ぎた日と、開始時刻を過ぎた当日は変更できません。" :
            "シフトが確定していない月は変更できません。"}</p>
        </FormDialog>
      : <ChangeDialog row={selection.row} choices={selection.choices} endpoint={props.endpoint} token={props.token}
      leader={props.leader}
      teamHoliday={holidays.includes(selection.row.work_date)} defaultMode={mode === "default"}
      onClose={close} onSaved={props.onChange} />)}
  </>;
}

function ChangeDialog({ row, choices, endpoint, token, leader, teamHoliday, defaultMode, onClose, onSaved }: {
  row: ConfirmedDay;
  choices: Choice[];
  endpoint: string;
  token?: string;
  leader?: LeaderContact | null;
  teamHoliday: boolean;
  defaultMode: boolean;
  onClose: () => void;
  onSaved: (row: ConfirmedDay) => void;
}) {
  const current = choices.findIndex(choice => choice.start === row.start_time?.slice(0, 5) &&
    choice.end === (row.end_time?.slice(0, 5) ?? "21:00"));
  const [kind, setKind] = useState(row.start_time && choices.length ? "出勤" : "休み");
  // 今のシフトに合う勤務が無いときは、別の時刻を勝手に選ばない（選んでください）
  const [index, setIndex] = useState(current);
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [step, setStep] = useState<"input" | "confirm" | "contact">("input");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<SavedChange | null>(null);
  const sending = useRef(false);
  const choice = choices[index];
  const before = shiftChangeTime(row.day_kind, row.start_time, row.end_time);

  function confirm() {
    if (kind === "出勤" && !choice) {
      setError(defaultMode ? "勤務時間を選んでください。" : "開始時刻を選んでください。");
      return;
    }
    if (!reason.trim()) {
      setError("理由を入力してください。");
      return;
    }
    setError("");
    setStep("confirm");
  }

  async function submit() {
    if (step !== "confirm" || sending.current || saved) return;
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
      setSaved(result);
      onSaved(result.row);
    } catch {
      setError("シフトを変更できませんでした。");
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return <FormDialog size="sm" className={styles.dialog}
    title={shiftChangeDate(row.work_date) + "のシフト変更"}
    dismissible={!busy} onClose={onClose}
    actions={saved ? <ActionButton key="close" autoFocus onClick={onClose}>閉じる</ActionButton> :
      step === "confirm" ? <div className={styles.dialogActions}>
        <SubmitButton autoFocus busy={busy} onClick={() => void submit()}>はい、連絡しました</SubmitButton>
        <ActionButton disabled={busy} onClick={() => { setError(""); setStep("contact"); }}>
          いいえ、連絡していません
        </ActionButton>
      </div> : step === "contact" ? <div className={styles.dialogActions}>
        {leader && <a className={formStyles.actionButton} href={leader.url}
          target={token ? "_self" : "_blank"} rel="noopener noreferrer">
          {leader.name.split(" ")[0]}さんに LINE で連絡する
        </a>}
        <ActionButton autoFocus onClick={() => setStep("input")}>戻る</ActionButton>
      </div> : <SubmitButton busy={false} onClick={confirm}>変更を送信する</SubmitButton>}>
    {saved ? <>
      {saved.status !== "failed" && <p>送信しました。</p>}
      <p>{before} → {shiftChangeTime(saved.row.day_kind, saved.row.start_time, saved.row.end_time)}</p>
      <ResultMessage success={saved.status !== "failed"}>
        {shiftChangeDialogResult(saved.status, saved.kot_error, saved.resume)}
      </ResultMessage>
      {!saved.row.start_time && <p>{absenceNotice}。</p>}
    </> : step === "confirm" ? <>
      <p>リーダーへ事前に連絡しましたか？</p>
      <ResultMessage>{error}</ResultMessage>
    </> : step === "contact" ? <p>
      {leader ? `先に${leader.name.split(" ")[0]}さんへ連絡してください。連絡したら、もう一度送信してください。` :
        "リーダーの連絡先が登録されていません。直接リーダーへ連絡してから、もう一度送信してください。"}
    </p> : <>
    <ResultMessage>{error}</ResultMessage>
    <p>現状のシフト：{before}</p>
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
