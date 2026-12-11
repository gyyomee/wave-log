# Phase 10.3: Personal Surf Notes and Responsive Statistics

검증일: 2026-12-10 (Asia/Seoul)

## 구현

- 마이페이지 아래 "나의 서핑 노트" 추가. 최상위 메뉴는 변경하지 않습니다.
- 분류는 goal(나의 목표), practice(연습 노트) 두 개뿐입니다.
- 내용만 입력하며 줄바꿈과 공백을 원문 그대로 보관합니다.
- 목표는 완료/재활성화 가능하며 진행 중 목표가 먼저 표시됩니다.
- 연습 노트는 작성일 최신순이며 완료 체크박스가 없습니다.
- 삭제 확인, 저장 중 중복 요청 차단, 한국어 오류/검증 안내를 제공합니다.
- 분류별 새 노트 초안과 수정 중 내용은 같은 로그인 세션 내 화면 이동 시 유지합니다.
  저장된 노트는 Supabase에서 다시 읽습니다. 미저장 초안은 새로고침/로그아웃 시에는 유지하지 않습니다.
- JSON 데이터 내보내기에 surf_notes를 포함합니다. CSV는 기존 일지 요약 형식을 유지합니다.
- 저장소 미적용 시 노트 화면에서 명시적으로 안내하고 데이터를 생성했다고 표시하지 않습니다.
- 노트 제목에 필요한 글자를 기존 Gamja Flower 부분집합에 추가했습니다.
  무료 OFL 글꼴이며 WOFF2는 11,816 bytes, 외부 런타임 폰트 요청은 없습니다.

## 마이그레이션과 보안

신규: supabase/migrations/20261210000000_surf_notes.sql

기존에 적용된 마이그레이션은 수정하지 않았습니다.
새 마이그레이션은 하나의 트랜잭션에서 테이블 및 탈퇴 의존성 검사를 갱신합니다.

public.surf_notes:
- UUID id, auth.users(id)를 참조하는 user_id / ON DELETE CASCADE.
- category: goal 또는 practice.
- content: 1~4,000 Unicode 문자, 일반/Unicode 공백만 있는 내용 금지.
- is_completed: 기본 false, practice의 true 금지.
- created_at / updated_at: 기본 now(), 기존 wave_log_set_updated_at 트리거 재사용.
- (user_id,id) 인덱스.
- SELECT/INSERT/UPDATE/DELETE 각각의 소유자 RLS.
- 익명 권한 없음. 클라이언트 INSERT/UPDATE는 필요한 열만 허용하며
  user_id 변경, id/작성일/갱신일 임의 지정은 허용하지 않습니다.
- 서비스 계층도 getUser로 확인한 사용자가 현재 화면의 userId와 일치하는지 검사합니다.
- 프런트엔드에 비밀 키나 서비스 역할 키를 추가하지 않았습니다.

assert_account_deletion_dependencies() 변경:
- 허용 테이블 목록에 surf_notes 추가.
- 예상 FK에 public.surf_notes(user_id) -> auth.users(id), cascade 추가.
- 실제 FK 수집의 출발/도착 테이블 목록에도 surf_notes 추가.
- 알 수 없는 테이블, 누락/변경/추가 FK, 삭제 트리거, Storage 버킷 차단 유지.
- 함수 권한은 service_role 전용으로 유지.
- account_deletion_step, Edge Function, 삭제 활성화 설정은 변경하지 않습니다.

## 추천 화면 확인

현재 src/recommendations/Recommendations.jsx에는 평균 풍속이나 풍속 집계
요약을 표시하는 부분이 없습니다. 시간별 풍속/풍향만 있고 그대로 유지했습니다.
평균 풍속과 풍속 집계는 Statistics.jsx에 있습니다. 통계의 기존 지표를
유지하라는 범위에 따라 이 값은 삭제하지 않았습니다.
추천 알고리즘, 점수, API 요청, 캐시, 단위 및 시간대 계산은 변경하지 않았습니다.
회귀 테스트는 추천 결과에 집계 라벨이 없고 풍속/풍향과 kts/m/s가 유지되는지 검사합니다.

## 반응형 통계

- 600px 이하: 월/스팟/보드별 세로 카드.
- 600px 초과: 기존 5열 표.
- 그룹 제목 + 기록 수 / 시간 / 평균 만족도 / 평균 파도 평점 모두 유지.
- 카드와 표가 하나의 metric 정의와 기존 journalStatistics 결과를 공유합니다.
- 값, 순서, 필터, 소수점 반올림을 변경하지 않습니다.
- 긴 이름은 줄바꿈하며 표에서는 첫 열이 숫자 열을 밀어내지 않도록 너비를 제한합니다.
- 요약 지표, 오류/로딩/빈 상태는 그대로 유지합니다.

## 이번 변경 파일

- src/notes/SurfNotes.jsx, noteModel.js, notes.css (신규)
- src/services/surfNotes.js (신규)
- src/journal/StatisticsSummary.jsx (신규)
- src/journal/Statistics.jsx, Journal.jsx, useJournalRoute.js, journal.css
- src/preferences/MyPage.jsx, AccountDataManagement.jsx
- src/services/dataExport.js
- src/assets/fonts/gamja-flower-headings.woff2, README.md
- supabase/migrations/20261210000000_surf_notes.sql (신규)
- supabase/tests/database/surf_notes.test.sql (신규)
- tests/surfNotes.test.js, phase103UI.test.js (신규)
- tests/dataExport.test.js, recommendationsUI.test.js
- tests/browser/phase103.html, phase103.jsx (신규)
- README.md, docs/phase10-3-notes-statistics.md

앞선 Phase 10.2 등의 미커밋 변경은 그대로 보존했습니다.

## 검증 결과

- JavaScript: npm test, 166개 통과 / 실패 0.
- npm run build: Vite 8.2.6 성공, 156 modules, 경고 없음.
- git diff --check: 오류 없음.
- SQL: 실제 로컬 PostgreSQL에서 pgTAP 198개 통과 / 실패 0 (노트 신규 39개).
- 기존 SQL 파일 9개와 신규 노트 테스트 1개를 모두 실행했습니다.
- 현재 로컬 Supabase에는 첫 마이그레이션만 적용되어 있어서 원래 로컬 DB도 변경하지 않았습니다.
  로컬 컨테이너의 스키마만 별도 임시 DB에 복사하고, 후속 마이그레이션을 순서대로 적용했습니다.
  사용자 데이터는 복사하지 않았습니다. 테스트는 각각 BEGIN/ROLLBACK으로 격리했습니다.
  검증 후 이번 작업에서 만든 임시 DB만 제거했습니다.
- 로컬 Supabase CLI가 설치되어 있지 않아 supabase test db 자체는 실행하지 않았습니다.
  동일한 pgTAP SQL 파일들을 로컬 컨테이너의 psql로 직접 실행하여 TAP 결과와 SQL 종료 상태를 확인했습니다.
- Auth 테스트 UUID 삭제에 따른 notes cascade와 다른 사용자 기록 보존을 SQL로 확인했습니다.
  실제 카카오 계정 연결 해제나 실제 계정 삭제는 실행하지 않았습니다.
- 브라우저: 실제 공유 컴포넌트 + 합성 자료 + 테스트 전용 sessionStorage.
  노트 생성/빈 내용/수정/완료/재활성화/분류 이동/페이지 이동/새로고침/실패 시 입력 유지 확인.
  더블클릭으로 동일 노트가 중복 생성되지 않았습니다.
- 360/390/430px 카드, 768/1280px 표 확인. 모든 폭에서 페이지 가로 넘침 없음.
  긴 스팟/보드 이름과 카드/표의 12개 값이 동일함을 확인했습니다.
  키보드 날짜 변경으로 필터의 빈 상태 전환을 확인했습니다.
- 브라우저 error 로그 0. 실제 모바일 Safari/Android 터치 장치는 별도 확인이 필요합니다.
- 운영 DB REST CRUD는 실행하지 않았습니다. 서비스 테스트는 모의 Supabase 응답,
  권한/제약/삭제 연쇄 테스트는 실제 격리 SQL DB를 사용했습니다.

## 수동 적용 순서

이 기능은 운영 환경에 배포되지 않았습니다. **DB 적용을 먼저 하고 프런트엔드를 배포하세요.**
새 테이블이 없는 상태에서는 노트 및 전체 JSON 내보내기가 완료될 수 없습니다.
삭제 기능을 활성화할 필요가 없으며, 기존 삭제 비활성화 설정을 그대로 유지하세요.
새 환경 변수/유료 서비스/Edge Function 배포는 필요하지 않습니다.

Supabase CLI v3.6.0 기준, 저장소에서 아래 조회 명령부터 실행합니다.
토큰이나 비밀번호를 파일/채팅에 붙이지 말고 CLI 로그인 또는 보안 입력을 사용하세요.

```sh
cd /Volumes/GAYOMEE/wave-log
npx supabase@3.6.0 login
npx supabase@3.6.0 migration list --remote=mtfbtokzodgmppcmbghu
npx supabase@3.6.0 db push --remote=mtfbtokzodgmppcmbghu --skip-vault --dry-run
```

1. Supabase에서 복구 가능한 백업 상태를 먼저 확인합니다.
2. dry-run 대상이 의도한 프로젝트인지 확인합니다.
3. 이전 마이그레이션이 모두 적용된 상태라면 신규 20261210000000만 예정되어야 합니다.
   다른 누락/불일치가 있으면 멈추고 먼저 검토하세요. migration repair로 임의로 이력을 맞추지 마세요.
4. 아래 명령은 **직접 검토/승인한 후에만** 실행합니다.

```sh
npx supabase@3.6.0 db push --remote=mtfbtokzodgmppcmbghu --skip-vault
npx supabase@3.6.0 migration list --remote=mtfbtokzodgmppcmbghu
```

CLI가 표시하는 적용 내역을 확인한 후 확인 질문에 응답합니다.
--skip-vault로 Vault 비밀 값 변경을 제외합니다. --include-seed / --include-roles는 사용하지 않습니다.
CLI v2를 사용한다면 기존 --linked 옵션을 사용하되 버전별 도움말을 확인하세요.

Dashboard SQL Editor에서 다음 읽기 전용 확인을 할 수 있습니다:

```sql
select to_regclass('public.surf_notes');
select relrowsecurity from pg_class where oid='public.surf_notes'::regclass;
select policyname, cmd, roles from pg_policies
where schemaname='public' and tablename='surf_notes';
select pg_get_constraintdef(oid) from pg_constraint
where conrelid='public.surf_notes'::regclass and contype='f';
select public.assert_account_deletion_dependencies();
```

마지막 함수는 검사만 하며 계정을 삭제하지 않습니다.
SCHEMA_REVIEW_REQUIRED 또는 STORAGE_REVIEW_REQUIRED가 뜨면 검사를 끄지 말고 실제 차이를 조사하세요.
운영 DB에서 supabase/tests/database 파일을 실행하지 마세요.

다시 로컬 테스트할 때는 모든 마이그레이션이 적용된 **폐기 가능한 로컬 스택**에서:

```sh
npx supabase@3.6.0 test db supabase/tests/database
npm test
npm run build
```

--remote / --linked를 테스트 명령에 붙이지 않습니다.
DB 확인 후 기존 GitHub Pages 절차로 프런트엔드를 배포하고, 새 계정별 노트 접근을 수동 점검하세요.
회원 탈퇴를 활성화하지 마세요.

## 롤백/제한

새 테이블을 자동 삭제하는 다운 마이그레이션은 제공하지 않습니다.
문제 발생 시 이전 프런트엔드로 되돌려 기능만 숨기고, 노트와 갱신된 탈퇴 관계 검사는 보존하세요.
노트가 생성된 뒤 테이블을 삭제하면 실제 데이터가 손실됩니다.
서로 다른 탭에서 같은 내용을 동시에 수정하면 기존 방식처럼 마지막 저장이 적용됩니다.
원격 스키마가 저장소와 동일한지는 이번 작업에서 확인하지 않았습니다.

CLI 근거: https://supabase.com/docs/reference/cli/supabase-db-push
로컬 테스트: https://supabase.com/docs/reference/cli/supabase-test-db
