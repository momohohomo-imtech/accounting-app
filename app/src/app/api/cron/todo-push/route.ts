import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { isCronAuthorized } from "@/lib/cronAuth";
import { nowKstParts } from "@/lib/kstDate";
import { sendMorningTodoPush } from "@/lib/todoPushSend";

// 아침 1순위 할 일 알림(12/25 사용자 요청) — 매일 아침 6시(한국 시각, vercel.json 크론 "0 21 * * *" = UTC 21시, Vercel 무료 요금제면 그 시각부터
// 1시간 안). 관리자 계정 기기에만, 1순위 할 일이 없는 날은 안 보냄. 읽기만 하므로 일요일 같은 시각의 주간 자동 백업과 겹쳐도 됨.
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  if (!isCronAuthorized(req.headers.get("authorization"), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const today = nowKstParts().date;
  try {
    const result = await sendMorningTodoPush(createServiceClient(), today);
    const failed = "failed" in result && result.failed > 0 && result.sent === 0;
    return NextResponse.json({ ok: !failed, today, ...result }, { status: failed ? 500 : 200 });
  } catch (err) {
    return NextResponse.json({ ok: false, today, error: err instanceof Error ? err.message : "할 일 알림 실패" }, { status: 500 });
  }
}
