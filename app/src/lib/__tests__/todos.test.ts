import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addDays,
  calendarCellLines,
  compareTodo,
  dayProgress,
  daysBetween,
  deleteTodoMessage,
  isTodoDate,
  mergeTodos,
  normalizeTodoContent,
  overdueTodos,
  relativeDayName,
  shiftMonth,
  todoContentProblem,
  todoDashboardSummary,
  todoDashboardText,
  todoDateLabel,
  todosByDate,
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
  assert.deepEqual(overdueTodos(list, "2026-11-29").map((t) => t.content), ["가짜 지난주 안 함", "가짜 어제 안 함"]);
});

test("대시보드 한 줄: 오늘 남은 일(앞 2개 내용) · 지난 날 안 끝낸 일, 없으면 줄 없음", () => {
  const today = "2026-11-29";
  const s = todoDashboardSummary(
    [
      todo(today, "가짜 자재 발주\n2층"),
      todo(today, "가짜 견적서 보내기"),
      todo(today, "가짜 아주 긴 할 일 내용이 스무 글자를 넘어가는 경우"),
      todo(today, "가짜 끝냄", true),
      todo("2026-11-27", "가짜 지난 일"),
      todo("2026-11-30", "가짜 내일"),
    ],
    today
  );
  assert.deepEqual(s, { todayLeft: 3, overdue: 1, preview: ["가짜 자재 발주 / 2층", "가짜 견적서 보내기"] });
  assert.equal(todoDashboardText(s), "오늘 3건 남음(가짜 자재 발주 / 2층 · 가짜 견적서 보내기 외 1건) · 지난 날 안 끝낸 일 1건");
  assert.equal(todoDashboardText({ todayLeft: 1, overdue: 0, preview: ["가짜 하나"] }), "오늘 1건 남음(가짜 하나)");
  assert.equal(todoDashboardText({ todayLeft: 0, overdue: 2, preview: [] }), "지난 날 안 끝낸 일 2건");
  assert.equal(todoDashboardText({ todayLeft: 0, overdue: 0, preview: [] }), null);
  // 조회 순서와 상관없이 등록한 순서로 앞 2개
  const first = todo(today, "가짜 먼저 등록");
  const second = todo(today, "가짜 나중 등록");
  assert.deepEqual(todoDashboardSummary([second, first], today).preview, ["가짜 먼저 등록", "가짜 나중 등록"]);
  const long = todoDashboardSummary([todo(today, "가".repeat(30))], today);
  assert.equal(long.preview[0], `${"가".repeat(20)}…`);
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
