import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { toSessionCookie } from "./sessionCookie";
import { createAdminClient } from "./admin";
import { TAX_AGENT_SUSPEND_DURATION } from "@/lib/taxAgentSuspend";
import { isViewerBlockedApi, isViewerBlockedPage } from "@/lib/viewerAccess";

// 인증 확인마다 Supabase에 네트워크 왕복이 있어서(페이지 이동/새로고침마다 매번),
// 그 요청 하나가 응답 없이 멈추면 이 미들웨어를 거치는 전체 앱이 같이 멈춰버림 —
// 실제로 겪은 증상(클릭도 새로고침도 전혀 반응 없음)의 원인으로 보임. 그렇다고
// 타임아웃 시 "일단 통과"시키면 보안이 뚫리므로, 타임아웃되면 항상 로그인 화면으로
// 돌려보내는 쪽(fail closed)으로만 처리 — 검증 안 된 요청을 통과시키는 일은 없음.
const AUTH_CHECK_TIMEOUT_MS = 8000;

// 정해진 역할 — 이 밖의 계정(public.users 줄이 없거나 다른 글자)은 로그인을 끊음(아래 updateSessionInner).
const KNOWN_ROLES = new Set(["admin", "staff", "tax_agent", "viewer"]);

class AuthCheckTimeoutError extends Error {}

function withTimeout<T>(promise: PromiseLike<T>, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new AuthCheckTimeoutError(label)), AUTH_CHECK_TIMEOUT_MS);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function redirectToLoginOnTimeout(request: NextRequest) {
  const url = request.nextUrl.clone();
  url.pathname = "/login";
  // 문구는 로그인 화면이 코드로 정함(lib/loginError.ts — 주소 글자를 그대로 보여 주지 않음)
  url.searchParams.set("error", "timeout");
  return NextResponse.redirect(url);
}

// 브라우저가 로그인 필요한 화면을 캐시(뒤로가기 캐시 포함)해두면, 유휴 로그아웃
// 시각이 지났거나 창을 닫았다 새로 열었을 때도 서버에 새로 확인하지 않고 예전
// 화면을 그대로 다시 보여줄 수 있음 — 이를 막기 위해 모든 응답에 no-store를 강제.
function withNoStore(response: NextResponse) {
  response.headers.set("Cache-Control", "no-store, no-cache, must-revalidate");
  response.headers.set("Pragma", "no-cache");
  return response;
}

export async function updateSession(request: NextRequest) {
  return withNoStore(await updateSessionInner(request));
}

async function updateSessionInner(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, toSessionCookie(options))
          );
        },
      },
    }
  );

  let user: Awaited<ReturnType<typeof supabase.auth.getUser>>["data"]["user"] = null;
  try {
    const {
      data: { user: fetchedUser },
    } = await withTimeout(supabase.auth.getUser(), "auth.getUser");
    user = fetchedUser;
  } catch (err) {
    if (err instanceof AuthCheckTimeoutError) return redirectToLoginOnTimeout(request);
    throw err;
  }

  const isAuthRoute = request.nextUrl.pathname.startsWith("/login");

  if (!user && !isAuthRoute) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  // 로그아웃 등으로 바뀐 세션 쿠키(supabaseResponse에 실림)를 그대로 실어 다른 주소로 보냄
  const redirectKeepingCookies = (url: URL) => {
    const res = NextResponse.redirect(url);
    supabaseResponse.cookies.getAll().forEach((c) => res.cookies.set(c));
    return res;
  };

  let role: string | null = null;
  if (user) {
    let roleRow: { role: string | null; resuspend_at: string | null } | null = null;
    let roleReadFailed = false;
    try {
      const { data, error } = await withTimeout(
        supabase.from("users").select("role, resuspend_at").eq("id", user.id).maybeSingle(),
        "users.select(role)"
      );
      roleRow = data;
      roleReadFailed = Boolean(error);
    } catch (err) {
      if (err instanceof AuthCheckTimeoutError) return redirectToLoginOnTimeout(request);
      throw err;
    }
    role = roleRow?.role ?? null;

    // 세무사·조회 전용 계정을 "N시간만 열어주고" 해제했는데 그 시각이 지났으면, 지금 이 요청에서
    // 바로 다시 정지시키고 세션을 끊는다 (관리자가 관리 화면을 다시 열 때까지 기다리지 않아도 됨).
    if ((role === "tax_agent" || role === "viewer") && roleRow?.resuspend_at && new Date(roleRow.resuspend_at).getTime() <= Date.now()) {
      try {
        const admin = createAdminClient();
        const { error: banError } = await withTimeout(
          admin.auth.admin.updateUserById(user.id, { ban_duration: TAX_AGENT_SUSPEND_DURATION }),
          "admin.updateUserById"
        );
        // 정지가 된 뒤에만 예약을 지움 — 예전엔 정지가 실패해도 예약을 지워서, 다음 로그인부터 기한 없이 열려 있게 됐음.
        // 실패하면 예약을 남겨 두어 다음 요청에서도 다시 정지를 시도하고 세션을 끊음.
        if (!banError) {
          await withTimeout(admin.from("users").update({ resuspend_at: null }).eq("id", user.id), "users.update(resuspend_at)");
        }
      } catch {
        // SUPABASE_SERVICE_ROLE_KEY 미설정·타임아웃 등으로 실패해도 아래에서 세션은 끊는다(예약은 그대로 남음).
      }
      try {
        await withTimeout(supabase.auth.signOut(), "auth.signOut");
      } catch {
        // signOut이 안 되더라도 로그인 화면으로는 보낸다 — 세션 쿠키는 다음 요청에서 다시 검증됨.
      }
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      return NextResponse.redirect(url);
    }

    // 역할이 없는 계정(public.users 줄이 없거나 정해진 역할이 아님) — 로그인을 끊고 안내(11/26 보안 점검). 예전엔 이런 계정도 화면은
    // 다 열렸음(자료는 DB 권한이 막음). 역할 조회가 실패한 경우(일시적인 오류)는 예전처럼 통과 — 자료는 DB 권한(RLS)이 막음.
    // 로그인 화면에서는 다시 보내지 않음(같은 주소로 계속 돌아가는 일 없게).
    if (!roleReadFailed && !KNOWN_ROLES.has(role ?? "")) {
      try {
        await withTimeout(supabase.auth.signOut(), "auth.signOut");
      } catch {
        // 로그아웃이 안 되더라도 아래로 — 다음 요청에서도 같은 확인에 걸림
      }
      if (isAuthRoute) return supabaseResponse;
      const url = request.nextUrl.clone();
      url.pathname = "/login";
      url.search = "";
      url.searchParams.set("error", "norole");
      return redirectKeepingCookies(url);
    }
  }
  if (user && isAuthRoute) {
    // 로그인한 채 로그인 화면이면 이 기기에서 고른 시작 화면으로(/start — lib/startPage.ts, 12/12)
    const url = request.nextUrl.clone();
    url.pathname = "/start";
    url.search = "";
    return NextResponse.redirect(url);
  }

  // tax_agent(세무사 사무실 계정)는 매입매출장(매입매출 목록)만 볼 수 있음(사용자 요청 10/28 — 예전엔 대시보드·외상
  // 등 매입매출·외상 화면 전체) — 다른 경로(대시보드·거래 등록·수정 화면 포함)와 다른 탭·수정 팝업은 목록으로 강제 이동.
  // 11/26 사용자 요청으로 "세무사 열람"(/tax-review — 세무사가 필요한 자료를 모은 읽기 전용 화면)도 열어 줌.
  // 12/10 사용자 요청으로 은행 거래내역(/bank)도 열었다가 12/31 사용자 요청("은행거래 막아줘요")으로 다시 막음(121 SQL이 DB 읽기도 막음).
  if (user && role === "tax_agent") {
    const { pathname, searchParams } = request.nextUrl;
    const tab = searchParams.get("tab");
    const ledgerList = pathname === "/transactions" && !(tab && tab !== "list") && !searchParams.has("editTx");
    // 12/12: 시작 화면 이동(/start)·앱 설정(/app-settings — 시작 화면·알림 받기)도
    const open = ["/tax-review", "/start", "/app-settings"].includes(pathname);
    if (!ledgerList && !open) {
      const url = request.nextUrl.clone();
      url.pathname = "/transactions";
      if (pathname !== "/transactions") url.search = "";
      url.searchParams.delete("tab");
      url.searchParams.delete("editTx");
      return NextResponse.redirect(url);
    }
  }

  // viewer(조회 전용 계정)는 개인정보 화면·백업·계정 관리와 AI/OCR 호출을 쓸 수 없음 —
  // 나머지 화면은 볼 수 있지만 저장·수정·삭제는 DB 권한(084 SQL)에서 거절된다.
  if (user && role === "viewer") {
    const path = request.nextUrl.pathname;
    if (isViewerBlockedApi(path)) {
      return NextResponse.json({ error: "조회 전용 계정은 사용할 수 없는 기능입니다." }, { status: 403 });
    }
    if (isViewerBlockedPage(path)) {
      const url = request.nextUrl.clone();
      url.pathname = "/dashboard";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  return supabaseResponse;
}
