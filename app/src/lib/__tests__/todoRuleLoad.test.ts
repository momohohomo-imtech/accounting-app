import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { generateDueTodos, loadRulesAndGenerate } from "@/lib/todoRuleLoad";
import type { TodoRule } from "@/lib/todoRules";

// 반복 할 일 만들기(가짜 자료·가짜 Supabase) — 넣기 한 번 + "어디까지" 값마다 한 번, 넣기가 실패하면 "어디까지"를 안 옮김, 112 전·조회 전용은 안 만듦.

const rule = (extra: Partial<TodoRule>): TodoRule => ({
  id: "r1",
  content: "가짜 반복",
  repeat_kind: "weekly",
  weekdays: [1],
  month_day: null,
  nth: null,
  nth_weekday: null,
  start_date: "2026-11-01",
  end_date: null,
  paused: false,
  generated_until: "2026-11-29",
  created_at: "2026-11-01T00:00:00Z",
  ...extra,
});

type Call = { op: string; table: string; rows?: unknown; options?: unknown; values?: unknown; ids?: string[] };

function fake(
  opts: {
    rules?: TodoRule[];
    selectError?: { code?: string; message: string };
    upsertError?: string;
    updateError?: string;
    /** 만들 날에 이미 있는 할 일(순서 칸) — 새로 만든 반복 할 일은 그 다음 순서(그날 맨 아래) */
    existingTodos?: { todo_date: string; sort_order: number }[];
  } = {}
) {
  const calls: Call[] = [];
  const client = {
    from(table: string) {
      const selectResult = () => Promise.resolve({ data: opts.selectError ? null : (opts.rules ?? []), error: opts.selectError ?? null });
      const ordered = {
        order: () => ({ order: () => selectResult() }),
        in: (_col: string, dates: string[]) =>
          Promise.resolve({ data: (opts.existingTodos ?? []).filter((t) => dates.includes(t.todo_date)), error: null }),
      };
      return {
        select: () => ordered,
        upsert(rows: unknown, options: unknown) {
          calls.push({ op: "upsert", table, rows, options });
          return Promise.resolve({ error: opts.upsertError ? { message: opts.upsertError } : null });
        },
        update(values: unknown) {
          return {
            in(_col: string, ids: string[]) {
              calls.push({ op: "update", table, values, ids });
              return Promise.resolve({ error: opts.updateError ? { message: opts.updateError } : null });
            },
          };
        },
      };
    },
  };
  return { calls, supabase: client as unknown as SupabaseClient };
}

const TODAY = "2026-11-30"; // 월

test("만들기: 반복 여러 개를 넣기 한 번 + 어디까지 한 번으로, 이미 만든 반복은 건드리지 않음", async () => {
  const f = fake();
  const rules = [
    rule({ id: "a", weekdays: [1] }), // 오늘 만들 것
    rule({ id: "b", weekdays: [1, 6], generated_until: "2026-11-27", content: "가짜 둘째" }), // 11/28(토)·오늘
    rule({ id: "c", generated_until: TODAY }), // 이미 만듦
    rule({ id: "d", paused: true, generated_until: "2026-11-20" }), // 일시 중지 — 어디까지만
  ];
  const out = await generateDueTodos(f.supabase, rules, TODAY);
  assert.equal(out.error, null);
  assert.deepEqual(
    f.calls.map((c) => c.op),
    ["upsert", "update"]
  );
  // 순서 칸 = 그날 맨 아래(그날 할 일이 없으면 1부터, 같은 날 여러 개면 반복 순서대로)
  assert.deepEqual(f.calls[0].rows, [
    { todo_date: TODAY, content: "가짜 반복", rule_id: "a", sort_order: 1 },
    { todo_date: "2026-11-28", content: "가짜 둘째", rule_id: "b", sort_order: 1 },
    { todo_date: TODAY, content: "가짜 둘째", rule_id: "b", sort_order: 2 },
  ]);
  assert.deepEqual(f.calls[0].options, { onConflict: "rule_id,todo_date", ignoreDuplicates: true });
  assert.deepEqual(f.calls[1].values, { generated_until: TODAY });
  assert.deepEqual(f.calls[1].ids, ["a", "b", "d"]);
  assert.deepEqual(
    out.rules.map((r) => [r.id, r.generated_until]),
    [["a", TODAY], ["b", TODAY], ["c", TODAY], ["d", TODAY]]
  );
  // 끝나는 날이 지난 반복은 그날까지로 — 값마다 따로
  const g = fake();
  await generateDueTodos(g.supabase, [rule({ id: "a" }), rule({ id: "e", end_date: "2026-11-23", generated_until: "2026-11-20" })], TODAY);
  assert.deepEqual(
    g.calls.filter((c) => c.op === "update").map((c) => [c.values, c.ids]),
    [
      [{ generated_until: TODAY }, ["a"]],
      [{ generated_until: "2026-11-23" }, ["e"]],
    ]
  );
});

test("만들기: 반복 할 일은 그날 이미 있는 할 일(순서를 바꿨거나 미리 넣은 일) 아래로 — 그날 가장 큰 순서 칸 다음부터", async () => {
  const f = fake({
    existingTodos: [
      { todo_date: TODAY, sort_order: 0 },
      { todo_date: TODAY, sort_order: 5 },
      { todo_date: TODAY, sort_order: 2 },
      { todo_date: "2026-12-01", sort_order: 9 }, // 다른 날은 상관없음
    ],
  });
  await generateDueTodos(f.supabase, [rule({ id: "a" }), rule({ id: "b", content: "가짜 둘째" })], TODAY);
  assert.deepEqual(
    (f.calls[0].rows as { rule_id: string; sort_order: number }[]).map((r) => [r.rule_id, r.sort_order]),
    [
      ["a", 6],
      ["b", 7],
    ]
  );
});

test("만들기: 넣기가 실패하면 어디까지를 안 옮김(다음에 다시), 만들 게 없으면 아무것도 안 보냄", async () => {
  const f = fake({ upsertError: "가짜 연결 끊김" });
  const rules = [rule({ id: "a" })];
  const out = await generateDueTodos(f.supabase, rules, TODAY);
  assert.equal(out.error, "가짜 연결 끊김");
  assert.deepEqual(f.calls.map((c) => c.op), ["upsert"]);
  assert.equal(out.rules[0].generated_until, "2026-11-29");
  const idle = fake();
  await generateDueTodos(idle.supabase, [rule({ generated_until: TODAY })], TODAY);
  assert.equal(idle.calls.length, 0);
});

test("열 때: 112 전이면 반복 없음(안내 없음), 조회 전용은 안 만듦, 못 불러오면 안내", async () => {
  const missing = fake({ selectError: { code: "PGRST205", message: "no table" } });
  assert.deepEqual(await loadRulesAndGenerate(missing.supabase, { today: TODAY, canEdit: true }), { rules: null, error: null });
  const viewer = fake({ rules: [rule({ id: "a" })] });
  const v = await loadRulesAndGenerate(viewer.supabase, { today: TODAY, canEdit: false });
  assert.equal(viewer.calls.length, 0);
  assert.deepEqual(v.rules?.map((r) => r.generated_until), ["2026-11-29"]);
  const broken = fake({ selectError: { code: "57014", message: "가짜 시간 초과" } });
  assert.deepEqual(await loadRulesAndGenerate(broken.supabase, { today: TODAY, canEdit: true }), {
    rules: null,
    error: "반복 할 일을 불러오지 못했습니다: 가짜 시간 초과",
  });
  const admin = fake({ rules: [rule({ id: "a" })], updateError: "가짜 저장 실패" });
  const a = await loadRulesAndGenerate(admin.supabase, { today: TODAY, canEdit: true });
  assert.equal(a.error, "반복 할 일을 만들지 못했습니다: 가짜 저장 실패");
  assert.equal(a.rules?.[0].generated_until, "2026-11-29");
});

test("만들기(1순위, 12/4): 1순위 반복이면 만드는 할 일도 1순위 — 113 후엔 모든 줄에 같은 칸, 113 전(반복에 칸 없음)엔 칸을 안 보냄", async () => {
  const f = fake();
  await generateDueTodos(f.supabase, [rule({ id: "a", priority: true }), rule({ id: "b", priority: false, content: "가짜 둘째" })], TODAY);
  assert.deepEqual(
    (f.calls[0].rows as { rule_id: string; priority?: boolean }[]).map((r) => [r.rule_id, r.priority]),
    [
      ["a", true],
      ["b", false],
    ]
  );
  const before = fake();
  await generateDueTodos(before.supabase, [rule({ id: "a" })], TODAY);
  assert.ok(!("priority" in (before.calls[0].rows as Record<string, unknown>[])[0]));
});
