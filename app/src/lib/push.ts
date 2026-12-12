// 휴대폰 알림(12/12 사용자 요청 "알림 보내기" — 특정 계정에게 메시지). 화면·서버 공용 계산만(DB·네트워크 없음).
// 받을 기기 표는 116 SQL(push_subscriptions), 보내기는 lib/pushServer.ts, 받아서 보여 주기는 public/sw.js.
import { START_PAGES } from "@/lib/startPage";

export const PUSH_TITLE_MAX = 40;
export const PUSH_BODY_MAX = 300;
export const PUSH_DEFAULT_TITLE = "IM테크 회계";

/** 알림을 누르면 열 화면 — 시작 화면 고르기와 같은 목록(이 앱 안 주소만) */
export const PUSH_OPEN_PAGES = START_PAGES;

export type PushMessage = { title: string; body: string; url: string };

/** 보낼 내용 다듬기·확인 — 문제가 있으면 { error } */
export function preparePushMessage(input: { title?: string; body?: string; url?: string }): PushMessage | { error: string } {
  const title = (input.title ?? "").trim() || PUSH_DEFAULT_TITLE;
  const body = (input.body ?? "").trim();
  if (!body) return { error: "보낼 내용을 적어 주세요." };
  if (title.length > PUSH_TITLE_MAX) return { error: `제목은 ${PUSH_TITLE_MAX}자까지입니다.` };
  if (body.length > PUSH_BODY_MAX) return { error: `내용은 ${PUSH_BODY_MAX}자까지입니다.` };
  const url = PUSH_OPEN_PAGES.some((p) => p.path === input.url) ? (input.url as string) : "/dashboard";
  return { title, body, url };
}

/** 기기 이름(어느 기기에서 "알림 받기"를 눌렀는지 계정마다 보여 줄 때) — 브라우저 정보 글자에서 짐작만 */
export function deviceLabel(userAgent: string): string {
  const ua = userAgent || "";
  if (/iPhone/i.test(ua)) return "아이폰";
  if (/iPad/i.test(ua)) return "아이패드";
  if (/Android/i.test(ua)) return /Mobile/i.test(ua) ? "안드로이드 폰" : "안드로이드 태블릿";
  if (/Windows/i.test(ua)) return "PC (윈도우)";
  if (/Macintosh|Mac OS X/i.test(ua)) return "맥";
  if (/Linux/i.test(ua)) return "PC (리눅스)";
  return "기기";
}

/** 알림 서버 응답 코드 → 그 기기를 어떻게 할지: 404·410 = 알림을 끄거나 앱을 지워 없어진 기기(표에서 지움) */
export function pushFailureKind(statusCode: number | undefined): "gone" | "failed" {
  return statusCode === 404 || statusCode === 410 ? "gone" : "failed";
}

export type PushSendSummary = { devices: number; sent: number; failed: number; removed: number; noDeviceNames: string[] };

/** 보낸 결과 안내 한 줄 */
export function pushSummaryText(s: PushSendSummary): string {
  const parts: string[] = [];
  if (s.devices === 0) parts.push("알림을 받을 기기가 없어 보내지 못했습니다");
  else parts.push(`기기 ${s.devices}대 중 ${s.sent}대에 보냈습니다`);
  if (s.failed > 0) parts.push(`${s.failed}대는 보내지 못함`);
  if (s.removed > 0) parts.push(`알림이 꺼진 기기 ${s.removed}대는 목록에서 뺌`);
  let text = parts.join(" · ");
  if (s.noDeviceNames.length > 0) text += ` (알림 받기를 켠 기기가 없는 계정: ${s.noDeviceNames.join(", ")})`;
  return text;
}

/** base64url 글자 → 바이트(브라우저 pushManager.subscribe의 applicationServerKey) */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (value.length % 4)) % 4);
  const b64 = (value + pad).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** 바이트 → base64url 글자 */
export function bytesToBase64Url(bytes: ArrayBuffer | Uint8Array): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = "";
  for (const b of arr) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
