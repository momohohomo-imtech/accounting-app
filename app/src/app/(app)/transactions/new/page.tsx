import { createClient } from "@/lib/supabase/server";
import { fetchAllRawClientNames, fetchAllData } from "@/lib/supabaseFetchAll";
import { one } from "@/lib/relations";
import { TransactionForm } from "@/components/TransactionForm";
import { createTransactionRecord } from "@/lib/actions/transactions";
import { paymentGroupReady } from "@/lib/paymentGroup";
import { tripExpenseReady } from "@/lib/tripExpenseLoad";

export default async function NewTransactionPage() {
  const supabase = await createClient();
  const [
    { data: clients },
    { data: sites },
    { data: projects },
    { data: paymentMethods },
    { data: expenseCategories },
    { data: rawClientRows },
    groupingReady,
    tripReady,
  ] =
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
      fetchAllRawClientNames(supabase),
      paymentGroupReady(supabase),
      tripExpenseReady(supabase),
    ]);

  const siteOptions = (sites ?? []).map((s) => ({
    id: s.id,
    name: s.name,
    client_name: (one(s.clients) as { name: string } | undefined)?.name ?? null,
  }));
  const rawClientNames = Array.from(
    new Set((rawClientRows ?? []).map((r) => r.client_name_raw).filter((n): n is string => Boolean(n)))
  );

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">매입매출 등록</h1>
      <TransactionForm
        clients={clients ?? []}
        rawClientNames={rawClientNames}
        sites={siteOptions}
        projects={projects ?? []}
        paymentMethods={paymentMethods ?? []}
        expenseCategories={expenseCategories ?? []}
        groupingReady={groupingReady}
        tripReady={tripReady}
        action={createTransactionRecord}
      />
    </div>
  );
}
