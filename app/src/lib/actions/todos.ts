"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { isUuid } from "@/lib/fileUpload";
import { insertOnce, validNewIds } from "@/lib/idempotentSave";
import { countSavedIds } from "@/lib/supabaseFetchAll";
import {
  isTodoDate,
  nextSortOrder,
  normalizeTodoContent,
  orderValues,
  TODO_REORDER_MAX,
  todoContentProblem,
} from "@/lib/todos";

// 할 일 달력(111 SQL todos) 저장 — 추가·체크·1순위·수정(내용·날짜 옮기기)·삭제. 권한은 DB 규칙(관리자·직원만 쓰기) — 조회 전용 계정은
// 넣기가 권한 오류, 고치기·지우기는 바뀐 줄 0 → 안내. 대시보드 할 일 창도 같이 새로 그림. 1순위(113 SQL, 12/4)는 화면이 보낼 때만 저장 칸에
// 넣음(113 실행 전 화면엔 1순위 체크칸이 없어서 안 보냄 — 넣으면 "칸 없음" 오류).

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

type Supabase = Awaited<ReturnType<typeof createClient>>;

// 그날 맨 아래로 들어갈 순서 칸(12/2 할 일 순서 바꾸기 — 새로 추가·다른 날에서 옮겨 온 일) = 그날 할 일 순서 칸 중 가장 큰 값 + 1.
// 못 읽으면 1(순서만 어긋나고 저장은 그대로).
async function nextSortOrderFor(supabase: Supabase, date: string): Promise<number> {
  const { data } = await supabase.from("todos").select("sort_order").eq("todo_date", date);
  return nextSortOrder((data ?? []).map((t: { sort_order: number }) => Number(t.sort_order)));
}

/** 추가 — 화면이 정한 새 id로(연결이 끊겨 다시 보내도 두 번 안 들어감, lib/idempotentSave.ts). priority: 1순위로 추가(체크했을 때만 보냄) */
export async function addTodo(input: { id: string; todo_date: string; content: string; priority?: boolean }): Promise<{ error?: string }> {
  const ids = validNewIds([input?.id]);
  if (!ids) return { error: "잘못된 요청입니다. 화면을 새로 고쳐 주세요." };
  const todoDate = String(input.todo_date ?? "");
  if (!isTodoDate(todoDate)) return { error: "날짜가 올바르지 않습니다." };
  const content = normalizeTodoContent(String(input.content ?? ""));
  const problem = todoContentProblem(content);
  if (problem) return { error: problem };
  const supabase = await createClient();
  const sortOrder = await nextSortOrderFor(supabase, todoDate);
  let insertCode: string | undefined;
  const result = await insertOnce(
    ids,
    async () => {
      const r = await supabase
        .from("todos")
        .insert({ id: ids[0], todo_date: todoDate, content, sort_order: sortOrder, ...(input.priority === true ? { priority: true } : {}) });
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

/**
 * 1순위 켜기·끄기(12/4 사용자 요청 "체크박스로 걸고 끄고") — 줄의 "1순위" 체크칸이 바로 저장. 순서 칸은 그대로(1순위 무리 안에서도 원래 순서대로,
 * 끄면 보통 할 일 사이 원래 자리로).
 */
export async function setTodoPriority(input: { id: string; priority: boolean }): Promise<{ error?: string }> {
  const id = String(input?.id ?? "");
  if (!isUuid(id)) return { error: "잘못된 할 일입니다." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("todos")
    .update({ priority: input.priority === true, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("id");
  if (error) return { error: message(error) };
  if (!data?.length) return { error: NOT_CHANGED };
  refresh();
  return {};
}

/** 고치기 — 내용·날짜·1순위 중 보낸 것만(날짜만 보내면 다른 날로 옮기기, "오늘로"·"날짜" 단추 — 옮긴 날 맨 아래로) */
export async function updateTodo(input: { id: string; content?: string; todo_date?: string; priority?: boolean }): Promise<{ error?: string }> {
  const id = String(input?.id ?? "");
  if (!isUuid(id)) return { error: "잘못된 할 일입니다." };
  const patch: { content?: string; todo_date?: string; priority?: boolean; sort_order?: number; updated_at: string } = {
    updated_at: new Date().toISOString(),
  };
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
  if (input.priority !== undefined) patch.priority = input.priority === true;
  if (patch.content === undefined && patch.todo_date === undefined && patch.priority === undefined) return { error: "바꿀 내용이 없습니다." };
  const supabase = await createClient();
  if (patch.todo_date !== undefined) patch.sort_order = await nextSortOrderFor(supabase, patch.todo_date);
  const { data, error } = await supabase.from("todos").update(patch).eq("id", id).select("id");
  if (error) return { error: error.code === SAME_RULE_SAME_DAY ? SAME_RULE_SAME_DAY_MESSAGE : message(error) };
  if (!data?.length) return { error: NOT_CHANGED };
  refresh();
  return {};
}

/**
 * 같은 날 안 순서 바꾸기(12/2 사용자 요청 "할 일 순서를 바꿀 수 있나요" → 할 일 탭 ▲▼) — 그날 안 끝낸 할 일을 화면 순서대로 받아 순서 칸을
 * 1부터 매김(lib/todos.ts orderValues). 그날 할 일만 바꿈(다른 사람이 그사이 다른 날로 옮긴 일은 바뀐 줄 0 → 안내). 같은 요청을 다시 보내도
 * 결과가 같아 연결이 끊기면 다시 보냄(retry). 수정일은 그대로(내용이 바뀐 게 아니라서).
 */
export async function reorderTodos(input: { todo_date: string; ids: string[] }): Promise<{ error?: string }> {
  const todoDate = String(input?.todo_date ?? "");
  if (!isTodoDate(todoDate)) return { error: "날짜가 올바르지 않습니다." };
  const ids = Array.isArray(input?.ids) ? input.ids.map(String) : [];
  if (ids.length === 0 || ids.length > TODO_REORDER_MAX || new Set(ids).size !== ids.length || !ids.every(isUuid)) {
    return { error: "잘못된 요청입니다. 화면을 새로 고쳐 주세요." };
  }
  const supabase = await createClient();
  const values = orderValues(ids);
  const results = await Promise.all(
    ids.map((id) => supabase.from("todos").update({ sort_order: values.get(id) }).eq("id", id).eq("todo_date", todoDate).select("id"))
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) return { error: message(failed.error) };
  if (results.some((r) => !r.data?.length)) {
    return { error: "순서를 다 저장하지 못했습니다(권한이 없거나 그사이 바뀐 할 일이 있습니다). 화면을 새로 고쳐 주세요." };
  }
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
