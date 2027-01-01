"use server";

import { createClient } from "@/lib/supabase/server";
import { nowKst } from "@/lib/kstDate";
import { rawClientNameSince } from "@/lib/supabaseFetchAll";
import { clientItemSuggestions, type ClientItemRow, type ClientItemSuggestion } from "@/lib/clientItemHistory";
import type { LastCategoryByType } from "@/lib/autoCategory";

// 거래 등록 "품목" 칸의 고르기 목록 — 고른 거래처(등록된 거래처, 없으면 직접 입력한 이름 그대로)의 예전 품목만(11/26 사용자 요청).
// 조회만 하는 동작이라 처리 중 표시 없이 부름. 최근 3년(직접 입력 거래처명 자동완성과 같은 기간)·최근 500줄까지만 — 해마다 읽는 양이
// 끝없이 늘지 않게, 고르기 목록은 최근 품목이면 충분.
// 같은 거래처의 구분별(매입·매출) 가장 최근 거래 카테고리도 같이(1/1 카테고리 자동 선택 — lib/autoCategory.ts, 같은 3년, 카테고리가 빈 거래는
// 건너뜀). 못 읽으면 그 구분은 없음(null)으로 — 자동 선택은 거들 뿐.
const HISTORY_ROWS = 500;

export async function loadClientItemHistory(input: {
  clientId?: string | null;
  clientName?: string | null;
}): Promise<{ items: ClientItemSuggestion[]; lastCategory?: LastCategoryByType; error?: string }> {
  const clientId = (input.clientId ?? "").trim();
  const clientName = (input.clientName ?? "").trim();
  if (!clientId && !clientName) return { items: [] };
  const supabase = await createClient();
  const since = rawClientNameSince(nowKst());
  let q = supabase
    .from("transactions")
    .select("item_name, trans_date, created_at, unit_price")
    .not("item_name", "is", null)
    .gte("trans_date", since)
    .order("trans_date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .limit(HISTORY_ROWS);
  q = clientId ? q.eq("client_id", clientId) : q.eq("client_name_raw", clientName);

  const lastCategoryOf = async (type: "매입" | "매출"): Promise<string | null> => {
    let c = supabase
      .from("transactions")
      .select("category_id")
      .eq("type", type)
      .not("category_id", "is", null)
      .gte("trans_date", since)
      .order("trans_date", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: true })
      .limit(1);
    c = clientId ? c.eq("client_id", clientId) : c.eq("client_name_raw", clientName);
    const { data, error } = await c;
    if (error) return null;
    const id = (data?.[0] as { category_id?: string | null } | undefined)?.category_id;
    return id ?? null;
  };

  const [{ data, error }, buy, sell] = await Promise.all([q, lastCategoryOf("매입"), lastCategoryOf("매출")]);
  const lastCategory = { 매입: buy, 매출: sell };
  if (error) return { items: [], lastCategory, error: error.message };
  return { items: clientItemSuggestions((data ?? []) as ClientItemRow[]), lastCategory };
}
