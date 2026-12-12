import { createECDH } from "node:crypto";
import { sendNotification, WebPushError } from "web-push";
import { pushFailureKind, type PushMessage } from "@/lib/push";

// 휴대폰 알림 보내기(서버 전용, 12/12). 알림 키는 Vercel 환경변수 VAPID_PRIVATE_KEY 하나(앱 설정 화면에서 관리자가 만들어 넣음) — 공개 키는
// 여기서 계산해서 화면에 줌(키를 두 개 넣다가 짝이 어긋나는 일 없게). 키를 바꾸면 기기마다 "알림 받기"를 다시 눌러야 함.

export type VapidConfig = { publicKey: string; privateKey: string };

/** 환경변수의 알림 키 → 공개 키까지. 없거나 모양이 틀리면 null */
export function vapidConfig(): VapidConfig | null {
  const privateKey = (process.env.VAPID_PRIVATE_KEY ?? "").trim();
  if (!privateKey) return null;
  try {
    const raw = Buffer.from(privateKey, "base64url");
    if (raw.length !== 32) return null;
    const ecdh = createECDH("prime256v1");
    ecdh.setPrivateKey(raw);
    return { publicKey: ecdh.getPublicKey().toString("base64url"), privateKey };
  } catch {
    return null;
  }
}

/** 알림 키가 있는지만(값은 안 보임) — "없음"·"모양이 틀림"·"있음" */
export function vapidKeyState(): "missing" | "invalid" | "ok" {
  if (!(process.env.VAPID_PRIVATE_KEY ?? "").trim()) return "missing";
  return vapidConfig() ? "ok" : "invalid";
}

/** 알림 서버에 보내는 사람 표시(주소) — 애플은 localhost 주소를 거절함 */
export function vapidSubject(host: string | null): string {
  const fromEnv = (process.env.VAPID_SUBJECT ?? "").trim();
  if (fromEnv) return fromEnv;
  const prod = (process.env.VERCEL_PROJECT_PRODUCTION_URL ?? "").trim();
  if (prod) return `https://${prod}`;
  return `https://${host || "localhost"}`;
}

export type PushTarget = { id: string; endpoint: string; p256dh: string; auth: string };
export type PushResult = { id: string; ok: true } | { id: string; ok: false; kind: "gone" | "failed" };

/** 기기마다 보냄(동시에) — 한 기기 실패가 다른 기기를 막지 않음 */
export async function sendPushToTargets(
  targets: PushTarget[],
  message: PushMessage,
  config: VapidConfig,
  subject: string
): Promise<PushResult[]> {
  const payload = JSON.stringify(message);
  return Promise.all(
    targets.map(async (t): Promise<PushResult> => {
      try {
        await sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, payload, {
          vapidDetails: { subject, publicKey: config.publicKey, privateKey: config.privateKey },
          TTL: 60 * 60 * 24,
          urgency: "high",
          timeout: 10_000,
        });
        return { id: t.id, ok: true };
      } catch (err) {
        const status = err instanceof WebPushError ? err.statusCode : undefined;
        return { id: t.id, ok: false, kind: pushFailureKind(status) };
      }
    })
  );
}
