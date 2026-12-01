// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { PointRow } from "@/lib/product-points";
import seeds from "@/lib/product-points/initial-values.json";
import ProductPointsClient from "./ProductPointsClient";

const save = vi.hoisted(() => vi.fn());
const refresh = vi.hoisted(() => vi.fn());
vi.mock("./actions", () => ({ savePoint: save, refreshPoints: refresh }));
vi.mock(
  "@/app/system/_components/ViewPermissionButton/SystemViewContext",
  () => ({
    SystemViewButton: () => null,
    SystemViewHeading: ({ children }: { children: React.ReactNode }) => (
      <>{children}</>
    ),
  }),
);
vi.mock("@/app/system/_components/DataTable/DataTable", () => ({
  default: ({
    rows,
    columns,
    onRowClick,
  }: {
    rows: PointRow[];
    columns: { id: string; label: string; value: (row: PointRow) => string }[];
    onRowClick: (row: PointRow) => void;
  }) => (
    <>
    <div>{columns.find(column => column.id === "construction")?.label}</div>
    <div data-testid="rows">
      {rows.map((row) => (
        <button key={row.id} onClick={() => onRowClick(row)}>
          {row.product} {row.total_points} {row.start_date} {row.end_date}
          <span>{columns.find(column => column.id === "construction")?.value(row)}</span>
        </button>
      ))}
    </div>
    </>
  ),
}));
const row = {
  ...seeds[0],
  id: "source",
  channel: "hakuchi",
  start_date: "2026-11-01",
  end_date: null,
  closer_points: 1,
  updated_at: "2026-11-12T00:00:00Z",
  updated_by: null,
  note: null,
} as PointRow;
afterEach(() => {
  cleanup();
  save.mockReset();
  refresh.mockReset();
});

it("更新中は二重に呼ばず、取得した行と時刻を表示する", async () => {
  let finish!: (value: unknown) => void;
  refresh.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  render(<ProductPointsClient initialRows={[row]} canWrite={false} today="2026-11-12" />);
  const button = screen.getByRole("button", { name: "付与ポイント表を読み直す" });
  fireEvent.click(button);
  expect(button).toBeDisabled();
  fireEvent.click(button);
  expect(refresh).toHaveBeenCalledTimes(1);
  finish({ rows: [{ ...row, product: "最新商材" }], checkedAt: "2026-11-13T01:02:03Z" });
  expect(await screen.findByText(/最新商材/)).toBeInTheDocument();
  await waitFor(() => expect(button).toBeEnabled());
  expect(screen.getByText("最終更新：2026/11/13(金) 10:02:03")).toBeInTheDocument();
});

it("更新失敗を画面に出し、再度押せる", async () => {
  refresh.mockRejectedValue(new Error("offline"));
  render(<ProductPointsClient initialRows={[row]} canWrite={false} today="2026-11-12" />);
  const button = screen.getByRole("button", { name: "付与ポイント表を読み直す" });
  fireEvent.click(button);
  expect(await screen.findByText(/付与ポイント表を読み直せませんでした/)).toBeInTheDocument();
  expect(button).toBeEnabled();
});

it("閲覧者に追加・保存・期間切り替えを出さない", () => {
  render(
    <ProductPointsClient
      initialRows={[row]}
      canWrite={false}
      today="2026-11-12"
    />,
  );
  expect(screen.queryByText("追加する")).toBeNull();
  fireEvent.click(screen.getByText(/BIGLOBE光/));
  expect(screen.queryByText("保存する")).toBeNull();
  expect(screen.queryByText("この日から新しいポイントにする")).toBeNull();
  expect(screen.getByLabelText("商材")).toBeDisabled();
});

it("期間切り替えは先に2行を表示し、失敗したら元へ戻す", async () => {
  let finish: (value: { error: string }) => void = () => {};
  save.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  render(
    <ProductPointsClient initialRows={[row]} canWrite today="2026-11-12" />,
  );
  fireEvent.click(screen.getByText(/BIGLOBE光/));
  fireEvent.click(screen.getByText("この日から新しいポイントにする"));
  fireEvent.change(screen.getByLabelText("合計付与ポイント"), {
    target: { value: "2" },
  });
  fireEvent.click(screen.getByText("保存"));
  expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ total_points: 2 }),
    "source",
    row.updated_at,
    true,
  );
  fireEvent.click(screen.getByLabelText("終了期間も表示"));
  expect(screen.getByTestId("rows").children).toHaveLength(2);
  finish({ error: "保存に失敗しました。" });
  await waitFor(() =>
    expect(screen.getByTestId("rows").children).toHaveLength(1),
  );
  expect(screen.getAllByText("保存に失敗しました。").length).toBeGreaterThan(0);
});

it("重複は上で知らせ、保存を呼ばない", () => {
  render(
    <ProductPointsClient initialRows={[row]} canWrite today="2026-11-12" />,
  );
  fireEvent.click(screen.getByText("追加する"));
  fireEvent.change(screen.getByLabelText("商材"), {
    target: { value: row.product },
  });
  fireEvent.click(screen.getByText("保存"));
  expect(save).not.toHaveBeenCalled();
  expect(
    screen.getAllByText(/同じ商材・獲得方法で期間が重なっています/).length,
  ).toBeGreaterThan(0);
});

it("同じ商材の工事種別を指定順で表示し、編集した値を保存に渡す", async () => {
  const transfer: PointRow = { ...row, id: "transfer", sort_order: 10, construction_type: "事業者変更・転用" };
  const newLine: PointRow = { ...row, id: "new", sort_order: 20, end_date: "2026-11-30", construction_type: "新規" };
  save.mockResolvedValue({ rows: [{ ...row, construction_type: "新規", start_date: "2026-12-01" }] });
  render(<ProductPointsClient initialRows={[transfer, newLine, row]} canWrite today="2026-11-30" />);
  expect(screen.getByText("工事種別")).toBeInTheDocument();
  expect([...screen.getByTestId("rows").children].map(button => button.querySelector("span")?.textContent))
    .toEqual(["すべて", "新規", "事業者変更・転用"]);
  fireEvent.click(screen.getByRole("button", { name: /BIGLOBE光.*すべて/ }));
  fireEvent.change(screen.getByLabelText("工事種別"), { target: { value: "新規" } });
  fireEvent.change(screen.getByLabelText("開始日"), { target: { value: "2026-12-01" } });
  fireEvent.click(screen.getByText("保存"));
  await waitFor(() => expect(save).toHaveBeenCalledWith(
    expect.objectContaining({ construction_type: "新規" }), "source", row.updated_at, false,
  ));
});
