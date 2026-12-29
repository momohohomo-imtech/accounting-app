import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WORKER_BULK_CLEAR,
  WORKER_BULK_KEEP,
  workerBulkConfirmText,
  workerBulkFieldCount,
  workerBulkHasVisa,
  workerBulkPatchFromForm,
} from "@/lib/dailyWorkerBulkEdit";

const offices = ["office-a", "office-b"];
const from = (values: Record<string, string>) => (k: string) => values[k] ?? null;

test("그대로·빈칸은 안 바꿈", () => {
  const { patch, error } = workerBulkPatchFromForm(
    from({ office_id: WORKER_BULK_KEEP, status: WORKER_BULK_KEEP, grade: " ", nationality: "", visa_status: WORKER_BULK_KEEP, visa_expiry: "" }),
    offices
  );
  assert.equal(error, undefined);
  assert.equal(workerBulkFieldCount(patch), 0);
});

test("고른 칸만 바꿈 — 글자는 앞뒤 빈칸 정리, 체류자격·만료일 비우기", () => {
  const { patch, error } = workerBulkPatchFromForm(
    from({ office_id: "office-b", status: "ended", grade: " B ", nationality: " 가짜나라 ", visa_status: WORKER_BULK_CLEAR, visa_expiry: WORKER_BULK_CLEAR }),
    offices
  );
  assert.equal(error, undefined);
  assert.deepEqual(patch, { office_id: "office-b", status: "ended", grade: "B", nationality: "가짜나라", visa_status: null, visa_expiry: null });
  assert.equal(workerBulkHasVisa(patch), true);
  assert.equal(workerBulkHasVisa({ grade: "A" }), false);
});

test("이상한 값은 아무것도 안 바꾸고 이유", () => {
  assert.match(workerBulkPatchFromForm(from({ office_id: "office-x" }), offices).error ?? "", /인력사무소/);
  assert.match(workerBulkPatchFromForm(from({ status: "gone" }), offices).error ?? "", /상태/);
  assert.match(workerBulkPatchFromForm(from({ visa_status: "Z-9" }), offices).error ?? "", /체류자격/);
  assert.match(workerBulkPatchFromForm(from({ visa_expiry: "2026-13-45x" }), offices).error ?? "", /만료일/);
  assert.match(workerBulkPatchFromForm(from({ visa_expiry: "2026-02-30" }), offices).error ?? "", /만료일/);
  const ok = workerBulkPatchFromForm(from({ visa_status: "E-9", visa_expiry: "2027-03-31" }), offices);
  assert.deepEqual(ok.patch, { visa_status: "E-9", visa_expiry: "2027-03-31" });
});

test("확인창 글: 바꿀 칸을 한 줄씩", () => {
  const text = workerBulkConfirmText(3, { office_id: "office-a", status: "active", visa_status: "H-2", visa_expiry: null }, (id) =>
    id === "office-a" ? "가짜 인력" : id
  );
  assert.equal(
    text,
    [
      "선택한 근로자 3명을 이렇게 바꿀까요?",
      "· 인력사무소 → 가짜 인력",
      "· 상태 → 근무중",
      "· 체류자격 → H-2 방문취업",
      "· 체류 만료일 → (빈칸)",
      "이름·연락처·주민번호·계좌 등 다른 칸은 그대로예요.",
    ].join("\n")
  );
});
