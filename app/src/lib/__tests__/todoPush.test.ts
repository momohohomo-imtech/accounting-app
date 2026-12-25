import { test } from "node:test";
import assert from "node:assert/strict";
import { priorityPushItems, priorityPushMessage, TODO_PUSH_URL } from "@/lib/todoPush";
import type { Todo } from "@/lib/todos";
import type { TodoRule } from "@/lib/todoRules";

const TODAY = "2026-12-28"; // 월요일
const todo = (id: string, o: Partial<Todo>): Todo => ({
  id, todo_date: TODAY, content: `가짜 할 일 ${id}`, done: false, done_at: null, sort_order: 1, created_at: "2026-12-20T00:00:00Z", rule_id: null, priority: true, ...o,
});
const rule = (id: string, o: Partial<TodoRule>): TodoRule => ({
  id, content: `가짜 반복 ${id}`, repeat_kind: "weekly", weekdays: [1], month_day: null, nth: null, nth_weekday: null, start_date: "2026-12-01",
  end_date: null, paused: false, generated_until: "2026-12-27", created_at: "2026-12-01T00:00:00Z", priority: true, ...o,
});

test("1순위 할 일 고르기 — 오늘 → 오늘 반복 → 지난 날(오래된 날짜 먼저), 끝낸 일·보통 할 일·내일 할 일은 뺌", () => {
  const todos = [
    todo("a", { todo_date: "2026-12-26", sort_order: 1 }),
    todo("b", { sort_order: 2 }),
    todo("c", { sort_order: 1 }),
    todo("d", { todo_date: "2026-12-20" }),
    todo("e", { done: true }),
    todo("f", { priority: false }),
    todo("g", { todo_date: "2026-12-29" }),
  ];
  const items = priorityPushItems(todos, [rule("r1", {}), rule("r2", { priority: false }), rule("r3", { weekdays: [2] })], TODAY);
  assert.deepEqual(items.map((i) => [i.content, i.late]), [
    ["가짜 할 일 c", false],
    ["가짜 할 일 b", false],
    ["가짜 반복 r1", false],
    ["가짜 할 일 d", true],
    ["가짜 할 일 a", true],
  ]);
});

test("오늘 반복 몫이 이미 할 일로 올라왔으면 두 번 세지 않음, 반복 표가 없으면(null) 할 일만", () => {
  const made = todo("m", { rule_id: "r1", content: "가짜 반복 r1" });
  assert.equal(priorityPushItems([made], [rule("r1", { generated_until: "2026-12-26" })], TODAY).length, 1);
  assert.equal(priorityPushItems([made], [rule("r1", { generated_until: TODAY })], TODAY).length, 1);
  // 끝낸 반복 할 일(크론은 오늘 반복 할 일을 끝낸 것도 넘김) — 반복이 다시 생기지 않음
  const doneMade = todo("m", { rule_id: "r1", done: true });
  assert.equal(priorityPushItems([doneMade], [rule("r1", { generated_until: "2026-12-26" })], TODAY).length, 0);
  assert.equal(priorityPushItems([todo("x", {})], null, TODAY).length, 1);
  // 일시 중지 반복은 안 셈
  assert.equal(priorityPushItems([], [rule("r1", { paused: true })], TODAY).length, 0);
});

test("알림 글 — 없으면 안 보냄, 한 건·여러 건·지난 날 포함, 첫 줄 앞 20자만", () => {
  assert.equal(priorityPushMessage([]), null);
  assert.deepEqual(priorityPushMessage([{ content: "가짜 견적 보내기", date: TODAY, late: false }]), {
    title: "오늘 1순위 할 일 1건",
    body: "가짜 견적 보내기",
    url: TODO_PUSH_URL,
  });
  const m = priorityPushMessage([
    { content: "가짜 업체에 견적서 보내고 확인 전화하기 잊지 말 것\n둘째 줄 내용", date: TODAY, late: false },
    { content: "가짜 둘째", date: TODAY, late: false },
    { content: "가짜 셋째", date: "2026-12-20", late: true },
  ]);
  assert.equal(m?.title, "오늘 1순위 할 일 3건");
  assert.equal(m?.body, "가짜 업체에 견적서 보내고 확인 전화… 외 2건 (지난 날 1건 포함)");
});
