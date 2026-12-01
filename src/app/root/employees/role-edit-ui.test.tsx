import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  canWrite: true,
  operatorRole: "super_admin" as "super_admin" | "admin" | "manager" | "staff",
  fetchEmployees: vi.fn(),
  fetchCompanies: vi.fn(),
  fetchSalarySystems: vi.fn(),
  upsertEmployee: vi.fn(),
  updateEmployeeGardenRole: vi.fn(),
  setEmployeeActive: vi.fn(),
  audit: vi.fn(),
}));

vi.mock("../_lib/queries", () => ({
  fetchEmployees: mocks.fetchEmployees,
  fetchCompanies: mocks.fetchCompanies,
  fetchSalarySystems: mocks.fetchSalarySystems,
  upsertEmployee: mocks.upsertEmployee,
  updateEmployeeGardenRole: mocks.updateEmployeeGardenRole,
  setEmployeeActive: mocks.setEmployeeActive,
}));
vi.mock("../_state/RootStateContext", () => ({
  useRootState: () => ({
    canWrite: mocks.canWrite,
    rootUser: {
      user_id: "USER-001",
      employee_number: "0001",
      garden_role: mocks.operatorRole,
    },
  }),
}));
vi.mock("../_lib/audit", () => ({ writeAudit: mocks.audit }));
vi.mock("../_lib/useMasterShortcuts", () => ({
  useMasterShortcuts: () => ({ activeIndex: -1 }),
}));

import EmployeesPage from "./UrlViewClient";
import { GardenRoleField } from "./GardenRoleField";
import { VALIDATION_ERROR_BANNER } from "../_lib/validators";

const CHATWORK_TEST_TOKEN = ["01234567", "89abcdef", "01234567", "89abcdef"].join("");

const employee = {
  employee_id: "EMP-1404",
  employee_number: "1404",
  name: "毛利テスト",
  name_kana: "モウリテスト",
  company_id: "COMP-001",
  employment_type: "正社員",
  salary_system_id: "SAL-SYS-001",
  hire_date: "2026-01-01",
  termination_date: null,
  contract_end_on: null,
  kou_otsu: null,
  dependents_count: 0,
  deleted_at: null,
  email: "mouri@example.com",
  bank_name: "テスト銀行",
  bank_code: "1234",
  branch_name: "本店",
  branch_code: "123",
  account_type: "普通",
  account_number: "1234567",
  account_holder: "毛利テスト",
  account_holder_kana: "モウリテスト",
  kot_employee_id: null,
  innovera_extension: null,
  innovera_mobile_extension: null,
  mf_employee_id: null,
  call_recording_access: "default" as const,
  insurance_type: "加入",
  is_active: true,
  notes: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  garden_role: "staff" as const,
  chatwork_api_token_enc: null,
  chatwork_account_name: null,
  chatwork_token_updated_at: null,
};

const employeeWithoutBank = {
  ...employee,
  bank_name: "",
  bank_code: "",
  branch_name: "",
  branch_code: "",
  account_number: "",
  account_holder: "",
  account_holder_kana: "",
};

function renderPage() {
  return render(<EmployeesPage />);
}

async function openEmployee() {
  fireEvent.click(await screen.findByRole("cell", { name: "毛利テスト" }));
  await waitFor(()=>expect(screen.queryByText('履歴を読み込み中です。')).not.toBeInTheDocument());
  return screen.getByLabelText("Garden権限") as HTMLSelectElement;
}

async function openRoleDialog() {
  await openEmployee();
  fireEvent.click(await screen.findByRole("button", { name: "Garden 権限を変更する" }));
  return screen.getByLabelText("変更後") as HTMLSelectElement;
}

describe("Garden権限の編集UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(null,'','/root/employees');
    mocks.canWrite = true;
    mocks.operatorRole = "super_admin";
    mocks.fetchEmployees.mockResolvedValue([employee]);
    mocks.fetchCompanies.mockResolvedValue([
      { company_id: "COMP-001", company_name: "株式会社テスト" },
    ]);
    mocks.fetchSalarySystems.mockResolvedValue([
      { salary_system_id: "SAL-SYS-001", system_name: "正社員標準" },
    ]);
    mocks.upsertEmployee.mockResolvedValue(undefined);
    mocks.updateEmployeeGardenRole.mockResolvedValue(undefined);
    mocks.audit.mockResolvedValue(undefined);
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/root/employees/addresses")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({}),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ registered: false, accountName: null, updatedAt: null }),
      });
    }));
  });

  it("shows the saved roster timestamp on opening", async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ latest: { synced_at: "2026-10-20T21:00:00Z" } }) } as Response);
    renderPage();
    expect(await screen.findByText("従業員名簿最終更新：2026/10/21(水) 06:00")).toBeInTheDocument();
    expect(fetch).toHaveBeenCalledWith("/api/root/roster-sync", { cache: "no-store" });
    expect(screen.queryByText("最終同期 なし")).not.toBeInTheDocument();
    expect(screen.queryByText("名簿と同期")).not.toBeInTheDocument();
  });

  it("shows no timestamp and disables sync for managers", async () => {
    mocks.operatorRole = "manager";
    vi.mocked(fetch).mockResolvedValue({ ok: true, json: async () => ({ latest: null }) } as Response);
    renderPage();
    await screen.findByRole("cell", { name: "毛利テスト" });
    expect(screen.getByText("従業員名簿最終更新：未取得")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Kintone の従業員名簿と同期する" });
    expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(vi.mocked(fetch).mock.calls.every(([, options]) => options?.method !== "POST")).toBe(true);
  });

  it("syncs once while busy and updates the timestamp and result", async () => {
    let finish!: (value: Response) => void;
    vi.mocked(fetch).mockImplementation(async (_input, options) => {
      if (options?.method === "POST") return new Promise<Response>(resolve => { finish = resolve; });
      return { ok: true, json: async () => ({ latest: null }) } as Response;
    });
    renderPage();
    await screen.findByRole("cell", { name: "毛利テスト" });
    const button = screen.getByRole("button", { name: "Kintone の従業員名簿と同期する" });
    expect(button).not.toHaveAttribute("title");
    fireEvent.click(button);
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute("aria-busy", "true");
    fireEvent.click(button);
    expect(vi.mocked(fetch).mock.calls.filter(([, options]) => options?.method === "POST")).toHaveLength(1);
    expect(fetch).toHaveBeenCalledWith("/api/root/roster-sync", expect.objectContaining({ method: "POST", body: JSON.stringify({ dryRun: false }) }));
    finish({ ok: true, json: async () => ({ syncedAt: "2026-10-21T01:00:00Z", dryRun: false, updated: 3, authBanned: 1 }) } as Response);
    expect(await screen.findByText("従業員名簿最終更新：2026/10/21(水) 10:00")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("更新 3・無効化 1");
    await waitFor(() => expect(button).toBeEnabled());
  });

  it("共通の検索と列の絞り込みを使い、行から履歴を開く", async () => {
    renderPage();
    await screen.findByRole("cell", { name: "毛利テスト" });
    expect(screen.getByRole("searchbox", { name: "検索" })).toHaveAttribute("placeholder", "氏名・カナ・社員番号");
    expect(screen.queryByRole("button", { name: "編集" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "退職日の並べ替え・絞り込み" }));
    expect(screen.getByRole("checkbox", { name: "なし (1)" })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "OK" }));
    await openEmployee();
    expect(screen.getByRole("dialog", { name: "従業員を編集" })).toHaveAttribute("data-size", "lg");
    fireEvent.click(screen.getByRole("button", { name: "履歴を見る" }));
    expect(await screen.findByRole("dialog", { name: "毛利テスト（1404）の履歴" })).toHaveAttribute("data-size", "lg");
  });

  it("新規追加では履歴・権限変更・状態変更のボタンを出さない", async () => {
    renderPage();
    await screen.findByRole("cell", { name: "毛利テスト" });
    fireEvent.click(screen.getByRole("button", { name: "+ 新規追加" }));
    expect(screen.queryByRole("button", { name: "履歴を見る" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Garden 権限を変更する" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "無効にする" })).not.toBeInTheDocument();
  });

  it("全権管理者には指定順の日本語選択肢だけを編集可能で表示する", () => {
    render(
      <GardenRoleField
        operatorRole="super_admin"
        value="staff"
        onChange={vi.fn()}
      />,
    );
    const select = screen.getByLabelText("Garden権限") as HTMLSelectElement;
    expect(select).toBeEnabled();
    expect(Array.from(select.options, (option) => option.text)).toEqual([
      "管理者",
      "マネージャー",
      "正社員",
      "CS",
      "クローザー",
      "トス",
      "業務委託",
    ]);
    expect(Array.from(select.options, (option) => option.value)).not.toContain("super_admin");
    expect(screen.queryByText("closer")).not.toBeInTheDocument();
  });

  it.each(["admin", "manager"] as const)(
    "%s には変更理由を示して選択欄を無効化する",
    (operatorRole) => {
      render(
        <GardenRoleField
          operatorRole={operatorRole}
          value="staff"
          onChange={vi.fn()}
        />,
      );
      expect(screen.getByLabelText("Garden権限")).toBeDisabled();
      expect(screen.getByLabelText("Garden権限")).toHaveAttribute(
        "title",
        "Garden権限の変更は全権管理者のみ行えます",
      );
    },
  );

  it("一覧に日本語のGarden権限を表示する", async () => {
    renderPage();
    expect(await screen.findByRole("columnheader", { name: /Garden権限/ })).toBeInTheDocument();
    expect(screen.getAllByText("正社員")).toHaveLength(2);
  });

  it("一覧の住所列に今の住所を表示し、住所が無い人は未登録を表示する", async () => {
    mocks.fetchEmployees.mockResolvedValue([
      {
        ...employee,
        employee_id: "EMP-1559",
        employee_number: "1559",
        name: "吉田 陽菜",
        name_kana: "ヨシダ ヒナ",
      },
      {
        ...employee,
        employee_id: "EMP-0001",
        employee_number: "0001",
        name: "未登録 太郎",
        name_kana: "ミトウロク タロウ",
      },
    ]);
    vi.stubGlobal("fetch", vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/root/employees/addresses")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            "EMP-1559": {
              postal_code: "6360001",
              full: "奈良県北葛城郡王寺町舟戸1丁目1番25号",
              building: null,
              room: null,
              source: "roster",
              recorded_at: "2026-09-14T00:00:00.000Z",
            },
          }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ registered: false, accountName: null, updatedAt: null }),
      });
    }));

    renderPage();

    expect(await screen.findByRole("columnheader", { name: "住所" })).toBeInTheDocument();
    expect(screen.getByText("〒636-0001 奈良県北葛城郡王寺町舟戸1丁目1番25号")).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /EMP-0001/ })).toHaveTextContent("未登録");
  });

  it('4タブで住所と生年月日を編集し、変更した項目を保存する',async()=>{
    vi.mocked(fetch).mockImplementation(async input=>({ok:true,json:async()=>String(input).includes('/profile-history') ? {currentIds:{address:'a',contact:'c'},rows:[{id:'a',category:'address',payload:{city:'大阪市',room:'101'}},{id:'c',category:'contact',payload:{phone:'123'}}]} : {}} as Response));
    renderPage();await openEmployee();
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    fireEvent.change(screen.getByLabelText('生年月日'),{target:{value:'1990-01-02'}});
    fireEvent.click(screen.getByRole('tab',{name:'住所・連絡先'}));
    expect(screen.getByLabelText('市町村')).toHaveValue('大阪市');
    fireEvent.change(screen.getByLabelText('部屋番号'),{target:{value:'202'}});
    fireEvent.click(screen.getByRole('button',{name:'保存'}));
    await waitFor(()=>expect(mocks.upsertEmployee).toHaveBeenCalledTimes(1));
    expect(mocks.upsertEmployee).toHaveBeenCalledWith(expect.objectContaining({birthday:'1990-01-02',profile_changes:expect.objectContaining({address:{room:'202'}})}));
    expect(mocks.upsertEmployee.mock.calls[0][0].profile_changes).not.toHaveProperty('contact');
  });

  it("変更したgarden_roleを既存の保存経路へ含める", async () => {
    renderPage();
    const select = await openEmployee();
    expect(select).toHaveValue("staff");
    fireEvent.change(select, { target: { value: "closer" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(mocks.upsertEmployee).toHaveBeenCalledTimes(1));
    expect(mocks.upsertEmployee).toHaveBeenCalledWith(
      expect.objectContaining({ employee_id: "EMP-1404", garden_role: "closer" }),
    );
  });

  it("INNOVERA内線番号と通話録音権限を既存の保存経路へ含める", async () => {
    renderPage();
    await openEmployee();

    fireEvent.change(screen.getByLabelText("INNOVERA 内線番号（PC）"), {
      target: { value: "2040" },
    });
    fireEvent.change(screen.getByLabelText("INNOVERA 内線番号（モバイル）"), {
      target: { value: "1003" },
    });
    fireEvent.change(screen.getByLabelText("INNOVERA録音の権限"), {
      target: { value: "all_history_own_audio" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(mocks.upsertEmployee).toHaveBeenCalledTimes(1));
    expect(mocks.upsertEmployee).toHaveBeenCalledWith(
      expect.objectContaining({
        employee_id: "EMP-1404",
        innovera_extension: "2040",
        innovera_mobile_extension: "1003",
        call_recording_access: "all_history_own_audio",
      }),
    );
  });

  it("manager 未満には Chatwork 連携欄を非表示", async () => {
    mocks.operatorRole = "staff";
    renderPage();
    await openEmployee();
    expect(screen.queryByText("Chatwork 連携")).not.toBeInTheDocument();
  });

  it("Chatwork トークン保存後に入力を空にして登録済み状態を表示する", async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes("/api/root/employees/addresses")) {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({}),
        });
      }
      if (init?.method === "PUT") {
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({
            ok: true,
            accountName: "金亜奈",
            updatedAt: "2026-09-07T10:38:00.000Z",
          }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ registered: false, accountName: null, updatedAt: null }),
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderPage();
    await openEmployee();
    expect(await screen.findByText("Chatwork 連携")).toBeInTheDocument();

    const tokenInput = screen.getByLabelText(/API トークン/) as HTMLInputElement;
    fireEvent.change(tokenInput, { target: { value: CHATWORK_TEST_TOKEN } });
    fireEvent.click(screen.getByRole("button", { name: "接続を確認して保存" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      "/api/root/employees/EMP-1404/chatwork-token",
      expect.objectContaining({ method: "PUT" }),
    ));
    expect(await screen.findByText(/登録済み/)).toBeInTheDocument();
    expect(screen.getByText(/Chatwork 表示名：金亜奈/)).toBeInTheDocument();
    expect(tokenInput).toHaveValue("");
    expect(document.body.textContent).not.toContain(CHATWORK_TEST_TOKEN);
  });

  it("DB拒否時は開発者向け文字列を伏せて操作方法を表示する", async () => {
    mocks.upsertEmployee.mockRejectedValueOnce(
      new Error("upsertEmployee failed: P0001 enforce_garden_role_change: 現在の権限=(未認証)"),
    );
    renderPage();
    const select = await openEmployee();
    fireEvent.change(select, { target: { value: "closer" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(
      await screen.findByText(
        "Garden権限を変更できませんでした。全権管理者のアカウントで操作してください。",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/P0001/)).not.toBeInTheDocument();
    expect(screen.queryByText(/enforce_garden_role_change/)).not.toBeInTheDocument();
  });

  describe("退職日による口座必須の切り替え", () => {
    const bankLabels = ["銀行名", "金融機関コード（4桁）", "支店名", "支店コード（3桁）", "口座番号（7桁）", "口座名義", "口座名義カナ"];
    const field = (label: string) => screen.getByLabelText(new RegExp(`^${label.replace(/[()（）]/g, "\\$&")}(?:＊|$)`));
    const hasRequiredMark = (label: string) => field(label).closest("label")!.querySelector("span")!.textContent!.includes("＊");

    it("在籍者の口座7項目の必須エラーを保持し、退職日入力時には直ちに消す", async () => {
      mocks.fetchEmployees.mockResolvedValue([employeeWithoutBank]);
      renderPage();
      await openEmployee();
      fireEvent.click(screen.getByRole("tab", { name: "口座・通勤" }));
      bankLabels.forEach(label => expect(hasRequiredMark(label)).toBe(true));
      fireEvent.click(screen.getByRole("button", { name: "保存" }));
      expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(7);
      expect(screen.getAllByText("必須")).toHaveLength(4);
      expect(mocks.upsertEmployee).not.toHaveBeenCalled();

      fireEvent.change(screen.getByLabelText("退職日"), { target: { value: "2026-06-30" } });
      bankLabels.forEach(label => expect(hasRequiredMark(label)).toBe(false));
      expect(screen.getByRole("radiogroup", { name: "口座種別" }).parentElement!.textContent).not.toContain("＊");
      expect(screen.queryByText("必須")).not.toBeInTheDocument();
      expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
      expect(screen.queryByText(VALIDATION_ERROR_BANNER)).not.toBeInTheDocument();
      for (const label of ["従業員ID", "社員番号", "所属法人", "氏名", "雇用形態", "給与体系", "社会保険区分", "入社日"]) {
        expect(screen.getByLabelText(`${label}＊`, { exact: true })).toBeInTheDocument();
      }
      // 退職日があれば氏名カナ・メールは必須でなくなる（2026-12-01）
      for (const label of ["氏名カナ", "メールアドレス"]) expect(hasRequiredMark(label)).toBe(false);
      mocks.fetchEmployees.mockResolvedValue([{ ...employeeWithoutBank, termination_date: "2026-06-30" }]);
      fireEvent.click(screen.getByRole("button", { name: "保存" }));
      await waitFor(() => expect(mocks.upsertEmployee).toHaveBeenCalledTimes(1));
      expect(mocks.upsertEmployee).toHaveBeenCalledWith(expect.objectContaining({
        employee_id: employee.employee_id, termination_date: "2026-06-30", is_active: true,
        bank_name: "", bank_code: "", branch_name: "", branch_code: "",
        account_number: "", account_holder: "", account_holder_kana: "",
      }));
      expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({
        action: "master_update", targetId: employee.employee_id,
      }));
      expect(mocks.setEmployeeActive).not.toHaveBeenCalled();
      expect(await screen.findByRole("columnheader", { name: /退職日/ })).toBeInTheDocument();
      expect(await screen.findByRole("cell", { name: "2026-06-30" })).toBeInTheDocument();
    });

    it("退職日を再び空にすると口座の必須マークと7件の検証が戻る", async () => {
      mocks.fetchEmployees.mockResolvedValue([{ ...employeeWithoutBank, termination_date: "2026-06-30" }]);
      renderPage();
      await openEmployee();
      bankLabels.forEach(label => expect(hasRequiredMark(label)).toBe(false));
      fireEvent.change(screen.getByLabelText("退職日"), { target: { value: "" } });
      bankLabels.forEach(label => expect(hasRequiredMark(label)).toBe(true));
      fireEvent.click(screen.getByRole("button", { name: "保存" }));
      expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(7);
      expect(mocks.upsertEmployee).not.toHaveBeenCalled();
    });

    it("退職日があっても入力済みの不正な口座コードはエラーを維持する", async () => {
      mocks.fetchEmployees.mockResolvedValue([{ ...employeeWithoutBank, bank_code: "123" }]);
      renderPage();
      await openEmployee();
      fireEvent.click(screen.getByRole("button", { name: "保存" }));
      fireEvent.change(screen.getByLabelText("退職日"), { target: { value: "2026-06-30" } });
      expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(1);
      expect(screen.getByText("半角数字4桁")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "保存" }));
      expect(mocks.upsertEmployee).not.toHaveBeenCalled();
    });

    it("退職日保存と無効化は従来どおり独立した操作として監査される", async () => {
      mocks.fetchEmployees.mockResolvedValue([{ ...employeeWithoutBank, termination_date: "2026-06-30" }]);
      renderPage();
      await openEmployee();
      fireEvent.click(screen.getByRole("button", { name: "無効にする" }));
      await waitFor(() => expect(mocks.setEmployeeActive).toHaveBeenCalledWith(employee.employee_id, false));
      expect(mocks.audit).toHaveBeenCalledWith(expect.objectContaining({ action: "master_update", payload: { toggle_active: false } }));
      expect(mocks.upsertEmployee).not.toHaveBeenCalled();
    });

    it("編集権限がなければ退職者の編集・状態切り替えもできない", async () => {
      mocks.canWrite = false;
      mocks.operatorRole = "staff";
      mocks.fetchEmployees.mockResolvedValue([{ ...employeeWithoutBank, termination_date: "2026-06-30" }]);
      renderPage();
      await openEmployee();
      expect(screen.getByRole("button", { name: "保存" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "無効にする" })).toBeDisabled();
      expect(mocks.upsertEmployee).not.toHaveBeenCalled();
    });
  });

  describe("権限だけを変更するダイアログ", () => {
    it("全権管理者には権限ボタンを有効にする", async () => {
      renderPage();
      await openEmployee();
      expect(screen.getByRole("button", { name: "Garden 権限を変更する" })).toBeEnabled();
    });

    it.each(["admin", "manager"] as const)(
      "%s には権限ボタンを無効化して理由を示す",
      async (operatorRole) => {
        mocks.operatorRole = operatorRole;
        renderPage();
        await openEmployee();
        const button = screen.getByRole("button", { name: "Garden 権限を変更する" });
        expect(button).toBeDisabled();
        expect(button).toHaveAttribute(
          "title",
          "Garden権限の変更は全権管理者のみ行えます",
        );
      },
    );

    it("氏名と権限だけを表示し、従業員の他項目を非表示", async () => {
      renderPage();
      await openRoleDialog();
      const heading = screen.getByRole("heading", { name: "Garden権限の変更" });
      const panel = heading.parentElement?.parentElement as HTMLElement;
      const dialog = within(panel);

      expect(dialog.getByText("毛利テスト（社員番号 1404）")).toBeInTheDocument();
      expect(dialog.getByText("いまの権限")).toBeInTheDocument();
      expect(dialog.getAllByText("正社員")).toHaveLength(2);
      expect(dialog.queryByLabelText("銀行名")).not.toBeInTheDocument();
      expect(dialog.queryByLabelText("給与体系＊")).not.toBeInTheDocument();
      expect(dialog.queryByLabelText("入社日＊")).not.toBeInTheDocument();
    });

    it("口座が空でも専用の更新経路でemployee_idとgarden_roleを渡して一覧へ即時反映する", async () => {
      mocks.fetchEmployees.mockResolvedValue([employeeWithoutBank]);
      renderPage();
      const select = await openRoleDialog();
      fireEvent.change(select, { target: { value: "closer" } });
      fireEvent.click(screen.getByRole("button", { name: "変更する" }));

      await waitFor(() => expect(mocks.updateEmployeeGardenRole).toHaveBeenCalledTimes(1));
      expect(mocks.updateEmployeeGardenRole).toHaveBeenCalledWith("EMP-1404", "closer");
      expect(mocks.upsertEmployee).not.toHaveBeenCalled();
      expect(await screen.findByRole("cell", { name: "クローザー" })).toBeInTheDocument();
    });

    it("現在と同じ権限なら更新せず閉じる", async () => {
      renderPage();
      const select = await openRoleDialog();
      expect(select).toHaveValue("staff");
      fireEvent.click(screen.getByRole("button", { name: "変更する" }));

      await waitFor(() => {
        expect(screen.queryByRole("heading", { name: "Garden権限の変更" })).not.toBeInTheDocument();
      });
      expect(mocks.upsertEmployee).not.toHaveBeenCalled();
      expect(mocks.updateEmployeeGardenRole).not.toHaveBeenCalled();
    });

    it("権限変更をDBに拒否されたときは開発者向け文字列を非表示", async () => {
      mocks.fetchEmployees.mockResolvedValue([employeeWithoutBank]);
      mocks.updateEmployeeGardenRole.mockRejectedValueOnce(
        new Error("updateEmployeeGardenRole failed: P0001 enforce_garden_role_change upsertEmployee employee_number not-null constraint"),
      );
      vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
      renderPage();
      const select = await openRoleDialog();
      fireEvent.change(select, { target: { value: "closer" } });
      fireEvent.click(screen.getByRole("button", { name: "変更する" }));

      expect(
        await screen.findByText(
          "Garden権限を変更できませんでした。全権管理者のアカウントで操作してください。",
        ),
      ).toBeInTheDocument();
      for (const developerText of ["upsertEmployee", "employee_number", "not-null", "P0001"]) {
        expect(screen.queryByText(new RegExp(developerText))).not.toBeInTheDocument();
      }
    });

    it("その他の更新失敗も再試行を促す日本語だけを表示する", async () => {
      mocks.updateEmployeeGardenRole.mockRejectedValueOnce(
        new Error("updateEmployeeGardenRole failed: employee_number not-null constraint"),
      );
      vi.spyOn(console, "error").mockImplementationOnce(() => undefined);
      renderPage();
      const select = await openRoleDialog();
      fireEvent.change(select, { target: { value: "closer" } });
      fireEvent.click(screen.getByRole("button", { name: "変更する" }));

      expect(
        await screen.findByText(
          "Garden権限を変更できませんでした。時間をおいて、もう一度お試しください。",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/employee_number|not-null|updateEmployeeGardenRole/)).not.toBeInTheDocument();
    });
  });
});
