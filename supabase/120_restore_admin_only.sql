-- 120: 백업 복원은 관리자만(12/31 사용자 결정 "관리자만 복원하게요").
--
-- 096에서 만든 복원 권한 확인 함수(restore_require_role)를 다시 만듦 — 예전엔 관리자·직원, 이제 관리자만. 복원 함수 셋(restore_stage·
-- restore_discard·restore_commit)이 모두 이 함수로 확인하므로 직원 계정이 복원을 부르면 DB가 거절함. 백업 만들기·내려받기·백업 목록은
-- 그대로(관리자·직원). 표·자료는 하나도 바뀌지 않음. 두 번 실행해도 됨.

create or replace function public.restore_require_role()
returns void
language plpgsql
stable
set search_path = public
as $$
begin
  if coalesce(public.current_user_role(), '') <> 'admin' then
    raise exception '복원은 관리자 계정만 할 수 있습니다.';
  end if;
end;
$$;

-- 화면·API로 직접 부르지 못하게(복원 함수 안에서만) — 096과 같게.
revoke all on function public.restore_require_role() from public, anon, authenticated;
