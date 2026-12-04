import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  calendarCellLines,
  compareTodo,
  dashboardTodoSummary,
  dayProgress,
  daysBetween,
  deleteTodoMessage,
  todoListOrder,
  dueTodoLines,
  isTodoDate,
  isTopPriority,
  mergeTodos,
  moveInOrder,
  moveWithinPriority,
  nextSortOrder,
  normalizeTodoContent,
  orderValues,
  relativeDayName,
  shiftMonth,
  shortTodoDate,
  TODO_REORDER_MAX,
  todoContentProblem,
  todoDateLabel,
  todosByDate,
  withKept,
  withOrder,
  type Todo,
} from "@/lib/todos";

// 가짜 할 일
let seq = 0;
const todo = (todo_date: string, content: string, done = false, extra: Partial<Todo> = {}): Todo => {
  seq += 1;
  return {
    id: `t${String(seq).padStart(3, "0")}`,
    todo_date,
    content,
    done,
    done_at: done ? "2026-11-29T01:00:00Z" : null,
    sort_order: 0,
    created_at: `2026-11-01T00:00:${String(seq).padStart(2, "0")}Z`,
    ...extra,
  };
};

test("내용 다듬기·확인: 줄바꿈은 \\n으로, 앞뒤 빈칸 빼고, 비거나 1,000자 넘으면 안내", () => {
  assert.equal(normalizeTodoContent("  가짜 자재 발주\r\n2층 확인 \r\n\r\n"), "가짜 자재 발주\n2층 확인");
  assert.equal(normalizeTodoContent("가짜\r끝"), "가짜\n끝");
  assert.equal(todoContentProblem(""), "할 일을 적어 주세요.");
  assert.equal(todoContentProblem("가".repeat(1000)), null);
  assert.match(todoContentProblem("가".repeat(1001)) ?? "", /1,000자/);
});

test("있는 날짜만", () => {
  assert.equal(isTodoDate("2026-11-29"), true);
  assert.equal(isTodoDate("2028-02-29"), true);
  assert.equal(isTodoDate("2026-02-29"), false);
  assert.equal(isTodoDate("2026-13-01"), false);
  assert.equal(isTodoDate("2026-1-1"), false);
  assert.equal(isTodoDate(""), false);
});

test("날짜 계산·이름: 해·달을 넘겨도, 오늘·어제·내일", () => {
  assert.equal(daysBetween("2026-11-27", "2026-11-29"), 2);
  assert.equal(daysBetween("2026-12-31", "2027-01-01"), 1);
  assert.equal(addDays("2026-02-28", 1), "2026-03-01");
  assert.equal(addDays("2026-01-01", -1), "2025-12-31");
  assert.equal(todoDateLabel("2026-11-29", "2026-11-29"), "11월 29일(일)");
  assert.equal(todoDateLabel("2025-12-31", "2026-01-02"), "2025년 12월 31일(수)");
  assert.equal(relativeDayName("2026-11-29", "2026-11-29"), "오늘");
  assert.equal(relativeDayName("2026-11-28", "2026-11-29"), "어제");
  assert.equal(relativeDayName("2026-11-30", "2026-11-29"), "내일");
  assert.equal(relativeDayName("2026-11-20", "2026-11-29"), null);
});

test("같은 날 안 순서: 순서 칸 → 등록 순서(체크해도 자리 그대로), 나눠 불러온 목록은 한 번씩", () => {
  const a = todo("2026-11-29", "가짜 먼저");
  const b = todo("2026-11-29", "가짜 나중", true);
  const c = todo("2026-11-28", "가짜 어제");
  const pinned = todo("2026-11-29", "가짜 맨 앞", false, { sort_order: -1 });
  assert.deepEqual([b, a, pinned, c].sort(compareTodo).map((t) => t.content), ["가짜 어제", "가짜 맨 앞", "가짜 먼저", "가짜 나중"]);
  const merged = mergeTodos([a, c], [a, b], [c]);
  assert.deepEqual(merged.map((t) => t.content), ["가짜 어제", "가짜 먼저", "가짜 나중"]);
  // 같은 할 일이 두 목록에 있으면 나중 목록 것(새로 불러온 값)
  const changed = { ...a, done: true };
  assert.equal(mergeTodos([a], [changed]).find((t) => t.id === a.id)?.done, true);
  const byDate = todosByDate(merged);
  assert.deepEqual([...byDate.keys()], ["2026-11-28", "2026-11-29"]);
  assert.deepEqual(dayProgress(byDate.get("2026-11-29") ?? []), { done: 1, total: 2 });
});

test("달력 칸: 안 끝낸 일 먼저, 정한 줄 수까지 + 못 보인 수", () => {
  const list = [todo("2026-11-10", "가짜 1", true), todo("2026-11-10", "가짜 2"), todo("2026-11-10", "가짜 3"), todo("2026-11-10", "가짜 4", true)];
  const { shown, more } = calendarCellLines(list, 3);
  assert.deepEqual(shown.map((t) => t.content), ["가짜 2", "가짜 3", "가짜 1"]);
  assert.equal(more, 1);
  assert.deepEqual(calendarCellLines(list, 10).more, 0);
  assert.deepEqual(calendarCellLines([], 3), { shown: [], more: 0 });
});

test("지난 일: 오늘보다 앞 날짜 · 체크 안 한 것만, 오래된 날짜 먼저", () => {
  const list = [
    todo("2026-11-28", "가짜 어제 안 함"),
    todo("2026-11-20", "가짜 지난주 안 함"),
    todo("2026-11-27", "가짜 끝냄", true),
    todo("2026-11-29", "가짜 오늘"),
    todo("2026-12-01", "가짜 다음 달"),
  ];
  const late = dueTodoLines(list, "2026-11-29", new Map()).filter((l) => l.late);
  assert.deepEqual(late.map((l) => l.todo.content), ["가짜 지난주 안 함", "가짜 어제 안 함"]);
});

test("끝낸 일은 아래로: 안 끝낸 일(순서대로) 다음 끝낸 일(순서대로), 체크를 끄면 원래 자리로", () => {
  const a = todo("2026-11-29", "가짜 첫째");
  const b = todo("2026-11-29", "가짜 둘째");
  const c = todo("2026-11-29", "가짜 셋째");
  const checked = [{ ...a, done: true }, b, { ...c, done: true }];
  assert.deepEqual(todoListOrder(checked).map((t) => t.content), ["가짜 둘째", "가짜 첫째", "가짜 셋째"]);
  assert.deepEqual(todoListOrder([a, b, c]).map((t) => t.content), ["가짜 첫째", "가짜 둘째", "가짜 셋째"]);
  // 남겨 둔 체크(keep)는 목록에 없을 때만 더함
  const kept = new Map([[a.id, { ...a, done: true }]]);
  assert.equal(withKept([a], kept).find((t) => t.id === a.id)?.done, false);
  assert.equal(withKept([], kept)[0].done, true);
});

test("대시보드 할 일 창: 오늘 남은 일(등록 순서) → 지난 날 안 끝낸 일(오래된 날짜 먼저), 끝낸 일·내일 이후는 뺌", () => {
  const today = "2026-11-29";
  const b = todo(today, "가짜 오늘 둘째");
  const a = todo(today, "가짜 오늘 첫째", false, { created_at: "2026-10-01T00:00:00Z" });
  const doneToday = todo(today, "가짜 오늘 끝냄", true);
  const lateNew = todo("2026-11-27", "가짜 그저께 일");
  const lateOld = todo("2026-11-02", "가짜 이달 초 일");
  const tomorrow = todo("2026-11-30", "가짜 내일 일");
  const lines = dueTodoLines([b, lateNew, doneToday, a, tomorrow, lateOld], today, new Map());
  assert.deepEqual(
    lines.map((l) => [l.todo.content, l.late]),
    [
      ["가짜 오늘 첫째", false],
      ["가짜 오늘 둘째", false],
      ["가짜 이달 초 일", true],
      ["가짜 그저께 일", true],
    ]
  );
  assert.equal(dashboardTodoSummary([b, lateNew, doneToday, a, tomorrow, lateOld], today), "3건 중 1건 완료 · 지난 일 2건");
});

test("대시보드 할 일 창·지난 일 칸: 이 화면에서 방금 체크한 일은 맨 아래에 회색으로(새로 불러온 목록에서 빠진 지난 일도)", () => {
  const today = "2026-11-29";
  const a = todo(today, "가짜 오늘 끝낸 일", true);
  const b = todo(today, "가짜 오늘 남은 일");
  const late = todo("2026-11-20", "가짜 지난 일");
  const late2 = todo("2026-11-25", "가짜 지난 남은 일");
  // 오늘 일은 목록에 끝냄으로 남아 있고, 지난 일은 끝낸 뒤 새로 불러온 목록(안 끝낸 지난 일만)에서 빠짐
  const keep = new Map([
    [a.id, a],
    [late.id, { ...late, done: true }],
  ]);
  const lines = dueTodoLines([a, b, late2], today, keep);
  assert.deepEqual(
    lines.map((l) => [l.todo.content, l.todo.done, l.late]),
    [
      ["가짜 오늘 남은 일", false, false],
      ["가짜 지난 남은 일", false, true],
      ["가짜 오늘 끝낸 일", true, false],
      ["가짜 지난 일", true, true],
    ]
  );
  // 체크를 되돌렸으면(목록에 안 끝냄으로 다시 옴) 안 끝낸 일 자리로
  const reopened = dueTodoLines([a, b, late2, { ...late, done: false }], today, keep);
  assert.deepEqual(
    reopened.filter((l) => !l.todo.done).map((l) => l.todo.content),
    ["가짜 오늘 남은 일", "가짜 지난 일", "가짜 지난 남은 일"]
  );
  // 남긴 것이 없으면 끝낸 일은 안 보임
  assert.deepEqual(dueTodoLines([a], today, new Map()), []);
});

test("대시보드 할 일 창 머리 줄·짧은 날짜", () => {
  const today = "2026-11-29";
  assert.equal(dashboardTodoSummary([], today), null);
  assert.equal(dashboardTodoSummary([todo("2026-11-28", "가짜 지난 일")], today), "지난 일 1건");
  assert.equal(dashboardTodoSummary([todo(today, "가짜 끝냄", true)], today), "1건 중 1건 완료");
  assert.equal(dashboardTodoSummary([todo("2026-11-28", "가짜 끝낸 지난 일", true)], today), null);
  assert.equal(shortTodoDate("2026-11-27", today), "11/27(금)");
  assert.equal(shortTodoDate("2025-12-31", today), "2025/12/31(수)");
});

test("지우기 확인 글·앞뒤 달", () => {
  assert.equal(
    deleteTodoMessage({ todo_date: "2026-11-29", content: "가짜 자재 발주\n2층 확인" }, "2026-11-29"),
    "11월 29일(일) 할 일을 지웁니다.\n\n가짜 자재 발주 / 2층 확인"
  );
  assert.deepEqual(shiftMonth(2026, 12, 1), { year: 2027, month: 1 });
  assert.deepEqual(shiftMonth(2026, 1, -1), { year: 2025, month: 12 });
  assert.deepEqual(shiftMonth(2026, 11, 0), { year: 2026, month: 11 });
});

test("순서 바꾸기: 그날 안 끝낸 일을 ▲▼로 한 칸씩, 순서 칸은 1부터 — 새로 들어오는 일은 그날 맨 아래, 끝낸 일은 늘 아래", () => {
  const T = (id: string, extra: Partial<Todo> = {}): Todo => ({
    id,
    todo_date: "2026-12-02",
    content: `가짜 ${id}`,
    done: false,
    done_at: null,
    sort_order: 0,
    created_at: `2026-12-01T00:00:0${id.charCodeAt(0) % 10}Z`,
    ...extra,
  });
  assert.deepEqual(moveInOrder(["a", "b", "c"], "c", -1), ["a", "c", "b"]);
  assert.deepEqual(moveInOrder(["a", "b", "c"], "a", 1), ["b", "a", "c"]);
  assert.equal(moveInOrder(["a", "b", "c"], "a", -1), null); // 맨 위에서 위로
  assert.equal(moveInOrder(["a", "b", "c"], "c", 1), null); // 맨 아래에서 아래로
  assert.equal(moveInOrder(["a", "b"], "x", 1), null);
  assert.deepEqual([...orderValues(["c", "a", "b"])], [["c", 1], ["a", 2], ["b", 3]]);
  // 예전 할 일(순서 칸 0, 등록 순서) → c를 맨 위로 바꾸면 c·a·b, 끝낸 d는 그대로 맨 아래
  const day = [T("a"), T("b"), T("c"), T("d", { done: true })];
  assert.deepEqual(todoListOrder(day).map((t) => t.id), ["a", "b", "c", "d"]);
  const ids = moveInOrder(moveInOrder(["a", "b", "c"], "c", -1)!, "c", -1)!;
  assert.deepEqual(ids, ["c", "a", "b"]);
  const moved = withOrder(day, "2026-12-02", ids);
  assert.deepEqual(todoListOrder(moved).map((t) => t.id), ["c", "a", "b", "d"]);
  // 다른 날 할 일은 안 바뀜
  assert.equal(withOrder([T("z", { todo_date: "2026-12-03" })], "2026-12-02", ["z"])[0].sort_order, 0);
  // 새로 추가·"오늘로"·반복으로 들어오는 일 = 그날 가장 큰 순서 칸 + 1 → 맨 아래(끝낸 일 위)
  const next = nextSortOrder(moved.map((t) => t.sort_order));
  assert.equal(next, 4);
  assert.deepEqual(todoListOrder([...moved, T("e", { sort_order: next, created_at: "2026-11-01T00:00:00Z" })]).map((t) => t.id), ["c", "a", "b", "e", "d"]);
  assert.equal(nextSortOrder([]), 1);
  assert.equal(nextSortOrder([0, 0]), 1);
  assert.equal(nextSortOrder([-3, 2, Number.NaN]), 3);
  // 같은 순서 칸이면 등록 순서
  assert.ok(compareTodo(T("a", { sort_order: 1 }), T("b", { sort_order: 1 })) < 0);
  assert.equal(TODO_REORDER_MAX, 200);
});

test("1순위(12/4): 안 끝낸 1순위만 빨간 줄·맨 위 — 끝낸 1순위는 끝낸 일과 같이 맨 아래, 113 실행 전(칸 없음)은 1순위 아님", () => {
  assert.equal(isTopPriority({ priority: true, done: false }), true);
  assert.equal(isTopPriority({ priority: true, done: true }), false);
  assert.equal(isTopPriority({ priority: false, done: false }), false);
  assert.equal(isTopPriority({ done: false }), false);
  const d = "2026-12-04";
  const a = todo(d, "가짜 보통 첫째", false, { sort_order: 1 });
  const b = todo(d, "가짜 1순위", false, { sort_order: 2, priority: true });
  const c = todo(d, "가짜 보통 둘째", false, { sort_order: 3 });
  const e = todo(d, "가짜 끝낸 1순위", true, { sort_order: 4, priority: true });
  const f = todo(d, "가짜 1순위 둘째", false, { sort_order: 5, priority: true });
  // 그날 목록: 안 끝낸 1순위(순서대로) → 보통 → 끝낸 일
  assert.deepEqual(todoListOrder([a, b, c, e, f]).map((t) => t.content), ["가짜 1순위", "가짜 1순위 둘째", "가짜 보통 첫째", "가짜 보통 둘째", "가짜 끝낸 1순위"]);
  // 끝냄을 풀면 다시 1순위 무리로(원래 순서 자리)
  assert.deepEqual(todoListOrder([a, b, c, { ...e, done: false }, f]).map((t) => t.content).slice(0, 3), ["가짜 1순위", "가짜 끝낸 1순위", "가짜 1순위 둘째"]);
  // 1순위를 끄면 보통 할 일 사이 원래 자리로
  assert.deepEqual(todoListOrder([a, { ...b, priority: false }, c]).map((t) => t.content), ["가짜 보통 첫째", "가짜 1순위", "가짜 보통 둘째"]);
  // 달력 칸도 1순위 먼저
  assert.deepEqual(calendarCellLines([a, b, c, e, f], 3).shown.map((t) => t.content), ["가짜 1순위", "가짜 1순위 둘째", "가짜 보통 첫째"]);
});

test("1순위 — 대시보드·지난 일: 안 끝낸 1순위(오늘 → 지난 날) → 보통(오늘 → 지난 날) → 방금 체크한 일", () => {
  const today = "2026-12-04";
  const todayNormal = todo(today, "가짜 오늘 보통", false, { sort_order: 1 });
  const todayTop = todo(today, "가짜 오늘 1순위", false, { sort_order: 2, priority: true });
  const lateNormal = todo("2026-12-01", "가짜 지난 보통");
  const lateTop = todo("2026-12-02", "가짜 지난 1순위", false, { priority: true });
  const oldTop = todo("2026-11-20", "가짜 오래된 1순위", false, { priority: true });
  const doneTop = { ...todo(today, "가짜 방금 끝낸 1순위", false, { priority: true }), done: true };
  const lines = dueTodoLines([todayNormal, todayTop, lateNormal, lateTop, oldTop, doneTop], today, new Map([[doneTop.id, doneTop]]));
  assert.deepEqual(lines.map((l) => l.todo.content), [
    "가짜 오늘 1순위",
    "가짜 오래된 1순위",
    "가짜 지난 1순위",
    "가짜 오늘 보통",
    "가짜 지난 보통",
    "가짜 방금 끝낸 1순위",
  ]);
  // 할 일 탭 "지난 날 안 끝낸 일" 칸(late만)도 1순위 먼저
  assert.deepEqual(lines.filter((l) => l.late).map((l) => l.todo.content), ["가짜 오래된 1순위", "가짜 지난 1순위", "가짜 지난 보통"]);
});

test("1순위 — 순서 ▲▼는 같은 무리 안에서만(보통 할 일은 1순위 위로 못 감), 저장할 순서는 그날 안 끝낸 일 전체", () => {
  const list = [
    { id: "p1", priority: true },
    { id: "p2", priority: true },
    { id: "n1" },
    { id: "n2", priority: false },
  ];
  assert.deepEqual(moveWithinPriority(list, "p2", -1), ["p2", "p1", "n1", "n2"]);
  assert.deepEqual(moveWithinPriority(list, "n2", -1), ["p1", "p2", "n2", "n1"]);
  assert.equal(moveWithinPriority(list, "n1", -1), null); // 보통 맨 위 — 1순위 위로 못 감
  assert.equal(moveWithinPriority(list, "p2", 1), null); // 1순위 맨 아래 — 보통 아래로 못 감
  assert.equal(moveWithinPriority(list, "p1", -1), null);
  assert.equal(moveWithinPriority(list, "x", 1), null);
  // 1순위가 없으면 예전과 같음
  assert.deepEqual(moveWithinPriority([{ id: "a" }, { id: "b" }], "b", -1), ["b", "a"]);
});

test("113 SQL 실행 여부(1순위 칸) — 칸을 한 줄 읽어 오류면 아직 없음(1순위 체크칸 숨김)", async () => {
  const { todoPriorityReady } = await import("@/lib/todoLoad");
  const client = (error: unknown) => ({ from: () => ({ select: () => ({ limit: async () => ({ error }) }) }) });
  assert.equal(await todoPriorityReady(client(null)), true);
  assert.equal(await todoPriorityReady(client({ code: "42703" })), false);
  const throwing = { from: () => ({ select: () => ({ limit: async () => { throw new Error("가짜 연결 끊김"); } }) }) };
  assert.equal(await todoPriorityReady(throwing), false);
});
