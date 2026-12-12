import { NextResponse, type NextRequest } from "next/server";
import { getCurrentRole } from "@/lib/currentRole";
import { START_PAGE_COOKIE, startPathFor } from "@/lib/startPage";

// 앱 시작 주소(12/12 — 휴대폰 앱 start_url·로그인 직후·"/"): 이 기기에서 고른 시작 화면으로 보냄(lib/startPage.ts).
// 로그인 확인은 proxy(미들웨어)가 먼저 함 — 로그인 안 했으면 여기 오기 전에 로그인 화면으로.
export async function GET(request: NextRequest) {
  const role = await getCurrentRole();
  const path = startPathFor(request.cookies.get(START_PAGE_COOKIE)?.value, role);
  return NextResponse.redirect(new URL(path, request.url));
}
