import { test } from "node:test";
import assert from "node:assert/strict";
import { kstDateTime, nowKst, nowKstParts } from "@/lib/kstDate";
import { todayString } from "@/lib/format";

// 지금 시각을 잠깐 바꿔 놓고 실행(서버는 UTC라 한국 1월 1일 07:30 = UTC 전날 22:30)
function at<T>(iso: string, fn: () => T): T {
  const real = Date.now;
  Date.now = () => Date.parse(iso);
  try {
    return fn();
  } finally {
    Date.now = real;
  }
}

test("한국 날짜: 1월 1일 새벽(UTC로는 전년도 12월 31일)도 새해", () => {
  at("2026-12-31T22:30:00Z", () => {
    assert.deepEqual(nowKst(), { year: 2027, month: 1, day: 1 });
    assert.deepEqual(nowKstParts(), { date: "2027-01-01", time: "07:30" });
    // 날짜칸 기본값 — 예전엔 기기 시간대 기준이라 서버(UTC)가 그린 화면엔 2026-12-31이 잠깐 보였음
    assert.equal(todayString(), "2027-01-01");
  });
  at("2026-12-31T14:59:00Z", () => assert.equal(todayString(), "2026-12-31")); // 한국 23:59
  at("2026-12-31T15:00:00Z", () => assert.equal(todayString(), "2027-01-01")); // 한국 자정
  at("2027-02-28T15:00:00Z", () => assert.deepEqual(nowKst(), { year: 2027, month: 3, day: 1 })); // 달 넘김
});

test("저장된 시각(UTC) → 한국 시각 글자", () => {
  assert.equal(kstDateTime("2026-12-31T15:30:00Z"), "2027-01-01 00:30");
  assert.equal(kstDateTime("2026-12-31T14:59:00+00:00"), "2026-12-31 23:59");
  assert.equal(kstDateTime(null), "");
  assert.equal(kstDateTime("날짜 아님"), "");
});
