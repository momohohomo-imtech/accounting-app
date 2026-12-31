import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import {
  createBankAccountRecord,
  updateBankAccountRecord,
  deleteBankAccountRecord,
} from "@/lib/actions/bank";
import type { FieldConfig } from "@/components/crud/types";
import { formatWon } from "@/lib/format";
import { BankTransactionTable } from "@/components/BankTransactionTable";
import { BankTransactionFilter } from "@/components/BankTransactionFilter";
import { BankAccountsPopup } from "@/components/BankAccountsPopup";
import { BankAccountMemo } from "@/components/BankAccountMemo";
import { BankEntryPopup } from "@/components/BankEntryPopup";
import { fetchAllRows, fetchAllData } from "@/lib/supabaseFetchAll";
import { nowKst } from "@/lib/kstDate";
import { stickyHeadWrapClass } from "@/components/ui/Table";
import { BankBalanceCheckPopup } from "@/components/BankBalanceCheckPopup";
import { balanceAsOf, loadBalanceChecks, reconcileChecks, type BalanceCheck } from "@/lib/bankReconcile";
import { LedgerSearchBox } from "@/components/LedgerSearchBox";
import { getCurrentRole } from "@/lib/currentRole";
import { applyBankSearch, bankListHref, bankMonthIndex, bankScopeLabel, bankSummary } from "@/lib/bankSearch";

const accountFields: FieldConfig[] = [
  { name: "bank_name", label: "은행명", required: true },
  { name: "nickname", label: "별칭" },
  { name: "account_number", label: "계좌번호" },
  { name: "opening_balance", label: "시작 잔액", type: "number", format: "won" },
  { name: "sort_order", label: "정렬순서", type: "number" },
];

export default async function BankPage({
  searchParams,
}: {
  searchParams: Promise<{
    year?: string;
    period?: string;
    deposit?: string;
    withdrawal?: string;
    excludeAccounts?: string;
    q?: string;
    flag?: string;
  }>;
}) {
  const { year, period, deposit, withdrawal, excludeAccounts, q, flag } = await searchParams;
  const [supabase, role] = await Promise.all([createClient(), getCurrentRole()]);
  // 세무사 계정은 12/31부터 이 화면에 못 들어옴(사용자 요청 "은행거래 막아줘요" — 미들웨어가 돌려보내고 121 SQL이 DB 읽기도 막음).
  // 12/10~12/30엔 보기·검색만 열었던 자리 — 혹시 들어와도 등록·수정·삭제·계좌 관리·통장 메모·잔액 맞추기는 숨기게 분기는 남겨 둠.
  const readOnly = role === "tax_agent";
  const { year: currentYear, month: currentMonth, day: currentDay } = nowKst();
  // 연도 "all" = 모든 해(12/10 은행 거래 검색 — 이름·금액을 해와 상관없이 찾을 때). 그때 기간은 전체.
  const allYears = year === "all";
  const parsedYear = Number(year);
  const selectedYear: number | "all" = allYears
    ? "all"
    : year && Number.isInteger(parsedYear) && parsedYear >= 2000 && parsedYear <= 2100
      ? parsedYear
      : currentYear;
  // period 파라미터가 아예 없으면(맨 처음 들어왔을 때) 이번 달을 기본값으로 —
  // "전체 기간"을 직접 고른 경우엔 "all"이 명시적으로 붙어있어서 이 기본값과 구분된다.
  const selectedPeriod = allYears ? "all" : (period ?? String(currentMonth));
  // 글자·금액 검색(?q=, 12/10) — 고른 연도·기간·입출금·계좌 안에서(lib/bankSearch.ts)
  const searchText = (q ?? "").trim().slice(0, 100);
  const showDeposit = deposit !== "0";
  const showWithdrawal = withdrawal !== "0";
  const excludedAccountIds = excludeAccounts ? excludeAccounts.split(",").filter(Boolean) : [];

  const pad = (n: number) => String(n).padStart(2, "0");
  // 연도 "전체"면 날짜로 거르지 않음(null)
  let range: { start: string; end: string } | null = null;
  if (selectedYear !== "all") {
    range = { start: `${selectedYear}-01-01`, end: `${selectedYear}-12-31` };
    if (selectedPeriod.startsWith("q")) {
      const quarter = Number(selectedPeriod.slice(1));
      const startMonth = (quarter - 1) * 3 + 1;
      const endMonth = startMonth + 2;
      const lastDay = new Date(selectedYear, endMonth, 0).getDate();
      range = { start: `${selectedYear}-${pad(startMonth)}-01`, end: `${selectedYear}-${pad(endMonth)}-${pad(lastDay)}` };
    } else if (selectedPeriod && selectedPeriod !== "all") {
      const m = Number(selectedPeriod);
      const lastDay = new Date(selectedYear, m, 0).getDate();
      range = { start: `${selectedYear}-${pad(m)}-01`, end: `${selectedYear}-${pad(m)}-${pad(lastDay)}` };
    }
  }

  const { data: accounts } = await supabase
    .from("bank_accounts")
    .select("*")
    .order("sort_order")
    .order("created_at", { ascending: false });

  const excludedSet = new Set(excludedAccountIds);
  const includedAccountIds = (accounts ?? []).filter((a) => !excludedSet.has(a.id)).map((a) => a.id);

  type BankTxRow = {
    id: string;
    bank_account_id: string;
    trans_date: string;
    created_at?: string | null;
    direction: string;
    description: string | null;
    amount: number;
    matched_client_id: string | null;
    matched_client_name_raw: string | null;
    transfer_group_id: string | null;
    promoted_transaction_id: string | null;
    // 체크 표시(118 SQL — 실행 전엔 칸 없음)
    flagged?: boolean | null;
    bank_accounts?: { nickname: string | null; bank_name: string } | null;
    clients?: { name: string } | null;
  };

  const [{ data: clients }, periodTransactions, allTx, { data: firstTx }, { data: rawNames }, balanceChecks] = await Promise.all([
    fetchAllData((from, to) => supabase.from("clients").select("id, name").order("name").order("id").range(from, to)),
    fetchAllRows<BankTxRow>((from, to) => {
      let query = supabase
        .from("bank_transactions")
        .select("*, bank_accounts(nickname, bank_name), clients(name)")
        // 같은 날짜 안은 나중에 등록한 것이 위(lib/entryOrder.ts)
        .order("trans_date", { ascending: false })
        .order("created_at", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to);
      if (range) query = query.gte("trans_date", range.start).lte("trans_date", range.end);
      // 둘 다 체크(전체) 또는 둘 다 해제(빈 결과 방지)면 필터 안 걸고, 하나만 체크됐을 때만 그 방향으로 좁힌다.
      if (showDeposit !== showWithdrawal) query = query.eq("direction", showDeposit ? "입금" : "출금");
      if (excludedSet.size > 0) query = query.in("bank_account_id", includedAccountIds);
      return query;
    }),
    // 계좌 잔액(시작 잔액 + 입금 − 출금) — 거래일은 잔액 맞추기(그 날까지의 잔액)에 씀.
    fetchAllRows<{ bank_account_id: string; trans_date: string; direction: string; amount: number }>((from, to) =>
      supabase
        .from("bank_transactions")
        .select("bank_account_id, trans_date, direction, amount")
        .order("id", { ascending: true })
        .range(from, to)
    ),
    supabase.from("bank_transactions").select("trans_date").order("trans_date", { ascending: true }).limit(1),
    fetchAllRows<{ matched_client_name_raw: string | null }>((from, to) =>
      supabase
        .from("bank_transactions")
        .select("matched_client_name_raw")
        .not("matched_client_name_raw", "is", null)
        .order("id", { ascending: true })
        .range(from, to)
    ).then((data) => ({ data })),
    // 통장 잔액 확인 기록(097 SQL) — 실행 전이면 잔액 맞추기를 숨김.
    loadBalanceChecks((from, to) =>
      supabase
        .from("bank_balance_checks")
        .select("id, bank_account_id, check_date, actual_balance, memo")
        .order("check_date", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to)
        .then(({ data, error }) => ({ data: data as BalanceCheck[] | null, error }))
    ),
  ]);
  const todayKey = `${currentYear}-${pad(currentMonth)}-${pad(currentDay)}`;
  const checksByAccount = balanceChecks.ready
    ? reconcileChecks(
        (accounts ?? []).map((a) => ({ id: a.id, opening_balance: a.opening_balance })),
        allTx,
        balanceChecks.checks
      )
    : null;

  // 자동완성 목록 = 등록된 거래처 이름 + 예전에 수기로 직접 입력했던 이름들(등록 안 된 것 포함).
  const nameSuggestions = Array.from(
    new Set([
      ...(clients ?? []).map((c) => c.name),
      ...(rawNames ?? []).map((r) => r.matched_client_name_raw).filter((n): n is string => Boolean(n)),
    ])
  ).sort((a, b) => a.localeCompare(b));

  const firstYear = Math.min(
    firstTx?.[0]?.trans_date ? Number(firstTx[0].trans_date.slice(0, 4)) : currentYear,
    currentYear
  );
  const years = Array.from({ length: currentYear - firstYear + 1 }, (_, i) => currentYear - i);
  if (selectedYear !== "all" && !years.includes(selectedYear)) years.unshift(selectedYear);
  years.sort((a, b) => b - a);

  // 검색(?q=)으로 거른 거래 + 그 건수·입출금 합계·연·월별 색인(두 달 이상일 때)
  // 체크 표시(118 SQL, 12/14) — 불러온 거래에 칸이 있거나(거래가 없으면) 칸을 한 줄 읽어 봄
  const flagReady =
    periodTransactions.length > 0
      ? "flagged" in periodTransactions[0]
      : !(await supabase.from("bank_transactions").select("flagged").limit(1)).error;
  const flaggedOnly = flagReady && flag === "1";
  const searched = applyBankSearch(periodTransactions, searchText);
  const flaggedCount = flagReady ? searched.filter((t) => t.flagged).length : 0;
  const transactions = flaggedOnly ? searched.filter((t) => t.flagged) : searched;
  const summary = bankSummary(transactions);
  const monthIndex = bankMonthIndex(transactions);
  const listParams = {
    year: selectedYear,
    period: selectedPeriod,
    deposit: showDeposit,
    withdrawal: showWithdrawal,
    excludedAccountIds,
    q: searchText,
    flaggedOnly,
  };

  const balanceByAccount = new Map<string, number>();
  for (const a of accounts ?? []) balanceByAccount.set(a.id, a.opening_balance ?? 0);
  for (const t of allTx) {
    const delta = t.direction === "입금" ? t.amount : -t.amount;
    balanceByAccount.set(t.bank_account_id, (balanceByAccount.get(t.bank_account_id) ?? 0) + delta);
  }
  const totalBalance = Array.from(balanceByAccount.values()).reduce((s, v) => s + v, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h1 className="text-2xl font-bold text-slate-900">은행 거래내역</h1>
          <p className="text-sm text-slate-500">
            총 잔액 합계{" "}
            <span className={`tabular-nums text-base font-bold ${totalBalance < 0 ? "text-red-600" : "text-slate-900"}`}>
              {formatWon(totalBalance)}
            </span>
          </p>
        </div>
        {!readOnly && (
          <BankAccountsPopup
            fields={accountFields}
            accounts={accounts ?? []}
            createAction={createBankAccountRecord}
            updateAction={updateBankAccountRecord}
            deleteAction={deleteBankAccountRecord}
          />
        )}
      </div>

      {(accounts ?? []).length > 0 && (
        <div className="flex flex-wrap gap-4">
          {(accounts ?? []).map((a) => {
            const balance = balanceByAccount.get(a.id) ?? 0;
            return (
              <div key={a.id} className="min-w-[180px] flex-1 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <p className="text-sm text-slate-500">{a.nickname ?? a.bank_name}</p>
                <p className={`mt-2 tabular-nums text-2xl font-bold ${balance < 0 ? "text-red-600" : "text-slate-900"}`}>
                  {formatWon(balance)}
                </p>
                {readOnly && a.account_number && <p className="mt-1 text-xs text-slate-400">{a.account_number}</p>}
                {!readOnly && checksByAccount && (
                  <BankBalanceCheckPopup
                    accountId={a.id}
                    accountName={a.nickname ?? a.bank_name}
                    appBalanceToday={balanceAsOf(a.opening_balance, allTx, a.id, todayKey)}
                    today={todayKey}
                    rows={checksByAccount.get(a.id) ?? []}
                  />
                )}
                {!readOnly && (
                  <BankAccountMemo accountId={a.id} initialMemo={a.memo ?? ""} label={`${a.nickname ?? a.bank_name} 통장 메모`} />
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-900">거래내역</h2>
          <div className="flex flex-wrap items-center gap-2">
            <BankTransactionFilter
              years={years}
              selectedYear={selectedYear}
              selectedPeriod={selectedPeriod}
              showDeposit={showDeposit}
              showWithdrawal={showWithdrawal}
              accounts={(accounts ?? []).map((a) => ({ id: a.id, name: a.nickname ?? a.bank_name }))}
              excludedAccountIds={excludedAccountIds}
              query={searchText}
              flaggedOnly={flaggedOnly}
            />
            {!readOnly && (
              <BankEntryPopup
                accounts={(accounts ?? []).map((a) => ({ id: a.id, name: a.nickname ?? a.bank_name }))}
                clients={clients ?? []}
                nameSuggestions={nameSuggestions}
              />
            )}
          </div>
        </div>

        {/* 검색(12/10 — 매입매출장과 같은 칸, 내용·거래처 글자·금액) + 지금 보는 거래의 건수·입출금 합계 + 연·월별 색인 */}
        <div className="mt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 print:hidden">
            <LedgerSearchBox
              key={searchText}
              initial={searchText}
              basePath="/bank"
              label="은행 거래 검색"
              placeholder="내용·거래처·금액"
              hint="띄어 쓴 낱말은 모두 들어 있는 거래 · 금액은 150,000 · 15만 · 10만~20만처럼"
            />
            <span className="text-xs text-slate-400">금액은 150,000 · 15만 · 10만~20만처럼</span>
          </div>
          <p className="text-sm text-slate-600">
            <span className="font-medium text-slate-700">{bankScopeLabel(selectedYear, selectedPeriod)}</span>
            {searchText && <> · &ldquo;{searchText}&rdquo; 검색</>}
            {" · "}
            <span className="whitespace-nowrap font-semibold text-slate-900">{summary.count}건</span>
            {" · 입금 "}
            <span className="whitespace-nowrap tabular-nums font-semibold text-brand-dark">{formatWon(summary.deposit)}</span>
            {" · 출금 "}
            <span className="whitespace-nowrap tabular-nums font-semibold text-orange-700">{formatWon(summary.withdrawal)}</span>
            {summary.transfers > 0 && (
              <span className="text-xs text-slate-400"> (계좌 간 이체 {summary.transfers}건 포함)</span>
            )}
            {flagReady && (flaggedCount > 0 || flaggedOnly) && (
              <Link
                href={bankListHref({ ...listParams, flaggedOnly: !flaggedOnly })}
                scroll={false}
                className={`ml-2 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold print:hidden ${
                  flaggedOnly ? "bg-red-600 text-white" : "border border-red-300 text-red-700 hover:bg-red-50"
                }`}
                title="체크한(빨간) 거래만 보기 — 다시 누르면 전체"
              >
                {flaggedOnly ? `체크한 것만 보는 중 ${flaggedCount}건 · 전체 보기` : `체크 ${flaggedCount}건만 보기`}
              </Link>
            )}
            {searchText && selectedYear !== "all" && (
              <Link
                href={bankListHref({ ...listParams, year: "all" })}
                scroll={false}
                className="ml-2 whitespace-nowrap text-xs font-medium text-brand-dark underline-offset-2 hover:underline print:hidden"
              >
                모든 연도에서 찾기 →
              </Link>
            )}
          </p>
          {monthIndex.length > 0 && (
            <nav aria-label="연·월별 색인" className="flex flex-col gap-1 text-xs print:hidden">
              {monthIndex.map((y) => (
                <div key={y.year} className="flex flex-wrap items-center gap-1">
                  <Link
                    href={bankListHref({ ...listParams, year: y.year, period: "all" })}
                    scroll={false}
                    className="mr-1 whitespace-nowrap font-semibold text-slate-700 hover:underline"
                  >
                    {y.year}년 <span className="font-normal text-slate-400">{y.count}건</span>
                  </Link>
                  {y.months.map((m) => (
                    <Link
                      key={m.month}
                      href={bankListHref({ ...listParams, year: y.year, period: String(m.month) })}
                      scroll={false}
                      className="whitespace-nowrap rounded-full border border-slate-200 px-2 py-0.5 text-slate-600 hover:border-brand hover:text-brand-dark"
                    >
                      {m.month}월 <span className="text-slate-400">{m.count}</span>
                    </Link>
                  ))}
                </div>
              ))}
            </nav>
          )}
        </div>

        <div className={`mt-3 ${stickyHeadWrapClass}`}>
          <BankTransactionTable
            transactions={transactions}
            accounts={(accounts ?? []).map((a) => ({ id: a.id, name: a.nickname ?? a.bank_name }))}
            clients={clients ?? []}
            nameSuggestions={nameSuggestions}
            query={searchText}
            showYear={selectedYear === "all"}
            readOnly={readOnly}
            flagReady={flagReady}
          />
        </div>
      </div>
    </div>
  );
}
