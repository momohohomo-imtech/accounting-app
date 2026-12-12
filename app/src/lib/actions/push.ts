"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireAdmin } from "@/lib/actions/authGuard";
import { preparePushMessage, pushSummaryText, type PushSendSummary } from "@/lib/push";
import { sendPushToTargets, vapidConfig, vapidSubject, type PushTarget } from "@/lib/pushServer";

// 휴대폰 알림 저장·보내기(12/12 사용자 요청 "알림 보내기"). 받을 기기 저장은 116 SQL 함수로만(본인 계정으로), 보내기는 관리자만
// (시험 알림은 누구나 자기 기기로). 실패는 { error }로.

type Result = { error?: string; message?: string };

async function currentUserId(): Promise<string | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user?.id ?? null;
}

/** 이 기기 알림 받기 켜기 — 브라우저가 만든 알림 주소·열쇠를 내 계정으로 저장 */
export async function savePushSubscription(input: { endpoint: string; p256dh: string; auth: string; device: string }): Promise<Result> {
  if (!(await currentUserId())) return { error: "로그인이 필요합니다." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("register_push_subscription", {
    p_endpoint: input.endpoint,
    p_p256dh: input.p256dh,
    p_auth: input.auth,
    p_device: input.device,
  });
  if (error) return { error: "알림 받기를 저장하지 못했습니다." };
  revalidatePath("/app-settings");
  return {};
}

/** 이 기기 알림 받기 끄기 — 내 계정 줄에서 이 기기 주소를 지움(이미 없으면 그대로 됨) */
export async function removePushSubscription(endpoint: string): Promise<Result> {
  const userId = await currentUserId();
  if (!userId) return { error: "로그인이 필요합니다." };
  const supabase = await createClient();
  const { error } = await supabase.from("push_subscriptions").delete().eq("endpoint", endpoint).eq("user_id", userId);
  if (error) return { error: "알림 끄기를 저장하지 못했습니다." };
  revalidatePath("/app-settings");
  return {};
}

async function sendTo(userIds: string[], names: Map<string, string>, message: { title?: string; body?: string; url?: string }): Promise<Result> {
  const prepared = preparePushMessage(message);
  if ("error" in prepared) return { error: prepared.error };
  const config = vapidConfig();
  if (!config) return { error: "알림 키가 아직 없습니다 — 앱 설정의 \"알림 키\" 안내대로 Vercel에 넣어 주세요." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("push_subscriptions")
    .select("id, user_id, endpoint, p256dh, auth")
    .in("user_id", userIds);
  if (error) return { error: "알림 받을 기기를 불러오지 못했습니다." };
  const rows = data ?? [];
  const targets: PushTarget[] = rows.map((r) => ({ id: r.id, endpoint: r.endpoint, p256dh: r.p256dh, auth: r.auth }));
  const host = (await headers()).get("host");
  const results = await sendPushToTargets(targets, prepared, config, vapidSubject(host));

  // 없어진 기기(알림을 끄거나 앱을 지움)는 목록에서 지움 — 지우기가 실패해도 보낸 결과는 그대로 알려 줌
  const gone = results.filter((r) => !r.ok && r.kind === "gone").map((r) => r.id);
  let removed = 0;
  if (gone.length > 0) {
    const { error: delError } = await supabase.from("push_subscriptions").delete().in("id", gone);
    if (!delError) removed = gone.length;
  }
  const withDevice = new Set(rows.map((r) => r.user_id as string));
  const summary: PushSendSummary = {
    devices: targets.length,
    sent: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok && r.kind === "failed").length,
    removed,
    noDeviceNames: userIds.filter((id) => !withDevice.has(id)).map((id) => names.get(id) ?? "계정"),
  };
  revalidatePath("/app-settings");
  const text = pushSummaryText(summary);
  if (summary.sent === 0) return { error: text };
  return { message: text };
}

/** 관리자: 고른 계정들에게 알림 보내기 */
export async function sendPushToUsers(input: { userIds: string[]; title?: string; body?: string; url?: string }): Promise<Result> {
  const guard = await requireAdmin();
  if (!guard.ok) return { error: guard.error };
  const ids = [...new Set(input.userIds)].filter((id) => typeof id === "string" && id.length > 0);
  if (ids.length === 0) return { error: "받을 계정을 골라 주세요." };
  if (ids.length > 50) return { error: "한 번에 50개 계정까지 보낼 수 있습니다." };
  const supabase = await createClient();
  const { data: users } = await supabase.from("users").select("id, email, name").in("id", ids);
  const names = new Map((users ?? []).map((u) => [u.id as string, ((u.name as string | null)?.trim() || (u.email as string)) as string]));
  return sendTo(ids, names, input);
}

/** 내 기기들로 시험 알림(누구나 — 자기 계정 기기만) */
export async function sendTestPush(): Promise<Result> {
  const userId = await currentUserId();
  if (!userId) return { error: "로그인이 필요합니다." };
  return sendTo([userId], new Map([[userId, "내 계정"]]), {
    title: "시험 알림",
    body: "IM테크 회계 알림이 이 기기에 잘 옵니다.",
    url: "/dashboard",
  });
}
