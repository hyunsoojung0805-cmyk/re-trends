"""Google 뉴스 RSS에서 부동산 개발/캐피탈마켓/신세계 관련 기사를 모아 data/news.json 으로 저장.

외부 라이브러리 없이 파이썬 표준 라이브러리만 사용합니다.
실행: python scripts/collect.py
"""
import hashlib
import os
import json
import re
import sys
import time
import urllib.parse
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from config import (CATEGORIES, DROP_WORDS, EXCLUDE_WORDS, KEEP_DAYS, MIN_AMOUNT_EOK, NEED_WORDS, BIG_AMOUNT_EOK,  # noqa: E402
                    OTHER_REGIONS, PENSION_NEED, QUERY_WINDOW, REGIONS, TARGET_REGIONS,
                    FOREIGN_SOURCES, FOREIGN_TLDS, KEYWORDS, PRO_SOURCES, DEAL_WORDS, ASSET_WORDS, LOCAL_SOURCE_HINTS,
                    HEADLINE_COUNT, KNOWN_FEEDS)
import images  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "news.json"
KST = timezone(timedelta(hours=9))
UA = "Mozilla/5.0 (compatible; re-trends-bot/1.0)"


def fetch(query):
    q = f"{query} when:{QUERY_WINDOW}"
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode(
        {"q": q, "hl": "ko", "gl": "KR", "ceid": "KR:ko"})
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code != 429 or attempt == 3:
                raise
            time.sleep(15 * (attempt + 1))  # 요청이 많다고 하면 잠시 쉬었다 재시도


def clean_title(title, source):
    # Google 뉴스 제목 끝의 " - 언론사" 제거
    if source and title.endswith(" - " + source):
        title = title[: -len(" - " + source)]
    return re.sub(r"\s+", " ", title).strip()


def norm_key(title):
    return re.sub(r"[^0-9A-Za-z가-힣]", "", title)[:40]


def parse(xml_bytes):
    root = ET.fromstring(xml_bytes)
    for item in root.iter("item"):
        src_el = item.find("source")
        source = src_el.text.strip() if src_el is not None and src_el.text else ""
        src_url = (src_el.get("url") or "") if src_el is not None else ""
        title = clean_title(item.findtext("title", ""), source)
        link = item.findtext("link", "")
        pub = item.findtext("pubDate", "")
        try:
            dt = parsedate_to_datetime(pub).astimezone(timezone.utc)
        except Exception:
            continue
        yield {"title": title, "link": link, "source": source, "source_url": src_url, "published": dt.isoformat()}


SG_WORDS = ("신세계", "이마트", "스타필드", "SSG", "프라퍼티", "스타벅스", "조선호텔")


def max_amount_eok(title):
    """제목 속 금액 중 가장 큰 값을 억원 단위로. 없으면 None."""
    vals = []
    for num, unit in re.findall(r"(\d[\d,.]*)\s*(조|억)", title):
        try:
            v = float(num.replace(",", ""))
        except ValueError:
            continue
        vals.append(v * 10000 if unit == "조" else v)
    # '1조5000억' 같은 표기
    for jo, eok in re.findall(r"(\d+)\s*조\s*(\d[\d,]*)\s*억", title):
        vals.append(int(jo) * 10000 + int(eok.replace(",", "")))
    return max(vals) if vals else None


PRO_DOMAINS = {p["domain"]: p["name"] for p in PRO_SOURCES}
PRO_NAMES = {n: p["name"] for p in PRO_SOURCES for n in p["names"]}


def host(url):
    return urllib.parse.urlparse(url).netloc.lower().removeprefix("www.").removeprefix("m.")


def is_foreign(item):
    if item.get("source", "") in FOREIGN_SOURCES:
        return True
    h = host(item.get("source_url", ""))
    return bool(h) and h not in PRO_DOMAINS and any(h.endswith(t) for t in FOREIGN_TLDS)


def pro_name(item):
    return PRO_DOMAINS.get(host(item.get("source_url", ""))) or PRO_NAMES.get(item.get("source", ""))


def keyword_tags(title):
    tags = {tag for tag, words in KEYWORDS.items() if any(w in title for w in words)}
    if any(w in title for w in DEAL_WORDS) and any(w in title for w in ASSET_WORDS):
        tags.add("capital:investor")
    return sorted(tags)


def filter_tags(item):
    """관련 없는 기사면 빈 목록, 아니면 남길 태그 목록."""
    t = item["title"]
    if is_foreign(item):
        return []
    if "블로그" in item.get("source", "") or any(w in t for w in DROP_WORDS + EXCLUDE_WORDS) or not any(w in t for w in NEED_WORDS):
        return []
    tags = list(item["tags"])
    # 신세계 탭: 신세계 계열이 제목에 있어야 하고, 입점 브랜드 소식(○○, 스타필드점 오픈)은 제외
    if any(x.startswith("shinsegae:") for x in tags):
        head = re.split(r"[,，…]|\.\.\.", t)[0]
        regions = TARGET_REGIONS + OTHER_REGIONS
        tenant = (not any(w in head for w in SG_WORDS) and not any(w in head for w in regions)
                  and re.search(r"오픈|입점|매장|개점", t))
        if tenant or not any(w in t for w in SG_WORDS):
            tags = [x for x in tags if not x.startswith("shinsegae:")]
    other = [x for x in tags if not x.startswith("shinsegae:")]
    if other:
        drop = False
        amt = max_amount_eok(t)
        other_place = (any(w in t for w in OTHER_REGIONS)
                       or any(h in item.get("source", "") for h in LOCAL_SOURCE_HINTS))
        if (other_place and not any(w in t for w in TARGET_REGIONS)
                and not (amt and amt >= BIG_AMOUNT_EOK)):
            drop = True
        if amt is not None and amt < MIN_AMOUNT_EOK:
            drop = True
        if drop:
            tags = [x for x in tags if x.startswith("shinsegae:")]
    if "capital:pension" in tags and not any(w in t for w in PENSION_NEED):
        tags.remove("capital:pension")
    return sorted(tags)


def load_existing():
    if OUT.exists():
        try:
            d = json.loads(OUT.read_text(encoding="utf-8"))
            return d.get("items", []) + d.get("hidden", [])
        except Exception:
            return []
    return []


def main():
    items = {norm_key(i["title"]): i for i in load_existing()}
    errors = 0
    for cat_id, cat in CATEGORIES.items():
        for sub_id, sub in cat["subs"].items():
            tag = f"{cat_id}:{sub_id}"
            for query in sub["queries"]:
                try:
                    data = fetch(query)
                except Exception as e:
                    errors += 1
                    print(f"[warn] {query}: {e}", file=sys.stderr)
                    continue
                for it in parse(data):
                    if any(w in it["title"] for w in EXCLUDE_WORDS):
                        continue
                    key = norm_key(it["title"])
                    if not key:
                        continue
                    if key in items:
                        tags = set(items[key].get("tags", []))
                        tags.add(tag)
                        items[key]["tags"] = sorted(tags)
                        if not items[key].get("source_url"):
                            items[key]["source_url"] = it["source_url"]
                    else:
                        it["id"] = hashlib.md5(key.encode()).hexdigest()[:10]
                        it["tags"] = [tag]
                        items[key] = it
                time.sleep(2)

    # 전문 매체 지정 수집: 키워드로 분야 분류
    for src in PRO_SOURCES:
        for extra in src["queries"]:
            query = f"site:{src['domain']} {extra}".strip()
            try:
                data = fetch(query)
            except Exception as e:
                errors += 1
                print(f"[warn] {query}: {e}", file=sys.stderr)
                continue
            for it in parse(data):
                key = norm_key(it["title"])
                tags = keyword_tags(it["title"])
                if not key or not tags:
                    continue
                if key in items:
                    items[key]["tags"] = sorted(set(items[key].get("tags", [])) | set(tags))
                    items[key].setdefault("source_url", it["source_url"])
                else:
                    it["id"] = hashlib.md5(key.encode()).hexdigest()[:10]
                    it["tags"] = tags
                    items[key] = it
            time.sleep(2)

    cutoff = datetime.now(timezone.utc) - timedelta(days=KEEP_DAYS)
    kept = [i for i in items.values() if datetime.fromisoformat(i["published"]) >= cutoff]
    # 관련성 필터 (기존 기사에도 매번 다시 적용). 원래 태그는 raw_tags에 보관
    for i in kept:
        i.setdefault("raw_tags", i["tags"])
        i["raw_tags"] = sorted(set(i["raw_tags"]) | set(i["tags"]))
        i["tags"] = i["raw_tags"]
        i["tags"] = filter_tags(i)
    hidden = sum(1 for i in kept if not i["tags"])
    print(f"관련성 필터로 숨김: {hidden}건")
    for i in kept:
        i["regions"] = [r for r in REGIONS if r in i["title"]]
        pn = pro_name(i)
        if pn:
            i["pro"] = pn
        else:
            i.pop("pro", None)
    kept.sort(key=lambda i: i["published"], reverse=True)
    shown = [i for i in kept if i["tags"]]
    try:
        if os.environ.get("SKIP_IMAGES") != "1":
                images.attach_images(shown, KNOWN_FEEDS, HEADLINE_COUNT, host)
    except Exception as e:  # 이미지가 없어도 사이트는 동작
        print(f"[warn] 헤드라인 이미지: {e}", file=sys.stderr)

    if not kept and errors:
        print("수집 실패: 기존 데이터를 유지합니다.", file=sys.stderr)
        sys.exit(1)

    meta = {
        cid: {"label": c["label"], "subs": {sid: s["label"] for sid, s in c["subs"].items()}}
        for cid, c in CATEGORIES.items()
    }
    out = {
        "updated": datetime.now(KST).isoformat(timespec="minutes"),
        "categories": meta,
        "pro_sources": [p["name"] for p in PRO_SOURCES],
        "headlines": images.headlines(shown, 5),
        "count": len(shown),
        "items": shown,
        "hidden": [i for i in kept if not i["tags"]],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"saved {len(kept)} items ({errors} query errors)")


if __name__ == "__main__":
    main()
