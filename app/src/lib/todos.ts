import { workTitleOneLine } from "@/lib/workLogSummary";

// 할 일 달력(111 SQL todos, 11/29 사용자 요청 "작업일지처럼 달력에 TODO 달력 — 체크박스로 진행한 일 체크, 달력 위에 오늘 할 일,
// 날짜를 고르면 그날 내용을 자세히 보거나 수정") — 작업일지 "할 일" 탭·저장(서버)·대시보드 한 줄이 같이 쓰는 계산.
// 날짜는 한국 날짜 "YYYY-MM-DD" 글자 그대로 비교(같은 모양이라 글자 순서 = 날짜 순서). 검사: todos.test.ts

export type Todo = {
  id: string;
  todo_date: string;
  content: string;
  done: boolean;
  done_at: string | null;
  sort_order: number;
  created_at: string;
  /** 반복 할 일에서 생겼으면 그 반복(112 SQL — 실행 전엔 칸이 없어 undefined) */
  rule_id?: string | null;
  /** 1순위(113 SQL — 실행 전엔 칸이 없어 undefined = 1순위 아님) */
  priority?: boolean;
};

/**
 * 안 끝낸 1순위 할 일인지(12/4 사용자 요청 "1순위는 빨간색 배경에 흰 굵은 글씨며 항상 최상위에 정렬", 사용자 결정 "추천대로" — 끝낸 1순위는
 * 다른 끝낸 일처럼 회색으로 맨 아래, 체크를 풀면 다시 빨갛게 맨 위). 빨간 줄·맨 위 정렬은 이것으로만.
 */
export function isTopPriority(todo: Pick<Todo, "priority" | "done">): boolean {
  return todo.priority === true && !todo.done;
}

// 칸을 다 읽음 — 112 SQL(반복 할 일 rule_id 칸) 실행 전에도 조회가 깨지지 않게
export const TODO_SELECT = "*";

/** 한 줄 내용 최대 글자 수(111 SQL 제약과 같게) */
export const TODO_CONTENT_MAX = 1000;

/** 저장할 내용 — 줄바꿈은 "\n"으로(폼으로 보내면 브라우저가 "\r\n"으로 바꿈), 앞뒤 빈칸·빈 줄은 뺌 */
export function normalizeTodoContent(text: string): string {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .trim();
}

/** 내용 확인 — 비었거나 너무 길면 안내 문구, 괜찮으면 null(normalizeTodoContent를 거친 글자로) */
export function todoContentProblem(content: string): string | null {
  if (!content) return "할 일을 적어 주세요.";
  if (content.length > TODO_CONTENT_MAX) return `할 일은 ${TODO_CONTENT_MAX.toLocaleString("ko-KR")}자까지 적을 수 있습니다.`;
  return null;
}

/** 있는 날짜인지("2026-02-30"·"2026-13-01"은 아님) */
export function isTodoDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (y < 1900 || y > 9999) return false;
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

function dayNumber(date: string): number {
  return Math.round(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10))) / 86_400_000);
}

/** b − a 날짜 수(같은 날 0, a가 하루 앞이면 1) */
export function daysBetween(a: string, b: string): number {
  return dayNumber(b) - dayNumber(a);
}

/** 날짜 + n일 */
export function addDays(date: string, n: number): string {
  return new Date((dayNumber(date) + n) * 86_400_000).toISOString().slice(0, 10);
}

/** "11월 29일(토)" — 오늘과 해가 다르면 "2025년 11월 29일(토)" */
export function todoDateLabel(date: string, today: string): string {
  const weekday = WEEKDAYS[new Date(dayNumber(date) * 86_400_000).getUTCDay()];
  const md = `${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일(${weekday})`;
  return date.slice(0, 4) === today.slice(0, 4) ? md : `${date.slice(0, 4)}년 ${md}`;
}

/** 오늘·어제·내일이면 그 이름, 아니면 null */
export function relativeDayName(date: string, today: string): string | null {
  const diff = daysBetween(today, date);
  return diff === 0 ? "오늘" : diff === -1 ? "어제" : diff === 1 ? "내일" : null;
}

/**
 * 같은 날 안 순서 — 순서 칸 → 등록 시각 → id(체크해도 자리가 안 바뀜). 순서 칸은 할 일 탭 ▲▼로 바꾼 순서(12/2 사용자 요청 "할 일 순서를
 * 바꿀 수 있나요" — 1부터, orderValues)와 새로 추가·다른 날에서 옮겨 온 일(그날 가장 큰 값 + 1 — nextSortOrder, 그날 맨 아래로). 반복 할 일로
 * 만든 일·예전 할 일은 0(등록 순서대로 맨 위쪽).
 */
export function compareTodo(
  a: Pick<Todo, "id" | "todo_date" | "sort_order" | "created_at">,
  b: Pick<Todo, "id" | "todo_date" | "sort_order" | "created_at">
): number {
  if (a.todo_date !== b.todo_date) return a.todo_date < b.todo_date ? -1 : 1;
  if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
  if (a.created_at !== b.created_at) return a.created_at < b.created_at ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** 순서 바꾸기 — 그날 안 끝낸 할 일 id들(보이는 순서)에서 하나를 위(-1)·아래(+1)로 한 칸. 이미 끝이거나 없으면 null */
export function moveInOrder(ids: readonly string[], id: string, delta: -1 | 1): string[] | null {
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return null;
  const next = [...ids];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/**
 * 1순위를 지키며 순서 바꾸기 — 그날 안 끝낸 할 일(보이는 순서: 1순위 → 보통)에서 하나를 같은 무리(1순위끼리·보통끼리) 안에서 한 칸. 무리의
 * 끝이면 null(보통 할 일은 1순위 위로 못 올라감 — 1순위는 늘 맨 위). 돌려주는 건 그날 안 끝낸 일 전체의 새 순서(저장할 순서 — orderValues).
 */
export function moveWithinPriority(list: readonly Pick<Todo, "id" | "priority">[], id: string, delta: -1 | 1): string[] | null {
  const target = list.find((t) => t.id === id);
  if (!target) return null;
  const top = list.filter((t) => t.priority === true).map((t) => t.id);
  const rest = list.filter((t) => t.priority !== true).map((t) => t.id);
  if (target.priority === true) {
    const moved = moveInOrder(top, id, delta);
    return moved ? [...moved, ...rest] : null;
  }
  const moved = moveInOrder(rest, id, delta);
  return moved ? [...top, ...moved] : null;
}

/** 바꾼 순서를 순서 칸 값으로 — 맨 위부터 1, 2, 3 … */
export function orderValues(ids: readonly string[]): Map<string, number> {
  return new Map(ids.map((id, i) => [id, i + 1]));
}

/** 바꾼 순서를 바로 보이게 — 그날 할 일 중 ids에 든 것만 순서 칸을 바꾼 목록(저장되면 서버 값으로 바뀜) */
export function withOrder(todos: Todo[], date: string, ids: readonly string[]): Todo[] {
  const values = orderValues(ids);
  return todos.map((t) => (t.todo_date === date && values.has(t.id) ? { ...t, sort_order: values.get(t.id)! } : t));
}

/** 그날 맨 아래로 들어갈 순서 칸 값 — 그날 할 일들의 가장 큰 값 + 1(없으면 1) */
export function nextSortOrder(values: readonly number[]): number {
  return Math.max(0, ...values.filter(Number.isFinite)) + 1;
}

/** 한 번에 순서를 바꿀 수 있는 할 일 수(그날 안 끝낸 일) */
export const TODO_REORDER_MAX = 200;

/** 여러 번 나눠 불러온 목록(그 달·오늘·지난 일)을 하나로 — 같은 할 일은 한 번만, 날짜·순서대로 */
export function mergeTodos(...lists: Todo[][]): Todo[] {
  const byId = new Map<string, Todo>();
  for (const list of lists) for (const t of list) byId.set(t.id, t);
  return [...byId.values()].sort(compareTodo);
}

/** 날짜별로 — 같은 날 안은 compareTodo 순서 */
export function todosByDate(todos: Todo[]): Map<string, Todo[]> {
  const map = new Map<string, Todo[]>();
  for (const t of [...todos].sort(compareTodo)) {
    const list = map.get(t.todo_date) ?? [];
    list.push(t);
    map.set(t.todo_date, list);
  }
  return map;
}

/** 그날 끝낸 수·전체 수 */
export function dayProgress(todos: Pick<Todo, "done">[]): { done: number; total: number } {
  return { done: todos.filter((t) => t.done).length, total: todos.length };
}

/** 달력 칸에 보일 줄 — 안 끝낸 1순위 → 안 끝낸 일 → 끝낸 일(그 안에서는 받은 순서), max줄까지 + 못 보인 수 */
export function calendarCellLines(todos: Todo[], max: number): { shown: Todo[]; more: number } {
  const ordered = [...todos.filter(isTopPriority), ...todos.filter((t) => !t.done && !isTopPriority(t)), ...todos.filter((t) => t.done)];
  const shown = ordered.slice(0, Math.max(0, max));
  return { shown, more: ordered.length - shown.length };
}

/** 달력 한 줄·확인창·대시보드에 쓰는 한 줄 내용(여러 줄은 " / "로 이음 — 작업일지 달력과 같게) */
export function todoOneLine(content: string): string {
  return workTitleOneLine(content);
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 짧은 날짜 "11/27(금)" — 오늘과 해가 다르면 "2025/12/31(수)"(대시보드 할 일 창의 지난 일) */
export function shortTodoDate(date: string, today: string): string {
  const weekday = WEEKDAYS[new Date(dayNumber(date) * 86_400_000).getUTCDay()];
  const md = `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}(${weekday})`;
  return date.slice(0, 4) === today.slice(0, 4) ? md : `${date.slice(0, 4)}/${md}`;
}

/**
 * 그날 목록 순서(할 일 탭 날짜 목록) — 안 끝낸 1순위(12/4 "항상 최상위") → 안 끝낸 일 → 끝낸 일(11/30 사용자 요청 "작업이 끝나 체크를 하면
 * 하단으로 정렬" — 끝낸 1순위도 여기), 무리마다 순서대로(compareTodo). 체크하면 바로 아래로 내려가고, 체크를 끄면 원래 무리의 원래 자리로.
 */
export function todoListOrder<T extends Pick<Todo, "id" | "todo_date" | "sort_order" | "created_at" | "done" | "priority">>(todos: T[]): T[] {
  const sorted = [...todos].sort(compareTodo);
  return [...sorted.filter(isTopPriority), ...sorted.filter((t) => !t.done && !isTopPriority(t)), ...sorted.filter((t) => t.done)];
}

/**
 * 이 화면에서 방금 끝냄으로 체크한 할 일(keep — 체크할 때 모습)을 목록에 더함 — 끝낸 지난 일은 "안 끝낸 지난 일" 조회에서 빠져 새로 불러온
 * 목록에 없으므로. 목록에 있으면 목록 값이 먼저(체크를 되돌렸으면 안 끝냄으로).
 */
export function withKept(todos: Todo[], keep: ReadonlyMap<string, Todo>): Todo[] {
  const byId = new Map(todos.map((t) => [t.id, t]));
  for (const [id, t] of keep) if (!byId.has(id)) byId.set(id, t);
  return [...byId.values()];
}

export type DueTodoLine = { todo: Todo; late: boolean };

/**
 * 오늘까지 할 일 줄(대시보드 할 일 창·할 일 탭 "지난 날 안 끝낸 일" 칸) — 안 끝낸 1순위(오늘 → 지난 날, 12/4 "항상 최상위") → 안 끝낸 일(오늘 →
 * 지난 날 — 지난 날은 오래된 날짜 먼저, 같은 날 안은 등록 순서), 그 아래 이 화면에서 방금 체크한 일(keep — 같은 순서, 회색으로 남겨 다시 눌러
 * 되돌리게). 처음부터 끝낸 일·내일 이후 할 일은 안 넣음.
 */
export function dueTodoLines(todos: Todo[], today: string, keep: ReadonlyMap<string, Todo>): DueTodoLine[] {
  const due = withKept(todos, keep).filter((t) => t.todo_date <= today && (!t.done || keep.has(t.id)));
  const ordered = (list: Todo[]) => [
    ...list.filter((t) => t.todo_date === today).sort(compareTodo),
    ...list.filter((t) => t.todo_date < today).sort(compareTodo),
  ];
  const left = due.filter((t) => !t.done);
  return [
    ...ordered(left.filter(isTopPriority)),
    ...ordered(left.filter((t) => !isTopPriority(t))),
    ...ordered(due.filter((t) => t.done)),
  ].map((todo) => ({
    todo,
    late: todo.todo_date < today,
  }));
}

/** 대시보드 할 일 창 머리 줄 — "3건 중 1건 완료 · 지난 일 2건"(오늘 할 일이 없으면 지난 일만, 둘 다 없으면 null) */
export function dashboardTodoSummary(todos: Pick<Todo, "todo_date" | "done">[], today: string): string | null {
  const todays = todos.filter((t) => t.todo_date === today);
  const late = todos.filter((t) => t.todo_date < today && !t.done).length;
  const parts: string[] = [];
  if (todays.length > 0) parts.push(`${todays.length}건 중 ${todays.filter((t) => t.done).length}건 완료`);
  if (late > 0) parts.push(`지난 일 ${late}건`);
  return parts.length ? parts.join(" · ") : null;
}

/** 지운다고 묻는 확인 글 — 무엇을 지우는지 한 줄(길면 40자까지) */
export function deleteTodoMessage(todo: Pick<Todo, "content" | "todo_date">, today: string): string {
  return `${todoDateLabel(todo.todo_date, today)} 할 일을 지웁니다.\n\n${clip(todoOneLine(todo.content), 40)}`;
}

/** 할 일 탭 주소 — 달을 바꿔도 탭 그대로 */
export function todoTabHref(year: number, month: number): string {
  return `/worklogs?tab=todo&year=${year}&month=${month}`;
}

/** 앞·뒤 달 */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const index = year * 12 + (month - 1) + delta;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}
