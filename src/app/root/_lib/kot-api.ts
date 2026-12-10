/**
 * Garden Root — KING OF TIME（KoT）Web API クライアント
 *
 * - ベース: https://api.kingtime.jp/v1.0
 * - 認証: Authorization: Bearer <process.env.KOT_API_TOKEN>
 * - Server 実行専用（トークンをブラウザに漏らさない）
 *
 * 🔒 セキュリティ:
 *   - トークンは環境変数からのみ取得。ファイル・引数・ログへの書込禁止。
 *   - エラーログには **トークンの有無（!!token）** のみ記録、値は絶対に出さない。
 *
 * 依存: 新規 npm なし（fetch は Next.js 16 / Node 20 標準）
 *
 * 🌐 プロキシ対応（Phase A-3-c）:
 *   KoT API は契約 IP のみ許可のため、Vercel 動的 IP から直接叩くと 403 失敗。
 *   `FIXIE_URL`（固定 IP プロキシサービス）環境変数が設定されていれば、
 *   将来そこ経由で叩く実装を追加する。現状は未設定時と同じ直接 fetch 動作で、
 *   設定時は WARN ログを出して直接 fetch にフォールバック（後述 TODO 参照）。
 *
 *   ⚠️ TODO(A-3-c-followup): Fixie 契約確定後、proxy agent を組込む。
 *   Node.js 標準 `fetch` は HTTP_PROXY を認識しないため、dispatcher 経由で
 *   差し込むか `undici` / `https-proxy-agent` などの dep を追加（要 a-main 承認）。
 */

import type {
  KotApiError,
  KotDailyWorking,
  KotEmployee,
  KotMonthlyWorking,
} from "../_types/kot";

const BASE_URL = "https://api.kingtime.jp/v1.0";

const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_RETRY_BASE_MS = 500; // 500ms → 1s → 2s の指数バックオフ

// FIXIE_URL 設定時に 1 度だけ warn する（リクエスト毎にログ爆発させない）
let warnedAboutProxy = false;

type FetchOptions = {
  maxRetries?: number;
  /** テスト注入用（通常未指定） */
  signal?: AbortSignal;
};

/**
 * KoT 側のレート制限・一時障害をハンドルする低レベル fetch。
 * - 401 / 403 / 404 は即座にエラーを返す（リトライ不要）
 * - 429 / 5xx は指数バックオフでリトライ
 */
async function kotFetch<T>(path: string, opts: FetchOptions = {}): Promise<T> {
  if (process.env.KOT_RELAY_MODE === "queue") return kotFetchViaRelay<T>(path);
  const token = process.env.KOT_API_TOKEN;
  if (!token) {
    throw new KotApiClientError({
      code: "TOKEN_MISSING",
      httpStatus: 0,
      message: "KOT_API_TOKEN が環境変数に設定されていません（.env.local / Vercel 環境変数を確認）",
    });
  }

  const maxRetries = opts.maxRetries ?? DEFAULT_MAX_RETRIES;
  const url = `${BASE_URL}${path}`;
  const proxyUrl = process.env.FIXIE_URL;
  if (proxyUrl && !warnedAboutProxy) {
    // 値自体は絶対に出さない（Fixie URL は auth 情報を含む）、存在真偽のみ
    console.warn(
      "[kot-api] FIXIE_URL is set but proxy routing is not yet wired. " +
        "Falling back to direct fetch — this will fail from Vercel dynamic IPs. " +
        "Complete the Fixie integration (see A-3-c-followup TODO).",
    );
    warnedAboutProxy = true;
  }
  let lastError: unknown = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
        cache: "no-store",
        signal: opts.signal,
      });
    } catch (e) {
      // ネットワーク障害（DNS 失敗等）→ リトライ
      lastError = e;
      if (attempt < maxRetries) { await sleep(backoffMs(attempt)); continue; }
      throw new KotApiClientError({
        code: "NETWORK_ERROR",
        httpStatus: 0,
        message: "KING OF TIME ホストへ到達できませんでした",
        detail: safeErrorMessage(e),
      });
    }

    // 成功系
    if (res.ok) {
      try {
        return (await res.json()) as T;
      } catch (e) {
        throw new KotApiClientError({
          code: "PARSE_ERROR",
          httpStatus: res.status,
          message: "KING OF TIME のレスポンスを JSON として解釈できませんでした",
          detail: safeErrorMessage(e),
        });
      }
    }

    // エラー系
    const errBody = await safeReadError(res);

    // リトライ対象: 429 / 5xx / 303,308(ToManyRequests in KoT codes)
    const retryable = res.status === 429 || (res.status >= 500 && res.status < 600);
    if (retryable && attempt < maxRetries) {
      lastError = errBody;
      await sleep(backoffMs(attempt));
      continue;
    }

    // 認証系・クライアント系は即エラー
    throw new KotApiClientError({
      code: mapHttpToCode(res.status, errBody),
      httpStatus: res.status,
      message: buildMessage(res.status, errBody),
      detail: errBody,
    });
  }

  throw new KotApiClientError({
    code: "UNKNOWN",
    httpStatus: 0,
    message: "KING OF TIME 呼び出しに失敗しました（詳細不明）",
    detail: lastError,
  });
}

// ------------------------------------------------------------
// 高レベル API
// ------------------------------------------------------------

/**
 * 従業員一覧を取得。
 *
 * @param opts.date          "YYYY-MM-DD"。指定日時点で在籍する従業員を返す（省略時は当日）
 * @param opts.includeResigner  退職者も含めるか
 */
export async function fetchKotEmployees(opts: { date?: string; includeResigner?: boolean } = {}): Promise<KotEmployee[]> {
  const params = new URLSearchParams();
  if (opts.date) params.set("date", opts.date);
  if (opts.includeResigner) params.set("includeResigner", "true");
  const q = params.toString();
  return kotFetch<KotEmployee[]>(`/employees${q ? `?${q}` : ""}`);
}

/**
 * 月別勤怠を取得。
 *
 * @param yearMonth  "YYYY-MM" 形式（例: "2026-04"）。
 *                   実機確認で KoT API は YYYY-MM のみ受理（YYYY-MM-DD だと HTTP 400 / code 2）。
 */
export async function fetchKotMonthlyWorkings(yearMonth: string): Promise<KotMonthlyWorking[]> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(yearMonth)) {
    throw new KotApiClientError({
      code: "INVALID_ARG",
      httpStatus: 0,
      message: `yearMonth は YYYY-MM 形式で指定してください（受け取り: "${yearMonth}"）`,
    });
  }
  return kotFetch<KotMonthlyWorking[]>(`/monthly-workings/${yearMonth}`);
}

/**
 * 日別勤怠を取得（Phase A-3-d）。
 *
 * @param date  "YYYY-MM-DD" 形式（例: "2026-04-24"）。
 *              ※ 月次と date 形式が違うため注意（月次は YYYY-MM）。
 *              実機レスポンス未確認のため、フィールド名ずれがあれば型定義側で吸収する。
 */
export async function fetchKotDailyWorkings(date: string): Promise<KotDailyWorking[]> {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date)) {
    throw new KotApiClientError({
      code: "INVALID_ARG",
      httpStatus: 0,
      message: `date は YYYY-MM-DD 形式で指定してください（受け取り: "${date}"）`,
    });
  }
  return kotFetch<KotDailyWorking[]>(`/daily-workings/${date}`);
}

// ------------------------------------------------------------
// エラー型
// ------------------------------------------------------------

export type KotApiClientErrorCode =
  | "TOKEN_MISSING"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "RATE_LIMITED"
  | "NOT_FOUND"
  | "VALIDATION"
  | "SERVER_ERROR"
  | "NETWORK_ERROR"
  | "PARSE_ERROR"
  | "INVALID_ARG"
  | "UNKNOWN";

export class KotApiClientError extends Error {
  readonly code: KotApiClientErrorCode | string;
  readonly httpStatus: number;
  readonly detail: unknown;
  constructor(args: { code: KotApiClientErrorCode | string; httpStatus: number; message: string; detail?: unknown }) {
    super(args.message);
    this.name = "KotApiClientError";
    this.code = args.code;
    this.httpStatus = args.httpStatus;
    this.detail = args.detail;
  }
}

// ------------------------------------------------------------
// 内部ヘルパ
// ------------------------------------------------------------

export async function kotFetchViaRelay<T>(path: string, timeoutMs = 25_000): Promise<T> {
  try {
    const { enqueueRelayJob, getRelayHeartbeat, isRelayAlive, waitRelayJob } = await import("@/lib/relay/queue.server");
    if (!isRelayAlive(await getRelayHeartbeat())) {
      throw new KotApiClientError({ code: "NETWORK_ERROR", httpStatus: 0, message: "中継が止まっています" });
    }
    const job = await enqueueRelayJob("kot", { method: "GET", path }, "kot-api");
    return await waitRelayJob(job.id, { timeoutMs }) as T;
  } catch (error) {
    if (error instanceof KotApiClientError) throw error;
    const message = safeErrorMessage(error);
    const status = /^kot: (\d{3})\b/.exec(message);
    if (status) {
      const httpStatus = Number(status[1]);
      throw new KotApiClientError({ code: message === "kot: 403 RATE_LIMITED" ? "RATE_LIMITED" : mapHttpToCode(httpStatus, ""), httpStatus, message: buildMessage(httpStatus, "") });
    }
    if (message === "kot: KOT の鍵がホスト PC にありません") { // ホスト PC の係（scripts/relay-agent）が返す文字そのもの
      throw new KotApiClientError({ code: "TOKEN_MISSING", httpStatus: 0, message: "KING OF TIME の鍵がホスト PC にありません" });
    }
    if (message === "kot: JSON を解釈できません") {
      throw new KotApiClientError({ code: "PARSE_ERROR", httpStatus: 200, message: "KING OF TIME のレスポンスを JSON として解釈できませんでした" });
    }
    throw new KotApiClientError({ code: "NETWORK_ERROR", httpStatus: 0,
      message: message === "kot: 応答が大きすぎます" ? "kot: 応答が大きすぎます" : "KING OF TIME ホストへ到達できませんでした" });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function backoffMs(attempt: number): number {
  return DEFAULT_RETRY_BASE_MS * Math.pow(2, attempt);
}

async function safeReadError(res: Response): Promise<KotApiError | string> {
  try {
    const text = await res.text();
    try { return JSON.parse(text) as KotApiError; } catch { return text; }
  } catch {
    return `HTTP ${res.status} ${res.statusText}`;
  }
}

function safeErrorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}

function mapHttpToCode(status: number, body: KotApiError | string): KotApiClientErrorCode {
  if (status === 401) return "UNAUTHORIZED";
  if (status === 403) {
    // KoT 独自コード 105 = レート制限
    if (typeof body === "object" && body.errors?.some((e) => Number(e.code) === 105)) return "RATE_LIMITED";
    return "FORBIDDEN";
  }
  if (status === 404) return "NOT_FOUND";
  if (status === 429) return "RATE_LIMITED";
  if (status >= 500) return "SERVER_ERROR";
  if (status === 400 || status === 422) return "VALIDATION";
  return "UNKNOWN";
}

function buildMessage(status: number, body: KotApiError | string): string {
  if (typeof body === "object") {
    const msgs = body.errors?.map((e) => `${e.code}: ${e.message}`).join(" / ") ?? body.message;
    if (msgs) return `KING OF TIME エラー (HTTP ${status}): ${msgs}`;
  }
  if (typeof body === "string" && body) return `KING OF TIME エラー (HTTP ${status}): ${body.slice(0, 200)}`;
  return `KING OF TIME エラー (HTTP ${status})`;
}

export function isKotUnavailable(now = new Date()) {
  const minutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + 540) % 1440;
  return minutes >= 510 && minutes < 600 || minutes >= 1050 && minutes < 1110;
}

export function assertKotAvailable(now = new Date()) {
  const minutes = (now.getUTCHours() * 60 + now.getUTCMinutes() + 540) % 1440;
  if (isKotUnavailable(now))
    throw new Error("KING OF TIME が止まっている時間です（" + (minutes < 600 ? "10:00" : "18:30") + " 以降に使えます）");
}
export async function fetchKotHireOptions() {
  assertKotAvailable();
  const divisions = await kotFetchViaRelay<{ code: string; name: string }[]>("/divisions");
  const workingTypes = await kotFetchViaRelay<{ code: string; name: string }[]>("/working-types");
  return { divisions, workingTypes };
}
export async function fetchKotHireEmployees() {
  assertKotAvailable();
  return kotFetchViaRelay<KotEmployee[]>("/employees?includeResigner=true");
}
export async function createKotEmployee(body: import("@/lib/relay/types").KotEmployeeCreate) {
  if (process.env.KOT_EMPLOYEE_CREATE_ENABLED !== "true") throw new Error("KING OF TIME 登録は停止中（東海林さんの OK 待ち）");
  assertKotAvailable();
  const { enqueueRelayJob, waitRelayJob, getRelayHeartbeat, isRelayAlive } = await import("@/lib/relay/queue.server");
  if (!isRelayAlive(await getRelayHeartbeat())) throw new Error("中継が止まっています");
  const job = await enqueueRelayJob("kot", { method: "POST", path: "/employees", body }, "kot-api");
  return waitRelayJob(job.id, { timeoutMs: 25_000 });
}

export async function fetchKotEmployeeByCode(code: string, timeoutMs?: number) {
  if (!/^[a-zA-Z0-9]+$/.test(code)) throw new Error("KING OF TIME の従業員コードを確認してください");
  assertKotAvailable();
  return kotFetchViaRelay<KotEmployee>(`/employees/${code}?includeResigner=true`, timeoutMs);
}
export function isKotUpdateDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export async function updateKotEmployee(key: string, fields: import("@/lib/relay/types").KotEmployeeUpdate, updateDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date())) {
  if (process.env.KOT_EMPLOYEE_UPDATE_ENABLED !== "true") throw new Error("KING OF TIME の変更は止めています");
  if (!/^[a-zA-Z0-9-]+$/.test(key) || !isKotUpdateDate(updateDate)) throw new Error("KING OF TIME の変更内容を確認してください");
  assertKotAvailable();
  const body: import("@/lib/relay/types").KotEmployeeUpdate = {};
  const allowed = ["divisionCode", "typeCode", "lastName", "firstName", "lastNamePhonetics", "firstNamePhonetics", "hiredDate", "birthDate", "resignationDate", "emailAddresses", "gender"] as const;
  for (const field of allowed) if (fields[field] !== undefined) Object.assign(body, { [field]: fields[field] });
  if (!Object.keys(body).length) throw new Error("変更する項目を選んでください");
  const { enqueueRelayJob, waitRelayJob, getRelayHeartbeat, isRelayAlive } = await import("@/lib/relay/queue.server");
  if (!isRelayAlive(await getRelayHeartbeat())) throw new Error("中継が止まっています");
  const job = await enqueueRelayJob("kot", { method: "PUT", path: `/employees/${key}?updateDate=${updateDate}`, body }, "kot-api");
  return waitRelayJob(job.id, { timeoutMs: 25_000 });
}

/** 配信で使う所属ごとの当日予定。空応答だけを0件として扱う。 */
export function kotDailySchedulesPath(division: string, date: string) {
  return "/daily-schedules?" + new URLSearchParams({ division, ondivision: "true", start: date, end: date });
}

export async function fetchKotDailySchedules(division: string, date: string, timeoutMs?: number): Promise<unknown> {
  assertKotAvailable();
  try {
    return await kotFetchViaRelay<unknown>(kotDailySchedulesPath(division, date), timeoutMs);
  } catch (error) {
    if (error instanceof KotApiClientError && error.code === "PARSE_ERROR" && error.httpStatus === 200) return [];
    throw error;
  }
}

