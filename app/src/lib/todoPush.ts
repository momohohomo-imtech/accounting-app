// 아침 1순위 할 일 알림(12/25 사용자 요청 "아침마다 1순위 할 일 알림", 사용자 결정 — 관리자 계정 폰만·아침 6시·내용 앞부분까지·없는 날은 안 보냄).
// 크론(/api/cron/todo-push)이 부름. 대상 = 안 끝낸 1순위 할 일 중 오늘까지(지난 날 안 끝낸 것 포함 — 할 일 탭 "지난 날 안 끝낸 일"과 같은 기준) +
// 오늘이 반복 날인데 아직 할 일로 안 올라온 1순위 반복(할 일은 관리자·직원이 화면을 열 때 만들어지므로 새벽엔 아직 없음 — 크론은 만들지 않고 셈만).
// 순서는 대시보드 할 일 창과 같게: 오늘 → 지난 날(오래된 날짜 먼저). 알림은 잠금 화면에 보일 수 있어 내용은 첫 줄 앞부분만.
import { compareTodo, isTopPriority, todoOneLine, type Todo } from "@/lib/todos";
import { upcomingPreviews, type TodoRule } from "@/lib/todoRules";
import { PUSH_BODY_MAX, type PushMessage } from "@/lib/push";

export const TODO_PUSH_URL = "/worklogs?tab=todo";
export const TODO_PUSH_TITLE = "오늘 1순위 할 일";
/** 알림 한 줄에 보이는 할 일 내용 글자 수(잠금 화면에 다 보이지 않게 앞부분만) */
export const TODO_PUSH_SNIPPET = 20;

type PushTodo = Pick<Todo, "id" | "todo_date" | "content" | "done" | "priority" | "sort_order" | "created_at" | "rule_id">;
export type PushItem = { content: string; date: string; late: boolean };

function snippet(content: string): string {
  const firstLine = todoOneLine(content).split(" / ")[0] ?? "";
  return firstLine.length > TODO_PUSH_SNIPPET ? `${firstLine.slice(0, TODO_PUSH_SNIPPET)}…` : firstLine;
}

/** 알림에 넣을 1순위 할 일 — 오늘 할 일 → 오늘 올라올 반복 → 지난 날 안 끝낸 일 */
export function priorityPushItems(todos: PushTodo[], rules: TodoRule[] | null, today: string): PushItem[] {
  const left = todos.filter((t) => isTopPriority(t) && t.todo_date <= today);
  const todays = left.filter((t) => t.todo_date === today).sort(compareTodo);
  const late = left.filter((t) => t.todo_date < today).sort(compareTodo);
  const repeats = rules
    ? upcomingPreviews(rules.filter((r) => r.priority === true), today, today, today, todos)
    : [];
  return [
    ...todays.map((t) => ({ content: t.content, date: t.todo_date, late: false })),
    ...repeats.map((p) => ({ content: p.rule.content, date: p.date, late: false })),
    ...late.map((t) => ({ content: t.content, date: t.todo_date, late: true })),
  ];
}

/** 알림 글 — 없으면 null(안 보냄). 예: "가짜 견적 보내기 외 2건 (지난 날 1건 포함)" */
export function priorityPushMessage(items: PushItem[]): PushMessage | null {
  if (items.length === 0) return null;
  const lateCount = items.filter((i) => i.late).length;
  const first = snippet(items[0].content) || "할 일";
  let body = items.length === 1 ? first : `${first} 외 ${items.length - 1}건`;
  if (lateCount > 0) body += ` (지난 날 ${lateCount}건 포함)`;
  return {
    title: `${TODO_PUSH_TITLE} ${items.length}건`,
    body: body.slice(0, PUSH_BODY_MAX),
    url: TODO_PUSH_URL,
  };
}
