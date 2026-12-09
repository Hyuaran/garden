"use client";
import FilterRow from "@/app/system/_components/FilterBox/FilterRow";
import ChoiceFilter from "@/app/system/_components/ChoiceFilter";
import { useEffect, useState } from "react";
import { CLARITY_MASK } from "@/app/_lib/clarity-mask";
import { PageHeader } from "../_components/PageHeader";
import {
  SUBMISSION_LABELS,
  type SubmissionRow,
  SUBMISSION_STATUS_LABELS,
  isValidCommuteFare,
} from "@/app/system/mypage/_lib/submission-types";
import { colors } from "../_constants/colors";
import { submissionFields } from "@/app/system/mypage/_lib/submission-fields";
const STATUS = SUBMISSION_STATUS_LABELS;
export default function InboxPage() {
  const [rows, setRows] = useState<SubmissionRow[]>([]),
    [type, setType] = useState(""),
    [status, setStatus] = useState(""),
    [selected, setSelected] = useState<SubmissionRow | null>(null),
    [oneWay, setOneWay] = useState("");
  async function load() {
    const q = new URLSearchParams();
    if (type) q.set("type", type);
    if (status) q.set("status", status);
    const response = await fetch(`/api/root/inbox?${q}`, { cache: "no-store" });
    if (response.ok) setRows((await response.json()).rows ?? []);
  } // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    void load();
  }, [type, status]);
  async function action(action: string) {
    if (!selected) return;
    await fetch("/api/root/inbox", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id: selected.id, action, oneWay: Number(oneWay) }),
    });
    setSelected(null);
    setOneWay("");
    await load();
  }
  return (
    <div>
      <PageHeader
        title="届出受信箱"
        description="従業員から届いた申請を確認し、対応します"
      />
      <FilterRow style={{ display: "flex", gap: 12, marginBottom: 18 }}>
        <ChoiceFilter label="種類で絞り込み" value={type} onValueChange={value => setType(value)}>
          <option value="">すべての種類</option>
          {Object.entries(SUBMISSION_LABELS).map(([v, l]) => (
            <option value={v} key={v}>
              {l}
            </option>
          ))}
        </ChoiceFilter>
        <ChoiceFilter label="状態で絞り込み" value={status} onValueChange={value => setStatus(value)}>
          <option value="">すべての状態</option>
          {Object.entries(STATUS).map(([v, l]) => (
            <option value={v} key={v}>
              {l}
            </option>
          ))}
        </ChoiceFilter>
      </FilterRow>
      <div style={{ display: "grid", gap: 10 }}>
        {rows.map((row) => (
          <button
            key={row.id}
            onClick={() => {
              setSelected(row);
              setOneWay(row.submission_type === "commute_route" && isValidCommuteFare(row.payload.fare) ? String(row.payload.fare) : "");
            }}
            style={{
              padding: 16,
              textAlign: "left",
              border: `1px solid ${colors.border}`,
              borderRadius: 8,
              background: colors.bgPanel,
              color: colors.text,
            }}
          >
            <strong>{SUBMISSION_LABELS[row.submission_type]}</strong>　
            <span {...CLARITY_MASK}>{row.root_employees?.name ?? row.employee_id}</span>
            <span style={{ float: "right" }}>
              {STATUS[row.status] ?? row.status}
            </span>
            <div style={{ fontSize: 12, marginTop: 6 }}>
              {new Date(row.created_at).toLocaleString("ja-JP")} ／ Kintone:{" "}
              {row.kintone_status}
              {row.kintone_note ? `（${row.kintone_note}）` : ""}
              {["emergency_contact", "nda"].includes(row.submission_type)
                ? ` ／ PDF: ${row.pdf_status ?? "未生成"}`
                : ""}
            </div>
          </button>
        ))}
      </div>
      {selected ? (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 1000,
            display: "grid",
            placeItems: "center",
            background: "rgba(8,15,28,.55)",
          }}
         data-garden-modal="overlay">
          <section
            style={{
              width: "min(700px,90vw)",
              maxHeight: "85vh",
              overflow: "auto",
              padding: 24,
              borderRadius: 12,
              background: colors.bgPanel,
              color: colors.text,
            }}
           data-garden-modal="panel">
            <h2>{SUBMISSION_LABELS[selected.submission_type]}</h2>
            <dl>
              {Object.entries(selected.payload).map(([k, v]) => (
                <div key={k}>
                  <dt style={{ fontWeight: 700 }}>{submissionFields[selected.submission_type]?.find(([key]) => key === k)?.[1] ?? (selected.submission_type === "commute_route" && k === "station" ? "新しい最寄り駅" : k)}</dt>
                  <dd>{String(v)}</dd>
                </div>
              ))}
            </dl>
            {["emergency_contact", "nda"].includes(selected.submission_type) ? (
              <div>
                {selected.pdf_status === "generated" &&
                selected.pdf_drive_url ? (
                  <a
                    href={selected.pdf_drive_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    届出PDFを開く
                  </a>
                ) : (
                  <p>{selected.pdf_note ?? "届出PDFは未生成です。"}</p>
                )}
              </div>
            ) : null}
            {selected.submission_type === "commute_route" &&
            selected.status !== "awaiting_employee" ? (
              <label>
                片道金額
                <input
                  aria-label="片道金額"
                  inputMode="numeric"
                  value={oneWay}
                  onChange={(e) => setOneWay(e.target.value.replace(/\D/g, ""))}
                />
                <button onClick={() => void action("propose")}>
                  この金額で提案する
                </button>
              </label>
            ) : null}
            <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
              {["received", "in_progress"].includes(selected.status) ? (
                <button onClick={() => void action("advance")}>
                  {selected.status === "received"
                    ? "対応を始める"
                    : "完了にする"}
                </button>
              ) : null}
              {selected.kintone_status === "failed" ||
              selected.kintone_status === "skipped" ? (
                <button onClick={() => void action("retry_kintone")} data-modal-action="primary">
                  Kintone反映を再実行
                </button>
              ) : null}
              {["emergency_contact", "nda"].includes(
                selected.submission_type,
              ) && selected.pdf_status !== "generated" ? (
                <button onClick={() => void action("retry_pdf")}>
                  PDF再生成
                </button>
              ) : null}
              <button onClick={() => setSelected(null)} data-modal-action="secondary">閉じる</button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
