# Phase 10 QA 결과

검증일: 2026-12-03 (Asia/Seoul)
대상: `/Volumes/GAYOMEE/wave-log`의 현재 작업 트리

## 판정

조건부 배포 후보입니다. 모든 기능의 운영 검증 완료 또는 전체 production-ready로 판정하지 않습니다.
운영 DB/계정에는 접근하거나 데이터를 변경하지 않았습니다.
Phase 9 마이그레이션 적용 및 운영 의존성 감사 통과는 사용자 확인 사항이며, 이번 작업에서 재검증하지 않았습니다.
회원 탈퇴는 격리된 환경의 실서비스 연동 E2E 완료 전까지 비활성화해야 합니다.

기존 디자인, 색상, 타이포그래피, 메뉴 구조와 인증 구현은 유지했습니다.
이번 Phase 10에서 CSS를 변경하지 않았습니다. 기존 작업 트리에는 이전 단계 변경 사항이 많이 있으므로
`git diff` 전체를 이번 변경으로 간주하면 안 됩니다.

## 수정한 문제

| 문제 | 원인과 조치 |
| --- | --- |
| 해외 조석 저장 실패 | 기존 `wave_log_valid_tides`가 Asia/Seoul 및 +09:00만 허용했습니다. 새 마이그레이션에서 IANA 시간대와 실제 UTC 시각의 현지 날짜/시간 일치 여부를 검사합니다. 세션 저장 전 RPC 사전 검증도 추가해 기존 서버에서 조석 오류로 일부만 저장되는 경로를 줄였습니다. |
| 30분/45분 시간대의 원본 표본 저장 실패 | marine sample 제약이 UTC 정각만 허용했습니다. 유한한 분 단위 UTC 시각을 허용합니다. 세션별 표본 시각 유일성은 그대로입니다. |
| 없는 기록의 수정 URL이 새 기록 폼으로 열림 | 선택된 기록이 null일 때 생성 폼을 재사용했습니다. 불러오는 중/조회 실패/기록 없음/정상 상태를 구분하여 생성으로 전환되지 않게 했습니다. |
| 이전 검색 요청이 계속 실행됨 | 오래된 결과만 무시하고 요청은 취소하지 않았습니다. 입력 변경/화면 해제 시 취소하고, 취소된 요청이 같은 검색어의 새 캐시를 지우지 않게 했습니다. |
| 자동완성 키보드 선택이 화면 밖으로 이동 | 활성 결과를 보이게 스크롤하고 Escape/Tab 닫기를 추가했습니다. |
| 단위 없는 새 API 숫자 수용 | 풍속 이외의 해양·기온 값도 숫자가 존재하면 응답 단위를 확인합니다. null은 0으로 바꾸지 않습니다. 기존 저장 자료를 다시 파싱하거나 변환하지 않습니다. |
| 일부 실패한 예보가 1시간 캐시됨 | 일부 결과에 오류가 있어도 완전 성공으로 처리했습니다. 부분 실패 캐시는 5분 후 다시 조회하고 기존 1분 재요청 제한은 유지합니다. |
| 계정 화면 종료 후 예보 요청 지속 | 계정별 클라이언트 수명에 맞춰 대기열과 요청을 정리합니다. 응답 헤더 이후 JSON 본문을 읽는 동안에도 취소·시간 제한이 유효합니다. |
| 오류/자료 없음 안내 혼동 | 조회 실패와 제공 자료 없음을 구분하고 내부 오류 대신 한국어 안내를 표시합니다. |
| 화면 코드 로딩 실패 시 빈 화면 | 인증된 화면에 오류 경계와 다시 불러오기 안내를 추가했습니다. 인증 검사를 건너뛰지 않습니다. |
| 초기 번들 및 개발 의존성 | Journal, SessionForm, Statistics를 필요한 시점에 불러옵니다. Vite 8.2.6 및 잠금 파일의 취약 의존성을 수정 버전으로 갱신했습니다. |

## 이번 변경 파일

- `src/App.jsx`, `src/components/ScreenBoundary.jsx`: 화면 분리 로딩/오류 처리.
- `src/journal/Journal.jsx`, `src/journal/routeState.js`: 잘못된 수정 경로 차단, 삭제 중 중복 호출 방지, 예보 요청 정리.
- `src/journal/SessionForm.jsx`, `src/services/validateTides.js`: 쓰기 전 조석 검증.
- `src/journal/SpotInput.jsx`, `src/services/placeSearch.js`: 검색 취소/캐시 경합/키보드 선택.
- `src/journal/ConditionsEditor.jsx`, `src/journal/useConditions.js`: 자료 없음과 오류 안내.
- `src/services/conditionApi.js`, `src/services/marineApi.js`: 응답 단위 검증.
- `src/services/recommendationForecast.js`, `src/lib/abortableFetch.js`, `src/recommendations/Recommendations.jsx`: 캐시 수명/요청 취소/초기 준비 상태.
- `package.json`, `package-lock.json`: 보안 패치.
- `supabase/migrations/20261203000000_timezone_condition_validation.sql`: 해외 조석과 fractional-offset 표본 검증.
- `supabase/tests/database/timezone_conditions.test.sql`: 조석/IANA/DST/원본 시각/RLS 회귀 검증.
- `tests/phase10.test.js`, `tests/phase10Services.test.js`: 발견한 문제의 회귀 검증.
- `tests/conditions.test.js`, `tests/marine.test.js`: 응답 단위가 포함된 정확한 API fixture.
- `tests/browser/qa.html`, `tests/browser/qa.jsx`: 저장되지 않는 가상 자료로 실제 UI 컴포넌트를 실행하는 개발 전용 fixture.
- `README.md`, `docs/phase10-qa.md`: 결과와 수동 배포 절차.

## 보안 및 데이터 보존

실제로 실행한 로컬 SQL 테스트는 사용자 A/B 및 비로그인 역할을 분리하여 SELECT/INSERT/UPDATE/DELETE,
소유권 변경, 타인 스팟 연결, 조석/표본/장비/설정 접근 제한을 검증합니다.
회원 탈퇴 관련 SQL 검증도 로컬 합성 계정과 롤백 트랜잭션만 사용했습니다.

Edge Function 소스 검토 및 mocked handler 테스트에서:
- 허용된 Origin의 OPTIONS는 인증/외부 API 이전에 처리됩니다.
- 실제 검색은 Supabase Auth 사용자 검증을 거칩니다.
- 탈퇴는 서버의 `ACCOUNT_DELETION_ENABLED === 'true'`가 아니면 차단됩니다.
- 코드의 `verify_jwt = false`는 기존 설정입니다. 함수 내부 Auth 서버 검증을 없애지 않았습니다.
- 실제 운영 Origin allowlist, 토큰 만료/로그아웃, Kakao 로그인/연결 해제, 배포된 함수는 이번에 호출하지 않았습니다.

프런트 소스, .env.example, .env.local, Actions의 변수 **이름**이 모두
`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`로 일치함을 확인했습니다.
값은 출력하지 않았으며 환경 파일과 운영 비밀값을 변경하지 않았습니다.
추적된 환경 파일은 .env.example뿐입니다.
빌드 결과에서 알려진 서버 키 변수명, service-role JWT 및 Supabase secret-key 패턴이 없음을 확인했습니다.
이는 모든 형태의 비밀 유출을 증명하는 전면적인 비밀 스캔은 아닙니다.

기존 시각, 수동 조건, API 원본, 장비 이름, 일지 행을 업데이트/백필/삭제하지 않았습니다.
통계·추천·내보내기의 단위/중복 집계/원본 보존 검증은 자동 회귀 테스트와 소스 검토입니다.
운영 자료 전체의 풍속 단위 감사나 실제 건수 확인은 하지 않았습니다.

## 시간대 및 해양 자료

- 한국 판별은 기존 국가 메타데이터 검증을 유지하며 이름만으로 Asia/Seoul을 추정하지 않습니다.
- 정보가 부족한 과거 기록은 UTC를 유지합니다. 그 기록의 시간 변경은 검토가 필요합니다.
- 신규 조석 검증은 명시된 UTC를 해당 IANA 지역으로 표시해 비교합니다.
  DST 중복 시각의 두 UTC는 각각 유효할 수 있으며, 존재하지 않는 현지 시각은 거절합니다.
- 원본 UTC를 이동하지 않으며, 분 이하 조석 시각은 기존과 같이 거절합니다.
- Open-Meteo 풍속 요청은 `wind_speed_unit=kn`; 원본 응답 단위를 검증한 뒤 내부 m/s로 정규화합니다.
  표시 단위(kts/m/s)만 바꿔도 물리량은 바뀌지 않습니다.
- 과거 수동 풍속은 기존 provenance 로직에서 knots 의도를 유지합니다. 불명확한 값은 추정하지 않습니다.
- 해양과 날씨 API의 필드를 구분하고, 3시간 표시는 실제 시간별 표본을 참조합니다.
  방향을 산술 평균하지 않고, 자료가 없으면 보간하지 않습니다.
- KHOA 예측을 새로 연결하거나 Open-Meteo 해수면 값을 물때로 대체하지 않았습니다.

검토한 공식 명세:
[Marine API](https://open-meteo.com/en/docs/marine-weather-api),
[Weather API](https://open-meteo.com/en/docs),
[Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api).
실제 공급자 응답의 가용성이나 장기간 자료 범위를 운영 호출로 검증하지 않았습니다.

## 실행 결과

| 항목 | 결과 |
| --- | --- |
| `npm test` | 155개 통과, 실패/건너뜀 0 |
| `node tests/verifyInternationalMigration.mjs` | 159개 SQL assertion 통과 |
| `node tests/verifyLegacyTimezoneMigration.mjs` | 48개 통과 |
| `node tests/verifyEquipmentMigration.mjs` | 5개 통과 |
| `npm run build` | Vite 8.2.6 성공 |
| `npm audit --json` | 알려진 취약점 0 |
| `npm audit --omit=dev --json` | 알려진 취약점 0 |
| `git diff --check` | 통과 |
| lint / typecheck | 별도 스크립트 없음 |

SQL runner는 로컬 Docker `supabase_db_wave-log`만 사용하고 모든 fixture/임시 migration 적용을 롤백했습니다.
`supabase test db`로 운영 DB를 테스트한 것이 아닙니다.
탈퇴 외부 연동은 mocked 테스트이며, 실제 Kakao unlink/Supabase Admin 삭제는 실행하지 않았습니다.

최종 초기 JS 청크는 약 408.05 kB (gzip 116.93 kB)입니다.
작업 시작 시 약 676.88 kB (gzip 196.60 kB)보다 줄었습니다.
전체 다운로드 합계나 실제 휴대폰 속도가 같은 비율로 개선되었다는 의미는 아닙니다.
최종 빌드에서 청크 크기 및 혼합 import 경고는 발생하지 않았습니다.
`/wave-log/assets/` 경로와 기존 GitHub Pages workflow를 유지했습니다.

## 브라우저 검증 범위

360px 화면에서 합성 자료를 사용한 캘린더, 긴 스팟 이름 줄바꿈, 조건 입력 화면과 24시간 wheel의 렌더링을 확인했습니다.
확인한 상호작용: 평점 키보드 3→4, 파고 1→1.7 입력, 시간 wheel 키보드 09→10, 직접 입력 23:45 적용.
운영 계정 저장이나 삭제는 하지 않았습니다.

개별 초기화 버튼 클릭 뒤 검증 브라우저 연결이 멈췄습니다.
다른 탭에서도 이후 클릭 결과가 확인되지 않아, 그 이후 viewport 변경 결과는 유효한 테스트로 집계하지 않습니다.
개별 복원 확인, 전체 390/430px·태블릿·데스크톱 조작, 전체 계정/검색/추천 흐름의 이번 브라우저 재검증은 미완료입니다.
브라우저 크기 설정은 원상 복구했습니다.
자동 테스트를 통과한 것과 실제 화면 조작 검증을 구분해야 합니다.

실제 iPhone Safari의 소프트 키보드/터치/주소창 크기 변화는 테스트하지 않았습니다.
디자인 또는 CSS 변경으로 확인되지 않은 문제를 덮지 않았습니다.
`tests/browser/qa.html`은 개발용이며 배포 번들 진입점에 포함되지 않습니다.

## 남은 항목

- **P0:** 이번 점검에서 확인된 항목 없음. 전면 보안 보증을 뜻하지 않습니다.
- **P1 / 해외 저장 배포 전:** 아래 SQL을 운영 스키마와 대조하고 수동 적용해야 합니다.
  이전 서버는 해외 조석 및 UTC :30/:45 표본을 거절할 수 있습니다.
  조석 사전 검증은 부분 저장 방지책이지 마이그레이션을 대신하는 기능이 아닙니다.
- **P1 / 탈퇴 활성화 전:** 격리 프로젝트의 실제 일회용 Kakao 계정으로 승인된 E2E 검증이 필요합니다.
  그때까지 서버 flag를 false/미설정으로 유지합니다. 운영 값은 이번에 읽거나 변경하지 않았습니다.
- **P2:** 모든 모바일 폭/데스크톱/실제 Safari에서 입력·복원·검색·추천·계정·내보내기 흐름을 다시 확인해야 합니다.
- **P2:** 세션/조건/표본 저장은 여러 요청으로 나뉩니다. 재시도 ID 재사용은 있지만 모든 쓰기를 묶은 단일 트랜잭션은 아닙니다.
  네트워크 응답 유실이나 중간 실패에 대한 별도 idempotent RPC 설계는 추후 검토 대상입니다.
- **P2:** 전체 이력과 JSON 내보내기는 메모리에 로드합니다. 큰 데이터셋의 메모리·속도 측정은 하지 않았습니다.
  일지 offset 페이지 조회는 동시 쓰기에 일관된 스냅샷을 보장하지 않으며 스팟 조회는 서버 행 제한 영향을 받을 수 있습니다.
- **P2:** 국가/시간대 근거가 없는 과거 기록은 사용자 확인 없이 시간 편집 가능 상태로 바꾸지 않았습니다.
- **P3:** 검색 제한은 실행 인스턴스별 메모리 카운터이며 전역 quota 제어가 아닙니다. 실제 트래픽 기반 보강 여부를 판단해야 합니다.

## 수동 배포 절차

1. 운영 백업/PITR 가능 여부와 복원 절차를 먼저 확인합니다. SQL 파일을 검토하고 적용 시간을 정합니다.
2. 올바른 저장소에서 연결/이력을 확인합니다. 실제 비밀값은 명령이나 보고서에 넣지 않습니다.

```sh
cd /Volumes/GAYOMEE/wave-log
npx supabase login
npx supabase link --project-ref mtfbtokzodgmppcmbghu
npx supabase migration list --linked
npx supabase db push --linked --dry-run
```

3. dry-run의 모든 pending 파일을 검토합니다. 예상과 다른 이전 마이그레이션도 있다면 먼저 중단하고 이력을 대조합니다.
   새 파일은 `20261203000000_timezone_condition_validation.sql`입니다.
4. 적용을 결정한 사용자만 아래 명령을 실행합니다.

```sh
npx supabase db push --linked
npx supabase migration list --linked
```

5. SQL은 조석 validator 교체, 실행 권한 명시, marine timestamp CHECK 교체, 설명 갱신만 합니다.
   행 백필이나 삭제는 없습니다. CHECK 재검증에는 테이블 스캔/잠금이 필요할 수 있습니다.
   적용 후 해당 version이 Remote에 있는지 확인하고, 승인된 비운영 데이터로 해외 조석/표본 저장을 검증합니다.
6. 그 후 사용자 검토 및 커밋/푸시로 기존 GitHub Pages workflow를 실행합니다.
   이번 작업은 커밋/푸시/배포를 하지 않습니다. 환경 변수 이름이나 Kakao OAuth redirect 변경은 필요 없습니다.
7. 이번 수정 자체에는 Edge Function 변경/재배포가 필요 없습니다.
   Phase 9 서버 준비와 탈퇴 E2E는 별도이며, 탈퇴 flag를 자동으로 켜지 않습니다.

### 되돌리기 주의

이 마이그레이션은 기존 데이터를 변환하지 않습니다.
아직 새 해외 자료를 쓰지 않았다면 검토된 이전 validator/CHECK를 다시 적용하는 보상 마이그레이션을 준비할 수 있습니다.
새 해외 조석이나 :30/:45 표본을 저장한 뒤에는 이전 제약으로 되돌리면 그 자료가 부적합해집니다.
롤백을 위해 해당 행을 삭제하거나 UTC를 바꾸지 말고 전방 수정 또는 검증된 백업 복원을 계획해야 합니다.
