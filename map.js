/* 키워드 맵: 분야(대분류 > 소분류) 안에 키워드 칸을 배치. 칸 크기 = 기사 수, 색 = 직전 같은 기간 대비 증감 */
(function () {
  "use strict";
  var STOP = new Set(("부동산 개발 개발사업 사업 투자 추진 매각 매입 인수 관련 위해 대한 통해 국내 서울 올해 내년 지난 최근 " +
    "기자 단독 종합 속보 뉴스 등 및 것 수 위 억 억원 조원 만에 첫 신규 확대 나선다 나서 본격 예정 전망 시동 속도 " +
    "미국 시장 기업 업계 대형 계획 오피스 호텔 리테일 물류센터 물류 데이터센터 PF 리츠 펀드 신세계 그룹 " +
    "이유 가능 대해 이후 이번 앞두고 따라 위한 있는 없는 한다 했다 된다 나와 '' 강화 지원 선정 개최 공개 " +
    "돌파 달성 기록 규모 최대 최초 역대 연속 본격화 가속 박차 눈앞 주목 이어 다시 결국 사실상 분석 " +
    "업무협약 협약 체결 MOU 발표 공급 조성 건립 착공 준공 대출 자산 운용 투입 출자 지분 공제회 " +
    "가상 운영 시스템 검증 오픈 개장 개점 회수 영상 공략 실현 도입 활용 효과 영향 우려 기대 변화 경쟁 " +
    "시대 시작 진행 마련 제공 구축 전환 확보 성공 추가 대상 중심 일대 사업자 정부 서울시 넘게 이상 이하 가운데").split(" "));
  var PARTICLE = /(에서는|으로는|에서|으로|까지|부터|에게|은|는|이|가|을|를|의|에|로|와|과|도|만|나)$/;

  function tokens(title) {
    var out = {};
    title.replace(/\[[^\]]*\]/g, " ").replace(/[^0-9A-Za-z가-힣\s]/g, " ").split(/\s+/).forEach(function (w) {
      if (/\d/.test(w)) return;
      if (w.length > 2) w = w.replace(PARTICLE, "");
      if (w.length < 2 || STOP.has(w)) return;
      out[w] = 1;
    });
    return Object.keys(out);
  }

  var AMT = /(\d[\d,.]*)\s*(조|억)\s*(\d[\d,]*\s*억)?/;

  // 대표 단어 3개 중 2개 이상 겹치는 소식은 한 번 더 합치기 (같은 소식이 여러 칸으로 나뉘지 않게)
  function sig(st) {
    var c = {};
    st.members.forEach(function (i) { (i._tok = i._tok || tokens(i.title)).forEach(function (w) { c[w] = (c[w] || 0) + 1; }); });
    return Object.keys(c).sort(function (a, b) { return c[b] - c[a]; }).slice(0, 3);
  }
  function merge(stories) {
    var out = [];
    stories.sort(function (a, b) { return b.members.length - a.members.length; }).forEach(function (st) {
      var sg = sig(st);
      for (var k = 0; k < out.length; k++) {
        var same = sg.filter(function (w) { return out[k].sg.indexOf(w) >= 0; }).length;
        if (same >= 2) { out[k].members = out[k].members.concat(st.members); return; }
      }
      st.sg = sg; out.push(st);
    });
    return out;
  }

  // 소식(같은 내용 기사 묶음)마다 그 소식에서만 두드러지는 단어 2~3개 + 금액으로 핵심 문구 만들기
  function phrases(stories) {
    var df = {}, N = stories.length;
    stories.forEach(function (st) {
      var u = {};
      st.members.forEach(function (i) { (i._tok = i._tok || tokens(i.title)).forEach(function (w) { u[w] = 1; }); });
      st._u = u;
      Object.keys(u).forEach(function (w) { df[w] = (df[w] || 0) + 1; });
    });
    stories.forEach(function (st) {
      var tf = {}, n = st.members.length, lead = st.members[0].title;
      st.members.forEach(function (i) { i._tok.forEach(function (w) { tf[w] = (tf[w] || 0) + 1; }); });
      var sc = Object.keys(tf).map(function (w) {
        var pos = lead.indexOf(w);
        return { w: w, s: (tf[w] / n) * Math.log(1 + N / df[w]) * (pos >= 0 ? 1.2 : 1), pos: pos < 0 ? 999 : pos };
      }).sort(function (a, b) { return b.s - a.s; });
      var pick = [];
      sc.forEach(function (x) {
        if (pick.length >= 3) return;
        if (pick.some(function (p) { return p.w.indexOf(x.w) >= 0 || x.w.indexOf(p.w) >= 0; })) return;
        if (pick.length >= 2 && x.s < sc[0].s * 0.35) return;
        pick.push(x);
      });
      st.key = pick.length ? pick[0].w : "";
      var amts = {};
      st.members.forEach(function (i) { var m = i.title.match(AMT); if (m) { var a = m[0].replace(/\s+/g, ""); amts[a] = (amts[a] || 0) + 1; } });
      var amt = Object.keys(amts).sort(function (a, b) { return amts[b] - amts[a]; })[0];
      st.phrase = pick.sort(function (a, b) { return a.pos - b.pos; }).map(function (x) { return x.w; }).join(" ") +
        (amt ? " " + amt.replace(/원$/, "") : "");
      var tc = {};
      st.members.forEach(function (i) { i.tags.forEach(function (t) { tc[t] = (tc[t] || 0) + 1; }); });
      st.tag = Object.keys(tc).sort(function (a, b) { return tc[b] - tc[a]; })[0];
    });
  }

  // squarified treemap: rows → [{x,y,w,h,d}]
  function squarify(data, x, y, w, h) {
    var total = data.reduce(function (s, d) { return s + d.v; }, 0), out = [];
    if (!total || w <= 0 || h <= 0) return out;
    var scale = (w * h) / total, items = data.map(function (d) { return { d: d, a: d.v * scale }; });
    function worst(row, side) {
      var s = 0, mx = 0, mn = Infinity;
      row.forEach(function (r) { s += r.a; mx = Math.max(mx, r.a); mn = Math.min(mn, r.a); });
      return Math.max(side * side * mx / (s * s), (s * s) / (side * side * mn));
    }
    var row = [];
    while (items.length) {
      var side = Math.min(w, h), next = items[0];
      if (!row.length || worst(row.concat([next]), side) <= worst(row, side)) { row.push(items.shift()); continue; }
      lay();
    }
    if (row.length) lay();
    function lay() {
      var s = row.reduce(function (t, r) { return t + r.a; }, 0);
      if (w >= h) {
        var rw = s / h, cy = y;
        row.forEach(function (r) { var rh = r.a / rw; out.push({ x: x, y: cy, w: rw, h: rh, d: r.d }); cy += rh; });
        x += rw; w -= rw;
      } else {
        var rh2 = s / w, cx = x;
        row.forEach(function (r) { var cw = r.a / rh2; out.push({ x: cx, y: y, w: cw, h: rh2, d: r.d }); cx += cw; });
        y += rh2; h -= rh2;
      }
      row = [];
    }
    return out;
  }

  function color(ch) {
    if (ch === null) return "var(--m0)";
    if (ch >= 1) return "var(--u3)";
    if (ch >= 0.3) return "var(--u2)";
    if (ch > 0.05) return "var(--u1)";
    if (ch <= -0.5) return "var(--d3)";
    if (ch <= -0.2) return "var(--d2)";
    if (ch < -0.05) return "var(--d1)";
    return "var(--m0)";
  }
  function chText(ch, prev) {
    if (ch === null) return "";
    if (!prev) return "신규";
    var p = Math.round(ch * 100);
    return (p > 0 ? "▲" : p < 0 ? "▼" : "") + Math.abs(p) + "%";
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; });
  }

  /* opts: {el, items, prev (or null = 비교 불가), categories, perSub, onPick(cat, sub, word)} */
  function render(opts) {
    var el = opts.el, W = el.clientWidth, H = el.clientHeight, cats = opts.categories;
    var mobile = W < 640, perSub = mobile ? 3 : 6, html = "";
    var stories = merge(opts.stories.filter(function (st) { return st.members.length; }));
    phrases(stories);
    var tree = Object.keys(cats).map(function (c) {
      var subs = Object.keys(cats[c].subs).map(function (s) {
        var tag = c + ":" + s;
        var words = stories.filter(function (st) { return st.tag === tag && st.phrase; })
          .sort(function (a, b) { return b.members.length - a.members.length; }).slice(0, perSub)
          .map(function (st) { return { w: st.phrase, key: st.key, v: st.members.length, title: st.members[0].title }; });
        return { c: c, s: s, label: cats[c].subs[s], words: words, v: words.reduce(function (t, x) { return t + x.v; }, 0) };
      }).filter(function (x) { return x.v > 0; }).sort(function (a, b) { return b.v - a.v; });
      return { c: c, label: cats[c].label, subs: subs, v: subs.reduce(function (t, x) { return t + x.v; }, 0) };
    }).filter(function (x) { return x.v > 0; });

    var maxV = 1;
    tree.forEach(function (c) { c.subs.forEach(function (sb) { sb.words.forEach(function (k) { maxV = Math.max(maxV, k.v); }); }); });
    var LV = [8, 16, 28, 44, 62, 80];
    function shade(v) {
      var r = Math.log(1 + v) / Math.log(1 + maxV), n = Math.min(LV.length - 1, Math.floor(r * LV.length));
      return { bg: "color-mix(in srgb, var(--accent) " + LV[n] + "%, var(--bg))", dark: n >= 3 };
    }
    squarify(tree, 0, 0, W, H).forEach(function (cb) {
      var HD = 20;
      html += box(cb, "cat") + '<div class="mh mh-c" style="' + pos(cb.x, cb.y, cb.w, HD) + '">' + esc(cb.d.label) + "</div>";
      squarify(cb.d.subs, cb.x + 1, cb.y + HD, cb.w - 2, cb.h - HD - 1).forEach(function (sb) {
        var SH = 16, sd = sb.d;
        html += '<button class="mh mh-s" data-c="' + sd.c + '" data-s="' + sd.s + '" style="' + pos(sb.x, sb.y, sb.w, SH) + '">' + esc(sd.label) + "</button>";
        if (sb.h - SH < 18 || sb.w < 30) return;
        squarify(sd.words, sb.x, sb.y + SH, sb.w, sb.h - SH).forEach(function (kb) {
          var k = kb.d, area = kb.w * kb.h;
          var fs = Math.max(10, Math.min(20, Math.sqrt(area) / 6.5));
          var lines = Math.max(1, Math.floor((kb.h - 8) / (fs * 1.25)) - 1);
          var fits = kb.w > 36 && kb.h > fs * 1.3 + 6;
          var showSub = kb.h > fs * 2.6 + 18 && kb.w > 50;
          var sh = shade(k.v);
          html += '<button class="mt' + (sh.dark ? " dk" : "") + '" data-c="' + sd.c + '" data-s="' + sd.s + '" data-w="' + esc(k.key) + '" title="' +
            esc(k.title + " (기사 " + k.v + "건)") + '" style="' + pos(kb.x, kb.y, kb.w, kb.h) + ";background:" + sh.bg + '">' +
            (fits ? '<b style="font-size:' + fs.toFixed(0) + 'px;-webkit-line-clamp:' + Math.min(3, lines + (showSub ? 0 : 1)) + '">' + esc(k.w) + "</b>" +
            (showSub ? "<i>기사 " + k.v + "건</i>" : "") : "") + "</button>";
        });
      });
    });
    el.innerHTML = html || '<p class="empty">표시할 키워드가 없습니다.</p>';
    el.querySelectorAll("button").forEach(function (b) {
      b.onclick = function () { opts.onPick(b.dataset.c, b.dataset.s, b.dataset.w || ""); };
    });
  }
  function box(b, cls) { return '<div class="mb mb-' + cls + '" style="' + pos(b.x, b.y, b.w, b.h) + '"></div>'; }
  function pos(x, y, w, h) {
    return "left:" + x.toFixed(1) + "px;top:" + y.toFixed(1) + "px;width:" + Math.max(0, w).toFixed(1) + "px;height:" + Math.max(0, h).toFixed(1) + "px";
  }

  window.KeywordMap = { render: render };
})();
