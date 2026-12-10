import Image from "next/image";
import { getCurrentRole, getCurrentUser } from "@/lib/currentRole";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/lib/actions/auth";
import { SidebarNav, MobileNav } from "@/components/AppNav";
import { IdleLogout } from "@/components/IdleLogout";
import { ConfirmProvider } from "@/components/ConfirmProvider";
import { GlobalPendingProvider } from "@/components/GlobalPendingProvider";
import { UnsavedChangesProvider } from "@/components/UnsavedChangesProvider";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [user, role] = await Promise.all([getCurrentUser(), getCurrentRole()]);
  // 세무사 계정의 은행 거래내역 메뉴는 115 SQL(읽기 권한)을 실행해 계좌가 보일 때만(12/10) — 실행 전엔 RLS가 빈 목록을 줌
  let taxAgentBank = false;
  if (role === "tax_agent") {
    const supabase = await createClient();
    const { data } = await supabase.from("bank_accounts").select("id").limit(1);
    taxAgentBank = (data?.length ?? 0) > 0;
  }

  return (
    <ConfirmProvider>
    <GlobalPendingProvider>
    <UnsavedChangesProvider>
    <div className="app-backdrop flex min-h-screen bg-slate-50 print:bg-white">
      <IdleLogout />
      <aside className="brand-sidebar hidden w-60 shrink-0 bg-brand-navy md:sticky md:top-0 md:flex md:h-screen md:flex-col print:hidden">
        <div className="flex items-center gap-3 px-6 pb-2 pt-7">
          <Image src="/logo-icon.png" alt="" width={32} height={32} className="rounded-lg shadow-md shadow-black/30 ring-1 ring-white/10" />
          <div className="leading-tight">
            <p className="text-[15px] font-semibold tracking-tight text-white">IM테크</p>
            <p className="mt-0.5 text-xs text-white/50">회계 관리 시스템</p>
          </div>
        </div>
        <SidebarNav role={role} taxAgentBank={taxAgentBank} />
        {/* data-leave-guard: 작성 중인 메모가 있으면 로그아웃 전에 저장할지 물어봄(UnsavedChangesProvider) */}
        <form action={signOut} data-leave-guard="" className="border-t border-white/[0.08] px-6 py-4">
          <p className="flex items-center gap-1.5 truncate text-xs text-white/50">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-brand-green shadow-[0_0_0_3px_rgb(14_159_110/0.2)]" aria-hidden />
            <span className="truncate">{user?.email}</span>
          </p>
          <button className="mt-1 text-xs text-white/60 transition-colors hover:text-white">로그아웃</button>
        </form>
      </aside>

      {/* min-w-0: 없으면 넓은 표(min-w-[600px] 등)가 본문 폭을 밀어 휴대폰에서 페이지 전체가 옆으로
          늘어나고, 하단 탭이 화면 밖으로 밀려남. 넓은 표는 각자의 가로 스크롤 안에서만 넘치게 한다.
          overflow-x-clip: 그래도 어딘가 넘치는 게 있으면 페이지 전체가 옆으로 늘어나는 대신 잘리게(최후 방어).
          relative: absolute 요소(sr-only 글자 등)는 가장 가까운 position 조상 기준이라, 이게 없으면 위의
          clip을 빠져나가 페이지를 넓힘(휴대폰에서 페이지 전체가 축소되고 오른쪽이 비어 보임). */}
      <div className="relative flex min-w-0 flex-1 flex-col overflow-x-clip">
        <header className="brand-topbar flex items-center justify-between gap-2 bg-brand-navy px-4 py-3 md:hidden print:hidden">
          <div className="flex items-center gap-2">
            <Image src="/logo-icon.png" alt="" width={22} height={22} className="rounded-md" />
            <p className="text-sm font-bold text-white">IM테크 회계 관리 시스템</p>
          </div>
          <form action={signOut} data-leave-guard="">
            <button className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs text-white/60 transition-colors hover:bg-white/10 hover:text-white">
              로그아웃
            </button>
          </form>
        </header>
        {/* pb-24: 휴대폰 하단 탭에 내용이 가리지 않게. 인쇄 폭(A4 ≈ 718px)도 md 미만이라 인쇄 땐 원래 여백으로. */}
        {role === "viewer" && (
          <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-800 print:hidden">
            조회 전용 계정이에요 — 보기만 가능하고 저장·수정·삭제는 되지 않아요.
          </p>
        )}
        <main className="flex-1 p-4 pb-24 md:p-8 print:pb-4">{children}</main>
        <MobileNav role={role} taxAgentBank={taxAgentBank} />
      </div>
    </div>
    </UnsavedChangesProvider>
    </GlobalPendingProvider>
    </ConfirmProvider>
  );
}
