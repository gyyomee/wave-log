# Phase 10.2 Ocean Diary UI

검증일: 2026-12-08 (Asia/Seoul)

## 적용 범위

기존 React 화면의 표현만 변경했습니다. 캘린더 / 파도 추천 / 마이페이지 구조와
일지 CRUD, 카카오 인증, API, 풍속 환산, 추천 계산, DB/RLS는 유지합니다.
마이그레이션, 원격 데이터 변경, 회원 탈퇴 활성화, 배포, 커밋, 푸시는 하지 않았습니다.

- 헤더: Wave Log만 표시. 가벼운 SVG 물결 장식.
- 캘린더: 개별 날짜 테두리 제거, 선택 원형 배경, 기록 있는 날짜당 점 하나.
- 목록: 실제 스팟/시간/보드/저장된 파고와 주기. 사진 없음.
- 상세: 스팟/시간, 수정/삭제, 보드/평점 요약, 줄바꿈 보존 메모.
- 상세 하단 캘린더 복귀: 이전 월/날짜/필터를 유지하고 가능한 경우 스크롤과 포커스 복원.
- 환경 정보: 기존 파고, 주기, 스웰 방향, 풍속/풍향, 수온/기온 및 시간 보존.
  데스크톱 표 / 모바일 시간별 카드, 단위 설정, 직접 수정값, 예측 안내 보존.
- 슈트, 물때, 조석, 기존 출처 정보도 기존 컴포넌트로 유지.
- 추천, 통계, 장비, 설정, 내보내기/탈퇴 확인에 공통 테마 적용.

## 공통 디자인 토큰

src/styles.css에서 관리합니다.

| 용도 | 값 |
| --- | --- |
| 배경 | #F8FBFC |
| 표면 | #FFFFFF |
| 연한 바다색 | #DCEEF5 |
| 옅은 배경 | #EDF6FA |
| 강조 | #2D839A |
| 진한 강조 | #16566B |
| 본문 | #20343D |
| 보조 글자 | #5F7782 |
| 테두리 | #DCE7EB |
| 위험 동작 | #A32335 |

보조 글자는 제안 색상보다 어둡게 조정했습니다. 일반 카드 반경 8px,
입력 6px, 내비게이션과 복귀 버튼은 요청한 둥근 형태입니다.
본문/숫자는 시스템 UI 글꼴, 브랜드/일부 제목만 손글씨 계열입니다.

## 글꼴과 라이선스

Gamja Flower (YoonDesign), SIL OFL 1.1.
공식 배포: https://github.com/google/fonts/tree/main/ofl/gamjaflower

Google Fonts에서 생성한 제목 문자 부분집합 WOFF2를 자체 제공하며 18,100 bytes입니다.
font-display: swap을 적용했고 실행 중 외부 폰트 요청이 없습니다.
원문 라이선스는 src/assets/fonts/OFL.txt와 public/licenses/gamja-flower-OFL.txt에 있습니다.
public/licenses 파일이 실제 dist/licenses에 포함되는 것을 빌드 후 확인했습니다.

아이콘 4종은 Lucide 공식 SVG이며 ISC / 해당 파생 부분 MIT 라이선스를 포함합니다.
공식 라이선스: https://github.com/lucide-icons/lucide/blob/main/LICENSE
public/licenses/lucide-LICENSE.txt가 배포에 포함됩니다.
추가 패키지 의존성은 없습니다.

## 변경 파일

현재 작업:
- src/styles.css
- src/journal/journal.css
- src/recommendations/recommendations.css
- src/components/AuthForm.jsx
- src/components/JournalHeader.jsx (신규)
- src/components/Icon.jsx (신규)
- src/journal/Journal.jsx
- src/journal/SessionRows.jsx (신규)
- src/journal/SessionDetail.jsx (신규)
- src/journal/useJournalScroll.js (신규)
- src/preferences/MyPage.jsx
- src/assets/ocean-band.svg (신규)
- src/assets/fonts/gamja-flower-headings.woff2, OFL.txt, README.md (신규)
- src/assets/icons/arrow-left.svg, chevron-left.svg, chevron-right.svg, plus.svg, LICENSE.txt (신규)
- public/licenses/gamja-flower-OFL.txt, lucide-LICENSE.txt (신규)
- tests/browser/ocean.html, ocean.jsx (신규)
- tests/oceanDiaryUI.test.js (신규)
- tests/journalCleanupUI.test.js
- tests/savedJournalUI.test.js
- docs/phase10-2-ocean-ui.md (이 문서)

이전 모바일 개선 작업의 미커밋 변경도 보존했습니다:
ConditionsEditor.jsx, SavedWaveTable.jsx, ConditionCards.jsx,
Recommendations.jsx, ForecastDates.jsx, tests/browser/recommendations.jsx,
tests/mobileConditionsUI.test.js 및 관련 CSS.

## 실제 실행한 검증

- npm test: 161개 통과 / 실패 0 / 건너뜀 0.
- npm run build: Vite 8.2.6 성공, 151 modules.
- git diff --check: 오류 없음.
- /wave-log/ 기본 경로와 GitHub Actions 설정 변경 없음.
- 브라우저 오류 로그: 검증 탭에서 error 0.
- 360 / 390 / 430 / 768 / 1280px 상세 레이아웃 확인.
  모바일에서는 카드, 태블릿/데스크톱에서는 표가 표시되며 페이지 가로 넘침 없음.
- 360px 내비게이션 줄바꿈을 발견하여 모바일 패딩만 수정.
- 캘린더 날짜 선택, 점 표시, 스팟 필터, 목록 전환, 상세 이동 확인.
- 캘린더 복귀: 2026-12-07 선택, 12월, 테스트 스팟 필터,
  스크롤 208px 및 기록 버튼 포커스 복원 확인.
- 격리된 화면에서 파고 0.8 -> 1.1 수정 후 상세에 반영,
  다른 시간의 0.8 값과 메모 줄바꿈 유지 확인.
- 시간 선택기: 키보드 아래 화살표로 09 -> 10, Escape로 닫힘 확인.
- 추천 마지막 날짜까지 탐색, 통계/장비/설정/탈퇴 확인 화면 표시 확인.
  내보내기와 탈퇴는 실행하지 않았습니다.

브라우저 검증은 tests/browser/ocean.html의 합성 자료와 실제 공유 컴포넌트를 사용했습니다.
자료는 메모리에만 있고 Supabase를 호출하거나 실제 일지를 변경하지 않습니다.
서비스 저장/권한 테스트는 기존 모의 테스트이며 이번 작업에서 운영 DB CRUD를 실행하지 않았습니다.

## 남은 확인 사항

- 실제 iPhone Safari / Android 키보드와 터치 기기는 별도 확인이 필요합니다.
- 제목 폰트는 현재 사용 문자만 포함하므로 새 제목 문자 추가 시 시스템 글꼴로 대체될 수 있습니다.
  동적 스팟명, 숫자, 입력에는 의도적으로 시스템 글꼴을 사용합니다.
- 플랫폼별 시스템 글꼴과 날짜 선택기 모양은 다를 수 있습니다.
- 이번 검증 화면은 실제 전체 SessionForm 저장의 종단간 검증을 대신하지 않습니다.
- 변경을 배포하려면 사용자가 별도로 검토 후 커밋/푸시해야 합니다.
