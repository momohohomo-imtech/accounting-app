import { createClient } from "@/lib/supabase/server";
import { fetchAllRawClientNames, fetchAllData } from "@/lib/supabaseFetchAll";
import { one } from "@/lib/relations";
import { TransactionForm } from "@/components/TransactionForm";
import { updateTransactionRecord } from "@/lib/actions/transactions";
import { EscapeCloseLink } from "@/components/EscapeCloseLink";
import { hasPaymentGroupColumn, loadPaymentGroupForEdit } from "@/lib/paymentGroup";
import { TransactionHistoryList } from "@/components/TransactionHistoryList";

// 거래 수정 팝업 — 매입매출 목록, 외상 관리, 보고서(매입처별 집계) 어디서 열든 공통으로 씀.
export async function TransactionEditPopup({ editTx, redirectTo }: { editTx?: string; redirectTo: string }) {
  if (!editTx) return null;

  const supabase = await createClient();
  const [{ data: clients }, { data: sites }, { data: projects }, { data: paymentMethods }, { data: expenseCategories }, { data: tx }, { data: rawClientRows }] =
    await Promise.all([
      fetchAllData((from, to) =>
        supabase
          .from("clients")
          .select("id, name, default_item_name, default_category_id")
          .order("name")
          .order("id")
          .range(from, to)
      ),
      fetchAllData((from, to) =>
        supabase.from("sites").select("id, name, clients(name)").order("name").order("id").range(from, to)
      ),
      fetchAllData((from, to) =>
        supabase
          .from("projects")
          .select("id, name, site_id, status, year, project_code")
          .order("name")
          .order("id")
          .range(from, to)
      ),
      supabase.from("payment_methods").select("*").order("sort_order"),
      supabase.from("expense_categories").select("*").order("sort_order"),
      supabase.from("transactions").select("*").eq("id", editTx).single(),
      fetchAllRawClientNames(supabase),
    ]);

  if (!tx) return null;
  // 한 결제로 묶인 거래면 묶음 줄을 같이 열어 한꺼번에 수정(092 SQL 실행 전엔 칸이 없어 묶기 기능을 숨김).
  const groupingReady = hasPaymentGroupColumn([tx]);
  // 117 SQL(거래 출장비 칸) — 불러온 거래에 칸이 있으면 실행된 것
  const tripReady = "is_trip_expense" in tx;
  const { group, partOfGroup } = await loadPaymentGroupForEdit(supabase, tx);

  const siteOptions = (sites ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    client_name: (one(s.clients) as { name: string } | undefined)?.name ?? null,
  }));
  const rawClientNames = Array.from(
    new Set((rawClientRows ?? []).map((r) => r.client_name_raw).filter((n): n is string => Boolean(n)))
  );

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-brand-ink/50 p-4 py-10 print:static print:bg-transparent print:p-0">
      <EscapeCloseLink href={redirectTo} />
      {/* max-w-5xl: 등록 화면(/transactions/new)과 비슷한 폭 — 좁으면(2xl) 3칸 배치의 프로젝트 선택칸이 "(주)대…"처럼 잘리고
          "완료 프로젝트 보기"가 세 줄로 접혔음 */}
      <div className="w-full max-w-5xl rounded-2xl bg-white p-6 shadow-xl print:max-w-none print:rounded-none print:shadow-none">
        <h2 className="mb-4 text-lg font-semibold text-slate-900">{group ? `거래 수정 (한 결제 ${group.length}줄)` : "거래 수정"}</h2>
        <TransactionForm
          key={tx.id}
          clients={clients ?? []}
          rawClientNames={rawClientNames}
          sites={siteOptions}
          projects={projects ?? []}
          paymentMethods={paymentMethods ?? []}
          expenseCategories={expenseCategories ?? []}
          initial={tx}
          initialGroup={group}
          partOfGroup={partOfGroup}
          groupingReady={groupingReady}
          tripReady={tripReady}
          action={updateTransactionRecord}
          redirectTo={redirectTo}
          asPopup
        />
        <TransactionHistoryList transactionIds={group ? group.map((t) => t.id) : [tx.id]} />
      </div>
    </div>
  );
}
