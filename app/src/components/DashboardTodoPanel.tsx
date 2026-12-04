"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { cx } from "@/lib/cx";
import { updateTodo } from "@/lib/actions/todos";
import {
  dashboardTodoSummary,
  dueTodoLines,
  isTopPriority,
  shortTodoDate,
  todoDateLabel,
  todoOneLine,
  type Todo,
} from "@/lib/todos";
import { Card } from "@/components/ui/Card";
import { useGlobalPending } from "@/components/GlobalPendingProvider";
import { PriorityCheck, RepeatMark, TodoAddBox, useTodoDoneToggle } from "@/components/TodoBoard";
import { TodoDateButton } from "@/components/TodoDateButton";
import {
  priorityTextClass,
  rowButtonClass,
  rowHoverClass,
  rowPriorityButtonClass,
  rowPriorityClass,
  rowTodayButtonClass,
} from "@/components/todoRowStyles";

// 대시보드 할 일 창(11/29 사용자 요청 "대시보드 위에 오늘 할 일과 지난 일들을 볼 수 있는 창", 사용자 결정 "메모장 아래" + "추가 버튼") —
// 오늘 남은 일 → 지난 날 안 끝낸 일(날짜 붙임) 한 줄씩, 5줄까지(나머지는 할 일 탭). 끝낸 일은 숨기고 머리 줄에 끝낸 수만 — 이 화면에서 방금
// 체크한 일은 회색으로 맨 아래에 남김(11/30 사용자 요청 "끝나 체크하면 하단으로", 잘못 눌렀으면 다시 눌러 되돌리게, 새로 열면 빠짐). 체크는 바로 저장(실패하면 되돌림), 지난 일은 "오늘로",
// 수정·삭제는 할 일 탭에서. 아래 새 할 일 칸(오늘로 추가). 조회 전용은 보기만(남은 일이 없으면 창 없음). 계산은 lib/todos.ts.
// 반복 할 일(112 SQL)로 올라온 일은 🔁 — 오늘 몫은 대시보드를 열 때 만들어짐(관리자·직원, lib/todoRuleLoad.ts).
// 1순위(113 SQL, 12/4) — 안 끝낸 1순위는 오늘·지난 날 것 모두 맨 위 빨간 줄(흰 굵은 글씨), 줄마다 "1순위" 체크(바로 저장)·"날짜"(달력에서 고르면
// 그날로 — TodoDateButton). 113 실행 전이면 priorityReady가 false(체크칸 없음).

const VISIBLE_LINES = 5;
const TAB_HREF = "/worklogs?tab=todo";

export function DashboardTodoPanel({
  today,
  todos,
  error,
  ruleError = null,
  canEdit,
  priorityReady = false,
}: {
  today: string;
  todos: Todo[];
  error: string | null;
  /** 반복 할 일(112 SQL)을 못 불러왔거나 오늘 몫을 못 만들었을 때 */
  ruleError?: string | null;
  canEdit: boolean;
  /** 113 SQL(1순위 칸)을 실행했는지 */
  priorityReady?: boolean;
}) {
  const pending = useGlobalPending();
  const [actionError, setActionError] = useState<string | null>(null);
  const { effective, toggle, togglePriority, kept } = useTodoDoneToggle(todos, setActionError);
  const lines = useMemo(() => dueTodoLines(effective, today, kept), [effective, today, kept]);
  const summary = dashboardTodoSummary(effective, today);
  // 5줄 제한은 안 끝낸 일에만 — 방금 체크한 일(맨 아래 회색)은 늘 보여 되돌릴 수 있게
  const left = lines.filter((l) => !l.todo.done);
  const shown = [...left.slice(0, VISIBLE_LINES), ...lines.filter((l) => l.todo.done)];
  const more = left.length - Math.min(left.length, VISIBLE_LINES);
  const todayTotal = effective.filter((t) => t.todo_date === today).length;

  if (!canEdit && lines.length === 0 && !error) return null;

  async function moveToToday(todo: Todo) {
    setActionError(null);
    const result = await pending.run(() => updateTodo({ id: todo.id, todo_date: today }));
    if (result?.error) setActionError(result.error);
  }

  return (
    <Card padding="none" className="p-3 sm:p-4">
      <section aria-label="대시보드 오늘 할 일">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
          <h2 className="flex flex-wrap items-baseline gap-x-2 text-sm font-bold text-slate-900">
            오늘 할 일
            <span className="text-xs font-normal text-slate-500">{todoDateLabel(today, today)}</span>
          </h2>
          <div className="flex flex-wrap items-baseline gap-x-3 text-xs text-slate-500">
            {summary && <span className="tabular-nums">{summary}</span>}
            <Link href={TAB_HREF} className="underline decoration-slate-300 underline-offset-2 hover:text-slate-800">
              할 일 달력 →
            </Link>
          </div>
        </div>

        {error ? (
          <p className="mt-2 text-xs text-red-600">할 일을 불러오지 못했습니다: {error}</p>
        ) : lines.length === 0 ? (
          <p className="mt-1.5 text-xs text-slate-400">
            {todayTotal > 0 ? `오늘 할 일 ${todayTotal}건 모두 완료` : "오늘 남은 할 일 없음"}
          </p>
        ) : (
          <ul className="mt-1 divide-y divide-slate-100">
            {shown.map(({ todo, late }) => {
              const label = todoOneLine(todo.content);
              const top = isTopPriority(todo);
              return (
                <li key={todo.id} className={cx(top ? rowPriorityClass : rowHoverClass, "-mx-2 flex items-center gap-2 px-2 py-1")}>
                  <label className={cx("-m-1 shrink-0 p-1", canEdit ? "cursor-pointer" : "cursor-default")}>
                    <input
                      type="checkbox"
                      checked={todo.done}
                      disabled={!canEdit}
                      onChange={() => void toggle(todo)}
                      aria-label={`${label} 끝냄`}
                      className="block h-5 w-5 accent-slate-900"
                    />
                  </label>
                  {late && (
                    <span className={cx("shrink-0 whitespace-nowrap text-[11px] tabular-nums", top ? "text-white/90" : "text-red-600")}>
                      {shortTodoDate(todo.todo_date, today)}
                    </span>
                  )}
                  {todo.rule_id && <RepeatMark className="shrink-0 text-xs" />}
                  <span
                    title={todo.content}
                    className={cx(
                      "min-w-0 flex-1 truncate text-sm",
                      top ? priorityTextClass : todo.done ? "text-slate-400 line-through" : "text-slate-800"
                    )}
                  >
                    {label}
                  </span>
                  {canEdit && priorityReady && !todo.done && <PriorityCheck todo={todo} top={top} label={label} onToggle={togglePriority} />}
                  {canEdit && !todo.done && (
                    <TodoDateButton
                      todo={todo}
                      today={today}
                      onError={setActionError}
                      className={cx(top ? rowPriorityButtonClass : rowButtonClass, "shrink-0")}
                    />
                  )}
                  {canEdit && late && !todo.done && (
                    <button
                      type="button"
                      onClick={() => moveToToday(todo)}
                      title="오늘 날짜로 옮기기"
                      className={cx(top ? rowPriorityButtonClass : rowTodayButtonClass, "shrink-0")}
                    >
                      오늘로
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {more > 0 && (
          <Link
            href={TAB_HREF}
            className="mt-0.5 inline-block text-xs text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-800"
          >
            {more.toLocaleString("ko-KR")}건 더 보기
          </Link>
        )}
        {actionError && (
          <p role="alert" className="mt-1 text-xs text-red-600">
            {actionError}
          </p>
        )}
        {ruleError && <p className="mt-1 text-xs text-red-600">{ruleError}</p>}
        {canEdit && <TodoAddBox date={today} today={today} priorityReady={priorityReady} />}
      </section>
    </Card>
  );
}
