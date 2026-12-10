// 공구명세서 합쳐서 새로 작성(12/10 사용자 요청 "2개 이상의 공구명세서를 한 개로 합산 — 기존 건 그대로 두고 새로 한 개", 사용자 결정 "추천대로").
// 이력 표에서 고른 명세서들(?mergeFrom=id,id)의 품목을 합쳐 새 명세서 작성 칸에 채움 — 저장해야 새로 생기고, 원래 명세서는 안 바뀜(DB 변경 없음).
//  - 같은 공구(공구 마스터 = tool_id)는 한 줄, 직접 적은 공구는 [ ] 밖 이름이 같으면 한 줄
//  - 수량은 더함(둘 다 숫자면 합, 글자가 섞이면 " + "로 이어 적음), 반입반출증 표시는 하나라도 켜져 있으면 켬
//  - 이름의 [ ] 메모가 다르면 한 줄로 합치고 메모를 " · "로 이어 붙임("스패너 [13·17mm]" + "스패너 [19mm]" → "스패너 [13·17mm · 19mm]")
//  - 제목 = "첫 명세서 제목 외 N건 합산", 프로젝트·출장일·조공 인원 = 첫 명세서 것(고칠 수 있음), 메모 = 명세서마다 "[제목] 메모"로 이어 붙임
// 검사: toolChecklistMerge.test.ts
import { splitToolNameNote } from "@/lib/toolNameNote";

export type MergeItem = { tool_id: string | null; tool_name: string; quantity: string; for_access_pass: boolean };

/** 수량 합치기 — 둘 다 정수 글자면 더하고, 아니면 빈칸을 뺀 나머지를 " + "로 */
export function addQuantities(a: string, b: string): string {
  const x = (a ?? "").trim();
  const y = (b ?? "").trim();
  if (!x) return y;
  if (!y) return x;
  if (/^\d+$/.test(x) && /^\d+$/.test(y)) return String(Number(x) + Number(y));
  return `${x} + ${y}`;
}

/** 같은 공구의 이름들을 하나로 — [ ] 메모가 없으면 첫 이름 그대로, 있으면 첫 이름의 괄호 밖 이름 + 메모를 겹치지 않게 이어 붙임 */
export function mergeToolNames(names: string[]): string {
  const first = (names[0] ?? "").trim();
  const notes: string[] = [];
  for (const n of names) for (const note of splitToolNameNote(n).notes) if (!notes.includes(note)) notes.push(note);
  if (notes.length === 0) return first;
  return `${splitToolNameNote(first).printName} [${notes.join(" · ")}]`;
}

/** 명세서들의 품목 합치기(수량이 빈 줄은 빼고) — 순서는 처음 나온 순서 */
export function mergeChecklistItems(lists: MergeItem[][]): MergeItem[] {
  const groups = new Map<string, { names: string[]; item: MergeItem }>();
  for (const list of lists) {
    for (const it of list) {
      const qty = String(it.quantity ?? "").trim();
      if (!qty) continue;
      const key = it.tool_id ? `tool:${it.tool_id}` : `name:${splitToolNameNote(it.tool_name).printName}`;
      const g = groups.get(key);
      if (!g) {
        groups.set(key, { names: [it.tool_name], item: { ...it, quantity: qty, for_access_pass: Boolean(it.for_access_pass) } });
        continue;
      }
      g.names.push(it.tool_name);
      g.item.quantity = addQuantities(g.item.quantity, qty);
      g.item.for_access_pass = g.item.for_access_pass || Boolean(it.for_access_pass);
    }
  }
  return [...groups.values()].map(({ names, item }) => ({ ...item, tool_name: mergeToolNames(names) }));
}

export type MergeSource = { title: string; project_id: string | null; trip_date: string | null; helper_count: number | null; memo: string | null };

/** 합친 명세서의 제목·프로젝트·출장일·조공 인원·메모(첫 명세서 기준, 메모는 이어 붙임) */
export function mergeChecklistHeader(sources: MergeSource[]) {
  const first = sources[0];
  const memo = sources
    .filter((s) => (s.memo ?? "").trim())
    .map((s) => `[${s.title}] ${(s.memo ?? "").trim()}`)
    .join("\n");
  return {
    title: first ? (sources.length > 1 ? `${first.title} 외 ${sources.length - 1}건 합산` : first.title) : "",
    projectId: first?.project_id ?? "",
    tripDate: first?.trip_date ?? "",
    helperCount: first?.helper_count != null ? String(first.helper_count) : "",
    memo,
  };
}

/** 주소의 mergeFrom("id,id,…") → 겹치지 않는 id 목록(최대 20개) */
export function parseMergeIds(value: string | null | undefined): string[] {
  const ids: string[] = [];
  for (const id of (value ?? "").split(",").map((s) => s.trim()).filter(Boolean)) if (!ids.includes(id)) ids.push(id);
  return ids.slice(0, 20);
}
