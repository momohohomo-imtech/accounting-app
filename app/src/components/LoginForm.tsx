"use client";

import { useState, type FormEvent } from "react";
import { signIn } from "@/lib/actions/auth";
import { Button } from "@/components/ui/Button";
import { fieldClass } from "@/components/ui/field";
import { PendingOverlay } from "@/components/GlobalPendingProvider";
import { loginErrorMessage } from "@/lib/loginError";
import { actionFailureMessage } from "@/lib/actionError";

// 로그인 칸(1/1): 로그인되면 화면 전체를 새로 불러 /start(이 기기에서 고른 시작 화면 — app/start/route.ts)로. 예전엔 서버 액션의
// redirect("/start")로 보냈는데, Next.js가 시작 화면 내용을 주소 /start(라우트 핸들러)에 붙여 보여 줘서 그 화면에서 바로 저장하면
// /start로 가 405로 실패했음(다른 화면에 갔다 오면 주소가 바로잡혀 됐음 — 사용자 "로그인 첫 화면이 할 일인데 바로 작성하면 인터넷
// 끊김으로 저장이 안 돼요"). 새로 불러오면 브라우저가 /start → 고른 화면으로 따라가 주소가 맞고, 미들웨어 확인(권한 없는 계정·세무사
// 열람 기한 등)도 예전 그대로 걸림. 잘못된 비밀번호 등은 이 칸에 정해 둔 문구로(주소 ?error=로 온 안내는 처음 문구 initialError).
export function LoginForm({ initialError }: { initialError: string | null }) {
  const [error, setError] = useState<string | null>(initialError);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const formData = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      const result = await signIn(formData);
      if (result.ok) {
        // 다음 화면이 뜰 때까지 처리 중 표시 그대로(뒤로가기로 로그인 화면이 다시 나오지 않게 replace)
        window.location.replace("/start");
        return;
      }
      setError(loginErrorMessage(result.code));
    } catch (err) {
      setError(actionFailureMessage(err));
    }
    setPending(false);
  }

  return (
    <>
      {error && (
        <p role="alert" className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-600">
          {error}
        </p>
      )}
      <form onSubmit={onSubmit} className="mt-6 space-y-4">
        <div>
          <label className="block text-sm font-medium text-slate-700">이메일</label>
          <input type="email" name="email" required autoComplete="email" className={`mt-1 ${fieldClass}`} />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700">비밀번호</label>
          <input
            type="password"
            name="password"
            required
            minLength={6}
            autoComplete="current-password"
            className={`mt-1 ${fieldClass}`}
          />
        </div>
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "로그인 중..." : "로그인"}
        </Button>
      </form>
      {pending && <PendingOverlay label="로그인 중..." />}
    </>
  );
}
