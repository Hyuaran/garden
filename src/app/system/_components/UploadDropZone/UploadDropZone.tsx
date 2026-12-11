"use client";

import { useRef, useState } from "react";
import styles from "./upload-drop-zone.module.css";

export default function UploadDropZone({ accept, notes, label, maxBytes, disabled, file, onFile, compact }: {
  accept: string;
  notes: string[];
  label: string;
  maxBytes: number;
  disabled?: boolean;
  file: File | null;
  onFile: (file: File) => void;
  compact?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  function choose(next?: File) {
    if (!next || disabled) return;
    if (!accept.split(",").some(extension => next.name.toLowerCase().endsWith(extension.trim()))) {
      setError(`ファイル形式を確認してください（${notes[0]}）。`);
    } else if (!next.size || next.size > maxBytes) {
      setError(`ファイルの容量を確認してください（${notes[1]}）。`);
    } else {
      setError("");
      onFile(next);
    }
  }
  return <>
    <input ref={input} hidden type="file" accept={accept} aria-label={label} disabled={disabled}
      onChange={event => {
        choose(event.target.files?.[0]);
        event.target.value = "";
      }} />
    {compact ? <button type="button" className={styles.compact} disabled={disabled} onClick={() => input.current?.click()}>{label}</button>
    : <div className={`${styles.dropZone} ${dragging && !disabled ? styles.active : ""}`}
      onClick={() => { if (!disabled) input.current?.click(); }}
      onDragOver={event => { event.preventDefault(); setDragging(true); }}
      onDragLeave={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
      onDrop={event => {
        event.preventDefault();
        setDragging(false);
        choose(event.dataTransfer.files[0]);
      }}>
      <svg className={styles.excel} viewBox="0 0 88 104" aria-hidden="true">
        <path d="M12 3h43l21 21v77H12z M55 3v22h21" />
        <path d="M23 45h42v37H23z M23 57h42 M23 69h42 M44 45v37" />
      </svg>
      {file ? <div className={styles.selected}><strong>{file.name}</strong>
        <button type="button" disabled={disabled} onClick={event => { event.stopPropagation(); input.current?.click(); }}>選び直す</button>
      </div> : <>
        <div className={styles.notes}>{notes.map(note => <span key={note}>{note}</span>)}</div>
        <button type="button" className={styles.upload} disabled={disabled}
          onClick={event => { event.stopPropagation(); input.current?.click(); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 16V4m0 0L7 9m5-5 5 5M5 15v4h14v-4" /></svg>{label}
        </button>
      </>}
    </div>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
  </>;
}
