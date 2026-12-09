import { afterEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import MyShift from "./MyShift";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function response(mode = "telema") {
  return {
    eligible: true, mode, editable: true,
    submit_months: [{ month: "2026-12", editable: true }],
    confirmed_months: [{ month: "2026-11" }],
    wish: [{ work_date: "2026-12-02", start_time: "14:00" }],
    confirmed: [{ work_date: "2026-11-02", start_time: "16:00", end_time: "20:00" }],
    submissions: [{ submitted_at: "2026-11-04T00:00:00Z", note: "希望" }],
  };
}

it.each(["telema", "default"])("%sの確定行だけの月は変更できず、備考・提出・月ラジオがない", async mode => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(response(mode))));
  render(<MyShift view="confirmed" />);
  fireEvent.click(await screen.findByRole("button", { name: /11\/2（.）のシフトを変更する/ }));
  const dialog = screen.getByRole("dialog", { name: /11\/2（.）のシフト変更/ });
  expect(dialog).toHaveTextContent("この日は変更できません。");
  expect(dialog).toHaveTextContent("シフトが確定していない月は変更できません。");
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /提出する$/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(screen.queryByText(/まだ確定していません/)).not.toBeInTheDocument();
  expect(screen.queryByText(/^確定：/)).not.toBeInTheDocument();
});

it("確定が0か月なら案内だけを出す", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ ...response(), confirmed_months: [] })));
  render(<MyShift view="confirmed" />);
  await screen.findByText("確定したシフトはまだありません。");
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
});

it("日本時間の今月を確定で開き、年月順に並べた月から提出へ切り替えられる", async () => {
  vi.setSystemTime(new Date("2026-11-30T15:00:00Z"));
  const fetcher = vi.fn(async (url: string) => {
    const query = new URLSearchParams(url.split("?")[1]);
    return Response.json({
      ...response(),
      submit_months: ["2027-02", "2026-12", "2027-01"].map(month => ({ month, editable: true })),
      confirmed_months: [{ month: "2026-12" }],
      confirmed: [{ work_date: "2026-12-02", start_time: "16:00", end_time: "20:00" }],
      wish: [{ work_date: "2027-01-02", start_time: "14:00" }],
      confirmation: query.get("view") === "confirmed"
        ? { confirmed_at: "2026-11-30T00:00:00Z", confirmed_by_name: "担当者" }
        : null,
    });
  });
  vi.stubGlobal("fetch", fetcher);
  render(<MyShift title="自分のシフト" />);
  await screen.findByRole("button", { name: /12\/2（.）のシフトを変更する/ });
  expect(screen.getAllByRole("radio").map(radio => radio.parentElement?.textContent))
    .toEqual(["12月（確定）", "1月（提出）", "2月（提出）"]);
  expect(screen.getByRole("radio", { name: "12月（確定）" })).toBeChecked();
  expect(screen.getByText("日を押すとシフトを変更できます。")).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "備考" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /提出する$/ })).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toContain("view=confirmed&month=2026-12");

  fireEvent.click(screen.getByRole("radio", { name: "1月（提出）" }));
  await screen.findByRole("button", { name: /提出する$/ });
  expect(screen.getByRole("textbox", { name: "備考" })).toHaveValue("希望");
  expect(screen.getByRole("radio", { name: "1月（提出）" })).toBeChecked();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1][0]).toContain("view=mine&month=2027-01");
});

it.each([{ months: ["2027-02", "2027-01"] }, { months: ["2027-01"] }])(
  "今月がなければ最初の提出月を開き、1か月なら月ラジオを出さない ($months)",
  async ({ months }) => {
    vi.setSystemTime(new Date("2026-12-09T00:00:00Z"));
    const fetcher = vi.fn(async (url: string) => {
      const submit = url.includes("view=mine&month=2027-01");
      return Response.json({
        ...response(),
        confirmed_months: [],
        submit_months: months.map(month => ({ month, editable: true })),
        submissions: submit ? response().submissions : [],
      });
    });
    vi.stubGlobal("fetch", fetcher);
    render(<MyShift />);
    await screen.findByRole("button", { name: /提出する$/ });
    expect(screen.getByRole("textbox", { name: "備考" })).toHaveValue("希望");
    expect(fetcher).toHaveBeenCalledTimes(2);
    if (months.length > 1) {
      expect(screen.getByRole("radio", { name: "1月（提出）" })).toBeChecked();
    } else {
      expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    }
  },
);

it("表示できる月がなければ案内だけを出す", async () => {
  const fetcher = vi.fn(async () => Response.json({ eligible: true, confirmed_months: [], submit_months: [] }));
  vi.stubGlobal("fetch", fetcher);
  render(<MyShift />);
  await screen.findByText("シフトはまだありません。");
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it.each(["mine", undefined] as const)("月一覧を取得するまで月とカレンダーを描かない (%s)", view => {
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  render(<MyShift view={view} />);
  expect(screen.getByText("読み込んでいます")).toBeInTheDocument();
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
});
