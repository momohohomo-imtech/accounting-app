"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/fileUpload";
import { insertOnce, validNewIds } from "@/lib/idempotentSave";
import { countSavedIds } from "@/lib/supabaseFetchAll";
import { nowKstParts } from "@/lib/kstDate";
import { generateDueTodos } from "@/lib/todoRuleLoad";
import {
  initialGeneratedUntil,
  normalizeRuleInput,
  ruleProblem,
  TODO_RULE_SELECT,
  untilAfterEdit,
  type TodoRule,
  type TodoRuleInput,
} from "@/lib/todoRules";

// 반복 할 일(112 SQL todo_rules) 저장 — 추가·수정(일시 중지 포함)·삭제. 권한은 DB 규칙(관리자·직원만). 저장하면 오늘 몫을 바로 할 일로 만듦.
// 반복을 고치거나 지워도 이미 만든 할 일은 그대로(지우면 할 일의 반복 표시만 빠짐 — DB 규칙).

const NO_PERMISSION = "42501";
const NO_PERMISSION_MESSAGE = "반복 할 일을 바꿀 권한이 없습니다(조회 전용 계정).";
const NOT_FOUND = "저장되지 않았습니다(권한이 없거나 이미 지워진 반복 할 일입니다). 화면을 새로 고쳐 주세요.";

function message(error: { code?: string; message: string }) {
  return error.code === NO_PERMISSION ? NO_PERMISSION_MESSAGE : error.message;
}

function refresh() {
  revalidatePath("/worklogs");
  revalidatePath("/dashboard");
}

function rowOf(input: TodoRuleInput) {
  return {
    content: input.content,
    repeat_kind: input.repeat_kind,
    weekdays: input.weekdays,
    month_day: input.month_day,
    nth: input.nth,
    nth_weekday: input.nth_weekday,
    start_date: input.start_date,
    end_date: input.end_date,
    paused: Boolean(input.paused),
    // 1순위(113 SQL) — 화면이 보낼 때만(113 실행 전 화면엔 체크칸이 없어서 안 보냄 — 넣으면 "칸 없음" 오류)
    ...(input.priority === undefined ? {} : { priority: input.priority === true }),
  };
}

/** 추가 — 화면이 정한 새 id로(연결이 끊겨 다시 보내도 두 번 안 생김). 만든 날보다 앞 날짜 몫은 안 만듦 */
export async function createTodoRule(input: TodoRuleInput & { id: string }): Promise<{ error?: string }> {
  const ids = validNewIds([input?.id]);
  if (!ids) return { error: "잘못된 요청입니다. 화면을 새로 고쳐 주세요." };
  const rule = normalizeRuleInput(input);
  const problem = ruleProblem(rule);
  if (problem) return { error: problem };
  const today = nowKstParts().date;
  const row = { id: ids[0], ...rowOf(rule), generated_until: initialGeneratedUntil(rule.start_date, today) };
  const supabase = await createClient();
  let insertCode: string | undefined;
  const result = await insertOnce(
    ids,
    async () => {
      const r = await supabase.from("todo_rules").insert(row);
      insertCode = r.error?.code;
      return r;
    },
    (list) => countSavedIds(supabase, "todo_rules", list)
  );
  if (result.error) return { error: insertCode === NO_PERMISSION ? NO_PERMISSION_MESSAGE : result.error };
  // 오늘이 반복 날이면 바로 오늘 할 일로(다시 보낸 요청이면 이미 만들어져 있어 그대로)
  const { data: saved } = await supabase.from("todo_rules").select(TODO_RULE_SELECT).eq("id", ids[0]).maybeSingle();
  const generated = saved ? await generateDueTodos(supabase, [saved as TodoRule], today) : { error: null };
  refresh();
  if (generated.error) return { error: `반복은 저장했지만 오늘 할 일을 만들지 못했습니다: ${generated.error}` };
  return {};
}

/**
 * 수정(일시 중지·다시 시작 포함) — 이미 만든 할 일은 그대로, 지난 날은 고친 대로 다시 만들지 않음. 오늘은 고친 대로 다시 봄(오늘이 새로 반복
 * 날이 되면 바로 오늘 할 일로 — 이미 오늘 몫을 만든 반복이면 그대로, lib/todoRules.ts의 untilAfterEdit).
 */
export async function updateTodoRule(input: TodoRuleInput & { id: string }): Promise<{ error?: string }> {
  const id = String(input?.id ?? "");
  if (!isUuid(id)) return { error: "잘못된 반복 할 일입니다." };
  const rule = normalizeRuleInput(input);
  const problem = ruleProblem(rule);
  if (problem) return { error: problem };
  const supabase = await createClient();
  const { data: old, error: readError } = await supabase.from("todo_rules").select(TODO_RULE_SELECT).eq("id", id).maybeSingle();
  if (readError) return { error: message(readError) };
  if (!old) return { error: NOT_FOUND };
  const today = nowKstParts().date;
  const { data, error } = await supabase
    .from("todo_rules")
    .update({ ...rowOf(rule), generated_until: untilAfterEdit(old as TodoRule, today), updated_at: new Date().toISOString() })
    .eq("id", id)
    .select(TODO_RULE_SELECT);
  if (error) return { error: message(error) };
  if (!data?.length) return { error: NOT_FOUND };
  const generated = await generateDueTodos(supabase, data as TodoRule[], today);
  refresh();
  if (generated.error) return { error: `반복은 저장했지만 오늘 할 일을 만들지 못했습니다: ${generated.error}` };
  return {};
}

/** 지우기 — 이미 만든 할 일은 그대로(반복 표시만 빠짐) */
export async function deleteTodoRule(id: string): Promise<{ error?: string }> {
  const ruleId = String(id ?? "");
  if (!isUuid(ruleId)) return { error: "잘못된 반복 할 일입니다." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("todo_rules").delete().eq("id", ruleId).select("id");
  if (error) return { error: message(error) };
  if (!data?.length) return { error: "지우지 못했습니다(권한이 없거나 이미 지워진 반복 할 일입니다). 화면을 새로 고쳐 주세요." };
  refresh();
  return {};
}
