import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/supabaseFetchAll";
import { mergeTodos, TODO_SELECT, todoDashboardSummary, type Todo, type TodoDashboardSummary } from "@/lib/todos";

// 할 일 달력(111 SQL todos) 불러오기 — 작업일지 "할 일" 탭과 대시보드 한 줄. 계산은 lib/todos.ts.

const MISSING_TABLE = new Set(["PGRST205", "42P01"]);

/** 111 SQL을 실행했는지(할 일 표가 있는지) — 없음 오류가 아니면(연결 끊김 등) 있는 것으로 보고 탭에서 오류를 보여 줌 */
export async function todoTableReady(supabase: SupabaseClient): Promise<boolean> {
  const { error } = await supabase.from("todos").select("id").limit(1);
  return !error || !MISSING_TABLE.has(error.code ?? "");
}

/**
 * "할 일" 탭 — 고른 달(from~to) 전부 + 오늘(다른 달을 보고 있어도 맨 위는 오늘) + 지난 날 안 끝낸 일(달과 상관없이). 계속 쌓이는 표라
 * 끝까지(fetchAllRows), 날짜 → 순서 → 등록 시각 → id 순.
 */
export async function loadTodoBoard(
  supabase: SupabaseClient,
  { from, to, today }: { from: string; to: string; today: string }
): Promise<{ todos: Todo[]; error: string | null }> {
  try {
    const [month, todays, overdue] = await Promise.all([
      fetchAllRows<Todo>((f, t) =>
        supabase
          .from("todos")
          .select(TODO_SELECT)
          .gte("todo_date", from)
          .lte("todo_date", to)
          .order("todo_date", { ascending: true })
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(f, t)
      ),
      today >= from && today <= to
        ? Promise.resolve([] as Todo[])
        : fetchAllRows<Todo>((f, t) =>
            supabase
              .from("todos")
              .select(TODO_SELECT)
              .eq("todo_date", today)
              .order("sort_order", { ascending: true })
              .order("created_at", { ascending: true })
              .order("id", { ascending: true })
              .range(f, t)
          ),
      fetchAllRows<Todo>((f, t) =>
        supabase
          .from("todos")
          .select(TODO_SELECT)
          .eq("done", false)
          .lt("todo_date", today)
          .order("todo_date", { ascending: true })
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: true })
          .order("id", { ascending: true })
          .range(f, t)
      ),
    ]);
    return { todos: mergeTodos(month, todays, overdue), error: null };
  } catch (e) {
    return { todos: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/** 대시보드 "일정·확인 사항" 한 줄 — 오늘까지 안 끝낸 일. 표가 없거나(111 실행 전) 못 불러오면 null(줄을 안 보임) */
export async function loadTodoDashboard(supabase: SupabaseClient, today: string): Promise<TodoDashboardSummary | null> {
  let errorCode: string | undefined;
  try {
    const rows = await fetchAllRows<Pick<Todo, "id" | "todo_date" | "content" | "done" | "sort_order" | "created_at">>((f, t) =>
      supabase
        .from("todos")
        .select("id, todo_date, content, done, sort_order, created_at")
        .eq("done", false)
        .lte("todo_date", today)
        .order("todo_date", { ascending: true })
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(f, t)
        .then((r) => {
          errorCode = r.error?.code;
          return r;
        })
    );
    return todoDashboardSummary(rows, today);
  } catch (e) {
    // 111 실행 전(표 없음)은 조용히, 다른 오류는 기록만(대시보드는 그 줄 없이)
    if (!MISSING_TABLE.has(errorCode ?? "")) console.error(e);
    return null;
  }
}
