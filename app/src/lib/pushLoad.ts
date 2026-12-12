import { createClient } from "@/lib/supabase/server";
import { vapidConfig, vapidKeyState } from "@/lib/pushServer";

// 앱 설정 화면 "휴대폰 알림" 칸 불러오기(12/12). 116 SQL 전이면 ready=false(칸에 안내만).
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);

export type PushAccount = { id: string; label: string; role: string; devices: string[] };

export type PushPanelData = {
  /** 116 SQL을 실행했는지 */
  ready: boolean;
  /** 알림 키(Vercel 환경변수) 상태 — 값은 안 보냄 */
  keyState: "missing" | "invalid" | "ok";
  /** 기기에서 알림 받기 할 때 쓰는 공개 키(키가 없으면 null) */
  publicKey: string | null;
  /** 이 계정에서 알림 받기를 켠 기기 주소들(이 기기가 켜져 있는지 비교용) */
  myEndpoints: string[];
  /** 관리자만 — 알림 보낼 계정 목록(기기 이름들) */
  accounts: PushAccount[] | null;
  error: string | null;
};

const ROLE_LABEL: Record<string, string> = { admin: "관리자", staff: "직원", tax_agent: "세무사", viewer: "조회 전용" };

export async function loadPushPanel(userId: string, isAdmin: boolean): Promise<PushPanelData> {
  const keyState = vapidKeyState();
  const publicKey = vapidConfig()?.publicKey ?? null;
  const supabase = await createClient();
  const { data: subs, error } = await supabase.from("push_subscriptions").select("user_id, endpoint, device").order("created_at");
  if (error) {
    if (MISSING_TABLE.has(error.code ?? "")) {
      return { ready: false, keyState, publicKey, myEndpoints: [], accounts: null, error: null };
    }
    return { ready: true, keyState, publicKey, myEndpoints: [], accounts: null, error: "알림 기기 목록을 불러오지 못했습니다." };
  }
  const rows = subs ?? [];
  const myEndpoints = rows.filter((r) => r.user_id === userId).map((r) => r.endpoint as string);
  if (!isAdmin) return { ready: true, keyState, publicKey, myEndpoints, accounts: null, error: null };

  const { data: users, error: usersError } = await supabase.from("users").select("id, email, name, role").order("created_at");
  if (usersError) {
    return { ready: true, keyState, publicKey, myEndpoints, accounts: null, error: "계정 목록을 불러오지 못했습니다." };
  }
  const accounts: PushAccount[] = (users ?? [])
    .filter((u) => ROLE_LABEL[u.role as string])
    .map((u) => ({
      id: u.id as string,
      label: ((u.name as string | null)?.trim() || (u.email as string | null) || "(이름 없음)") as string,
      role: ROLE_LABEL[u.role as string],
      devices: rows.filter((r) => r.user_id === u.id).map((r) => (r.device as string | null) || "기기"),
    }));
  return { ready: true, keyState, publicKey, myEndpoints, accounts, error: null };
}
