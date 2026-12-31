"use client";

import { isUnderConstruction } from "@/lib/projectStatus";
import { useMemo, useState } from "react";
import { fieldClass, inlineFieldClass, labelClass } from "@/components/ui/field";
import { compareProjectCodeDesc } from "@/lib/projectCode";

export type SiteOption = { id: string; name: string; client_name: string | null };
export type ProjectOption = {
  id: string;
  name: string;
  site_id: string;
  status: string;
  year: number;
  project_code: string | null;
};

function siteLabel(site: SiteOption | undefined) {
  if (!site) return "미지정 현장";
  return site.client_name ? `${site.client_name} · ${site.name}` : site.name;
}

export function ProjectPicker({
  sites,
  projects,
  value,
  onChange,
  label = "프로젝트 (일반경비는 비워두기)",
  emptyLabel = "일반경비",
}: {
  sites: SiteOption[];
  projects: ProjectOption[];
  value: string;
  onChange: (v: string) => void;
  label?: string;
  emptyLabel?: string;
}) {
  // 수정 화면 등에서 이미 선택된 프로젝트가 "진행중"이 아니면(완료/검토중 등) 기본 드롭다운에
  // 안 나와서 공란처럼 보였음 — 마운트 시 현재 값에 맞춰 완료 프로젝트 검색 상태를 미리 채워둠.
  const initialProject = useMemo(() => projects.find((p) => p.id === value), []); // eslint-disable-line react-hooks/exhaustive-deps
  const initialIsCompleted = Boolean(initialProject && !isUnderConstruction(initialProject.status));

  const [showCompleted, setShowCompleted] = useState(initialIsCompleted);
  const [year, setYear] = useState(initialIsCompleted ? String(initialProject!.year) : "");
  const [siteId, setSiteId] = useState(initialIsCompleted ? initialProject!.site_id : "");

  const siteMap = useMemo(() => new Map(sites.map((s) => [s.id, s])), [sites]);

  const ongoingBySite = useMemo(() => {
    const groups = new Map<string, ProjectOption[]>();
    for (const p of projects) {
      if (!isUnderConstruction(p.status)) continue;
      const arr = groups.get(p.site_id) ?? [];
      arr.push(p);
      groups.set(p.site_id, arr);
    }
    return groups;
  }, [projects]);

  const completedProjects = useMemo(() => projects.filter((p) => !isUnderConstruction(p.status)), [projects]);
  const years = useMemo(
    () => Array.from(new Set(completedProjects.map((p) => p.year))).sort((a, b) => b - a),
    [completedProjects]
  );
  const sitesForYear = useMemo(() => {
    if (!year) return [];
    const siteIds = new Set(completedProjects.filter((p) => p.year === Number(year)).map((p) => p.site_id));
    return sites.filter((s) => siteIds.has(s.id));
  }, [completedProjects, sites, year]);
  // 완료 프로젝트는 프로젝트 번호 순, 최근 번호가 위로(사용자 요청 11/1 — 예전엔 이름순이라 최근 것을 찾기 어려웠음).
  const projectsForSite = useMemo(
    () =>
      !year || !siteId
        ? []
        : completedProjects
            .filter((p) => p.year === Number(year) && p.site_id === siteId)
            .sort((a, b) => compareProjectCodeDesc(a.project_code, b.project_code) || a.name.localeCompare(b.name, "ko")),
    [completedProjects, year, siteId]
  );

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <label className={labelClass}>{label}</label>
        <label className="flex items-center gap-1 text-xs text-slate-500">
          <input
            type="checkbox"
            checked={showCompleted}
            onChange={(e) => {
              setShowCompleted(e.target.checked);
              setYear("");
              setSiteId("");
              // 완료/진행중 모드를 전환하면 지금 선택된 값이 새 목록에 없는 항목이 될 수
              // 있음(예: 완료 프로젝트가 선택된 채로 이 체크를 끄면 진행중 목록엔 그 항목이
              // 없어서 <select>가 "일반경비"로 보이지만 실제 값은 그대로 남아있었음 —
              // 화면엔 해제된 것처럼 보이는데 저장하면 원래 프로젝트가 그대로 저장되는
              // 버그의 원인). 전환 시 값도 같이 비워서 화면과 실제 값을 일치시킴.
              onChange("");
            }}
            className="h-3.5 w-3.5 accent-slate-900"
          />
          완료 프로젝트 보기
        </label>
      </div>

      {!showCompleted ? (
        <select value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass}>
          <option value="">{emptyLabel}</option>
          {Array.from(ongoingBySite.entries()).map(([sId, projs]) => (
            <optgroup key={sId} label={siteLabel(siteMap.get(sId))}>
              {projs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      ) : (
        <div className="flex flex-col gap-2 rounded-lg border border-dashed border-slate-300 p-2">
          {/* 휴대폰: 연도·현장을 반씩 나누면 긴 현장 이름("(주)○○ · ○○ 현장")이 잘려서 위아래로 쌓음.
              PC: 연도는 내용 폭만, 남는 폭은 현장 칸에(반반이면 거래 수정 팝업처럼 좁은 칸에서 현장 이름이 "(주)대…"로 잘림) */}
          <div className="flex gap-2 max-md:flex-col print:flex-row">
            <select
              value={year}
              onChange={(e) => {
                setYear(e.target.value);
                setSiteId("");
                // 연도를 바꾸면 아래 프로젝트 목록이 통째로 바뀌어서 지금 선택된 값이 더
                // 이상 목록에 없을 수 있음 — 화면과 실제 값이 어긋나지 않도록 같이 비움.
                onChange("");
              }}
              className={`${inlineFieldClass} shrink-0`}
            >
              <option value="">연도 선택</option>
              {years.map((y) => (
                <option key={y} value={y}>
                  {y}년
                </option>
              ))}
            </select>
            <select
              value={siteId}
              onChange={(e) => {
                setSiteId(e.target.value);
                onChange("");
              }}
              className={`${fieldClass} min-w-0 flex-1`}
              disabled={!year}
            >
              <option value="">현장 선택</option>
              {sitesForYear.map((s) => (
                <option key={s.id} value={s.id}>
                  {siteLabel(s)}
                </option>
              ))}
            </select>
          </div>
          <select value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass} disabled={!siteId}>
            <option value="">프로젝트 선택</option>
            {projectsForSite.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.project_code ? ` (${p.project_code})` : ""}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
