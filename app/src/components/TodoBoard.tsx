"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { buildMonthGrid, WEEKDAY_LABELS } from "@/lib/calendar";
import { cx } from "@/lib/cx";
import { createNewIdKeeper } from "@/lib/idempotentSave";
import { addTodo, deleteTodo, reorderTodos, setTodoDone, setTodoPriority, updateTodo } from "@/lib/actions/todos";
import {
  calendarCellLines,
  dayProgress,
  daysBetween,
  deleteTodoMessage,
  dueTodoLines,
  isTodoDate,
  isTopPriority,
  moveWithinPriority,
  normalizeTodoContent,
  relativeDayName,
  shiftMonth,
  todoContentProblem,
  todoDateLabel,
  todoOneLine,
  todoListOrder,
  todosByDate,
  todoTabHref,
  withOrder,
  type Todo,
} from "@/lib/todos";
import { previewsByDate, ruleLabel, upcomingPreviews, type TodoRule } from "@/lib/todoRules";
import { AutoGrowTextarea } from "@/components/ui/AutoGrowTextarea";
import { Button } from "@/components/ui/Button";
import { fieldClass, inlineFieldClass } from "@/components/ui/field";
import { useGlobalPending } from "@/components/GlobalPendingProvider";
import { useConfirm } from "@/components/ConfirmProvider";
import { useUnsavedGuard } from "@/components/UnsavedChangesProvider";
import { TodoRulesPanel } from "@/components/TodoRulesPanel";
import { TodoDateButton } from "@/components/TodoDateButton";
import {
  priorityTextClass,
  rowButtonClass,
  rowDeleteButtonClass,
  rowHoverClass,
  rowMoveButtonClass,
  rowPriorityButtonClass,
  rowPriorityClass,
  rowPriorityMoveButtonClass,
  rowTodayButtonClass,
} from "@/components/todoRowStyles";

// 할 일 달력(작업일지 "할 일" 탭, 111 SQL todos — 11/29 사용자 요청 "작업일지처럼 달력에 TODO 달력, 체크박스로 진행한 일 체크, 달력
// 위에는 오늘 할 일이 기본, 날짜를 고르면 그날 내용을 자세히 보거나 수정"). 맨 위 칸 = 고른 날(처음엔 오늘)의 할 일 — 체크·추가·
// 수정(내용·날짜 옮기기)·삭제, 오늘이면 지난 날 안 끝낸 일도. 아래 = 그 달 달력(날마다 한 줄씩, 끝낸 일은 회색 줄긋기, "끝낸 수/전체").
// 휴대폰은 달력이 좁아서 칸에 "끝낸 수/전체"만(누르면 맨 위 칸에 그날 내용). 모든 계정이 같이 보고, 관리자·직원만 고침(조회 전용은
// 보기만). 계산은 lib/todos.ts. 반복 할 일(112 SQL, 11/30)은 달력 아래 칸 — 그날이 되면 보통 할 일로 올라오고(🔁), 앞으로 올 날은 달력·고른
// 날 칸에 "예정"(흐린 점선, 체크 없음 — lib/todoRules.ts의 upcomingPreviews). 112 실행 전이면 rules가 null(반복 칸·예정 없음).
// 1순위(113 SQL, 12/4 사용자 요청 "1순위 할 일을 체크박스로 걸고 끄고, 빨간색 배경에 흰 굵은 글씨, 항상 최상위") — 줄마다 "1순위" 체크칸(바로 저장),
// 안 끝낸 1순위는 줄 전체 빨강·맨 위(▲▼는 1순위끼리·보통끼리), 끝낸 1순위는 다른 끝낸 일처럼 회색 맨 아래, 달력 칸도 1순위 먼저. 113 실행 전이면
// priorityReady가 false(체크칸 없음). 줄마다 "날짜" 단추(12/4 — 달력에서 고르면 그날로, TodoDateButton).

const OVERDUE_VISIBLE = 5;
const CELL_LINES = 3;


/** 반복 할 일로 올라온 할 일 표시(대시보드 할 일 창도) */
export function RepeatMark({ className }: { className?: string }) {
  return (
    <span role="img" aria-label="반복 할 일" title="반복 할 일" className={cx("select-none", className)}>
      🔁
    </span>
  );
}

/** 달 옮기기 — 링크로(쓰던 할 일이 있으면 떠나기 전에 저장할지 물어봄) */
export function TodoMonthNav({ year, month, today }: { year: number; month: number; today: string }) {
  const prev = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);
  const thisYear = Number(today.slice(0, 4));
  const thisMonth = Number(today.slice(5, 7));
  const isThisMonth = year === thisYear && month === thisMonth;
  const linkClass = "rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <Link href={todoTabHref(prev.year, prev.month)} scroll={false} className={linkClass} aria-label="앞 달">
        ◀ {prev.month}월
      </Link>
      <span className="px-1 text-sm font-semibold tabular-nums text-slate-900">
        {year}년 {month}월
      </span>
      <Link href={todoTabHref(next.year, next.month)} scroll={false} className={linkClass} aria-label="다음 달">
        {next.month}월 ▶
      </Link>
      {!isThisMonth && (
        <Link href={todoTabHref(thisYear, thisMonth)} scroll={false} className={linkClass}>
          이번 달
        </Link>
      )}
    </div>
  );
}

/**
 * 체크(끝냄)·1순위 바로 저장 — 누르면 바로 보이고(저장이 실패하면 되돌리고 안내), 서버에서 새 목록이 오면 그 값으로. 할 일 탭·대시보드 할 일
 * 창이 같이 씀. kept = 이 화면에서 끝냄으로 체크한 일(체크할 때 모습 + 지금 누른 값) — 끝낸 지난 일은 새로 불러온 목록에서 빠져도 맨 아래에
 * 회색으로 남겨 다시 눌러 되돌리게(lib/todos.ts의 dueTodoLines). 화면을 새로 열면 비워짐.
 */
export function useTodoDoneToggle(todos: Todo[], onError: (message: string | null) => void) {
  const pending = useGlobalPending();
  const [doneOverride, setDoneOverride] = useState<Record<string, boolean>>({});
  // 1순위(113 SQL, 12/4) 켜기·끄기도 바로 보이게 — 누르면 바로 맨 위로(끄면 원래 자리로)
  const [priorityOverride, setPriorityOverride] = useState<Record<string, boolean>>({});
  const [prevTodos, setPrevTodos] = useState(todos);
  if (prevTodos !== todos) {
    setPrevTodos(todos);
    setDoneOverride({});
    setPriorityOverride({});
  }
  const [keep, setKeep] = useState<ReadonlyMap<string, Todo>>(() => new Map());
  const doneOf = useCallback((t: Todo) => (t.id in doneOverride ? doneOverride[t.id] : t.done), [doneOverride]);
  const priorityOf = useCallback((t: Todo) => (t.id in priorityOverride ? priorityOverride[t.id] : t.priority === true), [priorityOverride]);
  const apply = useCallback(
    (t: Todo) => (t.id in doneOverride || t.id in priorityOverride ? { ...t, done: doneOf(t), priority: priorityOf(t) } : t),
    [doneOverride, priorityOverride, doneOf, priorityOf]
  );
  const effective = useMemo(() => todos.map(apply), [todos, apply]);
  const kept = useMemo(() => new Map([...keep].map(([id, t]) => [id, { ...apply(t), done: doneOf(t) }])), [keep, apply, doneOf]);

  async function toggle(todo: Todo) {
    const next = !doneOf(todo);
    if (next) setKeep((k) => new Map(k).set(todo.id, { ...todo, done: true }));
    setDoneOverride((o) => ({ ...o, [todo.id]: next }));
    onError(null);
    const result = await pending.run(() => setTodoDone({ id: todo.id, done: next }));
    if (result?.error) {
      setDoneOverride((o) => {
        const rest = { ...o };
        delete rest[todo.id];
        return rest;
      });
      onError(result.error);
    }
  }

  async function togglePriority(todo: Todo) {
    const next = !priorityOf(todo);
    setPriorityOverride((o) => ({ ...o, [todo.id]: next }));
    onError(null);
    const result = await pending.run(() => setTodoPriority({ id: todo.id, priority: next }));
    if (result?.error) {
      setPriorityOverride((o) => {
        const rest = { ...o };
        delete rest[todo.id];
        return rest;
      });
      onError(result.error);
    }
  }

  return { effective, toggle, togglePriority, kept };
}

export function TodoBoard({
  year,
  month,
  today,
  todos,
  canEdit,
  rules = null,
  ruleError = null,
  priorityReady = false,
}: {
  year: number;
  month: number;
  today: string;
  todos: Todo[];
  canEdit: boolean;
  /** 113 SQL(1순위 칸)을 실행했는지 — false면 1순위 체크칸을 안 보임 */
  priorityReady?: boolean;
  /** 반복 할 일(112 SQL) — null이면 반복 칸·예정 없음(실행 전·못 불러옴) */
  rules?: TodoRule[] | null;
  /** 반복을 못 불러왔거나 오늘 몫을 못 만들었을 때 안내 */
  ruleError?: string | null;
}) {
  const [selected, setSelected] = useState(today);
  const [error, setError] = useState<string | null>(null);
  const [showAllOverdue, setShowAllOverdue] = useState(false);
  const panelRef = useRef<HTMLElement>(null);
  const pending = useGlobalPending();
  // 체크는 바로 보이게(저장이 실패하면 되돌림) — 서버에서 새 목록이 오면 그 값으로
  const { effective: checked, toggle, togglePriority, kept } = useTodoDoneToggle(todos, setError);
  // 순서 바꾸기(12/2 사용자 요청 — 그날 목록 ▲▼)도 바로 보이게: 바꾼 순서를 입혀 두고 서버에서 새 목록이 오면 그 값으로(저장이 실패하면 되돌림)
  const [order, setOrder] = useState<{ date: string; ids: string[] } | null>(null);
  const [orderBase, setOrderBase] = useState(todos);
  if (orderBase !== todos) {
    setOrderBase(todos);
    setOrder(null);
  }
  const effective = useMemo(() => (order ? withOrder(checked, order.date, order.ids) : checked), [checked, order]);
  // 누른 ▲▼에 다시 초점(줄이 옮겨지며 초점이 빠지지 않게 — 키보드로 여러 칸 옮길 때)
  const focusMove = useRef<string | null>(null);
  const byDate = useMemo(() => todosByDate(effective), [effective]);
  // 지난 날 안 끝낸 일(오래된 날짜 먼저) + 그 아래 방금 체크한 지난 일(회색 — 끝낸 일은 아래로, 11/30 사용자 요청)
  const overdueLines = useMemo(() => dueTodoLines(effective, today, kept).filter((l) => l.late), [effective, today, kept]);
  const weeks = useMemo(() => buildMonthGrid(year, month), [year, month]);
  // 반복 예정 — 오늘부터 이 달 끝까지(다른 달을 보고 있어도 맨 위 오늘 칸은 오늘 것)
  const previewMap = useMemo(() => {
    if (!rules || rules.length === 0) return new Map<string, ReturnType<typeof upcomingPreviews>>();
    const monthStart = weeks.flat().find((c) => c.inMonth)?.dateKey ?? today;
    const monthEnd = [...weeks.flat()].reverse().find((c) => c.inMonth)?.dateKey ?? today;
    const from = monthStart < today ? monthStart : today;
    const to = monthEnd > today ? monthEnd : today;
    return previewsByDate(upcomingPreviews(rules, from, to, today, effective));
  }, [rules, weeks, today, effective]);

  const isToday = selected === today;
  // 그날 할 일 — 안 끝낸 1순위가 맨 위, 끝낸 일은 아래로(체크하면 바로 내려가고 끄면 원래 자리로)
  const dayTodos = useMemo(() => todoListOrder(byDate.get(selected) ?? []), [byDate, selected]);
  const dayPreviews = previewMap.get(selected) ?? [];
  const progress = dayProgress(dayTodos);
  const relative = relativeDayName(selected, today);
  const overdueLeft = overdueLines.filter((l) => !l.todo.done);
  const overdueDone = overdueLines.filter((l) => l.todo.done);
  // 5개 제한은 안 끝낸 일에만 — 방금 체크한 일은 늘 그 아래에 보여 되돌릴 수 있게
  const shownOverdue = [...(showAllOverdue ? overdueLeft : overdueLeft.slice(0, OVERDUE_VISIBLE)), ...overdueDone].map((l) => l.todo);

  function select(date: string) {
    setSelected(date);
    setError(null);
    // 휴대폰·아래쪽 주를 누르면 맨 위 칸이 화면 밖 — 그날 내용이 보이게 올려 줌
    const panel = panelRef.current;
    if (panel && panel.getBoundingClientRect().top < 0) panel.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const rowProps = { today, canEdit, priorityReady, onToggle: toggle, onTogglePriority: togglePriority, onError: setError };
  // 그날 안 끝낸 일만 순서를 바꿈(끝낸 일은 늘 맨 아래) — 1순위끼리·보통 할 일끼리(1순위는 늘 맨 위), 같은 무리가 2건 이상일 때
  const movable = dayTodos.filter((t) => !t.done);
  async function move(todo: Todo, delta: -1 | 1) {
    const ids = moveWithinPriority(movable, todo.id, delta);
    if (!ids) return;
    setError(null);
    focusMove.current = `${todo.id}:${delta < 0 ? "up" : "down"}`;
    setOrder({ date: selected, ids });
    const result = await pending.run(() => reorderTodos({ todo_date: selected, ids }), { retry: true });
    if (result?.error) {
      setOrder(null);
      setError(result.error);
    }
  }
  const moveOf = (todo: Todo) => {
    if (!canEdit || todo.done) return undefined;
    const up = moveWithinPriority(movable, todo.id, -1);
    const down = moveWithinPriority(movable, todo.id, 1);
    return up || down ? { up: up ? () => void move(todo, -1) : null, down: down ? () => void move(todo, 1) : null } : undefined;
  };
  useEffect(() => {
    const key = focusMove.current;
    if (!key) return;
    focusMove.current = null;
    const [id, dir] = key.split(":");
    const buttons = panelRef.current?.querySelectorAll<HTMLButtonElement>(`[data-move-id="${id}"]`);
    const same = [...(buttons ?? [])].find((b) => b.dataset.moveDir === dir && !b.disabled);
    (same ?? [...(buttons ?? [])].find((b) => !b.disabled))?.focus();
  }, [dayTodos]);

  return (
    <div className="space-y-4">
      <section
        ref={panelRef}
        aria-label={`${isToday ? "오늘" : todoDateLabel(selected, today)} 할 일`}
        className="scroll-mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex flex-wrap items-baseline gap-x-2 font-semibold text-slate-900">
            <span>{isToday ? "오늘 할 일" : `${todoDateLabel(selected, today)} 할 일`}</span>
            {isToday ? (
              <span className="text-sm font-normal text-slate-500">{todoDateLabel(today, today)}</span>
            ) : (
              relative && <span className="rounded bg-slate-100 px-1.5 text-xs font-medium text-slate-600">{relative}</span>
            )}
          </h2>
          <div className="flex items-center gap-2">
            {progress.total > 0 && (
              <span className="text-xs tabular-nums text-slate-500">
                {progress.total}건 중 {progress.done}건 완료
              </span>
            )}
            {!isToday && (
              <Button type="button" variant="secondary" size="xs" onClick={() => select(today)}>
                오늘 보기
              </Button>
            )}
          </div>
        </div>

        {dayTodos.length === 0 ? (
          dayPreviews.length === 0 && (
            <p className="mt-3 text-sm text-slate-400">{isToday ? "오늘 할 일이 없습니다." : "이 날 할 일이 없습니다."}</p>
          )
        ) : (
          <ul className="mt-2 divide-y divide-slate-100">
            {dayTodos.map((t) => (
              <TodoRow key={t.id} todo={t} move={moveOf(t)} {...rowProps} />
            ))}
          </ul>
        )}

        {dayPreviews.length > 0 && (
          <div className="mt-2 rounded-lg border border-dashed border-slate-300 px-3 py-2">
            <p className="text-xs font-semibold text-slate-500">
              반복 예정 {dayPreviews.length}건
              <span className="font-normal text-slate-400">
                {selected > today ? " — 그날이 되면 할 일로 올라옵니다" : " — 관리자·직원이 대시보드나 할 일 화면을 열면 할 일로 올라옵니다"}
              </span>
            </p>
            <ul className="mt-1 space-y-1">
              {dayPreviews.map((p) => (
                <li key={p.rule.id} className="flex items-start gap-2 text-sm text-slate-500">
                  <RepeatMark className="shrink-0 text-xs leading-5" />
                  <span className="min-w-0 flex-1 whitespace-pre-line break-words">{p.rule.content}</span>
                  <span className="shrink-0 whitespace-nowrap text-xs leading-5 text-slate-400">{ruleLabel(p.rule)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {error && (
          <p role="alert" className="mt-2 text-xs text-red-600">
            {error}
          </p>
        )}
        {ruleError && <p className="mt-2 text-xs text-red-600">{ruleError}</p>}

        {canEdit && <TodoAddBox date={selected} today={today} priorityReady={priorityReady} />}

        {isToday && overdueLines.length > 0 && (
          <div className="mt-4 border-t border-slate-100 pt-3">
            <p className="text-xs font-semibold text-red-600">지난 날 안 끝낸 일 {overdueLeft.length.toLocaleString("ko-KR")}건</p>
            <ul className="mt-1 divide-y divide-slate-100">
              {shownOverdue.map((t) => (
                <TodoRow key={t.id} todo={t} showDate {...rowProps} />
              ))}
            </ul>
            {overdueLeft.length > OVERDUE_VISIBLE && (
              <button
                type="button"
                onClick={() => setShowAllOverdue((v) => !v)}
                className="mt-1 text-xs text-slate-500 underline decoration-slate-300 underline-offset-2 hover:text-slate-800"
              >
                {showAllOverdue ? "접기" : `${(overdueLeft.length - OVERDUE_VISIBLE).toLocaleString("ko-KR")}건 더 보기`}
              </button>
            )}
          </div>
        )}
      </section>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-semibold text-slate-500">
          {WEEKDAY_LABELS.map((w, i) => (
            <div key={w} className={cx("py-2", i === 0 && "text-red-500", i === 6 && "text-blue-500")}>
              {w}
            </div>
          ))}
        </div>
        {weeks.map((week) => (
          <div key={week[0].dateKey} className="grid grid-cols-7">
            {week.map((cell) => {
              const base = "flex min-h-[3.75rem] min-w-0 flex-col gap-0.5 border-b border-r border-slate-200 p-1 text-left last:border-r-0 md:min-h-[6.5rem] md:p-1.5";
              const dayClass = cx(
                "tabular-nums text-[11px] leading-5",
                !cell.inMonth ? "text-slate-300" : cell.weekday === 0 ? "text-red-500" : cell.weekday === 6 ? "text-blue-500" : "text-slate-500"
              );
              if (!cell.inMonth) {
                return (
                  <div key={cell.dateKey} className={cx(base, "bg-slate-50")}>
                    <span className={dayClass}>{cell.day}</span>
                  </div>
                );
              }
              const list = byDate.get(cell.dateKey) ?? [];
              const p = dayProgress(list);
              const { shown, more } = calendarCellLines(list, CELL_LINES);
              // 반복 예정은 할 일 줄 다음 남은 자리에(넘치면 "+N건"에 같이)
              const cellPreviews = previewMap.get(cell.dateKey) ?? [];
              const shownPreviews = cellPreviews.slice(0, Math.max(0, CELL_LINES - shown.length));
              const moreAll = more + cellPreviews.length - shownPreviews.length;
              const isSelected = cell.dateKey === selected;
              const isCellToday = cell.dateKey === today;
              const overdueLeft = p.total > p.done && cell.dateKey < today;
              const topCount = list.filter(isTopPriority).length;
              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => select(cell.dateKey)}
                  aria-pressed={isSelected}
                  aria-label={`${todoDateLabel(cell.dateKey, today)}${isCellToday ? "(오늘)" : ""} 할 일 ${p.total}건${
                    p.total ? `, ${p.done}건 완료` : ""
                  }${topCount ? `, 1순위 ${topCount}건` : ""}${cellPreviews.length ? `, 반복 예정 ${cellPreviews.length}건` : ""}`}
                  className={cx(base, "hover:bg-slate-50", isSelected && "bg-brand-soft/40 ring-2 ring-inset ring-brand")}
                >
                  <span className="flex flex-wrap items-center justify-between gap-0.5">
                    <span
                      className={cx(
                        dayClass,
                        isCellToday && "rounded-full bg-brand-navy px-1.5 font-semibold text-white"
                      )}
                    >
                      {cell.day}
                    </span>
                    {p.total > 0 && (
                      <span
                        title={`${p.total}건 중 ${p.done}건 완료`}
                        className={cx(
                          "rounded px-1 text-[10px] font-medium tabular-nums leading-4 md:text-[11px]",
                          p.done === p.total
                            ? "bg-emerald-50 text-emerald-700"
                            : overdueLeft
                              ? "bg-red-50 text-red-600"
                              : "bg-slate-100 text-slate-600"
                        )}
                      >
                        {p.done}/{p.total}
                      </span>
                    )}
                    {/* 휴대폰은 내용 줄이 없어서 안 끝낸 1순위가 있는 날은 빨간 점, 반복 예정이 있는 날은 작은 표시 */}
                    {topCount > 0 && (
                      <span aria-hidden title="1순위" className="text-[10px] leading-4 text-red-600 md:hidden">
                        ●
                      </span>
                    )}
                    {cellPreviews.length > 0 && <span aria-hidden className="text-[10px] leading-4 text-slate-400 md:hidden">🔁</span>}
                  </span>
                  {/* 휴대폰은 칸이 좁아 내용 줄은 숨김(누르면 맨 위 칸에 그날 내용) */}
                  <span className="hidden min-w-0 flex-col gap-0.5 md:flex">
                    {shown.map((t) => (
                      <span
                        key={t.id}
                        title={t.content}
                        className={cx(
                          "truncate rounded px-1 py-0.5 text-xs leading-tight",
                          t.done ? "text-slate-400 line-through" : isTopPriority(t) ? "bg-red-600 font-bold text-white" : "bg-amber-50 text-slate-800"
                        )}
                      >
                        {t.rule_id && "🔁 "}
                        {todoOneLine(t.content)}
                      </span>
                    ))}
                    {shownPreviews.map((pv) => (
                      <span
                        key={pv.rule.id}
                        title={`반복 예정: ${pv.rule.content}`}
                        className="truncate rounded border border-dashed border-slate-300 px-1 py-0.5 text-xs leading-tight text-slate-400"
                      >
                        🔁 {todoOneLine(pv.rule.content)}
                      </span>
                    ))}
                    {moreAll > 0 && <span className="px-1 text-[11px] text-slate-400">+{moreAll}건</span>}
                  </span>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-400">
        날짜를 누르면 위 칸에 그날 할 일이 보입니다 · 칸의 숫자는 끝낸 수/전체
        {rules && " · 점선 🔁는 반복 예정"}
        {priorityReady && (
          <>
            {" · "}
            <span className="hidden md:inline">빨간 줄은 1순위</span>
            <span className="md:hidden">빨간 점(●)은 1순위가 있는 날</span>
          </>
        )}
        {/* 휴대폰 자판엔 Ctrl이 없어서 PC에서만 */}
        {canEdit && <span className="hidden md:inline"> · 내용 칸에서 엔터는 줄바꿈, Ctrl+엔터는 바로 저장</span>}
      </p>

      {rules && <TodoRulesPanel rules={rules} today={today} canEdit={canEdit} priorityReady={priorityReady} />}
    </div>
  );
}

function TodoRow({
  todo,
  today,
  canEdit,
  priorityReady,
  showDate = false,
  move,
  onToggle,
  onTogglePriority,
  onError,
}: {
  todo: Todo;
  today: string;
  canEdit: boolean;
  /** 113 SQL(1순위 칸)을 실행했는지 — false면 1순위 체크칸 없음 */
  priorityReady: boolean;
  showDate?: boolean;
  /** 순서 ▲▼(그날 목록의 안 끝낸 일 — 같은 무리(1순위끼리·보통끼리)의 맨 위·맨 아래면 그쪽은 null) */
  move?: { up: (() => void) | null; down: (() => void) | null };
  onToggle: (todo: Todo) => void;
  onTogglePriority: (todo: Todo) => void;
  onError: (message: string | null) => void;
}) {
  const pending = useGlobalPending();
  const confirm = useConfirm();
  const checkboxId = useId();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(todo.content);
  const [draftDate, setDraftDate] = useState(todo.todo_date);
  const [draftPriority, setDraftPriority] = useState(todo.priority === true);
  const [rowError, setRowError] = useState<string | null>(null);
  const label = todoOneLine(todo.content);
  const dateLabel = todoDateLabel(todo.todo_date, today);
  const priorityChanged = priorityReady && draftPriority !== (todo.priority === true);
  const changed = normalizeTodoContent(draft) !== todo.content || draftDate !== todo.todo_date || priorityChanged;

  function closeEdit() {
    setEditing(false);
    setDraft(todo.content);
    setDraftDate(todo.todo_date);
    setDraftPriority(todo.priority === true);
    setRowError(null);
  }

  // 저장됐으면 true — 저장 단추·Ctrl+엔터, 고치는 중에 화면을 떠나면 저장할지 물어봄(useUnsavedGuard)
  async function save(): Promise<boolean> {
    const content = normalizeTodoContent(draft);
    const problem = todoContentProblem(content);
    if (problem) {
      setRowError(problem);
      return false;
    }
    if (!isTodoDate(draftDate)) {
      setRowError("날짜를 골라 주세요.");
      return false;
    }
    if (content === todo.content && draftDate === todo.todo_date && !priorityChanged) {
      closeEdit();
      return true;
    }
    const result = await pending.run(() =>
      updateTodo({
        id: todo.id,
        ...(content !== todo.content ? { content } : {}),
        ...(draftDate !== todo.todo_date ? { todo_date: draftDate } : {}),
        ...(priorityChanged ? { priority: draftPriority } : {}),
      })
    );
    if (result?.error) {
      setRowError(result.error);
      return false;
    }
    setRowError(null);
    setEditing(false);
    return true;
  }

  const leave = useUnsavedGuard({
    dirty: canEdit && editing && changed,
    value: `${draftDate}\n${draftPriority ? "1순위" : ""}\n${draft}`,
    label: `할 일 수정(${dateLabel} · ${label})`,
    save,
    discard: closeEdit,
  });

  async function remove() {
    onError(null);
    if (!(await confirm(deleteTodoMessage(todo, today), { title: "할 일 삭제", confirmLabel: "삭제", danger: true }))) return;
    const result = await pending.run(() => deleteTodo(todo.id));
    if (result?.error) onError(result.error);
  }

  async function moveToToday() {
    onError(null);
    const result = await pending.run(() => updateTodo({ id: todo.id, todo_date: today }));
    if (result?.error) onError(result.error);
  }

  if (editing) {
    return (
      <li className="space-y-2 py-2">
        <AutoGrowTextarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void save();
            }
          }}
          minRows={2}
          maxRows={10}
          autoFocus
          // 열면 글자 끝에서 이어 쓰게
          onFocus={(e) => {
            const end = e.currentTarget.value.length;
            e.currentTarget.setSelectionRange(end, end);
          }}
          aria-label="할 일 내용 고치기"
          className={cx(fieldClass, "block")}
        />
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-slate-500">
            날짜
            <input
              type="date"
              value={draftDate}
              onChange={(e) => setDraftDate(e.target.value)}
              aria-label="할 일 날짜"
              className={cx(inlineFieldClass, "py-1.5")}
            />
          </label>
          {priorityReady && (
            <label className="flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                checked={draftPriority}
                onChange={(e) => setDraftPriority(e.target.checked)}
                aria-label="1순위"
                className="h-4 w-4 accent-red-600"
              />
              1순위
            </label>
          )}
          <span className="ml-auto flex gap-1.5">
            <Button type="button" variant="secondary" size="sm" onClick={async () => (await leave()) && closeEdit()}>
              취소
            </Button>
            <Button type="button" size="sm" onClick={() => void save()}>
              저장
            </Button>
          </span>
        </div>
        {rowError && (
          <p role="alert" className="text-xs text-red-600">
            {rowError}
          </p>
        )}
      </li>
    );
  }

  const late = !todo.done && todo.todo_date < today;
  // 안 끝낸 1순위(113 SQL, 12/4) — 줄 전체 빨강·흰 굵은 글씨, 단추도 흰 글씨
  const top = isTopPriority(todo);
  // 줄 배치: 체크칸 · 내용, 단추는 sm부터 오른쪽(휴대폰은 내용 아래). PC는 내용과 단추가 멀어서 마우스를 올린 줄을 칠해 이어 보이게
  // (todoRowStyles — 12/1 사용자 요청), 칠한 칸이 글자에 붙지 않게 양옆으로 조금 넓힘
  return (
    <li
      className={cx(
        top ? rowPriorityClass : rowHoverClass,
        "-mx-2 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 gap-y-1 px-2 py-2 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
      )}
    >
      <label htmlFor={checkboxId} className={cx("-m-1 p-1", canEdit ? "cursor-pointer" : "cursor-default")}>
        <input
          id={checkboxId}
          type="checkbox"
          checked={todo.done}
          disabled={!canEdit}
          onChange={() => onToggle(todo)}
          aria-label={`${label} 끝냄`}
          className="mt-0.5 h-5 w-5 accent-slate-900"
        />
      </label>
      <div className="min-w-0">
        {showDate && (
          <p className={cx("text-[11px]", top ? "text-white/90" : todo.done ? "text-slate-400" : "text-red-600")}>
            {dateLabel}
            {!todo.done && ` · ${daysBetween(todo.todo_date, today)}일 지남`}
          </p>
        )}
        <p
          className={cx(
            "whitespace-pre-line break-words text-sm",
            top ? priorityTextClass : todo.done ? "text-slate-400 line-through" : "text-slate-800"
          )}
        >
          {/* inline-block이라 끝낸 일의 줄긋기가 표시에는 안 그어짐 */}
          {todo.rule_id && <RepeatMark className="mr-1 inline-block text-xs" />}
          {todo.content}
        </p>
      </div>
      {canEdit && (
        <div className="col-start-2 flex flex-wrap items-center gap-1 sm:col-start-3 sm:row-start-1">
          {priorityReady && (
            <PriorityCheck todo={todo} top={top} label={label} onToggle={onTogglePriority} />
          )}
          {late && (
            <button type="button" onClick={moveToToday} title="오늘 날짜로 옮기기" className={top ? rowPriorityButtonClass : rowTodayButtonClass}>
              오늘로
            </button>
          )}
          {move && (
            <>
              <button
                type="button"
                onClick={move.up ?? undefined}
                disabled={!move.up}
                aria-label={`${label} 위로`}
                title="위로 한 칸"
                data-move-id={todo.id}
                data-move-dir="up"
                className={top ? rowPriorityMoveButtonClass : rowMoveButtonClass}
              >
                ▲
              </button>
              <button
                type="button"
                onClick={move.down ?? undefined}
                disabled={!move.down}
                aria-label={`${label} 아래로`}
                title="아래로 한 칸"
                data-move-id={todo.id}
                data-move-dir="down"
                className={top ? rowPriorityMoveButtonClass : rowMoveButtonClass}
              >
                ▼
              </button>
            </>
          )}
          <TodoDateButton todo={todo} today={today} onError={onError} className={top ? rowPriorityButtonClass : rowButtonClass} />
          <button
            type="button"
            onClick={() => {
              onError(null);
              setDraft(todo.content);
              setDraftDate(todo.todo_date);
              setDraftPriority(todo.priority === true);
              setEditing(true);
            }}
            aria-label={`${label} 수정`}
            className={top ? rowPriorityButtonClass : rowButtonClass}
          >
            수정
          </button>
          <button type="button" onClick={remove} aria-label={`${label} 삭제`} className={top ? rowPriorityButtonClass : rowDeleteButtonClass}>
            삭제
          </button>
        </div>
      )}
    </li>
  );
}

/**
 * 줄의 "1순위" 체크칸(113 SQL, 12/4 사용자 요청 "체크박스로 걸고 끄고") — 누르면 바로 저장(useTodoDoneToggle의 togglePriority — 바로 맨 위로,
 * 실패하면 되돌림). 할 일 탭·대시보드 할 일 창이 같이 씀. 빨간 줄(top)에선 흰 글씨.
 */
export function PriorityCheck({
  todo,
  top,
  label,
  onToggle,
}: {
  todo: Todo;
  top: boolean;
  label: string;
  onToggle: (todo: Todo) => void;
}) {
  return (
    <label
      title={todo.priority ? "1순위 끄기" : "1순위로(빨간 줄, 맨 위)"}
      className={cx(
        "inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-xs transition-colors",
        top ? "font-semibold text-white hover:bg-white/20" : "text-slate-500 group-hover:text-slate-800 hover:bg-white"
      )}
    >
      <input
        type="checkbox"
        checked={todo.priority === true}
        onChange={() => onToggle(todo)}
        aria-label={`${label} 1순위`}
        className={cx("h-4 w-4", top ? "accent-white" : "accent-red-600")}
      />
      1순위
    </label>
  );
}

/** 새 할 일 칸 — 할 일 탭(고른 날)·대시보드 할 일 창(오늘)이 같이 씀. priorityReady(113 SQL)면 "1순위" 체크(1순위로 추가) */
export function TodoAddBox({ date, today, priorityReady = false }: { date: string; today: string; priorityReady?: boolean }) {
  const pending = useGlobalPending();
  const [draft, setDraft] = useState("");
  const [priority, setPriority] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // 같은 내용이면 다시 눌러도·연결이 끊겨 다시 보내도 같은 id(두 번 안 들어감 — lib/idempotentSave.ts)
  const keeper = useRef(createNewIdKeeper());
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const dateLabel = todoDateLabel(date, today);

  async function add(): Promise<boolean> {
    const content = normalizeTodoContent(draft);
    const problem = todoContentProblem(content);
    if (problem) {
      setError(problem);
      return false;
    }
    const top = priorityReady && priority;
    const [id] = keeper.current.idsFor({ date, content, top }, 1);
    const result = await pending.run(() => addTodo({ id, todo_date: date, content, ...(top ? { priority: true } : {}) }), { retry: true });
    if (result?.error) {
      setError(result.error);
      return false;
    }
    keeper.current.reset();
    setDraft("");
    setPriority(false);
    setError(null);
    inputRef.current?.focus();
    return true;
  }

  useUnsavedGuard({
    dirty: draft.trim() !== "",
    value: draft,
    label: `새 할 일(${dateLabel})`,
    save: add,
    discard: () => setDraft(""),
  });

  return (
    <div className="mt-3 space-y-1">
      <div className="flex items-start gap-2">
        <AutoGrowTextarea
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void add();
            }
          }}
          minRows={1}
          maxRows={8}
          placeholder="새 할 일 — 엔터로 줄바꿈"
          aria-label={`${dateLabel} 새 할 일`}
          className={cx(fieldClass, "block min-w-0 flex-1")}
        />
        {priorityReady && (
          <label className="flex shrink-0 cursor-pointer items-center gap-1 self-center text-xs font-medium text-slate-600">
            <input
              type="checkbox"
              checked={priority}
              onChange={(e) => setPriority(e.target.checked)}
              aria-label="1순위로 추가"
              className="h-4 w-4 accent-red-600"
            />
            1순위
          </label>
        )}
        <Button type="button" onClick={() => void add()}>
          추가
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
