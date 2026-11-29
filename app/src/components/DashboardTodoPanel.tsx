"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { cx } from "@/lib/cx";
import { updateTodo } from "@/lib/actions/todos";
import {
  dashboardTodoLines,
  dashboardTodoSummary,
  shortTodoDate,
  todoDateLabel,
  todoOneLine,
  type Todo,
} from "@/lib/todos";
import { Card } from "@/components/ui/Card";
import { useGlobalPending } from "@/components/GlobalPendingProvider";
import { TodoAddBox, useTodoDoneToggle } from "@/components/TodoBoard";

// 대시보드 할 일 창(11/29 사용자 요청 "대시보드 위에 오늘 할 일과 지난 일들을 볼 수 있는 창", 사용자 결정 "메모장 아래" + "추가 버튼") —
// 오늘 남은 일 → 지난 날 안 끝낸 일(날짜 붙임) 한 줄씩, 5줄까지(나머지는 할 일 탭). 끝낸 일은 숨기고 머리 줄에 끝낸 수만 — 이 화면에서 방금
// 체크한 일은 회색으로 그 자리에 남김(잘못 눌렀으면 다시 눌러 되돌리게, 새로 열면 빠짐). 체크는 바로 저장(실패하면 되돌림), 지난 일은 "오늘로",
// 수정·삭제는 할 일 탭에서. 아래 새 할 일 칸(오늘로 추가). 조회 전용은 보기만(남은 일이 없으면 창 없음). 계산은 lib/todos.ts.

const VISIBLE_LINES = 5;
const TAB_HREF = "/worklogs?tab=todo";

export function DashboardTodoPanel({
  today,
  todos,
  error,
  canEdit,
}: {
  today: string;
  todos: Todo[];
  error: string | null;
  canEdit: boolean;
}) {
  const pending = useGlobalPending();
  const [actionError, setActionError] = useState<string | null>(null);
  const { effective, toggle, doneOf } = useTodoDoneToggle(todos, setActionError);
  // 이 화면에서 끝냄으로 체크한 할 일(그때 모습) — 새로 불러온 목록에서 빠져도 회색으로 남김
  const [keep, setKeep] = useState<ReadonlyMap<string, Todo>>(() => new Map());
  const kept = useMemo(() => new Map([...keep].map(([id, t]) => [id, { ...t, done: doneOf(t) }])), [keep, doneOf]);
  const lines = useMemo(() => dashboardTodoLines(effective, today, kept), [effective, today, kept]);
  const summary = dashboardTodoSummary(effective, today);
  const shown = lines.slice(0, VISIBLE_LINES);
  const more = lines.length - shown.length;
  const todayTotal = effective.filter((t) => t.todo_date === today).length;

  if (!canEdit && lines.length === 0 && !error) return null;

  function check(todo: Todo) {
    if (!todo.done) setKeep((k) => new Map(k).set(todo.id, { ...todo, done: true }));
    void toggle(todo);
  }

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
              return (
                <li key={todo.id} className="flex items-center gap-2 py-1">
                  <label className={cx("-m-1 shrink-0 p-1", canEdit ? "cursor-pointer" : "cursor-default")}>
                    <input
                      type="checkbox"
                      checked={todo.done}
                      disabled={!canEdit}
                      onChange={() => check(todo)}
                      aria-label={`${label} 끝냄`}
                      className="block h-5 w-5 accent-slate-900"
                    />
                  </label>
                  {late && (
                    <span className="shrink-0 whitespace-nowrap text-[11px] tabular-nums text-red-600">
                      {shortTodoDate(todo.todo_date, today)}
                    </span>
                  )}
                  <span
                    title={todo.content}
                    className={cx("min-w-0 flex-1 truncate text-sm", todo.done ? "text-slate-400 line-through" : "text-slate-800")}
                  >
                    {label}
                  </span>
                  {canEdit && late && !todo.done && (
                    <button
                      type="button"
                      onClick={() => moveToToday(todo)}
                      title="오늘 날짜로 옮기기"
                      className="shrink-0 rounded px-1.5 py-0.5 text-xs text-brand-dark hover:bg-slate-100"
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
        {canEdit && <TodoAddBox date={today} today={today} />}
      </section>
    </Card>
  );
}
