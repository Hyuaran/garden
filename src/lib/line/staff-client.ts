import { storedBroadcastMessages, validateBroadcastContent, type BroadcastMessage } from './broadcast-messages';
import { type BroadcastImage } from './broadcast-images';

const LINE_STAFF_API_BASE = "https://api.line.me/v2/bot";

type FetchImpl = typeof fetch;

type LineStaffOptions = {
  fetchImpl?: FetchImpl;
  token?: string;
};

function accessToken(options?: LineStaffOptions) {
  const token = options?.token ?? process.env.LINE_STAFF_CHANNEL_ACCESS_TOKEN;
  if (!token) throw new Error("line_staff:token_missing");
  return token;
}

export async function lineStaffFetch(path: string, init: RequestInit, options?: LineStaffOptions, content = false) {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const response = await fetchImpl(`${content ? 'https://api-data.line.me/v2/bot' : LINE_STAFF_API_BASE}${path}`, {
    ...init,
    signal: init.signal ?? AbortSignal.timeout(15000),
    headers: {
      Authorization: `Bearer ${accessToken(options)}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) throw new Error(`line_staff:http ${response.status}`);
  return response;
}

export async function replyLineStaff(replyToken: string, text: string | string[], options?: LineStaffOptions) {
  await lineStaffFetch("/message/reply", {
    method: "POST",
    body: JSON.stringify({
      replyToken,
      messages: (Array.isArray(text) ? text : [text]).slice(0, 5).map(text => ({ type: "text", text: text.slice(0, 5000) })),
    }),
  }, options);
}

export async function pushLineStaff(userIds: string[], text: string, options?: LineStaffOptions) {
  await pushLineStaffMessages(userIds, broadcastMessages(text), options);
}

type LineStaffMessage = { type: 'text'; text: string } |
  { type: 'image'; originalContentUrl: string; previewImageUrl: string };

export function broadcastMessages(content: BroadcastMessage[] | string, images: BroadcastImage[] = [], textPosition = 0): LineStaffMessage[] {
  const messages = typeof content === 'string'
    ? storedBroadcastMessages({ body: content, images, text_position: textPosition })
    : content;
  validateBroadcastContent(messages);
  return messages.map(message => message.type === 'text' ? { type: 'text', text: message.text } : {
    type: 'image', originalContentUrl: message.url, previewImageUrl: message.previewUrl,
  });
}

export async function pushLineStaffMessages(userIds: string[], messages: LineStaffMessage[], options?: LineStaffOptions) {
  if (userIds.length === 0) return;
  await lineStaffFetch("/message/multicast", {
    method: "POST",
    body: JSON.stringify({
      to: userIds.slice(0, 500),
      messages,
    }),
  }, options);
}

export async function getLineStaffProfile(userId: string, options?: LineStaffOptions) {
  const response = await lineStaffFetch(`/profile/${encodeURIComponent(userId)}`, { method: "GET" }, options);
  const body = await response.json().catch(() => ({})) as { displayName?: unknown };
  return { displayName: typeof body.displayName === "string" ? body.displayName : "" };
}

export async function getLineStaffQuota(options?: LineStaffOptions) {
  const [quotaResponse, usageResponse] = await Promise.all([
    lineStaffFetch("/message/quota", { method: "GET" }, options),
    lineStaffFetch("/message/quota/consumption", { method: "GET" }, options),
  ]);
  const quotaBody = await quotaResponse.json().catch(() => ({})) as { type?: unknown; value?: unknown };
  const usageBody = await usageResponse.json().catch(() => ({})) as { totalUsage?: unknown };
  const quota = quotaBody.type === "limited" && typeof quotaBody.value === "number" ? quotaBody.value : null;
  const used = typeof usageBody.totalUsage === "number" ? usageBody.totalUsage : 0;
  return {
    quota,
    used,
    remaining: quota === null ? null : Math.max(0, quota - used),
  };
}
