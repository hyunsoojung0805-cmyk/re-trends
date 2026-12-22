(function () {
  "use strict";
  var PAGE = 40;
  var STOP = new Set(("부동산 개발 투자 사업 추진 매각 매입 인수 관련 위해 대한 통해 국내 서울 올해 내년 지난 최근 " +
    "기자 단독 종합 속보 뉴스 등 및 것 수 위 억 억원 조원 만에 첫 신규 확대 나선다 나서 본격 예정 전망 " +
    "미국 시장 기업 업계 대형 계획 오피스 호텔 리테일 물류센터 PF 리츠 펀드 신세계 그룹").split(" "));

  var state = { data: null, cat: "all", sub: "all", q: "", days: 7, pro: false, shown: PAGE };
  var EMBED = window.top !== window;
  var $ = function (id) { return document.getElementById(id); };

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function load() {
    if (window.__NEWS__) return Promise.resolve(window.__NEWS__);
    return fetch("data/news.json?t=" + Date.now()).then(function (r) { return r.json(); });
  }

  function readHash() {
    if (EMBED) return;
    var p = new URLSearchParams(location.hash.slice(1));
    state.cat = p.get("c") || "all";
    state.sub = p.get("s") || "all";
    state.q = p.get("q") || "";
    state.days = Number(p.get("d")) || 7;
    state.pro = p.get("p") === "1";
    $("pro").checked = state.pro;
    $("q").value = state.q;
    $("period").value = String(state.days);
  }
  function writeHash() {
    if (EMBED) return;
    var p = new URLSearchParams();
    if (state.cat !== "all") p.set("c", state.cat);
    if (state.sub !== "all") p.set("s", state.sub);
    if (state.q) p.set("q", state.q);
    if (state.days !== 7) p.set("d", state.days);
    if (state.pro) p.set("p", "1");
    var h = p.toString();
    history.replaceState(null, "", h ? "#" + h : location.pathname + location.search);
  }

  function label(tag) {
    var parts = tag.split(":"), c = state.data.categories[parts[0]];
    return c ? c.subs[parts[1]] : tag;
  }

  function inPeriod(items) {
    var cut = Date.now() - state.days * 864e5;
    return items.filter(function (i) { return Date.parse(i.published) >= cut; });
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return inPeriod(state.data.items).filter(function (i) {
      if (state.cat !== "all") {
        var pre = state.cat + ":" + (state.sub !== "all" ? state.sub : "");
        if (!i.tags.some(function (t) { return state.sub !== "all" ? t === pre : t.indexOf(pre) === 0; })) return false;
      }
      if (state.pro && !i.pro) return false;
      if (q && (i.title + " " + i.source).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }

  function timeText(iso) {
    var d = new Date(iso), diff = (Date.now() - d) / 6e4;
    if (diff < 60) return Math.max(1, Math.round(diff)) + "분 전";
    if (diff < 1440) return Math.round(diff / 60) + "시간 전";
    return (d.getMonth() + 1) + "." + d.getDate() + " " + String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  }
  function dayText(iso) {
    var d = new Date(iso), w = "일월화수목금토"[d.getDay()];
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var dd = new Date(d); dd.setHours(0, 0, 0, 0);
    var n = Math.round((today - dd) / 864e5);
    var base = (d.getMonth() + 1) + "월 " + d.getDate() + "일 (" + w + ")";
    return n === 0 ? "오늘 · " + base : n === 1 ? "어제 · " + base : base;
  }

  function renderTabs() {
    var cats = state.data.categories;
    var html = '<button data-c="all">전체</button>';
    Object.keys(cats).forEach(function (k) { html += '<button data-c="' + k + '">' + esc(cats[k].label) + "</button>"; });
    $("tabs").innerHTML = html;
    $("tabs").querySelectorAll("button").forEach(function (b) {
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", b.dataset.c === state.cat);
      b.onclick = function () { state.cat = b.dataset.c; state.sub = "all"; update(); };
    });
  }

  function renderSubs() {
    var box = $("subs");
    if (state.cat === "all") { box.innerHTML = ""; box.hidden = true; return; }
    box.hidden = false;
    var subs = state.data.categories[state.cat].subs;
    var html = '<button data-s="all">전체</button>';
    Object.keys(subs).forEach(function (k) { html += '<button data-s="' + k + '">' + esc(subs[k]) + "</button>"; });
    box.innerHTML = html;
    box.querySelectorAll("button").forEach(function (b) {
      b.setAttribute("aria-pressed", b.dataset.s === state.sub);
      b.onclick = function () { state.sub = b.dataset.s; update(); };
    });
  }

  function toks(t) {
    var out = new Set();
    t.replace(/[^0-9A-Za-z가-힣\s]/g, " ").split(/\s+/).forEach(function (w) {
      w = w.replace(/(은|는|이|가|을|를|의|에|로|으로|와|과|도|에서)$/, "");
      if (w.length >= 2) out.add(w);
    });
    return out;
  }
  // 비슷한 제목(같은 소식)을 하나로 묶기
  function group(items) {
    var groups = [];
    items.forEach(function (i) {
      var tk = i._tk || (i._tk = toks(i.title)), t = Date.parse(i.published);
      for (var g = 0; g < groups.length; g++) {
        var h = groups[g];
        if (h.t - t > 2 * 864e5) continue;
        var inter = 0;
        tk.forEach(function (w) { if (h.tk.has(w)) inter++; });
        if (inter >= 3 && inter / Math.min(tk.size, h.tk.size) >= 0.5) { h.more.push(i); return; }
      }
      groups.push({ lead: i, tk: tk, t: t, more: [] });
    });
    return groups;
  }

  function renderList(items) {
    var groups = group(items);
    $("count").textContent = "소식 " + groups.length.toLocaleString() + "건 · 기사 " + items.length.toLocaleString() + "건";
    if (!items.length) { $("list").innerHTML = '<li class="empty">조건에 맞는 기사가 없습니다.</li>'; $("more").hidden = true; return; }
    var html = "", lastDay = "";
    groups.slice(0, state.shown).forEach(function (g) {
      var i = g.lead;
      var day = dayText(i.published);
      if (day !== lastDay) { html += '<li class="day">' + day + "</li>"; lastDay = day; }
      var tags = i.tags.map(function (t) { return '<span class="tag">' + esc(label(t)) + "</span>"; }).join("");
      html += '<li class="item"><a class="title" href="' + esc(i.link) + '" target="_blank" rel="noopener">' + esc(i.title) +
        '</a><div class="meta"><span>' + esc(i.pro || i.source) + (i.pro ? ' <b class="pro">전문</b>' : "") + "</span><span>" + timeText(i.published) + "</span>" + tags + "</div>" + related(g.more) + "</li>";
    });
    $("list").innerHTML = html;
    $("more").hidden = groups.length <= state.shown;
  }

  function related(more) {
    if (!more.length) return "";
    return '<details class="rel"><summary>같은 소식 ' + more.length + "건 더 보기</summary><ul>" + more.map(function (m) {
      return '<li><a href="' + esc(m.link) + '" target="_blank" rel="noopener">' + esc(m.title) + '</a> <span class="muted">' + esc(m.source) + "</span></li>";
    }).join("") + "</ul></details>";
  }

  function bars(rows) {
    var max = Math.max.apply(null, rows.map(function (r) { return r[1]; }).concat([1]));
    return rows.map(function (r) {
      return "<li><span>" + esc(r[0]) + '</span><span class="bar"><i style="width:' + (r[1] / max * 100) + '%"></i></span><span class="n">' + r[1] + "</span></li>";
    }).join("");
  }

  function renderSide(items) {
    var periodItems = inPeriod(state.data.items);
    $("side-period").textContent = "· 최근 " + (state.days === 1 ? "24시간" : state.days + "일");
    var cats = state.data.categories, html = "";
    Object.keys(cats).forEach(function (c) {
      if (state.cat !== "all" && state.cat !== c) return;
      html += '<li class="grp">' + esc(cats[c].label) + "</li>";
      html += bars(Object.keys(cats[c].subs).map(function (s) {
        var tag = c + ":" + s;
        return [cats[c].subs[s], periodItems.filter(function (i) { return i.tags.indexOf(tag) >= 0; }).length];
      }));
    });
    $("stat-subs").innerHTML = html;

    var rc = {};
    items.forEach(function (i) { (i.regions || []).forEach(function (r) { rc[r] = (rc[r] || 0) + 1; }); });
    var regions = Object.keys(rc).map(function (k) { return [k, rc[k]]; }).sort(function (a, b) { return b[1] - a[1]; }).slice(0, 8);
    $("stat-regions").innerHTML = regions.length ? bars(regions) : '<li class="muted">해당 없음</li>';

    var wc = {};
    items.forEach(function (i) {
      var seen = {};
      i.title.replace(/[^0-9A-Za-z가-힣\s]/g, " ").split(/\s+/).forEach(function (w) {
        w = w.replace(/(은|는|이|가|을|를|의|에|로|으로|와|과|도|서|에서|까지)$/, "");
        if (w.length < 2 || STOP.has(w) || /^\d+$/.test(w) || seen[w]) return;
        seen[w] = 1; wc[w] = (wc[w] || 0) + 1;
      });
    });
    var words = Object.keys(wc).filter(function (k) { return wc[k] >= 2; })
      .sort(function (a, b) { return wc[b] - wc[a]; }).slice(0, 18);
    $("stat-words").innerHTML = words.length ? words.map(function (w) {
      return '<button data-w="' + esc(w) + '">' + esc(w) + " <small>" + wc[w] + "</small></button>";
    }).join("") : '<span class="muted">해당 없음</span>';
    $("stat-words").querySelectorAll("button").forEach(function (b) {
      b.onclick = function () { state.q = b.dataset.w; $("q").value = state.q; update(); window.scrollTo(0, 0); };
    });
  }

  var DAY = 864e5;
  function renderMap() {
    if (!window.KeywordMap) return;
    var now = Date.now(), d = state.days * DAY;
    var base = state.data.items.filter(function (i) { return !state.pro || i.pro; });
    var cur = base.filter(function (i) { var t = Date.parse(i.published); return t >= now - d; });
    var oldest = base.reduce(function (m, i) { return Math.min(m, Date.parse(i.published)); }, now);
    var comparable = oldest <= now - 1.8 * d;
    var prev = comparable ? base.filter(function (i) { var t = Date.parse(i.published); return t >= now - 2 * d && t < now - d; }) : null;
    var pl = state.days === 1 ? "24시간" : state.days + "일";
    $("kmap-period").textContent = "· 최근 " + pl + (state.pro ? " · 전문 매체" : "");
    // 같은 소식을 다룬 여러 기사는 1건으로 (한 소식이 맵을 독차지하지 않게)
    var leads = function (arr) { return group(arr).map(function (g) { return g.lead; }); };
    window.KeywordMap.render({
      el: $("kmap"), items: leads(cur), prev: prev ? leads(prev) : null, categories: state.data.categories,
      onPick: function (c, s, w) {
        state.cat = c; state.sub = s; state.q = w; $("q").value = w; update();
        document.querySelector(".layout").scrollIntoView({ behavior: "smooth" });
      }
    });
  }

  function renderHeads() {
    var hs = state.data.headlines || [];
    $("heads").parentNode.hidden = !hs.length;
    $("heads").innerHTML = hs.map(function (h, n) {
      var img = h.image ? '<span class="himg"><img src="' + esc(h.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></span>' : "";
      return '<a class="hcard' + (n === 0 ? " hmain" : "") + (img ? "" : " noimg") + '" href="' + esc(h.link) + '" target="_blank" rel="noopener">' + img +
        '<span class="htxt"><span class="htag">' + esc(h.tags.slice(0, 2).map(label).join(" · ")) + "</span><strong>" + esc(h.title) +
        '</strong><span class="hmeta">' + esc(h.source) + " · " + timeText(h.published) + " · 언론사 " + h.sources + "곳 보도</span></span></a>";
    }).join("");
    $("heads").querySelectorAll("img").forEach(function (im) {
      im.onerror = function () { var c = im.closest(".hcard"); im.parentNode.remove(); c.classList.add("noimg"); };
    });
  }

  function update(keepShown) {
    if (!keepShown) state.shown = PAGE;
    writeHash();
    renderTabs(); renderSubs();
    var items = filtered();
    renderList(items); renderSide(items);
    if (!keepShown) renderMap();
  }

  function init(data) {
    state.data = data;
    var u = new Date(data.updated);
    $("updated").textContent = "업데이트 " + (u.getMonth() + 1) + "." + u.getDate() + " " +
      String(u.getHours()).padStart(2, "0") + ":" + String(u.getMinutes()).padStart(2, "0");
    readHash();
    renderHeads();
    var t;
    $("q").oninput = function () { clearTimeout(t); t = setTimeout(function () { state.q = $("q").value; update(); }, 200); };
    $("pro").onchange = function () { state.pro = $("pro").checked; update(); };
    $("period").onchange = function () { state.days = Number($("period").value); update(); };
    $("more").onclick = function () { state.shown += PAGE; update(true); };
    update();
    var lastW = 0;
    var ro = new ResizeObserver(function () { var w = $("kmap").clientWidth; if (w !== lastW) { lastW = w; renderMap(); } });
    ro.observe($("kmap"));
  }

  load().then(init).catch(function () {
    $("updated").textContent = "데이터를 불러오지 못했습니다";
    $("list").innerHTML = '<li class="empty">잠시 후 다시 시도해 주세요.</li>';
  });
})();
