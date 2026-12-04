import { test } from "node:test";
import assert from "node:assert/strict";
import {
  deleteRuleMessage,
  generatedUntil,
  generationPlan,
  initialGeneratedUntil,
  nextOccurrence,
  nextOccurrences,
  nextUpcoming,
  normalizeRuleInput,
  occurrencesBetween,
  previewsByDate,
  ruleLabel,
  ruleMatches,
  ruleProblem,
  ruleStatus,
  scheduleProblem,
  untilAfterEdit,
  upcomingPreviews,
  type TodoRule,
} from "@/lib/todoRules";

// 가짜 반복 규칙
const rule = (extra: Partial<TodoRule>): TodoRule => ({
  id: "r1",
  content: "가짜 반복 할 일",
  repeat_kind: "weekly",
  weekdays: [1],
  month_day: null,
  nth: null,
  nth_weekday: null,
  start_date: "2026-11-01",
  end_date: null,
  paused: false,
  generated_until: null,
  created_at: "2026-11-01T00:00:00Z",
  ...extra,
});

test("반복 날: 매주 요일 여러 개 · 매달 날짜(없는 날은 말일) · 매달 몇째 주 요일(마지막 주 포함)", () => {
  const weekly = rule({ weekdays: [1, 4] }); // 월·목
  assert.equal(ruleMatches(weekly, "2026-11-30"), true); // 월
  assert.equal(ruleMatches(weekly, "2026-12-03"), true); // 목
  assert.equal(ruleMatches(weekly, "2026-12-01"), false); // 화
  const day31 = rule({ repeat_kind: "monthly_day", month_day: 31, weekdays: [] });
  assert.equal(ruleMatches(day31, "2026-11-30"), true); // 11월은 30일이 말일
  assert.equal(ruleMatches(day31, "2027-02-28"), true);
  assert.equal(ruleMatches(day31, "2028-02-28"), false); // 2028년 2월은 29일까지
  assert.equal(ruleMatches(day31, "2028-02-29"), true);
  const day25 = rule({ repeat_kind: "monthly_day", month_day: 25, weekdays: [] });
  assert.deepEqual(occurrencesBetween(day25, "2026-11-01", "2027-01-31"), ["2026-11-25", "2026-12-25", "2027-01-25"]);
  const secondTue = rule({ repeat_kind: "monthly_nth", nth: 2, nth_weekday: 2, weekdays: [] });
  assert.deepEqual(occurrencesBetween(secondTue, "2026-11-01", "2026-12-31"), ["2026-11-10", "2026-12-08"]);
  const lastFri = rule({ repeat_kind: "monthly_nth", nth: 5, nth_weekday: 5, weekdays: [] });
  assert.deepEqual(occurrencesBetween(lastFri, "2026-11-01", "2027-01-31"), ["2026-11-27", "2026-12-25", "2027-01-29"]);
});

test("기간: 시작일 전·끝나는 날 뒤는 안 들어감", () => {
  const r = rule({ weekdays: [1], start_date: "2026-11-10", end_date: "2026-11-24" });
  assert.deepEqual(occurrencesBetween(r, "2026-11-01", "2026-12-31"), ["2026-11-16", "2026-11-23"]);
});

test("만들 할 일: 어디까지 만들었는지 다음 날부터 오늘까지, 같은 날 두 번 안 만듦", () => {
  const r = rule({ weekdays: [1, 3], generated_until: "2026-11-24" }); // 월·수
  assert.deepEqual(generationPlan(r, "2026-11-30"), { dates: ["2026-11-25", "2026-11-30"], until: "2026-11-30" });
  // 이미 오늘까지 만들었으면 바꿀 것 없음
  assert.deepEqual(generationPlan({ ...r, generated_until: "2026-11-30" }, "2026-11-30"), { dates: [], until: null });
  // 반복 날이 아니어도 "어디까지"는 오늘로
  assert.deepEqual(generationPlan(rule({ weekdays: [5], generated_until: "2026-11-27" }), "2026-11-30"), { dates: [], until: "2026-11-30" });
});

test("만들 할 일: 빠진 날은 31일 전까지만, 일시 중지면 안 만들고 다시 켜도 쉰 동안 몫은 안 생김, 끝나는 날까지만", () => {
  const long = rule({ repeat_kind: "monthly_day", month_day: 1, weekdays: [], start_date: "2026-01-01", generated_until: "2026-06-30" });
  // 7/1~11/30 중 반복 날은 매달 1일 — 31일 안(11/1~11/30)의 11/1만
  assert.deepEqual(generationPlan(long, "2026-11-30"), { dates: ["2026-11-01"], until: "2026-11-30" });
  const paused = rule({ weekdays: [1], paused: true, generated_until: "2026-11-20" });
  assert.deepEqual(generationPlan(paused, "2026-11-30"), { dates: [], until: "2026-11-30" });
  assert.deepEqual(generationPlan({ ...paused, generated_until: "2026-11-30" }, "2026-11-30"), { dates: [], until: null });
  const ended = rule({ weekdays: [1], end_date: "2026-11-23", generated_until: "2026-11-15" });
  assert.deepEqual(generationPlan(ended, "2026-11-30"), { dates: ["2026-11-16", "2026-11-23"], until: "2026-11-23" });
  assert.deepEqual(generationPlan({ ...ended, generated_until: "2026-11-23" }, "2026-11-30"), { dates: [], until: null });
});

test("새 반복은 만든 날부터: 오늘이 반복 날이면 바로 오늘 할 일, 지난 시작일이어도 앞 날짜는 안 만듦", () => {
  assert.equal(initialGeneratedUntil("2026-11-01", "2026-11-30"), "2026-11-29");
  assert.equal(initialGeneratedUntil("2026-12-05", "2026-11-30"), "2026-12-04");
  const fresh = rule({ weekdays: [1], start_date: "2026-11-01", generated_until: initialGeneratedUntil("2026-11-01", "2026-11-30") });
  assert.deepEqual(generationPlan(fresh, "2026-11-30").dates, ["2026-11-30"]);
  // "어디까지"가 빈 예전 자료 — 만든 날(한국 날짜)의 전날로 봄
  assert.equal(generatedUntil(rule({ start_date: "2026-11-01", created_at: "2026-11-20T15:30:00Z" })), "2026-11-20");
  assert.equal(generatedUntil(rule({ start_date: "2026-12-01", created_at: "2026-11-20T00:00:00Z" })), "2026-11-30");
});

test("달력 예정: 아직 안 만든 날만(오늘 몫을 만들었으면 내일부터), 일시 중지 빼고, 이미 만든 날은 뺌", () => {
  // 관리자·직원이 열어 오늘(11/30 월)까지 만든 뒤
  const a = rule({ id: "a", weekdays: [1], generated_until: "2026-11-30" });
  const b = rule({ id: "b", repeat_kind: "monthly_day", month_day: 3, weekdays: [], created_at: "2026-11-02T00:00:00Z", generated_until: "2026-11-30" });
  const stopped = rule({ id: "c", weekdays: [2], paused: true, generated_until: "2026-11-30" });
  const previews = upcomingPreviews([a, b, stopped], "2026-11-29", "2026-12-08", "2026-11-30", [{ todo_date: "2026-12-07", rule_id: "a" }]);
  assert.deepEqual(previews.map((p) => `${p.rule.id}@${p.date}`), ["b@2026-12-03"]);
  assert.deepEqual(upcomingPreviews([a], "2026-12-01", "2026-12-31", "2026-11-30", []).map((p) => p.date), [
    "2026-12-07",
    "2026-12-14",
    "2026-12-21",
    "2026-12-28",
  ]);
  // 조회 전용이 먼저 열어 오늘 몫이 아직 없으면 오늘도 예정(지난 날은 예정으로 안 보임)
  const notYet = rule({ id: "d", weekdays: [1, 5], generated_until: "2026-11-20" });
  assert.deepEqual(upcomingPreviews([notYet], "2026-11-01", "2026-11-30", "2026-11-30", []).map((p) => p.date), ["2026-11-30"]);
  // 앞으로 시작하는 반복은 시작일부터
  const later = rule({ id: "e", weekdays: [1], start_date: "2026-12-10", generated_until: initialGeneratedUntil("2026-12-10", "2026-11-30") });
  assert.deepEqual(upcomingPreviews([later], "2026-12-01", "2026-12-31", "2026-11-30", []).map((p) => p.date), ["2026-12-14", "2026-12-21", "2026-12-28"]);
  const byDate = previewsByDate(upcomingPreviews([a, b], "2026-12-01", "2026-12-08", "2026-11-30", []));
  assert.deepEqual([...byDate.keys()], ["2026-12-03", "2026-12-07"]);
});

test("고친 뒤: 지난 날은 다시 안 만들고 오늘은 고친 대로 — 이미 오늘 몫을 만든 반복이면 오늘은 끝난 것으로", () => {
  const today = "2026-11-30"; // 월
  // 월요일 반복 — 오늘 몫을 이미 만듦(지웠어도) → 오늘은 그대로 끝, 고칠 때마다 다시 안 생김
  assert.equal(untilAfterEdit(rule({ weekdays: [1], generated_until: today }), today), today);
  // 화요일 반복이었다가(오늘은 반복 날이 아니었음) 월요일로 고침 → 오늘을 다시 봄(바로 오늘 할 일로)
  const wasTue = rule({ weekdays: [2], generated_until: today });
  assert.equal(untilAfterEdit(wasTue, today), "2026-11-29");
  assert.deepEqual(generationPlan({ ...rule({ weekdays: [1] }), generated_until: untilAfterEdit(wasTue, today) }, today).dates, [today]);
  // 일시 중지했던 반복을 다시 시작 → 쉰 동안 몫은 안 생기고 오늘부터
  const wasPaused = rule({ weekdays: [1, 3], paused: true, generated_until: "2026-11-10" });
  const resumed = { ...wasPaused, paused: false, generated_until: untilAfterEdit(wasPaused, today) };
  assert.deepEqual(generationPlan(resumed, today), { dates: [today], until: today });
  // 아직 오늘 몫을 안 만든 반복(만든 뒤 아무도 안 열었음) — 고친 대로 오늘부터
  assert.equal(untilAfterEdit(rule({ weekdays: [1], generated_until: "2026-11-25" }), today), "2026-11-29");
  // 앞으로 시작하던 반복(어디까지 = 시작 전날)도 오늘 기준으로 다시
  assert.equal(untilAfterEdit(rule({ weekdays: [1], start_date: "2026-12-10", generated_until: "2026-12-09" }), today), "2026-11-29");
});

test("설명·다음 날짜·상태·지우기 문구", () => {
  assert.equal(ruleLabel(rule({ weekdays: [4, 1] })), "매주 월·목");
  assert.equal(ruleLabel(rule({ weekdays: [0, 6] })), "매주 토·일");
  assert.equal(ruleLabel(rule({ weekdays: [0, 1, 2, 3, 4, 5, 6] })), "매일");
  assert.equal(ruleLabel(rule({ repeat_kind: "monthly_day", month_day: 25 })), "매달 25일");
  assert.equal(ruleLabel(rule({ repeat_kind: "monthly_day", month_day: 31 })), "매달 말일");
  assert.equal(ruleLabel(rule({ repeat_kind: "monthly_nth", nth: 2, nth_weekday: 2 })), "매달 둘째 주 화요일");
  assert.equal(ruleLabel(rule({ repeat_kind: "monthly_nth", nth: 5, nth_weekday: 5 })), "매달 마지막 주 금요일");
  assert.equal(nextOccurrence(rule({ weekdays: [3] }), "2026-11-30"), "2026-12-02");
  assert.equal(nextOccurrence(rule({ weekdays: [1] }), "2026-11-30"), "2026-11-30");
  assert.equal(nextOccurrence(rule({ weekdays: [1], paused: true }), "2026-11-30"), null);
  assert.equal(nextOccurrence(rule({ weekdays: [3], end_date: "2026-12-01" }), "2026-11-30"), null);
  assert.deepEqual(nextOccurrences(rule({ repeat_kind: "monthly_day", month_day: 31, weekdays: [] }), "2026-11-30", 4), [
    "2026-11-30",
    "2026-12-31",
    "2027-01-31",
    "2027-02-28",
  ]);
  assert.deepEqual(nextOccurrences(rule({ weekdays: [1], start_date: "2026-12-10" }), "2026-11-30", 2), ["2026-12-14", "2026-12-21"]);
  // 목록 "다음" — 오늘 몫을 이미 만들었으면 내일부터
  assert.equal(nextUpcoming(rule({ weekdays: [1], generated_until: "2026-11-30" }), "2026-11-30"), "2026-12-07");
  assert.equal(nextUpcoming(rule({ weekdays: [1], generated_until: "2026-11-29" }), "2026-11-30"), "2026-11-30");
  assert.equal(ruleStatus(rule({}), "2026-11-30"), "진행");
  assert.equal(ruleStatus(rule({ paused: true }), "2026-11-30"), "일시 중지");
  assert.equal(ruleStatus(rule({ end_date: "2026-11-29" }), "2026-11-30"), "끝남");
  assert.equal(ruleStatus(rule({ end_date: "2026-11-30" }), "2026-11-30"), "진행");
  assert.equal(
    deleteRuleMessage(rule({ content: "가짜 주간 점검\n2층 확인", weekdays: [1] })),
    "반복 할 일(매주 월)을 지웁니다. 앞으로는 만들지 않고, 이미 만든 할 일은 그대로 남습니다(반복 표시만 빠짐).\n\n가짜 주간 점검 / 2층 확인"
  );
});

test("입력 다듬기·확인: 고른 방식의 칸만 남기고, 빠진 값은 안내", () => {
  const base = { content: " 가짜 할 일 \r\n", repeat_kind: "weekly" as const, weekdays: [3, 1, 3], month_day: 5, nth: 2, nth_weekday: 1, start_date: "2026-11-30", end_date: null };
  const n = normalizeRuleInput(base);
  assert.deepEqual([n.content, n.weekdays, n.month_day, n.nth, n.nth_weekday], ["가짜 할 일", [1, 3], null, null, null]);
  assert.equal(ruleProblem(n), null);
  assert.equal(ruleProblem(normalizeRuleInput({ ...base, weekdays: [] })), "요일을 하나 이상 골라 주세요.");
  assert.equal(ruleProblem(normalizeRuleInput({ ...base, content: "  " })), "할 일을 적어 주세요.");
  const monthly = normalizeRuleInput({ ...base, repeat_kind: "monthly_day", month_day: 31 });
  assert.deepEqual([monthly.weekdays, monthly.month_day, ruleProblem(monthly)], [[], 31, null]);
  assert.equal(ruleProblem(normalizeRuleInput({ ...base, repeat_kind: "monthly_day", month_day: 0 })), "날짜를 골라 주세요.");
  assert.equal(ruleProblem(normalizeRuleInput({ ...base, repeat_kind: "monthly_nth", nth: 6 })), "몇째 주인지 골라 주세요.");
  assert.equal(ruleProblem(normalizeRuleInput({ ...base, end_date: "2026-11-01" })), "끝나는 날은 시작일과 같거나 뒤여야 합니다.");
  assert.equal(ruleProblem(normalizeRuleInput({ ...base, start_date: "" })), "시작일을 골라 주세요.");
  // 날짜 칸만 확인(입력 중 미리보기 — 내용을 쓰기 전에도)
  assert.equal(scheduleProblem(normalizeRuleInput({ ...base, content: "" })), null);
  assert.equal(scheduleProblem(normalizeRuleInput({ ...base, content: "", weekdays: [] })), "요일을 하나 이상 골라 주세요.");
  // 1순위(113 SQL, 12/4) — 화면이 보낸 때만 저장 칸에(113 전 화면은 안 보냄 → 칸 없음)
  assert.ok(!("priority" in n));
  assert.equal(normalizeRuleInput({ ...base, priority: true }).priority, true);
  assert.equal(normalizeRuleInput({ ...base, priority: false }).priority, false);
});

test("해 넘김: 12월 28일까지 만든 반복을 1월에 열면 새해 몫(매달 1일·월요일·말일), 예정도 새해 달력에", () => {
  const monthly = rule({ id: "m", repeat_kind: "monthly_day", weekdays: [], month_day: 1, start_date: "2026-10-01", generated_until: "2026-12-28" });
  const monday = rule({ id: "w", weekdays: [1], generated_until: "2026-12-28" });
  const lastDay = rule({ id: "l", repeat_kind: "monthly_day", weekdays: [], month_day: 31, generated_until: "2026-12-28" });
  // 1월 1일 새벽에 처음 열면 그날 몫까지
  assert.deepEqual(generationPlan(monthly, "2027-01-01"), { dates: ["2027-01-01"], until: "2027-01-01" });
  // 며칠 못 열었어도(1월 5일) 빠진 날 몫 — 1월 1일(금)·1월 4일(월), 말일 반복은 12월 31일
  assert.deepEqual(generationPlan(monthly, "2027-01-05"), { dates: ["2027-01-01"], until: "2027-01-05" });
  assert.deepEqual(generationPlan(monday, "2027-01-05"), { dates: ["2027-01-04"], until: "2027-01-05" });
  assert.deepEqual(generationPlan(lastDay, "2027-01-05"), { dates: ["2026-12-31"], until: "2027-01-05" });
  // 12월 31일까지 만든 뒤 1월 달력의 예정
  const madeDec = { ...monday, generated_until: "2026-12-31" };
  assert.deepEqual(
    upcomingPreviews([madeDec], "2027-01-01", "2027-01-31", "2026-12-31", []).map((p) => p.date),
    ["2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"]
  );
});
