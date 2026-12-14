import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchAllRows } from "@/lib/supabaseFetchAll";

// 117 SQL(거래 출장비 칸)을 실행했는지 — 실행 전엔 출장비 체크·칸·일괄 변경·평균을 숨기고 저장에도 넣지 않음(넣으면 "칸 없음" 오류).
// 칸을 한 줄 읽어 봄. 다른 오류(연결 등)도 숨김 쪽으로(저장이 깨지지 않게).
export async function tripExpenseReady(supabase: SupabaseClient): Promise<boolean> {
  const { error } = await supabase.from("transactions").select("is_trip_expense").limit(1);
  return !error;
}

export type TripExpenseRow = {
  id: string;
  trans_date: string;
  type: string;
  purchase_amount: number;
  purchase_vat: number;
  is_trip_expense: boolean;
};

/** 그 해 출장비로 체크한 거래(거래일 기준 — 외상 미정산 포함) — 보고서 출장 현황 합계·평균. 117 전(칸 없음)·오류면 ready=false. */
export async function loadTripExpenseRows(supabase: SupabaseClient, year: number): Promise<{ ready: boolean; rows: TripExpenseRow[] }> {
  try {
    const rows = await fetchAllRows<TripExpenseRow>((from, to) =>
      supabase
        .from("transactions")
        .select("id, trans_date, type, purchase_amount, purchase_vat, is_trip_expense")
        .eq("is_trip_expense", true)
        .gte("trans_date", `${year}-01-01`)
        .lte("trans_date", `${year}-12-31`)
        .order("id", { ascending: true })
        .range(from, to)
    );
    return { ready: true, rows };
  } catch {
    return { ready: false, rows: [] };
  }
}
