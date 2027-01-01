"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { loginErrorCode, type LoginErrorCode } from "@/lib/loginError";

export type SignInResult = { ok: true } | { ok: false; code: LoginErrorCode };

// 로그인(LoginForm이 부름). 되면 LoginForm이 화면 전체를 새로 불러 /start(고른 시작 화면 — app/start/route.ts)로 감.
// 여기서 redirect("/start")하지 말 것(1/1): 서버 액션의 redirect는 Next.js가 그 주소를 서버 안에서 대신 불러 붙여 주는데, /start는
// 고른 화면으로 다시 보내는 라우트 핸들러라 시작 화면 내용이 주소 /start에 붙어 보였음 → 그 화면의 저장이 /start로 가서 405로 실패
// (사용자 "로그인 첫 화면이 할 일인데 바로 작성하면 인터넷 끊김으로 저장이 안 되다 다른 페이지 갔다 오면 저장돼요").
export async function signIn(formData: FormData): Promise<SignInResult> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const supabase = await createClient();

  const { error } = await supabase.auth.signInWithPassword({ email, password });
  // 화면에는 정해 둔 코드의 문구만(lib/loginError.ts)
  if (error) return { ok: false, code: loginErrorCode(error) };
  return { ok: true };
}

export async function signOut(formData?: FormData) {
  const supabase = await createClient();
  await supabase.auth.signOut();
  const reason = formData?.get("reason");
  redirect(reason === "idle" ? "/login?reason=idle" : "/login");
}
