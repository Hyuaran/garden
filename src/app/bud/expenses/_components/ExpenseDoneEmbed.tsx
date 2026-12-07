"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { ExpenseDonePanel } from "./ExpenseDonePanel";

// 完了タブの中身を #tab-done へ描く。
// ★埋め込みHTMLは後から描き直されて入れ物が替わることがあるので、
//   ExpenseBookingEmbed と同じく setInterval で常に確かめて入れ直す（1回きりの再試行にしない）。
export function ExpenseDoneEmbed() {
  const [el, setEl] = useState<HTMLElement | null>(null);

  useEffect(() => {
    // 完了タブのボタンと入れ物は page.tsx の HTML にある。HTML は描き直されることがあるので、常に今の入れ物を探す
    const tick = () => {
      const tab = document.getElementById("tab-done");
      if (tab) setEl((current) => (current === tab ? current : tab));
    };
    const first = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 300);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, []);

  if (!el) return null;
  return createPortal(<ExpenseDonePanel />, el);
}
