import type { SupabaseClient } from "@supabase/supabase-js";
import { generationPlan, TODO_RULE_SELECT, type TodoRule } from "@/lib/todoRules";
import { nextSortOrder } from "@/lib/todos";

// 반복 할 일(112 SQL todo_rules) 불러오기·할 일 만들기 — 작업일지 "할 일" 탭·대시보드·반복 저장이 같이 씀. 날짜 계산은 lib/todoRules.ts.

const MISSING_TABLE = new Set(["PGRST205", "42P01"]);

/** 반복 목록(몇십 개에서 늘지 않는 설정 목록이라 한 번에) — 표가 없으면 missing(반복 칸·예정·자동 생성 없음) */
export async function loadTodoRules(
  supabase: SupabaseClient
): Promise<{ rules: TodoRule[]; missing: boolean; error: string | null }> {
  const { data, error } = await supabase
    .from("todo_rules")
    .select(TODO_RULE_SELECT)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (error) return MISSING_TABLE.has(error.code ?? "") ? { rules: [], missing: true, error: null } : { rules: [], missing: false, error: error.message };
  return { rules: (data ?? []) as TodoRule[], missing: false, error: null };
}

/**
 * 반복 할 일을 보통 할 일로 만들기(오늘까지 몫 — generationPlan) — 관리자·직원이 할 일 탭·대시보드를 열 때와 반복을 저장할 때. 같은 반복·같은 날은
 * DB가 한 번만(todos_rule_date_key — 두 화면에서 동시에 열어도), 만든 뒤 "어디까지"를 옮겨서 만든 할 일을 지워도 다시 안 생김. 반복이 여러 개여도
 * 넣기 한 번 + "어디까지" 값마다 한 번(보통 오늘 하나)이라 화면이 느려지지 않게. 넣기가 실패하면 "어디까지"를 안 옮김(다음에 다시 — 겹쳐 넣어도
 * DB가 건너뜀). 돌려주는 rules는 "어디까지"를 옮긴 값(화면의 예정·다음 날짜가 바로 맞게).
 */
export async function generateDueTodos(
  supabase: SupabaseClient,
  rules: TodoRule[],
  today: string
): Promise<{ rules: TodoRule[]; error: string | null }> {
  const plans = rules.map((rule) => ({ rule, plan: generationPlan(rule, today) }));
  // 1순위 반복(113 SQL, 12/4)이면 만드는 할 일도 1순위 — 반복에 1순위 칸이 있을 때만(실행 전엔 할 일 표에도 칸이 없음) 모든 줄에 같은 칸으로
  // (한 번에 넣는 줄들은 칸이 같아야 함 — 빠진 칸은 빈값이 되어 "1순위 아님" 기본값이 안 들어감)
  const withPriority = rules.some((r) => r.priority !== undefined);
  const rows = plans.flatMap(({ rule, plan }) =>
    plan.dates.map((todo_date) => ({
      todo_date,
      content: rule.content,
      rule_id: rule.id,
      ...(withPriority ? { priority: rule.priority === true } : {}),
    }))
  );
  if (rows.length > 0) {
    // 그날 맨 아래로(12/2 할 일 순서 바꾸기) — 만들 날들에 이미 있는 할 일의 순서 칸 다음부터(같은 날 여러 개면 반복 순서대로). 못 읽으면
    // 1부터(순서만 어긋나고 만들기는 그대로).
    const dates = [...new Set(rows.map((r) => r.todo_date))];
    const { data: existing } = await supabase.from("todos").select("todo_date, sort_order").in("todo_date", dates);
    const next = new Map(
      dates.map((d) => [
        d,
        nextSortOrder(((existing ?? []) as { todo_date: string; sort_order: number }[]).filter((t) => t.todo_date === d).map((t) => Number(t.sort_order))),
      ])
    );
    const ordered = rows.map((r) => {
      const sortOrder = next.get(r.todo_date) ?? 1;
      next.set(r.todo_date, sortOrder + 1);
      return { ...r, sort_order: sortOrder };
    });
    const { error } = await supabase.from("todos").upsert(ordered, { onConflict: "rule_id,todo_date", ignoreDuplicates: true });
    if (error) return { rules, error: error.message };
  }
  const byUntil = new Map<string, string[]>();
  for (const { rule, plan } of plans) if (plan.until) byUntil.set(plan.until, [...(byUntil.get(plan.until) ?? []), rule.id]);
  const moved = new Map<string, string>();
  const withMoved = () =>
    rules.map((r) => {
      const until = moved.get(r.id);
      return until ? { ...r, generated_until: until } : r;
    });
  for (const [until, ids] of byUntil) {
    const { error } = await supabase.from("todo_rules").update({ generated_until: until }).in("id", ids);
    if (error) return { rules: withMoved(), error: error.message };
    for (const id of ids) moved.set(id, until);
  }
  return { rules: withMoved(), error: null };
}

/**
 * 열 때 한 번에 — 반복을 불러오고(관리자·직원이면) 오늘까지 몫을 만듦. rules가 null이면 반복 칸·예정을 숨김(112 실행 전이면 error도 없음, 못
 * 불러왔으면 error). 할 일 목록은 이것 다음에 불러올 것(방금 만든 오늘 몫이 보이게). 대시보드·할 일 탭이 열리는 중에 부르므로 던지지 않음.
 */
export async function loadRulesAndGenerate(
  supabase: SupabaseClient,
  { today, canEdit }: { today: string; canEdit: boolean }
): Promise<{ rules: TodoRule[] | null; error: string | null }> {
  try {
    const loaded = await loadTodoRules(supabase);
    if (loaded.missing) return { rules: null, error: null };
    if (loaded.error) return { rules: null, error: `반복 할 일을 불러오지 못했습니다: ${loaded.error}` };
    if (!canEdit || loaded.rules.length === 0) return { rules: loaded.rules, error: null };
    const generated = await generateDueTodos(supabase, loaded.rules, today);
    return { rules: generated.rules, error: generated.error ? `반복 할 일을 만들지 못했습니다: ${generated.error}` : null };
  } catch (e) {
    return { rules: null, error: `반복 할 일을 불러오지 못했습니다: ${e instanceof Error ? e.message : String(e)}` };
  }
}
