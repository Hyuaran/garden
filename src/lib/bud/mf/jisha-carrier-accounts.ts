import type { MfAccount } from "./types";

export function jishaCarrierAccounts<T extends Pick<MfAccount, "corp_code" | "kind" | "hidden">>(accounts: T[]) {
  return accounts.filter(account => account.corp_code === "CR" && account.kind === "bank" && !account.hidden);
}

export function jishaCarrierBankName(account: Pick<MfAccount, "bank_name" | "name">) {
  return account.bank_name?.trim() || account.name.split("｜")[0].trim();
}

export type JishaCarrierList = {
  accounts: { id: string; name: string }[];
  fetchedAt?: string;
  rows: {
    id: string;
    accountId: string;
    date: string;
    bank: string;
    direction: "入金" | "支払";
    name: string;
    detail: string;
    amount: number;
    sentAt: string | null;
  }[];
};
