import { addDays, isTodoDate, normalizeTodoContent, todoContentProblem, todoOneLine, type Todo } from "@/lib/todos";

// 반복 할 일(112 SQL todo_rules, 11/30 사용자 요청 "할 일에 고정적으로 매달 혹은 매주 특정 요일에 할 일 추가", 사용자 결정 "추천대로") —
// 매주(요일 여러 개) · 매달 날짜(그 달에 없는 날은 말일 — 31 = 말일) · 매달 몇째 주 무슨 요일(5 = 마지막 주). 그날이 되면 보통 할 일로 만들고
// (관리자·직원이 할 일 탭·대시보드를 열 때 — 오늘까지 몫, 빠진 날은 31일 전까지, 만든 날보다 앞 날짜는 안 만듦), 달력엔 앞으로 올 날을 "예정"으로.
// 날짜는 한국 날짜 "YYYY-MM-DD" 글자. 검사: todoRules.test.ts

export type RepeatKind = "weekly" | "monthly_day" | "monthly_nth";

export type TodoRule = {
  id: string;
  content: string;
  repeat_kind: RepeatKind;
  weekdays: number[];
  month_day: number | null;
  nth: number | null;
  nth_weekday: number | null;
  start_date: string;
  end_date: string | null;
  paused: boolean;
  generated_until: string | null;
  created_at: string;
  /** 1순위(113 SQL, 12/4 — 그 반복으로 생기는 할 일이 1순위로). 실행 전엔 칸이 없어 undefined */
  priority?: boolean;
};

/** 날짜 계산에 쓰는 칸(입력 중인 반복 미리보기도) */
export type RuleShape = Pick<TodoRule, "repeat_kind" | "weekdays" | "month_day" | "nth" | "nth_weekday" | "start_date" | "end_date" | "paused">;

// 칸을 다 읽음 — 113 SQL(1순위 priority 칸) 실행 전에도 조회가 깨지지 않게(할 일 TODO_SELECT와 같게)
export const TODO_RULE_SELECT = "*";

/** 빠진 날을 나중에 만들 때 오늘부터 며칠 전까지(오늘 포함 31일) */
export const CATCH_UP_DAYS = 31;

export const WEEKDAY_NAMES = ["일", "월", "화", "수", "목", "금", "토"];
export const NTH_NAMES: Record<number, string> = { 1: "첫째", 2: "둘째", 3: "셋째", 4: "넷째", 5: "마지막" };

function parts(date: string) {
  return { y: Number(date.slice(0, 4)), m: Number(date.slice(5, 7)), d: Number(date.slice(8, 10)) };
}

/** 요일 번호(0 = 일요일) */
export function weekdayOf(date: string): number {
  const { y, m, d } = parts(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function lastDayOfMonth(date: string): number {
  const { y, m } = parts(date);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** 그 날짜가 반복 날인지(시작·끝·일시 중지는 안 봄) */
export function ruleMatches(rule: Pick<RuleShape, "repeat_kind" | "weekdays" | "month_day" | "nth" | "nth_weekday">, date: string): boolean {
  if (rule.repeat_kind === "weekly") return rule.weekdays.includes(weekdayOf(date));
  const { d } = parts(date);
  const last = lastDayOfMonth(date);
  if (rule.repeat_kind === "monthly_day") return rule.month_day != null && d === Math.min(rule.month_day, last);
  if (rule.nth == null || rule.nth_weekday == null || weekdayOf(date) !== rule.nth_weekday) return false;
  return rule.nth === 5 ? d + 7 > last : Math.ceil(d / 7) === rule.nth;
}

/** from~to(둘 다 포함) 중 반복 날 — 시작일 전·끝나는 날 뒤는 뺌 */
export function occurrencesBetween(rule: RuleShape, from: string, to: string): string[] {
  const start = from > rule.start_date ? from : rule.start_date;
  const end = rule.end_date && rule.end_date < to ? rule.end_date : to;
  const out: string[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) if (ruleMatches(rule, d)) out.push(d);
  return out;
}

/** 한국 시각 날짜(등록 시각 → "YYYY-MM-DD") */
function kstDay(iso: string): string {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? new Date(t + 9 * 3600_000).toISOString().slice(0, 10) : "";
}

/** 어디까지 만들었는지 — 비어 있으면(예전 자료) 시작일·만든 날 중 늦은 날의 전날(만든 날보다 앞 날짜는 안 만듦) */
export function generatedUntil(rule: Pick<TodoRule, "generated_until" | "start_date" | "created_at">): string {
  if (rule.generated_until) return rule.generated_until;
  const made = kstDay(rule.created_at);
  return addDays(made && made > rule.start_date ? made : rule.start_date, -1);
}

/**
 * 오늘 열었을 때 만들 할 일 — 어디까지 만들었는지 다음 날(31일 전보다 앞은 안 만듦)부터 오늘(끝나는 날이 앞이면 그날)까지의 반복 날, 그리고 새
 * "어디까지"(바꿀 게 없으면 null). 일시 중지면 만들지 않고 "어디까지"만 오늘로(다시 켜도 쉰 동안 몫은 안 생김).
 */
export function generationPlan(rule: RuleShape & Pick<TodoRule, "generated_until" | "created_at">, today: string): { dates: string[]; until: string | null } {
  const done = generatedUntil(rule);
  if (rule.paused) return { dates: [], until: done < today ? today : null };
  const last = rule.end_date && rule.end_date < today ? rule.end_date : today;
  if (done >= last) return { dates: [], until: null };
  const windowStart = addDays(today, -(CATCH_UP_DAYS - 1));
  const next = addDays(done, 1);
  const from = next > windowStart ? next : windowStart;
  return { dates: occurrencesBetween(rule, from, last), until: last };
}

/** 새로 만든 반복의 "어디까지" — 오늘·시작일 중 늦은 날의 전날(오늘이 반복 날이면 바로 오늘 할 일로) */
export function initialGeneratedUntil(startDate: string, today: string): string {
  return addDays(startDate > today ? startDate : today, -1);
}

export type RulePreview = { rule: TodoRule; date: string };

/**
 * 달력 "예정" — 아직 할 일로 안 만든 반복 날(오늘부터 to까지, 일시 중지 빼고). 반복마다 "어디까지" 다음 날부터라 관리자·직원이 열면(오늘 몫을
 * 만든 뒤) 내일부터, 조회 전용이 먼저 열어 오늘 몫이 아직 없으면 오늘도 예정으로. 이미 그 반복으로 만든 할 일이 있는 날은 뺌(옮겨 둔 할 일 등).
 */
export function upcomingPreviews(rules: TodoRule[], from: string, to: string, today: string, todos: Pick<Todo, "todo_date" | "rule_id">[]): RulePreview[] {
  const made = new Set(todos.filter((t) => t.rule_id).map((t) => `${t.rule_id}|${t.todo_date}`));
  const out: RulePreview[] = [];
  for (const rule of rules) {
    if (rule.paused) continue;
    const next = addDays(generatedUntil(rule), 1);
    const start = [from, today, next].reduce((a, b) => (a > b ? a : b));
    if (start > to) continue;
    for (const date of occurrencesBetween(rule, start, to)) if (!made.has(`${rule.id}|${date}`)) out.push({ rule, date });
  }
  return out.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : a.rule.created_at < b.rule.created_at ? -1 : 1));
}

/** 그 반복의 예정을 날짜별로(달력 칸·고른 날 칸) */
export function previewsByDate(previews: RulePreview[]): Map<string, RulePreview[]> {
  const map = new Map<string, RulePreview[]>();
  for (const p of previews) {
    const list = map.get(p.date);
    if (list) list.push(p);
    else map.set(p.date, [p]);
  }
  return map;
}

/**
 * 반복을 고친 뒤의 "어디까지" — 지난 날은 다시 만들지 않고(고친 대로 앞 날짜를 채우지 않음), 오늘은 고친 대로 다시 봄(오늘이 새로 반복 날이
 * 되면 바로 오늘 할 일로, 다시 켠 날도). 다만 고치기 전에도 오늘이 반복 날이라 오늘 몫을 이미 만들었으면(지웠어도) 오늘은 끝난 것으로 —
 * 고칠 때마다 지운 오늘 할 일이 다시 생기지 않게.
 */
export function untilAfterEdit(old: RuleShape & Pick<TodoRule, "generated_until" | "created_at">, today: string): string {
  const handledToday = generatedUntil(old) >= today && !old.paused && occurrencesBetween(old, today, today).length > 0;
  return handledToday ? today : addDays(today, -1);
}

/** 반복 설명 — "매주 월·목" / "매달 25일" / "매달 말일" / "매달 둘째 주 화요일" / "매달 마지막 주 금요일" */
export function ruleLabel(rule: Pick<TodoRule, "repeat_kind" | "weekdays" | "month_day" | "nth" | "nth_weekday">): string {
  if (rule.repeat_kind === "weekly") {
    const days = [...rule.weekdays].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)); // 월요일부터
    return days.length === 7 ? "매일" : `매주 ${days.map((d) => WEEKDAY_NAMES[d]).join("·")}`;
  }
  if (rule.repeat_kind === "monthly_day") return rule.month_day === 31 ? "매달 말일" : `매달 ${rule.month_day}일`;
  return `매달 ${NTH_NAMES[rule.nth ?? 1]} 주 ${WEEKDAY_NAMES[rule.nth_weekday ?? 0]}요일`;
}

/** from부터(그날 포함) 반복 날 count개(끝났거나 일시 중지면 빈 목록) — 1년 반 안에서 찾음 */
export function nextOccurrences(rule: RuleShape, from: string, count: number): string[] {
  if (rule.paused) return [];
  const out: string[] = [];
  const start = rule.start_date > from ? rule.start_date : from;
  for (let i = 0, d = start; i < 550 && out.length < count; i += 1, d = addDays(d, 1)) {
    if (rule.end_date && d > rule.end_date) break;
    if (ruleMatches(rule, d)) out.push(d);
  }
  return out;
}

/** 다음 반복 날(from 포함, 끝났거나 일시 중지면 null) */
export function nextOccurrence(rule: RuleShape, from: string): string | null {
  return nextOccurrences(rule, from, 1)[0] ?? null;
}

/** 다음에 할 일로 올라올 날 — 오늘 몫을 이미 만들었으면 내일부터(목록 "다음" 칸) */
export function nextUpcoming(rule: RuleShape & Pick<TodoRule, "generated_until" | "created_at">, today: string): string | null {
  const next = addDays(generatedUntil(rule), 1);
  return nextOccurrence(rule, next > today ? next : today);
}

export type RuleStatus = "진행" | "일시 중지" | "끝남";

/** 목록 상태 — 일시 중지 · 끝나는 날이 지남 · 진행(시작 전 포함) */
export function ruleStatus(rule: Pick<TodoRule, "paused" | "end_date">, today: string): RuleStatus {
  if (rule.paused) return "일시 중지";
  if (rule.end_date && rule.end_date < today) return "끝남";
  return "진행";
}

/** 지우기 확인 문구 — 이미 만든 할 일은 남음(할 일 지우기 문구와 같은 모양) */
export function deleteRuleMessage(rule: Pick<TodoRule, "content" | "repeat_kind" | "weekdays" | "month_day" | "nth" | "nth_weekday">): string {
  const one = todoOneLine(rule.content);
  return `반복 할 일(${ruleLabel(rule)})을 지웁니다. 앞으로는 만들지 않고, 이미 만든 할 일은 그대로 남습니다(반복 표시만 빠짐).\n\n${
    one.length > 40 ? `${one.slice(0, 40)}…` : one
  }`;
}

export type TodoRuleInput = {
  content: string;
  repeat_kind: RepeatKind;
  weekdays: number[];
  month_day: number | null;
  nth: number | null;
  nth_weekday: number | null;
  start_date: string;
  end_date: string | null;
  paused?: boolean;
  /** 1순위(113 SQL) — 화면에 1순위 체크칸이 있을 때만 보냄(없으면 저장 칸에 안 넣음) */
  priority?: boolean;
};

/** 저장할 값으로 다듬기 — 고른 반복 방식에 맞는 칸만 남김(나머지는 비움), 요일은 겹치지 않게 */
export function normalizeRuleInput(input: TodoRuleInput): TodoRuleInput {
  const kind = input.repeat_kind;
  const weekdays = [...new Set((input.weekdays ?? []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort((a, b) => a - b);
  return {
    content: normalizeTodoContent(input.content ?? ""),
    repeat_kind: kind,
    weekdays: kind === "weekly" ? weekdays : [],
    month_day: kind === "monthly_day" ? Number(input.month_day) : null,
    nth: kind === "monthly_nth" ? Number(input.nth) : null,
    nth_weekday: kind === "monthly_nth" ? Number(input.nth_weekday) : null,
    start_date: String(input.start_date ?? ""),
    end_date: input.end_date ? String(input.end_date) : null,
    paused: Boolean(input.paused),
    ...(input.priority === undefined ? {} : { priority: input.priority === true }),
  };
}

/** 입력 확인 — 문제가 있으면 안내 문구(normalizeRuleInput을 거친 값으로) */
export function ruleProblem(input: TodoRuleInput): string | null {
  return todoContentProblem(input.content) ?? scheduleProblem(input);
}

/** 반복 날짜 칸만 확인(내용 빼고) — 입력 중 미리보기("반복 날: …")는 내용을 쓰기 전에도 보이게 */
export function scheduleProblem(input: Omit<TodoRuleInput, "content">): string | null {
  if (!["weekly", "monthly_day", "monthly_nth"].includes(input.repeat_kind)) return "반복 방식을 골라 주세요.";
  if (input.repeat_kind === "weekly" && input.weekdays.length === 0) return "요일을 하나 이상 골라 주세요.";
  if (input.repeat_kind === "monthly_day" && !(Number.isInteger(input.month_day) && (input.month_day ?? 0) >= 1 && (input.month_day ?? 0) <= 31))
    return "날짜를 골라 주세요.";
  if (input.repeat_kind === "monthly_nth") {
    if (!(Number.isInteger(input.nth) && (input.nth ?? 0) >= 1 && (input.nth ?? 0) <= 5)) return "몇째 주인지 골라 주세요.";
    if (!(Number.isInteger(input.nth_weekday) && (input.nth_weekday ?? -1) >= 0 && (input.nth_weekday ?? -1) <= 6)) return "요일을 골라 주세요.";
  }
  if (!isTodoDate(input.start_date)) return "시작일을 골라 주세요.";
  if (input.end_date && !isTodoDate(input.end_date)) return "끝나는 날이 올바르지 않습니다.";
  if (input.end_date && input.end_date < input.start_date) return "끝나는 날은 시작일과 같거나 뒤여야 합니다.";
  return null;
}
