"use client";

import { useState } from "react";
import { cx } from "@/lib/cx";
import { buildMonthGrid, WEEKDAY_LABELS } from "@/lib/calendar";
import { updateTodo } from "@/lib/actions/todos";
import { addDays, shiftMonth, todoDateLabel, todoOneLine, type Todo } from "@/lib/todos";
import { useEscapeKey } from "@/lib/useEscapeKey";
import { ModalPortal } from "@/components/ModalPortal";
import { Button } from "@/components/ui/Button";
import { useGlobalPending } from "@/components/GlobalPendingProvider";

// 할 일 날짜 옮기기(12/4 사용자 요청 "할 일 수정 시 날짜 선택 변경할 수 있었으면" → 추천안 "줄마다 날짜 단추 — 누르면 달력이 바로 뜨고 고르면
// 그날로, 할 일 탭·대시보드 둘 다"). 할 일 탭 줄·대시보드 할 일 창 줄의 "날짜" 단추 → 달력 창(◀ ▶로 다른 달, 오늘·내일 단추) → 날짜를 누르면 바로
// 그날로 옮김(그날 맨 아래 — updateTodo, 수정 칸의 날짜 칸과 같은 저장). 지금 날짜는 칠해서 보여 주기만. ESC·바깥·취소로 닫힘.

export function TodoDateButton({
  todo,
  today,
  className,
  onError,
}: {
  todo: Pick<Todo, "id" | "todo_date" | "content">;
  today: string;
  className: string;
  onError: (message: string | null) => void;
}) {
  const pending = useGlobalPending();
  const [open, setOpen] = useState(false);
  const label = todoOneLine(todo.content);

  async function pick(date: string) {
    setOpen(false);
    if (date === todo.todo_date) return;
    onError(null);
    const result = await pending.run(() => updateTodo({ id: todo.id, todo_date: date }));
    if (result?.error) onError(result.error);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="다른 날짜로 옮기기"
        aria-label={`${label} 날짜 바꾸기`}
        aria-haspopup="dialog"
        className={className}
      >
        날짜
      </button>
      {open && <TodoDateDialog todo={todo} today={today} onPick={pick} onClose={() => setOpen(false)} />}
    </>
  );
}

function TodoDateDialog({
  todo,
  today,
  onPick,
  onClose,
}: {
  todo: Pick<Todo, "todo_date" | "content">;
  today: string;
  onPick: (date: string) => void;
  onClose: () => void;
}) {
  const [ym, setYm] = useState({ year: Number(todo.todo_date.slice(0, 4)), month: Number(todo.todo_date.slice(5, 7)) });
  useEscapeKey(true, onClose);
  const tomorrow = addDays(today, 1);
  const one = todoOneLine(todo.content);
  const move = (delta: number) => setYm((v) => shiftMonth(v.year, v.month, delta));

  return (
    <ModalPortal>
      <div
        className="fixed inset-0 z-[70] flex items-center justify-center bg-brand-ink/40 p-4"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div role="dialog" aria-modal="true" aria-label="할 일 날짜 바꾸기" className="w-full max-w-sm rounded-2xl bg-white p-4 shadow-xl">
          <p className="text-sm font-semibold text-slate-900">날짜 옮기기</p>
          <p className="mt-0.5 truncate text-xs text-slate-500" title={todo.content}>
            {one.length > 40 ? `${one.slice(0, 40)}…` : one}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            지금: <b className="font-semibold text-slate-800">{todoDateLabel(todo.todo_date, today)}</b> — 날짜를 누르면 그날로 옮깁니다
          </p>

          <div className="mt-3 flex items-center justify-between gap-2">
            <button type="button" onClick={() => move(-1)} className="rounded-lg px-2 py-1 text-sm text-slate-600 hover:bg-slate-100" aria-label="이전 달">
              ◀
            </button>
            <span className="text-sm font-semibold tabular-nums text-slate-900">
              {ym.year}년 {ym.month}월
            </span>
            <button type="button" onClick={() => move(1)} className="rounded-lg px-2 py-1 text-sm text-slate-600 hover:bg-slate-100" aria-label="다음 달">
              ▶
            </button>
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1 text-center">
            {WEEKDAY_LABELS.map((w, i) => (
              <span key={w} className={cx("text-[11px] font-medium", i === 0 ? "text-red-500" : i === 6 ? "text-blue-500" : "text-slate-500")}>
                {w}
              </span>
            ))}
            {buildMonthGrid(ym.year, ym.month)
              .flat()
              .map((cell) => {
                if (!cell.inMonth) return <span key={cell.dateKey} />;
                const current = cell.dateKey === todo.todo_date;
                return (
                  <button
                    key={cell.dateKey}
                    type="button"
                    onClick={() => onPick(cell.dateKey)}
                    aria-current={current ? "date" : undefined}
                    aria-label={`${todoDateLabel(cell.dateKey, today)}${cell.dateKey === today ? "(오늘)" : ""}${current ? " — 지금 날짜" : ""}`}
                    className={cx(
                      "h-9 rounded-lg text-sm tabular-nums transition-colors",
                      current
                        ? "bg-brand font-semibold text-white"
                        : cx(
                            "hover:bg-slate-100",
                            cell.weekday === 0 ? "text-red-500" : cell.weekday === 6 ? "text-blue-500" : "text-slate-700"
                          ),
                      cell.dateKey === today && !current && "font-semibold ring-1 ring-slate-400"
                    )}
                  >
                    {cell.day}
                  </button>
                );
              })}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={todo.todo_date === today} onClick={() => onPick(today)}>
              오늘
            </Button>
            <Button type="button" variant="secondary" size="sm" disabled={todo.todo_date === tomorrow} onClick={() => onPick(tomorrow)}>
              내일
            </Button>
            <Button type="button" variant="secondary" size="sm" className="ml-auto" onClick={onClose}>
              취소
            </Button>
          </div>
        </div>
      </div>
    </ModalPortal>
  );
}
