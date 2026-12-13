# 해안선 데이터 운영 안내

## 후보와 선택

| 후보 | 확인한 내용과 결정 |
| --- | --- |
| [OSM Data 해안선](https://osmdata.openstreetmap.de/data/coastlines.html) | 전 세계 OSM 해안선. 오류 복구와 최대 100점 라인 분할이 적용된 WGS84/3857 Shapefile. 이 작업에서 받은 WGS84 ZIP은 929,374,191바이트. 원시 OSM은 진행 방향 왼쪽이 육지이나 이 ZIP의 출력 라인에 그 규약을 그대로 적용할 수 없었습니다. |
| [OSM Data 육지](https://osmdata.openstreetmap.de/data/land-polygons.html) / [바다](https://osmdata.openstreetmap.de/data/water-polygons.html) | WGS84/3857로 제공되는 육지·해양 면. split 파일은 경계를 겹치게 자르므로 인위적인 타일 경계를 해안선으로 쓰지 않습니다. WGS84 육지 ZIP은 932,807,602바이트였으며 선의 양쪽을 대조하는 데만 사용했습니다. 바다는 육지의 반대 표현이어서 별도 다운로드하지 않았습니다. |
| [Natural Earth 1:10m](https://www.naturalearthdata.com/downloads/10m-physical-vectors/), [이용 조건](https://www.naturalearthdata.com/about/terms-of-use/) | 전 세계 해안선 약 2.93MB, 퍼블릭 도메인. 지도 축척에 맞춰 일반화한 선이라 해변 단위 방파제·하구·100m급 접선을 평가할 근거로 사용하지 않았습니다. |
| [NOAA GSHHG](https://www.ngdc.noaa.gov/mgg/shorelines/shorelines.html) | WGS84 글로벌 계층형 폴리곤, 여러 해상도, LGPL. NOAA 목록의 2.3.7은 2017년판이며 최신 해안 시설 반영을 보장하지 않습니다. OSM 데이터와 섞지 않았습니다. |
| [공용 Overpass](https://dev.overpass-api.de/overpass-doc/en/preface/commons.html) | 공유 자원이며 앱의 백엔드로 사용하는 방식은 적절하지 않습니다. 개발 중 공개 양양 범위로 보낸 단일 후보 요청이 거부되어 중단했습니다. 자산 생성과 런타임에는 사용하지 않습니다. |

선택한 원본은 **2026-12-12 OSM Data WGS84 해안선+분할 육지**입니다. 원본 주소, 바이트, SHA-256, 스냅샷 식별자는 [배포 매니페스트](../public/coastline/manifest.json)에 있습니다. 좌표 정밀도는 원본 지도화 품질과 다릅니다. 균일한 공간 해상도를 가정하지 않습니다.

원시 OSM의 [육지 왼쪽·물 오른쪽 규약](https://wiki.openstreetmap.org/wiki/Tag:natural=coastline)을 정제된 ZIP에 가정하지 않았습니다. 실제 결과는 타일별 중복 포함해서 검사한 선분 중 **11,913개가 원본 진행 방향 왼쪽에 바다**, **1,627개는 불명확**, 확인된 오른쪽 바다는 0개였습니다. 폴리곤 근거로 확인된 구간만 런타임에서 바다 오른쪽으로 정규화합니다. 불명확한 선도 버리지 않고 충돌 검출에 사용하되, 방향 근거에는 사용하지 않습니다.

## 재생성과 배포

Python 3.9~3.12 환경을 사용합니다. 이후 버전에서 생성 의존성을 업데이트할 때는 동일 원본으로 결과 차이를 검토합니다. 한 번의 전체 원본 다운로드에는 약 1.86GB가 필요합니다. 사용자나 CI가 다운로드할 필요는 없습니다.

~~~sh
work="$(mktemp -d)"
python3 -m venv "$work/venv"
"$work/venv/bin/pip" install -r scripts/coastline/requirements.txt
curl -fL 'https://osmdata.openstreetmap.de/download/coastlines-split-4326.zip' -o "$work/coast.zip"
curl -fL 'https://osmdata.openstreetmap.de/download/land-polygons-split-4326.zip' -o "$work/land.zip"
unzip -l "$work/coast.zip"
unzip -l "$work/land.zip"
"$work/venv/bin/python" scripts/coastline/build.py \
  --coastlines "$work/coast.zip" --land "$work/land.zip" \
  --version YYYYMMDD --out "$work/tiles"
~~~

1. 위 날짜를 두 아카이브의 실제 데이터 날짜로 바꿉니다. URL은 지정 날짜를 보존하지 않는 최신 파일 주소입니다. 동일한 결과를 재생성하려면 매니페스트 SHA-256과 일치하는 두 스냅샷을 별도로 보관해야 합니다. 체크인된 파생 데이터로 앱 자체는 그대로 빌드할 수 있습니다.
2. 배포 후보는 [regions.json](../scripts/coastline/regions.json)에서 명시합니다. 지리적 날짜변경선을 걸치는 구역은 두 직사각형으로 지정합니다. 생성기는 최대 0.125° 선택 구역마다 약 3.5km 여유 영역을 추가해 경계 양쪽의 선을 포함합니다. 선 끝을 자르면서 생기는 인공 꼭짓점을 만들지 않습니다.
3. 같은 영역의 육지 폴리곤을 합집합으로 결합합니다. 각 선분의 20%, 50%, 80% 지점에서 각각 좌우 4m/14m를 검사합니다. 모두 같은 쪽만 육지일 때 방향을 부여합니다. 유효하지 않은 좌표·타입·CRS를 거부하고, 중복점을 없애며, 필요한 폴리곤은 유효 지오메트리로 복구합니다. 선은 단순화하지 않으며 10^-6도 정수(현 배포 위도에서 셀 간격 약 0.11m 이하)로 저장합니다. 이는 위치 정확도 보증이 아닙니다.
4. 후보 매니페스트와 타일의 SHA/출처, 크기, 방향 집계와 대표 위치를 검토합니다. 검토한 매니페스트·타일만 기존 ODbL 고지와 함께 public/coastline에 반영하고 참조되지 않는 이전 타일을 제거합니다. 테스트와 빌드를 실행합니다. 원본 ZIP/압축 해제한 SHP는 저장소에 넣지 않습니다.
5. 기존 GitHub Pages 배포가 그대로 복사합니다. 서버 설정, Edge Function, DB, Secrets 변경은 필요 없습니다. 원본 두 파일은 각각 [일반 GitHub 파일 제한 100MiB](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)를 넘지만 배포 파일은 최대 90KB 미만입니다. [Pages 용량·트래픽 한도](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) 내에서 기존 인프라를 사용합니다.

현재 범위는 양양 죽도 일대, 제주 북동부 월정리 일대, 발레르 사방 일대, 발리 꾸따 일대, 일본 지바 쓰리가사키 일대의 **9개 타일**뿐입니다. 주변에 타일이 있다는 것이 해당 좌표에 추정이 가능하다는 뜻은 아닙니다. 전체 JSON은 **328,770바이트**, gzip 합계 **93,156바이트**입니다. 사용자 요청은 첫 진입에 매니페스트 2,291B(966B gzip) 한 번과 해당 타일 하나만 읽습니다. 타일 범위 762~89,876B(331~25,486B gzip), 해변 예시 발레르 40,083B(11,822B gzip). gzip은 동일 데이터를 레벨 9로 압축한 참고 크기이며 실제 전송 설정에 따라 달라집니다.

## 실제 위치 대조

아래 좌표의 위치는 링크한 공개 자료에서 얻었으며 방위 산출에는 **원본 OSM 지리 데이터만** 사용했습니다. 공개 위치와 해안의 모양을 대조한 것이지, 별도로 현장 방위를 측량하거나 예상 파도를 검증한 것이 아닙니다. 동일 장소명의 관광 핀·입수 핀이 다르면 결과도 다를 수 있습니다.

| 공개 좌표 (위도, 경도) | 결과 | 근거 |
| --- | --- | --- |
| [발레르 사방 사진 위치](https://commons.wikimedia.org/wiki/File:Sabang_Beach_Baler.jpg) 15.762022, 121.568156 | **56.58° 북동**, 점수 적용 자격 | 해안선 약 32m, 세 분석 거리의 최대 각차 0.43°. [발레르만](https://en.wikipedia.org/wiki/Baler_Bay) 안의 해안이며 만 전체 방향으로 일반화하지 않음. |
| [꾸따 해변 GeoNames](https://www.geonames.org/7529288/pantai-kuta.html) −8.72070, 115.16930 | **261.14° 서향**, 표시만 | 해안선 약 19m, 각차 14.89°로 표시 기준은 통과하지만 점수 기준(10°) 초과. |
| [양양 죽도 공개 예보 핀](https://michihiki.com/en/spot/kr-jukdo/guide) 37.97550, 128.76330 | 보류 | 해안선 약 284m의 해상 핀, 경쟁 선분이 가까워 한 방향을 채택하지 않음. |
| [제주 월정리 좌표](https://en.wikipedia.org/wiki/Woljeong-ri_Beach) 33.55590, 126.79610 | 보류 | 해안선 약 19m이나 검증 가능한 연결 선분이 분석 거리를 양쪽으로 채우지 못함. [제주관광공사 장소 안내](https://m.visitjeju.net/en/detail/view?contentsid=CONT_000000000500496&menuId=DOM_000001817000000001) |
| [지바 쓰리가사키 공개 예보 핀](https://surfbase.org/surf-forecast/japan/chiba/chiba-tsurigasaki-beach/) 35.34100, 140.39500 | 보류 | 해안선 약 72m. 가장 큰 좌우 접선 굽힘 약 49.4°로 47° 기준 초과. [지바 관광청 장소 안내](https://www.visitchiba.jp/spot/tsurigasaki-surfing-beach/) |
| [발레르 시가지 중심](https://en.wikipedia.org/wiki/Baler,_Aurora) 15.75833, 121.56250 | 제외 | 해안선 약 762m로 내륙 한도 초과. 원래 좌표 및 일반 예보는 유지. |

## 라이선스와 개인정보

해안선 파생 데이터는 [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/)입니다. 화면에는 [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)를 표시합니다. [OSMF 출처 표시 지침](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines)에 따라 배포 데이터의 [고지](../public/coastline/LICENSE.md)와 전체 다운로드 가능한 매니페스트·지역 타일을 함께 유지합니다. 공개 재배포하는 파생 데이터 자체에는 동일 라이선스를 유지하고 추가 제한을 두지 않습니다. 애플리케이션 코드와 사적 저널은 지리 데이터 아카이브에 포함되지 않습니다.

공개 타일은 같은 사이트에서 인증 정보와 referrer 없이 요청합니다. 사이트 호스트는 요청된 대략적인 타일 영역을 알 수 있지만 요청 경로에 정확한 좌표, 계정 정보, 일지, 선호도는 없습니다. 추정은 브라우저 안에서만 수행합니다. 공개 지도 서버, Overpass, 추가 날씨 요청, 주기적 업데이트 작업, 유료 서비스 또는 커뮤니티 기능을 추가하지 않습니다.
