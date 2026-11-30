"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/fileUpload";
import { insertOnce, validNewIds } from "@/lib/idempotentSave";
import { countSavedIds } from "@/lib/supabaseFetchAll";
import { isTodoDate, normalizeTodoContent, todoContentProblem } from "@/lib/todos";

// 할 일 달력(111 SQL todos) 저장 — 추가·체크·수정(내용·날짜 옮기기)·삭제. 권한은 DB 규칙(관리자·직원만 쓰기) — 조회 전용 계정은
// 넣기가 권한 오류, 고치기·지우기는 바뀐 줄 0 → 안내. 대시보드 "일정·확인 사항"의 남은 할 일 줄도 같이 새로 그림.

const NO_PERMISSION = "42501";
const NO_PERMISSION_MESSAGE = "할 일을 바꿀 권한이 없습니다(조회 전용 계정).";
const NOT_CHANGED = "저장되지 않았습니다(권한이 없거나 이미 지워진 할 일입니다). 화면을 새로 고쳐 주세요.";
// 반복 할 일(112 SQL)은 같은 반복이 한 날에 하나만(todos_rule_date_key) — 그날에 이미 있는 날로 옮기면
const SAME_RULE_SAME_DAY = "23505";
const SAME_RULE_SAME_DAY_MESSAGE = "그날에 같은 반복 할 일이 이미 있어 옮기지 못했습니다(반복 할 일은 한 날에 하나만). 그날 할 일을 확인해 주세요.";

function message(error: { code?: string; message: string }) {
  return error.code === NO_PERMISSION ? NO_PERMISSION_MESSAGE : error.message;
}

function refresh() {
  revalidatePath("/worklogs");
  revalidatePath("/dashboard");
}

/** 추가 — 화면이 정한 새 id로(연결이 끊겨 다시 보내도 두 번 안 들어감, lib/idempotentSave.ts) */
export async function addTodo(input: { id: string; todo_date: string; content: string }): Promise<{ error?: string }> {
  const ids = validNewIds([input?.id]);
  if (!ids) return { error: "잘못된 요청입니다. 화면을 새로 고쳐 주세요." };
  const todoDate = String(input.todo_date ?? "");
  if (!isTodoDate(todoDate)) return { error: "날짜가 올바르지 않습니다." };
  const content = normalizeTodoContent(String(input.content ?? ""));
  const problem = todoContentProblem(content);
  if (problem) return { error: problem };
  const supabase = await createClient();
  let insertCode: string | undefined;
  const result = await insertOnce(
    ids,
    async () => {
      const r = await supabase.from("todos").insert({ id: ids[0], todo_date: todoDate, content });
      insertCode = r.error?.code;
      return r;
    },
    (list) => countSavedIds(supabase, "todos", list)
  );
  if (result.error) return { error: insertCode === NO_PERMISSION ? NO_PERMISSION_MESSAGE : result.error };
  refresh();
  return {};
}

/** 체크·체크 끄기 — 체크한 시각도 같이(끄면 비움) */
export async function setTodoDone(input: { id: string; done: boolean }): Promise<{ error?: string }> {
  const id = String(input?.id ?? "");
  if (!isUuid(id)) return { error: "잘못된 할 일입니다." };
  const done = input.done === true;
  const now = new Date().toISOString();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("todos")
    .update({ done, done_at: done ? now : null, updated_at: now })
    .eq("id", id)
    .select("id");
  if (error) return { error: message(error) };
  if (!data?.length) return { error: NOT_CHANGED };
  refresh();
  return {};
}

/** 고치기 — 내용·날짜 중 보낸 것만(날짜만 보내면 다른 날로 옮기기, "오늘로") */
export async function updateTodo(input: { id: string; content?: string; todo_date?: string }): Promise<{ error?: string }> {
  const id = String(input?.id ?? "");
  if (!isUuid(id)) return { error: "잘못된 할 일입니다." };
  const patch: { content?: string; todo_date?: string; updated_at: string } = { updated_at: new Date().toISOString() };
  if (input.content !== undefined) {
    const content = normalizeTodoContent(String(input.content));
    const problem = todoContentProblem(content);
    if (problem) return { error: problem };
    patch.content = content;
  }
  if (input.todo_date !== undefined) {
    const todoDate = String(input.todo_date);
    if (!isTodoDate(todoDate)) return { error: "날짜가 올바르지 않습니다." };
    patch.todo_date = todoDate;
  }
  if (patch.content === undefined && patch.todo_date === undefined) return { error: "바꿀 내용이 없습니다." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("todos").update(patch).eq("id", id).select("id");
  if (error) return { error: error.code === SAME_RULE_SAME_DAY ? SAME_RULE_SAME_DAY_MESSAGE : message(error) };
  if (!data?.length) return { error: NOT_CHANGED };
  refresh();
  return {};
}

/** 지우기 */
export async function deleteTodo(id: string): Promise<{ error?: string }> {
  const todoId = String(id ?? "");
  if (!isUuid(todoId)) return { error: "잘못된 할 일입니다." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("todos").delete().eq("id", todoId).select("id");
  if (error) return { error: message(error) };
  if (!data?.length) return { error: "지우지 못했습니다(권한이 없거나 이미 지워진 할 일입니다). 화면을 새로 고쳐 주세요." };
  refresh();
  return {};
}
