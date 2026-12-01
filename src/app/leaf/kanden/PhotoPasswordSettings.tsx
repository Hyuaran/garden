"use client";

import { useState } from "react";
import Modal from "@/app/system/_components/Modal/Modal";
import { ActionButton, ActionRow, ResultMessage, TextField } from "@/app/system/forms/_components/form-kit";
import { setKandenPhotoPassword } from "./photo-password-actions";

export default function PhotoPasswordSettings({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    setBusy(true);
    setError("");
    try {
      const result = await setKandenPhotoPassword(password);
      if (result.error) setError(result.error);
      else onSaved();
    } catch {
      setError("パスワードを設定できませんでした。もう一度お試しください。");
    } finally {
      setBusy(false);
    }
  }

  return <Modal title="画像保存のパスワードを設定" size="sm" onClose={onClose} dismissible={!busy}>
    <ResultMessage>{error}</ResultMessage>
    <form onSubmit={event => { event.preventDefault(); void save(); }}>
      <TextField aria-label="新しいパスワード" type="password" autoComplete="new-password" required
        value={password} onChange={event => setPassword(event.target.value)} disabled={busy} />
      <ActionRow>
        <ActionButton disabled={busy} onClick={onClose}>戻る</ActionButton>
        <ActionButton type="submit" disabled={busy || !password}>設定する</ActionButton>
      </ActionRow>
    </form>
  </Modal>;
}
