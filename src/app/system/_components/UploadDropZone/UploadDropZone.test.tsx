import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import UploadDropZone from "./UploadDropZone";

it("Excelを選ぶ・選び直す・ドラッグで置く操作を受け付け、他の形式や容量超過を断る", () => {
  const selected = vi.fn();
  function Fixture() {
    const [file, setFile] = useState<File | null>(null);
    return <UploadDropZone accept=".xlsm,.xlsx" notes={["Excel（.xlsm・.xlsx）", "20MBまで"]}
      label="管理表をアップロード" maxBytes={20 * 1024 * 1024} file={file}
      onFile={next => { setFile(next); selected(next); }} />;
  }
  render(<Fixture />);
  const input = screen.getByLabelText<HTMLInputElement>("管理表をアップロード");
  const browse = vi.spyOn(input, "click");
  fireEvent.click(screen.getByRole("button", { name: "管理表をアップロード" }));
  expect(browse).toHaveBeenCalledTimes(1);
  const first = new File(["sheet"], "管理表.xlsm");
  fireEvent.change(input, { target: { files: [first] } });
  expect(screen.getByText(first.name)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "選び直す" }));
  expect(browse).toHaveBeenCalledTimes(2);

  const zone = screen.getByRole("button", { name: "選び直す" }).parentElement!.parentElement!;
  fireEvent.drop(zone, { dataTransfer: { files: [new File(["other"], "契約書.pdf")] } });
  expect(screen.getByRole("alert")).toHaveTextContent("ファイル形式を確認");
  const oversized = new File(["sheet"], "大きい管理表.xlsx");
  Object.defineProperty(oversized, "size", { value: 20 * 1024 * 1024 + 1 });
  fireEvent.change(input, { target: { files: [oversized] } });
  expect(screen.getByRole("alert")).toHaveTextContent("20MBまで");
  expect(selected).toHaveBeenCalledTimes(1);

  const replacement = new File(["sheet"], "別の管理表.xlsx");
  fireEvent.dragOver(zone);
  fireEvent.drop(zone, { dataTransfer: { files: [replacement] } });
  expect(selected).toHaveBeenLastCalledWith(replacement);
  expect(screen.getByText(replacement.name)).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});
