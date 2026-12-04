import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/supabaseFetchAll";
import { mergeTodos, TODO_SELECT, type Todo } from "@/lib/todos";

// 할 일 달력(111 SQL todos) 불러오기 — 작업일지 "할 일" 탭과 대시보드 할 일 창. 계산은 lib/todos.ts.

const MISSING_TABLE = new Set(["PGRST205", "42P01"]);

/** 111 SQL을 실행했는지(할 일 표가 있는지) — 없음 오류가 아니면(연결 끊김 등) 있는 것으로 보고 탭에서 오류를 보여 줌 */
export async function todoTableReady(supabase: SupabaseClient): Promise<boolean> {
  const { error } = await supabase.from("todos").select("id").limit(1);
  return !error || !MISSING_TABLE.has(error.code ?? "");
}

type ProbeClient = {
  from: (table: string) => { select: (columns: string) => { limit: (n: number) => PromiseLike<{ error: unknown }> } };
};

/**
 * 113 SQL을 실행했는지(할 일 "1순위" 칸이 있는지 — 12/4) — 칸을 한 줄 읽어 봄(오류면 아직 없음으로 보고 1순위 체크칸을 숨기고 저장에 안 넣음).
 * 할 일은 "*"로 읽어서 실행 전에도 목록은 그대로 보임(priority가 없으면 1순위 아님).
 */
export async function todoPriorityReady(supabase: ProbeClient): Promise<boolean> {
  try {
    const { error } = await supabase.from("todos").select("priority").limit(1);
    return !error;
  } catch {
    return false;
  }
}

/**
 * 고른 기간(from~to) 전부 + 오늘(다른 달을 보고 있어도 맨 위는 오늘) + 지난 날 안 끝낸 일(기간과 상관없이). "할 일" 탭은 그 달, 대시보드
 * 할 일 창은 오늘 하루(from = to = 오늘). 계속 쌓이는 표라 끝까지(fetchAllRows), 날짜 → 순서 → 등록 시각 → id 순.
 * missing: 표가 없음(111 실행 전 — 대시보드는 창을 안 보임), error: 그 밖의 조회 오류(화면에 안내).
 */
export async function loadTodoBoard(
  supabase: SupabaseClient,
  { from, to, today }: { from: string; to: string; today: string }
): Promise<{ todos: Todo[]; error: string | null; missing: boolean }> {
  let missing = false;
  // 조회마다 오류 번호를 남겨 둠(fetchAllRows는 글자만 던져서 "표 없음"을 따로 알 수 없음)
  const note = <R extends { error: { code?: string } | null }>(r: R) => {
    if (r.error && MISSING_TABLE.has(r.error.code ?? "")) missing = true;
    return r;
  };
  try {
    const [period, todays, overdue] = await Promise.all([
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
          .then(note)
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
              .then(note)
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
          .then(note)
      ),
    ]);
    return { todos: mergeTodos(period, todays, overdue), error: null, missing: false };
  } catch (e) {
    if (missing) return { todos: [], error: null, missing: true };
    return { todos: [], error: e instanceof Error ? e.message : String(e), missing: false };
  }
}
