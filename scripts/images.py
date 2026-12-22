"""인기 소식의 원문 주소·대표 이미지를 언론사 공식 RSS와 기사 페이지의 og:image 에서 찾기."""
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

UA = "Mozilla/5.0 (compatible; re-trends-bot/1.0)"
MEDIA = "{http://search.yahoo.com/mrss/}"


def _get(url, limit=600_000):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=15) as r:
        return r.read(limit)


def _key(t):
    return re.sub(r"[^0-9A-Za-z가-힣]", "", t)[:24]


def _toks(t):
    return {w for w in re.sub(r"[^0-9A-Za-z가-힣\s]", " ", t).split() if len(w) >= 2}


class FeedCache:
    def __init__(self, known, max_fetch=40):
        self.known, self.cache, self.left = known, {}, max_fetch

    def items(self, domain):
        if domain in self.cache:
            return self.cache[domain]
        out = []
        base = domain.split(".", 1)[1] if domain.count(".") >= 2 and not domain.endswith((".co.kr", ".or.kr")) else domain
        urls = self.known.get(domain) or self.known.get(base) or []
        urls = urls + [f"https://{domain}/rss/allArticle.xml", f"https://www.{domain}/rss/allArticle.xml"]
        for u in urls:
            if self.left <= 0:
                break
            self.left -= 1
            try:
                root = ET.fromstring(_get(u, 3_000_000))
            except Exception:
                continue
            for it in root.iter("item"):
                img = ""
                for tag in (MEDIA + "content", MEDIA + "thumbnail", "enclosure"):
                    el = it.find(tag)
                    if el is not None and el.get("url"):
                        img = el.get("url")
                        break
                if not img:
                    m = re.search(r'<img[^>]+src="([^"]+)"', it.findtext("description", "") or "")
                    img = m.group(1) if m else ""
                out.append({"title": (it.findtext("title") or "").strip(), "link": (it.findtext("link") or "").strip(), "image": img})
            if out:
                break
        self.cache[domain] = out
        return out


def og_image(url):
    try:
        html = _get(url).decode("utf-8", "ignore")
    except Exception:
        return ""
    for pat in (r'<meta[^>]+property=["\']og:image["\'][^>]+content=["\']([^"\']+)',
                r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+property=["\']og:image'):
        m = re.search(pat, html, re.I)
        if m:
            return urllib.parse.urljoin(url, m.group(1).replace("&amp;", "&"))
    return ""


def find_original(item, feeds, host):
    dom = host(item.get("source_url", ""))
    if not dom:
        return None
    k, tk = _key(item["title"]), _toks(item["title"])
    for f in feeds.items(dom):
        if not f["link"]:
            continue
        ft = _toks(f["title"])
        if _key(f["title"]) == k or (tk and len(tk & ft) / max(1, min(len(tk), len(ft))) >= 0.7):
            return f
    return None


def group(items):
    """같은 소식 묶기 (app.js 의 group 과 같은 규칙)."""
    groups = []
    for i in items:
        tk, t = _toks(i["title"]), datetime.fromisoformat(i["published"])
        for g in groups:
            if g["t"] - t > timedelta(days=2):
                continue
            inter = len(tk & g["tk"])
            if inter >= 3 and inter / max(1, min(len(tk), len(g["tk"]))) >= 0.5:
                g["items"].append(i)
                break
        else:
            groups.append({"tk": tk, "t": t, "items": [i]})
    return groups


def _sig(g):
    from collections import Counter
    c = Counter(w for i in g["items"] for w in _toks(i["title"]))
    return {w for w, _ in c.most_common(3)}


def merge(groups):
    """대표 단어 3개 중 2개 이상이 겹치는 묶음끼리 한 번 더 합침."""
    out = []
    for g in groups:
        sg = _sig(g)
        for h in out:
            if len(sg & h["sig"]) >= 2 and abs((g["t"] - h["t"]).total_seconds()) < 3 * 86400:
                h["items"] += g["items"]
                h["sig"] = _sig(h)
                break
        else:
            g["sig"] = sg
            out.append(g)
    return out


def popular(items, n, hours=48):
    cut = datetime.now(timezone.utc) - timedelta(hours=hours)
    recent = [i for i in items if datetime.fromisoformat(i["published"]) >= cut]
    gs = merge(group(recent))
    gs.sort(key=lambda g: (len({i["source"] for i in g["items"]}), g["t"]), reverse=True)
    return gs[:n]


def attach_images(items, known, n, host):
    """인기 소식 n개에 대해, 아직 시도하지 않은 기사만 원문·이미지를 찾아 item에 기록."""
    feeds, found = FeedCache(known), 0
    for g in popular(items, n):
        if any(i.get("image") for i in g["items"]):
            found += 1
            continue
        for i in g["items"][:12]:
            if i.get("img_tried"):
                continue
            i["img_tried"] = True
            f = find_original(i, feeds, host)
            if not f:
                continue
            i["url"] = f["link"]
            i["image"] = f["image"] or og_image(f["link"])
            if i["image"]:
                found += 1
                break
    print(f"헤드라인 이미지: 인기 소식 {n}개 중 {found}개 확보", file=sys.stderr)


def headlines(items, n=5):
    """사이트 상단 헤드라인: 인기 소식 n개의 대표 기사."""
    out = []
    for g in popular(items, n * 2):
        members = g["items"]
        lead = max(members, key=lambda i: (bool(i.get("image")), bool(i.get("pro")),
                                           not i["title"].startswith("["), -abs(len(i["title"]) - 35)))
        tags = sorted({t for i in members for t in i["tags"]})
        out.append({
            "id": lead["id"], "title": lead["title"], "link": lead.get("url") or lead["link"],
            "image": lead.get("image", ""), "source": lead.get("pro") or lead["source"],
            "published": max(i["published"] for i in members), "sources": len({i["source"] for i in members}),
            "articles": len(members), "tags": tags,
        })
        if len(out) >= n:
            break
    return out
