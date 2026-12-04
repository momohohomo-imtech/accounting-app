"use client";

import { useEffect, useId, useMemo, useRef, useState, type MutableRefObject } from "react";
import { cx } from "@/lib/cx";
import { createNewIdKeeper } from "@/lib/idempotentSave";
import { createTodoRule, deleteTodoRule, updateTodoRule } from "@/lib/actions/todoRules";
import { normalizeTodoContent, relativeDayName, shortTodoDate, todoOneLine } from "@/lib/todos";
import {
  deleteRuleMessage,
  nextOccurrences,
  nextUpcoming,
  normalizeRuleInput,
  NTH_NAMES,
  ruleLabel,
  ruleProblem,
  ruleStatus,
  scheduleProblem,
  weekdayOf,
  WEEKDAY_NAMES,
  type RepeatKind,
  type RuleStatus,
  type TodoRule,
  type TodoRuleInput,
} from "@/lib/todoRules";
import { AutoGrowTextarea } from "@/components/ui/AutoGrowTextarea";
import { Button } from "@/components/ui/Button";
import { fieldClass, inlineFieldClass, labelClass } from "@/components/ui/field";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { useGlobalPending } from "@/components/GlobalPendingProvider";
import { useConfirm } from "@/components/ConfirmProvider";
import { useUnsavedGuard } from "@/components/UnsavedChangesProvider";
import { rowButtonClass, rowDeleteButtonClass, rowHoverClass } from "@/components/todoRowStyles";

// 할 일 탭 "반복 할 일"(112 SQL todo_rules, 11/30 사용자 요청 "매달 혹은 매주 특정 요일에 할 일") — 목록 표(머리글 정렬)와 추가·수정 칸.
// 반복 날이 되면 보통 할 일로 올라옴(관리자·직원이 할 일 탭·대시보드를 열 때 — lib/todoRuleLoad.ts), 달력엔 앞으로 올 날이 "예정"으로.
// 고치거나 지워도 이미 만든 할 일은 그대로. 관리자·직원만 고침(조회 전용은 목록만). 날짜 계산은 lib/todoRules.ts.
// 1순위(113 SQL, 12/4 사용자 결정 "추천대로") — 입력칸 "1순위" 체크면 그 반복으로 생기는 할 일이 1순위(빨간 줄·맨 위), 표의 할 일 칸에 빨간 "1순위".

const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0]; // 월요일부터
const KINDS: { kind: RepeatKind; label: string }[] = [
  { kind: "weekly", label: "매주 요일" },
  { kind: "monthly_day", label: "매달 날짜" },
  { kind: "monthly_nth", label: "매달 몇째 주 요일" },
];
const STATUS_ORDER: Record<RuleStatus, number> = { 진행: 0, "일시 중지": 1, 끝남: 2 };
const STATUS_CLASS: Record<RuleStatus, string> = {
  진행: "bg-emerald-50 text-emerald-700",
  "일시 중지": "bg-amber-50 text-amber-700",
  끝남: "bg-slate-100 text-slate-500",
};

const smallButtonClass =
  "rounded px-1.5 py-0.5 text-xs text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

type SortKey = "content" | "repeat" | "next" | "period" | "status";

/** 입력 중인 값 — 방식을 바꿔도 다른 방식 칸의 값은 남겨 둠(저장할 때 고른 방식 칸만 — normalizeRuleInput) */
type Draft = {
  content: string;
  kind: RepeatKind;
  weekdays: number[];
  monthDay: number;
  nth: number;
  nthWeekday: number;
  start: string;
  end: string;
  priority: boolean;
};

function defaultDraft(today: string): Draft {
  const day = Number(today.slice(8, 10));
  const wd = weekdayOf(today);
  return {
    content: "",
    kind: "weekly",
    weekdays: [wd],
    monthDay: day,
    nth: Math.min(5, Math.ceil(day / 7)),
    nthWeekday: wd,
    start: today,
    end: "",
    priority: false,
  };
}

function draftOf(rule: TodoRule, today: string): Draft {
  const base = defaultDraft(today);
  return {
    content: rule.content,
    kind: rule.repeat_kind,
    weekdays: rule.weekdays.length > 0 ? [...rule.weekdays] : base.weekdays,
    monthDay: rule.month_day ?? base.monthDay,
    nth: rule.nth ?? base.nth,
    nthWeekday: rule.nth_weekday ?? base.nthWeekday,
    start: rule.start_date,
    end: rule.end_date ?? "",
    priority: rule.priority === true,
  };
}

/** 저장할 값 — 1순위는 113 SQL을 실행했을 때만(priorityReady) 넣음 */
function inputOf(draft: Draft, paused: boolean, priorityReady: boolean): TodoRuleInput {
  return normalizeRuleInput({
    content: draft.content,
    repeat_kind: draft.kind,
    weekdays: draft.weekdays,
    month_day: draft.monthDay,
    nth: draft.nth,
    nth_weekday: draft.nthWeekday,
    start_date: draft.start,
    end_date: draft.end || null,
    paused,
    ...(priorityReady ? { priority: draft.priority } : {}),
  });
}

function ruleInput(rule: TodoRule, paused: boolean): TodoRuleInput {
  return normalizeRuleInput({ ...rule, paused });
}

/** 반복 정렬값 — 방식 순서 → 요일(월요일부터)·날짜·몇째 주 */
function repeatSortKey(rule: TodoRule): string {
  if (rule.repeat_kind === "weekly") return `0${[...rule.weekdays].map((d) => (d + 6) % 7).sort().join("")}`;
  if (rule.repeat_kind === "monthly_day") return `1${String(rule.month_day ?? 0).padStart(2, "0")}`;
  return `2${rule.nth ?? 0}${((rule.nth_weekday ?? 0) + 6) % 7}`;
}

function dayText(date: string, today: string): string {
  const rel = relativeDayName(date, today);
  return rel ? `${rel} ${shortTodoDate(date, today)}` : shortTodoDate(date, today);
}

export function TodoRulesPanel({
  rules,
  today,
  canEdit,
  priorityReady = false,
}: {
  rules: TodoRule[];
  today: string;
  canEdit: boolean;
  /** 113 SQL(1순위 칸)을 실행했는지 — false면 입력칸에 1순위 체크 없음 */
  priorityReady?: boolean;
}) {
  const pending = useGlobalPending();
  const confirm = useConfirm();
  const [open, setOpen] = useState(false);
  // 열린 입력칸 — 새 반복("new") 또는 고치는 반복 id. 열려 있는 동안 다른 줄 단추는 막음(쓰던 내용이 섞이지 않게)
  const [formFor, setFormFor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sortKey, setSortKey] = useState<SortKey>("next");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  // 입력칸의 "떠나도 되는지" — 칸을 접을 때 저장할지 물어봄
  const leaveRef = useRef<() => Promise<boolean>>(async () => true);
  const formRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(
    () =>
      rules.map((rule) => ({
        rule,
        one: todoOneLine(rule.content),
        label: ruleLabel(rule),
        next: nextUpcoming(rule, today),
        status: ruleStatus(rule, today),
      })),
    [rules, today]
  );
  const sorted = useMemo(() => {
    const value = (r: (typeof rows)[number]): string | number => {
      switch (sortKey) {
        case "content":
          return r.one;
        case "repeat":
          return repeatSortKey(r.rule);
        case "next":
          return r.next ?? "9999-99-99"; // 다음 날이 없는 반복은 맨 뒤
        case "period":
          return `${r.rule.start_date}|${r.rule.end_date ?? "9999-99-99"}`;
        case "status":
          return STATUS_ORDER[r.status];
      }
    };
    return [...rows].sort((a, b) => {
      const va = value(a);
      const vb = value(b);
      const cmp = typeof va === "number" && typeof vb === "number" ? va - vb : String(va).localeCompare(String(vb), "ko");
      return (sortDir === "asc" ? cmp : -cmp) || (a.rule.created_at < b.rule.created_at ? -1 : 1);
    });
  }, [rows, sortKey, sortDir]);

  const pausedCount = rows.filter((r) => r.status === "일시 중지").length;
  const editingRule = formFor && formFor !== "new" ? rules.find((r) => r.id === formFor) ?? null : null;
  const formOpen = formFor === "new" || editingRule !== null;

  function handleSort(key: SortKey) {
    if (key === sortKey) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(key);
      setSortDir("asc");
    }
  }
  function header(key: SortKey, label: string) {
    return (
      <button type="button" onClick={() => handleSort(key)} className="inline-flex items-center gap-1 whitespace-nowrap hover:text-slate-800">
        {label}
        {sortKey === key && <span className="text-[10px]">{sortDir === "asc" ? "▲" : "▼"}</span>}
      </button>
    );
  }

  function openForm(target: string) {
    setError(null);
    setOpen(true);
    setFormFor(target);
    // 표 위 입력칸이 보이게(아래쪽 줄의 "수정"을 눌렀을 때)
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }

  async function togglePause(rule: TodoRule) {
    setError(null);
    const result = await pending.run(() => updateTodoRule({ id: rule.id, ...ruleInput(rule, !rule.paused) }));
    if (result?.error) setError(result.error);
  }

  async function remove(rule: TodoRule) {
    setError(null);
    if (!(await confirm(deleteRuleMessage(rule), { title: "반복 할 일 삭제", confirmLabel: "삭제", danger: true }))) return;
    const result = await pending.run(() => deleteTodoRule(rule.id));
    if (result?.error) setError(result.error);
  }

  return (
    <CollapsibleSection
      title={
        <span className="flex flex-wrap items-baseline gap-x-2">
          <span>반복 할 일</span>
          <span className="text-xs font-normal text-slate-500">
            {rules.length === 0 ? "매주·매달 같은 날 하는 일" : `${rules.length}개${pausedCount ? ` · 일시 중지 ${pausedCount}개` : ""}`}
          </span>
        </span>
      }
      open={open}
      onOpenChange={async (next) => {
        // 쓰던 입력칸이 있으면 접기 전에 저장할지 물어봄(접으면 칸이 사라짐)
        if (!next && formOpen && !(await leaveRef.current())) return;
        if (!next) setFormFor(null);
        setOpen(next);
      }}
      headerExtra={
        canEdit && (
          <Button type="button" size="sm" onClick={() => openForm("new")} disabled={formOpen}>
            + 반복 할 일 추가
          </Button>
        )
      }
    >
      <div className="space-y-3">
        <p className="text-xs text-slate-500">
          반복 날이 되면 그날 할 일로 자동으로 올라오고(🔁 표시), 달력에는 앞으로 올 날이 &ldquo;예정&rdquo;으로 보입니다. 고치거나 지워도 이미
          올라온 할 일은 그대로 남습니다.
        </p>
        {formOpen && (
          <div ref={formRef} className="scroll-mt-4">
            <TodoRuleForm
              key={formFor ?? ""}
              rule={editingRule}
              today={today}
              priorityReady={priorityReady}
              leaveRef={leaveRef}
              onClose={() => {
                leaveRef.current = async () => true;
                setFormFor(null);
              }}
            />
          </div>
        )}
        {error && (
          <p role="alert" className="text-xs text-red-600">
            {error}
          </p>
        )}
        {rules.length === 0 ? (
          !formOpen && <p className="text-sm text-slate-400">아직 반복 할 일이 없습니다.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs text-slate-500">
                  <th className="py-2 pr-3">{header("content", "할 일")}</th>
                  <th className="py-2 pr-3">{header("repeat", "반복")}</th>
                  <th className="py-2 pr-3">{header("next", "다음")}</th>
                  <th className="py-2 pr-3">{header("period", "기간")}</th>
                  <th className="py-2 pr-3">{header("status", "상태")}</th>
                  {canEdit && <th className="py-2 text-right">관리</th>}
                </tr>
              </thead>
              <tbody>
                {sorted.map(({ rule, one, label, next, status }) => (
                  <tr key={rule.id} className={cx(rowHoverClass, "border-b border-slate-100 align-top", formFor === rule.id && "bg-brand-soft/30")}>
                    <td
                      tabIndex={0}
                      title={rule.content}
                      className="tap-full py-2 pr-3 text-slate-800 max-md:max-w-[10rem] max-md:truncate md:max-w-[22rem] md:break-words"
                    >
                      {rule.priority && (
                        <span className="mr-1 whitespace-nowrap rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-bold text-white">1순위</span>
                      )}
                      {one}
                    </td>
                    <td className="whitespace-nowrap py-2 pr-3 text-slate-700">{label}</td>
                    <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-slate-600">{next ? dayText(next, today) : "-"}</td>
                    <td className="whitespace-nowrap py-2 pr-3 tabular-nums text-slate-500">
                      {shortTodoDate(rule.start_date, today)}
                      {rule.end_date ? ` ~ ${shortTodoDate(rule.end_date, today)}` : "부터"}
                    </td>
                    <td className="py-2 pr-3">
                      <span className={cx("whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium", STATUS_CLASS[status])}>{status}</span>
                    </td>
                    {canEdit && (
                      <td className="whitespace-nowrap py-1.5 text-right">
                        <button type="button" disabled={formOpen} onClick={() => openForm(rule.id)} aria-label={`${one} 반복 수정`} className={rowButtonClass}>
                          수정
                        </button>
                        <button
                          type="button"
                          disabled={formOpen}
                          onClick={() => togglePause(rule)}
                          aria-label={`${one} ${rule.paused ? "다시 시작" : "일시 중지"}`}
                          className={rowButtonClass}
                        >
                          {rule.paused ? "다시 시작" : "일시 중지"}
                        </button>
                        <button
                          type="button"
                          disabled={formOpen}
                          onClick={() => remove(rule)}
                          aria-label={`${one} 반복 삭제`}
                          className={rowDeleteButtonClass}
                        >
                          삭제
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </CollapsibleSection>
  );
}

function TodoRuleForm({
  rule,
  today,
  priorityReady,
  leaveRef,
  onClose,
}: {
  rule: TodoRule | null;
  today: string;
  priorityReady: boolean;
  leaveRef: MutableRefObject<() => Promise<boolean>>;
  onClose: () => void;
}) {
  const pending = useGlobalPending();
  const radioName = useId();
  // 같은 내용이면 다시 눌러도·연결이 끊겨 다시 보내도 같은 id(두 번 안 생김 — lib/idempotentSave.ts)
  const keeper = useRef(createNewIdKeeper());
  const original = useMemo(() => (rule ? draftOf(rule, today) : defaultDraft(today)), [rule, today]);
  const [draft, setDraft] = useState<Draft>(original);
  const [error, setError] = useState<string | null>(null);
  const paused = rule?.paused ?? false;
  const input = inputOf(draft, paused, priorityReady);
  const changed = rule
    ? JSON.stringify(input) !== JSON.stringify(inputOf(original, paused, priorityReady))
    : normalizeTodoContent(draft.content) !== "";
  const problem = ruleProblem(input);
  // 미리보기 — 오늘(시작일이 뒤면 시작일)부터 반복 날 4개(내용을 쓰기 전에도, 일시 중지한 반복도 다시 시작하면 올 날로)
  const dateProblem = scheduleProblem(input);
  const upcoming = dateProblem ? [] : nextOccurrences({ ...input, paused: false }, today, 4);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((d) => ({ ...d, [key]: value }));
  const toggleWeekday = (d: number) =>
    setDraft((x) => ({ ...x, weekdays: x.weekdays.includes(d) ? x.weekdays.filter((w) => w !== d) : [...x.weekdays, d] }));

  // 저장됐으면 true — 저장 단추·Ctrl+엔터, 쓰던 중에 화면을 떠나면 저장할지 물어봄(useUnsavedGuard)
  async function save(): Promise<boolean> {
    if (problem) {
      setError(problem);
      return false;
    }
    if (rule && !changed) {
      onClose();
      return true;
    }
    const result = rule
      ? await pending.run(() => updateTodoRule({ id: rule.id, ...input }))
      : await pending.run(() => createTodoRule({ id: keeper.current.idsFor(input, 1)[0], ...input }), { retry: true });
    if (result?.error) {
      setError(result.error);
      return false;
    }
    keeper.current.reset();
    onClose();
    return true;
  }

  const leave = useUnsavedGuard({
    dirty: changed,
    value: JSON.stringify(draft),
    label: rule ? `반복 할 일 수정(${todoOneLine(rule.content)})` : "새 반복 할 일",
    save,
    discard: onClose,
  });
  useEffect(() => {
    leaveRef.current = leave;
  }, [leave, leaveRef]);

  const dayButton = (on: boolean, d: number) =>
    cx(
      "h-9 min-w-9 rounded-lg border px-2 text-sm font-medium",
      on
        ? "border-brand-navy bg-brand-navy text-white"
        : cx("border-slate-300 bg-white hover:bg-slate-50", d === 0 ? "text-red-500" : d === 6 ? "text-blue-500" : "text-slate-700")
    );

  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4">
      <p className="text-sm font-semibold text-slate-800">{rule ? "반복 할 일 수정" : "새 반복 할 일"}</p>
      <label className="block space-y-1">
        <span className={labelClass}>할 일</span>
        <AutoGrowTextarea
          value={draft.content}
          onChange={(e) => set("content", e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void save();
            }
          }}
          minRows={1}
          maxRows={8}
          autoFocus
          placeholder="반복할 일 — 엔터로 줄바꿈"
          aria-label="반복 할 일 내용"
          className={cx(fieldClass, "block")}
        />
      </label>

      <fieldset className="space-y-2">
        <legend className={labelClass}>반복</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {KINDS.map(({ kind, label }) => (
            <label key={kind} className="inline-flex cursor-pointer items-center gap-1.5 text-sm text-slate-700">
              <input
                type="radio"
                name={radioName}
                checked={draft.kind === kind}
                onChange={() => set("kind", kind)}
                className="h-4 w-4 accent-slate-900"
              />
              {label}
            </label>
          ))}
        </div>

        {draft.kind === "weekly" && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="요일">
            {WEEK_ORDER.map((d) => {
              const on = draft.weekdays.includes(d);
              return (
                <button key={d} type="button" aria-pressed={on} onClick={() => toggleWeekday(d)} className={dayButton(on, d)}>
                  {WEEKDAY_NAMES[d]}
                </button>
              );
            })}
            <span className="ml-1 flex gap-1">
              <button type="button" onClick={() => set("weekdays", [1, 2, 3, 4, 5])} className={smallButtonClass}>
                평일
              </button>
              <button type="button" onClick={() => set("weekdays", [0, 1, 2, 3, 4, 5, 6])} className={smallButtonClass}>
                매일
              </button>
            </span>
          </div>
        )}

        {draft.kind === "monthly_day" && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
            <span>매달</span>
            <select
              value={draft.monthDay}
              onChange={(e) => set("monthDay", Number(e.target.value))}
              aria-label="반복 날짜"
              className={inlineFieldClass}
            >
              {Array.from({ length: 30 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n}일
                </option>
              ))}
              <option value={31}>말일</option>
            </select>
            {draft.monthDay >= 29 && draft.monthDay <= 30 && <span className="text-xs text-slate-400">그날이 없는 달(2월 등)은 말일에</span>}
          </div>
        )}

        {draft.kind === "monthly_nth" && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
            <span>매달</span>
            <select value={draft.nth} onChange={(e) => set("nth", Number(e.target.value))} aria-label="몇째 주" className={inlineFieldClass}>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {NTH_NAMES[n]} 주
                </option>
              ))}
            </select>
            <select
              value={draft.nthWeekday}
              onChange={(e) => set("nthWeekday", Number(e.target.value))}
              aria-label="요일"
              className={inlineFieldClass}
            >
              {WEEK_ORDER.map((d) => (
                <option key={d} value={d}>
                  {WEEKDAY_NAMES[d]}요일
                </option>
              ))}
            </select>
          </div>
        )}
      </fieldset>

      {priorityReady && (
        <label className="flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
          <input
            type="checkbox"
            checked={draft.priority}
            onChange={(e) => set("priority", e.target.checked)}
            aria-label="반복 할 일 1순위"
            className="h-4 w-4 accent-red-600"
          />
          <span>
            <b className="font-semibold text-slate-800">1순위</b> — 이 반복으로 올라오는 할 일을 1순위로(빨간 줄, 맨 위)
          </span>
        </label>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-500">
        <label className="flex items-center gap-1.5">
          시작일
          <input
            type="date"
            value={draft.start}
            onChange={(e) => set("start", e.target.value)}
            aria-label="반복 시작일"
            className={cx(inlineFieldClass, "py-1.5")}
          />
        </label>
        <label className="flex items-center gap-1.5">
          끝나는 날
          <input
            type="date"
            value={draft.end}
            min={draft.start || undefined}
            onChange={(e) => set("end", e.target.value)}
            aria-label="반복 끝나는 날"
            className={cx(inlineFieldClass, "py-1.5")}
          />
          <span className="text-slate-400">(비우면 계속)</span>
        </label>
      </div>

      <p className="text-xs text-slate-500">
        {dateProblem
          ? dateProblem
          : upcoming.length > 0
            ? `반복 날: ${upcoming.map((d) => dayText(d, today)).join(" · ")}${upcoming.length === 4 ? " …" : ""}`
            : "앞으로 반복 날이 없습니다(끝나는 날을 확인해 주세요)."}
      </p>
      <p className="text-xs text-slate-400">
        {rule
          ? "고친 내용은 앞으로 올라올 할 일부터 — 이미 올라온 할 일은 그대로입니다."
          : "저장하면 오늘이 반복 날이면 바로 오늘 할 일로 올라옵니다(지난 날짜 몫은 만들지 않음)."}
      </p>

      <div className="flex flex-wrap items-center justify-end gap-2">
        {error && (
          <p role="alert" className="mr-auto text-xs text-red-600">
            {error}
          </p>
        )}
        <Button type="button" variant="secondary" size="sm" onClick={async () => (await leave()) && onClose()}>
          취소
        </Button>
        <Button type="button" size="sm" onClick={() => void save()}>
          저장
        </Button>
      </div>
    </div>
  );
}
