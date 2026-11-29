"use client";

import { useMemo, useRef, useState } from "react";
import { resolveSiteColor } from "@/lib/siteColor";
import { fieldClass, inlineFieldClass } from "@/components/ui/field";
import { AutoGrowTextarea } from "@/components/ui/AutoGrowTextarea";
import { WorkLogProjectPicker } from "@/components/WorkLogProjectPicker";
import { workTitleOneLine } from "@/lib/workLogSummary";
import type { TripDayInput } from "@/lib/tripLog";

// 내용 칸 아래 "이번 달에 쓴 내용" 고르기 — 여러 줄 칸(textarea)은 자동완성 목록(datalist)을 못 써서 단추로. 칸에 있을 때만, 적는 중이면
// 그 글자가 들어간 것만, 최대 8개.
const SUGGESTION_LIMIT = 8;
function matchingSuggestions(suggestions: string[], text: string) {
  const q = text.trim().toLowerCase();
  const list = q ? suggestions.filter((s) => s !== text && s.toLowerCase().includes(q)) : suggestions;
  return list.slice(0, SUGGESTION_LIMIT);
}

type SiteOption = { id: string; name: string; color: string | null };
export type WorkLogProjectOption = {
  id: string;
  name: string;
  site_id: string;
  year: number;
  project_code: string | null;
  status: string;
};
export type WorkLogRowState = { siteId: string; projectId: string; title: string };

export function WorkLogRowInput({
  index,
  row,
  onChange,
  defaultYear,
  sites,
  projects,
  contentSuggestions,
  trip,
  tripOwner,
  onToggleTrip,
  onTripChange,
}: {
  index: number;
  row: WorkLogRowState;
  onChange: (patch: Partial<WorkLogRowState>) => void;
  defaultYear: number;
  sites: SiteOption[];
  projects: WorkLogProjectOption[];
  /** 이번 달에 쓴 내용(고르기 단추) */
  contentSuggestions: string[];
  /** 이 줄 프로젝트의 출장 입력값 — 없으면 출장 체크 안 함. */
  trip: TripDayInput | undefined;
  /** 같은 프로젝트를 고른 첫 줄 — 출장 인원·장비 칸은 이 줄에만(같은 날 같은 프로젝트는 출장일지에 한 줄). */
  tripOwner: boolean;
  onToggleTrip: (on: boolean) => void;
  onTripChange: (patch: Partial<TripDayInput>) => void;
}) {
  const selectedSite = sites.find((s) => s.id === row.siteId);
  const projectsForSite = useMemo(() => projects.filter((p) => p.site_id === row.siteId), [projects, row.siteId]);
  const tripId = `worklog-trip-${index}`;
  // 내용 칸에 있는 동안만 고르기 단추를 보임(단추를 누르는 사이 칸에서 잠깐 벗어나도 사라지지 않게 조금 기다렸다 닫음)
  const [contentFocused, setContentFocused] = useState(false);
  const [picked, setPicked] = useState(false);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contentRef = useRef<HTMLTextAreaElement>(null);
  const suggestions = contentFocused && !picked && !row.title.includes("\n") ? matchingSuggestions(contentSuggestions, row.title) : [];

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span
          className="h-6 w-6 shrink-0 rounded-full border border-slate-200"
          style={row.siteId ? { backgroundColor: resolveSiteColor(row.siteId, selectedSite?.color) } : { backgroundColor: "#fff" }}
          title={selectedSite?.name ?? "현장 없음"}
        />
        <div className="w-32 shrink-0">
          <select
            aria-label={`${index + 1}번째 줄 현장`}
            value={row.siteId}
            onChange={(e) => onChange({ siteId: e.target.value, projectId: "" })}
            className={fieldClass}
          >
            <option value="">현장 없음</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="w-40 shrink-0">
          {row.siteId ? (
            <WorkLogProjectPicker
              projects={projectsForSite}
              value={row.projectId}
              onChange={(id) => onChange({ projectId: id })}
              defaultYear={defaultYear}
            />
          ) : (
            <span className={`${fieldClass} block truncate text-slate-400`}>현장 먼저 선택</span>
          )}
        </div>
        <label
          htmlFor={tripId}
          className={`flex shrink-0 items-center gap-1 text-sm font-medium ${row.projectId ? "text-indigo-700" : "text-slate-300"}`}
          title={row.projectId ? "체크하면 이 날짜가 이 프로젝트의 출장일지에 들어갑니다" : "프로젝트를 고르면 출장으로 체크할 수 있습니다"}
        >
          <input
            id={tripId}
            type="checkbox"
            checked={Boolean(trip)}
            disabled={!row.projectId}
            onChange={(e) => onToggleTrip(e.target.checked)}
            className="h-4 w-4"
          />
          출장
        </label>
      </div>
      <div
        onFocus={() => {
          if (blurTimer.current) clearTimeout(blurTimer.current);
          setContentFocused(true);
        }}
        onBlur={() => {
          blurTimer.current = setTimeout(() => setContentFocused(false), 150);
        }}
        className="space-y-1.5"
      >
        {/* 여러 줄(엔터 = 줄바꿈, 11/29 사용자 요청) — 예전 한 줄 칸은 엔터가 저장 확인창을 띄웠음 */}
        <AutoGrowTextarea
          ref={contentRef}
          aria-label={`${index + 1}번째 줄 내용`}
          value={row.title}
          onChange={(e) => {
            setPicked(false);
            onChange({ title: e.target.value });
          }}
          placeholder={`${index + 1}번째 내용 (예: 파이프공사, 휴무) — 엔터로 줄바꿈`}
          className={`${fieldClass} block w-full py-3 text-lg`}
        />
        {suggestions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" aria-label={`${index + 1}번째 줄 이번 달 내용 고르기`}>
            <span className="text-xs text-slate-400">이번 달 내용</span>
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                // 누르는 동안 내용 칸에서 벗어나지 않게(PC) — 휴대폰은 위의 기다렸다 닫기로
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange({ title: s });
                  setPicked(true);
                  contentRef.current?.focus();
                }}
                title={s}
                className="max-w-full truncate rounded-full border border-slate-300 bg-white px-2.5 py-1 text-sm text-slate-700 hover:bg-slate-100"
              >
                {workTitleOneLine(s)}
              </button>
            ))}
          </div>
        )}
      </div>
      {trip && tripOwner && (
        <div className="space-y-1.5 rounded-lg border border-indigo-200 bg-indigo-50 p-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-slate-700">
            <span className="text-xs font-semibold text-indigo-700">출장</span>
            <label className="flex items-center gap-1">
              사내
              <input
                type="number"
                min={0}
                inputMode="numeric"
                aria-label={`${index + 1}번째 줄 출장 사내 인원`}
                value={trip.staff}
                onChange={(e) => onTripChange({ staff: e.target.value })}
                className={`${inlineFieldClass} w-16 py-1 text-right`}
              />
              명
            </label>
            <label className="flex items-center gap-1">
              조공
              <input
                type="number"
                min={0}
                inputMode="numeric"
                aria-label={`${index + 1}번째 줄 출장 조공 인원`}
                value={trip.helper}
                onChange={(e) => onTripChange({ helper: e.target.value })}
                className={`${inlineFieldClass} w-16 py-1 text-right`}
              />
              명
            </label>
            <label className="flex items-center gap-1">
              <input
                type="checkbox"
                checked={trip.equipmentUsed}
                onChange={(e) => onTripChange({ equipmentUsed: e.target.checked })}
                className="h-4 w-4"
              />
              장비 투입
            </label>
          </div>
          {trip.equipmentUsed && (
            <div className="grid grid-cols-[1fr_7rem] gap-1.5">
              <input
                aria-label={`${index + 1}번째 줄 장비 사용처`}
                value={trip.place}
                onChange={(e) => onTripChange({ place: e.target.value })}
                placeholder="장비 사용처"
                className={`${fieldClass} py-1`}
              />
              <input
                aria-label={`${index + 1}번째 줄 장비 시간`}
                value={trip.hours}
                onChange={(e) => onTripChange({ hours: e.target.value })}
                placeholder="시간"
                className={`${fieldClass} py-1`}
              />
            </div>
          )}
          <input
            aria-label={`${index + 1}번째 줄 출장 비고`}
            value={trip.note}
            onChange={(e) => onTripChange({ note: e.target.value })}
            placeholder="비고 (작업자 이름 등)"
            className={`${fieldClass} py-1`}
          />
        </div>
      )}
      {trip && !tripOwner && (
        <p className="text-xs text-indigo-600">윗줄과 같은 프로젝트 — 출장일지에는 윗줄의 인원·장비로 한 줄만 들어갑니다.</p>
      )}
    </div>
  );
}
