"""Google 뉴스 경유 링크 대신 기사 원문 주소를 언론사 공식 RSS에서 찾아 붙이기.

언론사 RSS(많은 곳이 /rss/allArticle.xml 사용)를 받아 제목이 같은 기사를 찾으면 item["url"]에 원문 주소를 기록합니다.
못 찾은 기사는 기존 Google 뉴스 링크를 그대로 씁니다.
"""
import re
import sys
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

UA = "Mozilla/5.0 (compatible; re-trends-bot/1.0)"


def _key(t):
    return re.sub(r"[^0-9A-Za-z가-힣]", "", t)[:24]


def _toks(t):
    return {w for w in re.sub(r"[^0-9A-Za-z가-힣\s]", " ", t).split() if len(w) >= 2}


class Feeds:
    def __init__(self, known, budget):
        self.known, self.cache, self.left, self.ok = known, {}, budget, 0

    def items(self, domain):
        if domain in self.cache:
            return self.cache[domain]
        out = []
        urls = list(self.known.get(domain, [])) + [f"https://{domain}/rss/allArticle.xml",
                                                   f"https://www.{domain}/rss/allArticle.xml"]
        for u in urls:
            if self.left <= 0:
                return []  # 이번 실행 예산 소진: 캐시하지 않고 다음 실행에 다시 시도
            self.left -= 1
            try:
                req = urllib.request.Request(u, headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=12) as r:
                    root = ET.fromstring(r.read(4_000_000))
            except Exception:
                continue
            out = [((it.findtext("title") or "").strip(), (it.findtext("link") or "").strip())
                   for it in root.iter("item")]
            out = [x for x in out if x[1].startswith("http")]
            if out:
                self.ok += 1
                break
        self.cache[domain] = out
        return out


def match(title, feed_items):
    k, tk = _key(title), _toks(title)
    for t, link in feed_items:
        if _key(t) == k:
            return link
        ft = _toks(t)
        if tk and ft and len(tk & ft) / min(len(tk), len(ft)) >= 0.7:
            return link
    return None


def attach(items, host, known, days=7, budget=120):
    """최근 기사 중 원문 주소가 없는 것에 붙이기. 한 기사는 최대 3번(3시간)까지 시도."""
    cut = datetime.now(timezone.utc) - timedelta(days=days)
    feeds, found, tried = Feeds(known, budget), 0, 0
    for i in items:
        if i.get("url") or i.get("url_try", 0) >= 3 or datetime.fromisoformat(i["published"]) < cut:
            continue
        dom = host(i.get("source_url", ""))
        if not dom or dom == "news.google.com":
            continue
        fi = feeds.items(dom)
        if feeds.left <= 0 and dom not in feeds.cache:
            break
        tried += 1
        link = match(i["title"], fi)
        if link:
            i["url"] = link
            found += 1
        else:
            i["url_try"] = i.get("url_try", 0) + 1
    have = sum(1 for i in items if i.get("url"))
    print(f"원문 링크: 이번에 {found}/{tried}건 연결, RSS 확인 {feeds.ok}곳, 전체 {have}/{len(items)}건 연결됨", file=sys.stderr)
