import { cookies } from "next/headers";
import { getCurrentRole, getCurrentUser } from "@/lib/currentRole";
import { createClient } from "@/lib/supabase/server";
import { CollapsibleSection } from "@/components/CollapsibleSection";
import { PushDeviceCard, PushKeySetup, PushSendPanel, StartPagePicker } from "@/components/AppSettings";
import { START_PAGE_COOKIE, isStartPageKey, startPageOptions } from "@/lib/startPage";
import { loadPushPanel } from "@/lib/pushLoad";

// 앱 설정(12/12 사용자 요청): 시작 화면 고르기(이 기기) · 휴대폰 앱 설치 안내 · 이 기기 알림 받기 · 관리자 알림 키·알림 보내기.
export default async function AppSettingsPage() {
  const [user, role, cookieStore] = await Promise.all([getCurrentUser(), getCurrentRole(), cookies()]);
  let taxAgentBank = false;
  if (role === "tax_agent") {
    const supabase = await createClient();
    const { data } = await supabase.from("bank_accounts").select("id").limit(1);
    taxAgentBank = (data?.length ?? 0) > 0;
  }
  const options = startPageOptions(role, taxAgentBank);
  const saved = cookieStore.get(START_PAGE_COOKIE)?.value;
  const current = isStartPageKey(saved) && options.some((o) => o.key === saved) ? saved : null;
  const isAdmin = role === "admin";
  const push = user ? await loadPushPanel(user.id, isAdmin) : null;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">앱 설정</h1>

      <CollapsibleSection title="시작 화면" defaultOpen>
        <StartPagePicker options={options} current={current} />
      </CollapsibleSection>

      <CollapsibleSection title="휴대폰에 앱으로 설치">
        <div className="space-y-2 text-sm text-slate-600">
          <p>
            <b>안드로이드(크롬):</b> 이 사이트를 열고 오른쪽 위 ⋮ → &ldquo;홈 화면에 추가&rdquo; 또는 &ldquo;앱 설치&rdquo;.
          </p>
          <p>
            <b>아이폰(사파리):</b> 아래쪽 공유(□↑) → &ldquo;홈 화면에 추가&rdquo;.
          </p>
          <p className="text-xs text-slate-500">
            설치해도 로그인·30분 자동 로그아웃·볼 수 있는 화면은 똑같습니다. 앱을 고치면 설치한 폰에도 바로 반영됩니다.
          </p>
        </div>
      </CollapsibleSection>

      {push && (
        <CollapsibleSection title="휴대폰 알림" defaultOpen>
          <div className="space-y-4">
            {isAdmin && !push.ready && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
                알림을 쓰려면 Supabase SQL Editor에서 <b>supabase/116_push_subscriptions.sql</b>을 한 번 실행해 주세요(새 표만 만들고 기존 자료는 그대로).
              </p>
            )}
            {isAdmin && push.ready && <PushKeySetup keyState={push.keyState} />}
            {push.error && <p className="text-sm text-red-600">{push.error}</p>}
            <PushDeviceCard ready={push.ready} publicKey={push.publicKey} myEndpoints={push.myEndpoints} morningTodo={role === "admin"} />
          </div>
        </CollapsibleSection>
      )}

      {push && isAdmin && push.ready && push.accounts && (
        <CollapsibleSection title="알림 보내기" defaultOpen>
          <PushSendPanel accounts={push.accounts} canSend={push.keyState === "ok"} />
        </CollapsibleSection>
      )}
    </div>
  );
}
