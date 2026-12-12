# Phase 12.1 검증 및 운영 적용

- 차트의 620px CSS 상한을 제거했습니다. 부모 측정 폭으로 좌표와 눈금을 다시 계산하며, 높이는 152~260px로 제한합니다. 실제 시간·값, 결측 구간, 선택 상태는 유지합니다.
- 전체 일지는 소유자의 고유 세션, 분석 가능은 평점 출처와 최소 환경값을 통과한 세션, 유사는 선택 시각의 유사도 필터를 통과한 고유 세션입니다. 같은/다른 스팟 건수는 표시 한도 및 보드 선호 추정과 별개입니다. 목록에는 최대 4개와 매칭에 사용한 대표 환경값을 표시합니다. 유사도 설정과 선호 추정식은 변경하지 않았습니다.
- 선호 파도 입력은 설정 조회 실패 중에도 초안을 편집할 수 있지만 저장은 성공한 조회와 호환 스키마를 요구합니다. SQL 42703/PostgREST PGRST204는 스키마 안내, 계정 오류는 로그인 안내로 표시합니다. 재조회 시 수정한 쪽은 유지하고 나머지 쪽은 읽어 온 설정을 사용합니다.

## 수동 운영 절차

기존 20261212000000_preferred_wave_range.sql이 운영 DB에 있어야 저장할 수 있습니다. 새 마이그레이션은 없습니다. 운영 적용 여부는 이 작업에서 검증하지 않았습니다. Dashboard SQL Editor에서 읽기 전용 확인:

    select column_name, is_nullable
    from information_schema.columns
    where table_schema='public' and table_name='user_preferences'
      and column_name in ('preferred_wave_min_m', 'preferred_wave_max_m');

두 열이 모두 없고 해당 마이그레이션이 원격 이력에도 없다면, 백업 및 프로젝트를 확인하고 저장소에서 [Supabase CLI v3 절차](https://supabase.com/docs/reference/cli/supabase-db-push)를 진행합니다:

    npx supabase@3.6.0 migration list --remote=mtfbtokzodgmppcmbghu
    npx supabase@3.6.0 db push --remote=mtfbtokzodgmppcmbghu --skip-vault --dry-run

예상하지 않은 파일이나 이력/스키마 불일치가 있으면 중단합니다. 예정 파일을 검토한 뒤 수동 적용하고 원격 이력 및 위 열을 다시 확인합니다.

    npx supabase@3.6.0 db push --remote=mtfbtokzodgmppcmbghu --skip-vault
    npx supabase@3.6.0 migration list --remote=mtfbtokzodgmppcmbghu

열과 이력이 이미 있으면 마이그레이션을 재실행하지 않습니다. 화면에서 다시 불러오기를 누릅니다. 여전히 스키마 오류라면 실제 프로젝트 연결과 PostgREST 스키마 상태를 확인합니다. `repair`로 이력만 맞추지 않습니다.
