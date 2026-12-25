// 아침 1순위 할 일 알림 보내기 — 크론(/api/cron/todo-push)에서 서비스 키로만 부름(사용자 요청 경로에서 쓰지 말 것). 읽기만 하고(할 일·반복을
// 만들지 않음 — 반복 몫은 관리자·직원이 화면을 열 때 만들어짐), 쓰는 건 없어진 알림 기기 지우기뿐(그 표는 백업에 안 담음).
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/supabaseFetchAll";
import { priorityPushItems, priorityPushMessage } from "@/lib/todoPush";
import { sendPushToTargets, vapidConfig, vapidSubject, type PushTarget } from "@/lib/pushServer";
import type { Todo } from "@/lib/todos";
import type { TodoRule } from "@/lib/todoRules";

export type TodoPushResult =
  | { skipped: string }
  | { items: number; admins: number; devices: number; sent: number; failed: number; removed: number };

export async function sendMorningTodoPush(supabase: SupabaseClient, today: string): Promise<TodoPushResult> {
  const config = vapidConfig();
  if (!config) return { skipped: "알림 키 없음" };

  // 113 SQL(1순위 칸) 전이면 보낼 게 없음
  const probe = await supabase.from("todos").select("id, priority").limit(1);
  if (probe.error) return { skipped: "할 일 1순위 칸 없음(111·113 SQL 전)" };

  const todos = await fetchAllRows<Todo>((from, to) =>
    supabase
      .from("todos")
      .select("*")
      .eq("priority", true)
      .eq("done", false)
      .lte("todo_date", today)
      .order("id", { ascending: true })
      .range(from, to)
  );
  // 오늘 이미 올라온 반복 할 일(끝낸 것 포함) — 같은 반복의 오늘 몫을 두 번 세지 않게. 112 SQL 전이면 반복 없음.
  let rules: TodoRule[] | null = null;
  const todayRuleTodos = await supabase.from("todos").select("*").eq("todo_date", today).not("rule_id", "is", null);
  if (!todayRuleTodos.error) {
    const r = await supabase.from("todo_rules").select("*").eq("priority", true).eq("paused", false);
    if (!r.error) rules = (r.data ?? []) as TodoRule[];
  }
  const known = [...todos, ...((todayRuleTodos.data ?? []) as Todo[])];
  const items = priorityPushItems(known, rules, today);
  const message = priorityPushMessage(items);
  if (!message) return { items: 0, admins: 0, devices: 0, sent: 0, failed: 0, removed: 0 };

  const { data: admins, error: adminError } = await supabase.from("users").select("id").eq("role", "admin");
  if (adminError) throw new Error(`관리자 계정을 읽지 못했습니다: ${adminError.message}`);
  const adminIds = (admins ?? []).map((a) => a.id as string);
  if (adminIds.length === 0) return { items: items.length, admins: 0, devices: 0, sent: 0, failed: 0, removed: 0 };

  const { data: subs, error: subError } = await supabase
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .in("user_id", adminIds);
  if (subError) return { skipped: "알림 기기 표 없음(116 SQL 전)" };
  const targets: PushTarget[] = (subs ?? []).map((s) => ({ id: s.id, endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }));
  const results = await sendPushToTargets(targets, message, config, vapidSubject(null));

  const gone = results.filter((r) => !r.ok && r.kind === "gone").map((r) => r.id);
  let removed = 0;
  if (gone.length > 0) {
    const { error } = await supabase.from("push_subscriptions").delete().in("id", gone);
    if (!error) removed = gone.length;
  }
  return {
    items: items.length,
    admins: adminIds.length,
    devices: targets.length,
    sent: results.filter((r) => r.ok).length,
    failed: results.filter((r) => !r.ok && r.kind === "failed").length,
    removed,
  };
}
