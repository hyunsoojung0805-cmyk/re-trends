# 부동산 개발동향

서울·국내 주요 부동산 개발동향을 자동으로 모아 보여주는 무료 웹페이지입니다.

- **개발동향**: 오피스, 호텔, 리테일, 물류센터, 데이터센터, 주거·복합
- **캐피탈마켓**: 투자자·운용사, 지분출자, 대주·PF, 연기금·공제회
- **신세계 관련**: 신세계그룹, 신세계프라퍼티

Google 뉴스 RSS를 분야별 검색어로 매시간 수집해 `data/news.json`에 저장하고, 정적 페이지(`index.html`)가 이를 읽어 분류·검색·통계(분야별 기사 수, 지역, 키워드)를 보여줍니다. 서버 비용 없이 GitHub만으로 돌아갑니다.

## 무료로 공개하기 (GitHub Pages, 약 10분)

1. GitHub에 로그인 후 새 저장소를 **Public**으로 만듭니다. (예: `re-trends`)
2. 이 폴더의 파일 전체를 저장소에 올립니다. (`.github` 폴더 포함)
   - 웹에서 올릴 경우: 저장소 화면 → **Add file → Upload files** → 폴더 내용 끌어놓기
   - `.github` 폴더가 숨김이라 안 올라가면, **Add file → Create new file**에서 이름을 `.github/workflows/update.yml`로 입력하고 내용을 붙여넣으세요.
3. **Settings → Pages** → Source: `Deploy from a branch`, Branch: `main` / `/(root)` → Save
4. **Settings → Actions → General** → Workflow permissions: `Read and write permissions` → Save
5. **Actions** 탭 → `뉴스 자동 수집` → **Run workflow** 로 첫 수집을 실행합니다.
6. 1~2분 뒤 `https://<깃허브아이디>.github.io/<저장소이름>/` 주소로 누구나 접속할 수 있습니다. 이후 매시간 자동 갱신됩니다.

## 검색어·분류 바꾸기

`scripts/config.py`만 수정하면 됩니다. 소분류 추가, 검색어 변경, 제외어, 지역 목록 모두 이 파일에 있습니다.

## 로컬에서 확인

```bash
python scripts/collect.py      # data/news.json 생성
python -m http.server 8000     # http://localhost:8000 접속
```

## 참고

- 기사 제목·링크만 표시하며 원문과 저작권은 각 언론사에 있습니다.
- 분류는 검색어 기준이라 한 기사가 여러 분야에 들어가거나 일부 어긋날 수 있습니다.
- 매일 매시간 실행해도 공개(Public) 저장소의 GitHub Actions는 무료입니다.

## 관련성 필터

연예·생활 기사, 부동산과 무관한 금융 기사, 소규모 주거·분양 기사, 서울·수도권·광역시 밖의 사업(1조원 이상 초대형은 예외), 300억원 미만 거래는 자동으로 숨깁니다. 신세계 관련 탭은 지역·규모와 관계없이 보여주되, 스타필드 입점 브랜드 소식은 뺍니다. 규칙은 `scripts/config.py` 아래쪽 "관련성 필터"에서 바꿀 수 있고, 숨긴 기사는 `data/news.json`의 `hidden`에 남아 있어 규칙을 완화하면 다시 나타납니다.

## 전문 매체

서울프라퍼티인사이트(SPI), 딜사이트, 딜북뉴스, 디벨로퍼뉴스, 대한경제, 네이버페이 부동산(머니스토리)은 매체를 지정해 따로 모으고, 제목 키워드로 분야를 자동 분류합니다. 화면의 "전문 매체만"을 켜면 이 매체 기사만 볼 수 있습니다. 매체 추가는 `scripts/config.py`의 `PRO_SOURCES`에서 합니다. Vietnam.vn 같은 해외 매체는 `FOREIGN_SOURCES`, `FOREIGN_TLDS`로 제외합니다.
