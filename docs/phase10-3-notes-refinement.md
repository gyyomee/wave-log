# Surf Notes UX Refinement
검증일: 2026-12-11 (Asia/Seoul)

## 변경 범위
- journal-shell의 1120px 상한 유지. 마이페이지 메뉴의 560px 제한만 제거.
- 노트는 900px 이상에서 달성 목표/연습 포인트 두 열, 미만에서 같은 순서의 한 열.
- 새 입력은 기본 접힘. 추가 버튼으로 열고 자동 포커스, 여러 줄 입력, 저장/취소 제공.
- 취소는 새 초안만 비우며 요청 없음. 생성 성공 후 닫히고 추가 버튼으로 포커스 복귀.
- goal: 달성 완료 / 달성됨 / 다시 진행. practice: 연습 완료 / 완료됨 / 다시 연습.
- 내용 수정과 완료 상태는 독립적. 수정은 content만, 완료 변경은 is_completed만 저장.
- 요청 중 중복 제출 차단, 저장 중 표시, 실패 시 초안 유지와 오류 표시.
- 영역별 완료된 항목 보기(개수), 기본 숨김. 활성 먼저, 각 그룹은 최신순.
- 수정 중인 항목은 완료하거나 보기 설정을 꺼도 편집기가 유지됨. 저장/취소 후 필터 적용.
- 성공 안내는 화면에 표시하지 않고 보조기기용 live region에서만 제공.
- 삭제 확인과 오류 유지. 저장 내용은 새로고침 후 복원, 미저장 초안과 보기 설정은 초기화.

## 마이그레이션
신규: supabase/migrations/20261211000000_practice_note_completion.sql

트랜잭션에서 surf_notes_goal_completion CHECK만 제거합니다.
기존 migration, category CHECK, is_completed 기본값/NOT NULL, FK, RLS, grants 및 탈퇴 의존성 검사는 그대로입니다.
UPDATE/DELETE/backfill이 없으므로 기존 내용, 완료 상태와 타임스탬프를 재작성하지 않습니다.
예상 CHECK가 없으면 스키마 불일치를 숨기지 않고 실패합니다.

운영 스키마는 직접 조회하지 않았습니다. 저장소와 실제 로컬 PostgreSQL만 검증했습니다.
운영 적용 전 Dashboard SQL Editor에서 아래 읽기 전용 검사를 수행하세요:

    select conname, pg_get_constraintdef(oid)
    from pg_constraint where conrelid='public.surf_notes'::regclass;
    select policyname, cmd, roles from pg_policies
    where schemaname='public' and tablename='surf_notes';
    select public.assert_account_deletion_dependencies();

마지막 함수는 검사만 하며 회원 탈퇴를 실행하지 않습니다.

## 수동 적용
복구 가능한 백업을 먼저 확인하세요. 아래 원격 명령은 이번 작업에서 실행하지 않았습니다.
CLI 옵션은 [공식 문서](https://supabase.com/docs/reference/cli/supabase-db-push)를 따릅니다.

    cd /Volumes/GAYOMEE/wave-log
    npx supabase@3.6.0 login
    npx supabase@3.6.0 migration list --remote=mtfbtokzodgmppcmbghu
    npx supabase@3.6.0 db push --remote=mtfbtokzodgmppcmbghu --skip-vault --dry-run

기존 migration이 모두 적용되어 있다면 20261211000000만 예정되어야 합니다.
다른 미적용 파일이나 스키마 차이가 있으면 중단하고 검토하세요. 임의로 migration repair/reset하지 마세요.
검토/승인한 뒤에만 다음을 실행합니다:

    npx supabase@3.6.0 db push --remote=mtfbtokzodgmppcmbghu --skip-vault
    npx supabase@3.6.0 migration list --remote=mtfbtokzodgmppcmbghu

적용 후 위 읽기 전용 SQL로 해당 CHECK만 제거되고 category/FK/RLS와 탈퇴 검사가 유지되는지 확인합니다.
DB 적용 후 기존 GitHub Pages 절차로 프런트엔드를 배포하세요.
새 secret, Edge Function 배포, 회원 탈퇴 활성화는 필요하지 않습니다.
DB 미적용 상태에서 연습 완료를 누르면 저장 오류를 표시합니다.

문제 발생 시 프런트엔드만 이전 버전으로 되돌리고 저장 데이터는 보존하세요.
완료된 practice가 있는 상태에서 옛 CHECK를 재추가하거나 완료 값을 강제로 false로 바꾸지 마세요.

## 검증 결과
- npm test: 171개 통과, 실패 0.
- npm run build: 성공. 기존 Supabase 혼합 정적/동적 import 경고 1건.
- node tests/verifyInternationalMigration.mjs: 실제 로컬 PostgreSQL pgTAP 204개 통과(노트 45개).
- pending migration과 테스트를 트랜잭션에서 실행 후 전부 ROLLBACK.
- 테스트 후 로컬 이력은 원래 20261101000000만 남고 surf_notes도 영구 생성되지 않았음을 재확인.
- goal/practice 완료/재활성화/완료 후 수정, 타 사용자 읽기/수정/완료 차단, 익명 차단 검증.
- 기존 탈퇴 의존성 검사, 잘못된 FK/삭제 트리거 차단, 사용자 간 데이터 보존 검증 통과.
- 브라우저는 tests/browser/phase103.html의 가상 API와 테스트 sessionStorage만 사용.
- 1280px 두 열 / 390px 세로 배치, 가로 넘침 없음. 생성/중복 제출/취소/오류/완료/재활성화/수정 중 필터/새로고침 유지 확인.
- 콘솔 오류 없음. 성공 안내는 화면에 표시하지 않음.
- 실제 휴대폰, 보조기기 음성 출력, 운영 Supabase CRUD는 미검증.
- 원격 데이터 수정, 원격 migration, 배포, secret 변경, 회원 탈퇴 활성화, 커밋/푸시 없음.
