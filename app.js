/* ============================================================
   KBL 기록실 — app.js
   데이터: ./data/*.json (빌드 스크립트 tools/build_data.py)
   ============================================================ */
(function () {
  "use strict";

  /* ---------- 상수 ---------- */
  var LEADER_CATS = [
    { key: "score", label: "득점", unit: "점" },
    { key: "rb", label: "리바운드", unit: "개" },
    { key: "ast", label: "어시스트", unit: "개" },
    { key: "stl", label: "스틸", unit: "개" },
    { key: "bs", label: "블록", unit: "개" },
    { key: "threep", label: "3점 성공", unit: "개" }
  ];
  var CAREER_CATS = [
    { key: "pts", label: "득점", unit: "점", idx: 4, kind: "sum" },
    { key: "rb", label: "리바운드", unit: "개", idx: 5, kind: "sum" },
    { key: "ast", label: "어시스트", unit: "개", idx: 6, kind: "sum" },
    { key: "stl", label: "스틸", unit: "개", idx: 7, kind: "sum" },
    { key: "bs", label: "블록", unit: "개", idx: 8, kind: "sum" },
    { key: "tp", label: "3점 성공", unit: "개", idx: 9, kind: "sum" },
    { key: "dd", label: "더블더블", unit: "회", kind: "special" },
    { key: "td", label: "트리플더블", unit: "회", kind: "special" },
    { key: "fo", label: "최다 퇴장", unit: "회", kind: "special" }
  ];
  var TEAM_RULES = [
    [/현대모비스|모비스|기아/, "#ef4444"],
    [/KCC|현대/, "#60a5fa"],
    [/KGC|정관장|KT&G|인삼|SBS/, "#d946ef"],
    [/DB|동부|TG|삼보|나래/, "#22c55e"],
    [/SK/, "#f97316"],
    [/삼성/, "#38bdf8"],
    [/오리온|동양|캐롯|데이원/, "#fb923c"],
    [/LG/, "#e879f9"],
    [/KTF|KT/, "#2dd4bf"],
    [/가스공사|전자랜드|대우|신세기/, "#fbbf24"],
    [/소노/, "#7dd3fc"]
  ];

  /* ---------- 상태 ---------- */
  var state = {
    tab: "home",
    season: null,
    leaderCat: "score",
    leaderMode: "tot",
    roundSeason: null,
    round: null,
    trendTeam: null,
    champSub: "finals",
    careerCat: "pts",
    careerQuery: ""
  };
  var D = null;

  /* ---------- 유틸 ---------- */
  var nf = new Intl.NumberFormat("ko-KR");
  function fmt(n) { return nf.format(n); }
  function f1(n) { return (Math.round(n * 10) / 10).toFixed(1); }
  function f3(n) { return (Math.round(n * 1000) / 1000).toFixed(3); }
  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function teamColor(team) {
    for (var i = 0; i < TEAM_RULES.length; i++) {
      if (TEAM_RULES[i][0].test(team || "")) return TEAM_RULES[i][1];
    }
    return "#94a3b8";
  }
  function dot(team) {
    return '<span class="dot" style="background:' + teamColor(team) + '" aria-hidden="true"></span>';
  }
  function norm(s) { return String(s || "").replace(/\s+/g, "").toLowerCase(); }
  function diffCell(v) {
    var cls = v > 0 ? "pos" : (v < 0 ? "neg" : "dim");
    var sign = v > 0 ? "+" : "";
    return '<td class="' + cls + '">' + sign + f1(v) + "</td>";
  }
  function seqHtml(seq) {
    if (!seq) return "";
    return '<span class="seq" aria-label="승패 현황 ' + esc(seq) + '">' +
      seq.split("").map(function (c) {
        return '<i class="' + (c === "O" ? "o" : "x") + '">' + c + "</i>";
      }).join("") + "</span>";
  }
  function fetchJSON(url) {
    return fetch(url, { cache: "no-cache" }).then(function (r) {
      if (!r.ok) throw new Error(url + " " + r.status);
      return r.json();
    });
  }
  function seasonById(id) {
    for (var i = 0; i < D.meta.seasons.length; i++) if (D.meta.seasons[i].id === id) return D.meta.seasons[i];
    return null;
  }
  function finalsByLabel(label) {
    for (var i = 0; i < D.champ.finals.length; i++) if (D.champ.finals[i].season === label) return D.champ.finals[i];
    return null;
  }
  function clubByName(name) {
    var n = norm(name);
    for (var i = 0; i < D.champ.clubs.length; i++) {
      var c = D.champ.clubs[i];
      if (norm(c.name) === n || norm(c.short) === n) return c;
      if (norm(c.name).indexOf(n) === 0) return c;
    }
    return null;
  }
  function standingsRow(seasonId, team) {
    var rows = (D.standings[seasonId] && D.standings[seasonId].rows) || [];
    var t = norm(team);
    for (var i = 0; i < rows.length; i++) if (norm(rows[i][1]) === t) return rows[i];
    return null;
  }

  /* ============================================================
     초기화
     ============================================================ */
  function boot() {
    Promise.all([
      fetchJSON("data/meta.json"),
      fetchJSON("data/standings.json"),
      fetchJSON("data/rounds.json"),
      fetchJSON("data/season_leaders.json"),
      fetchJSON("data/career.json"),
      fetchJSON("data/career_special.json"),
      fetchJSON("data/championships.json")
    ]).then(function (res) {
      D = {
        meta: res[0], standings: res[1], rounds: res[2], leaders: res[3],
        career: res[4], special: res[5], champ: res[6]
      };
      init();
    }).catch(function (err) {
      console.error(err);
      $("#loadError").hidden = false;
    });
  }

  function init() {
    var m = D.meta;
    state.season = m.currentSeason;
    state.roundSeason = m.currentSeason;

    // 헤더 · 푸터
    var cur = seasonById(m.currentSeason);
    $("#headerMeta").innerHTML =
      '<span class="dot-live" aria-hidden="true"></span>' +
      "<strong>기준일 " + esc(m.updatedText) + "</strong>" +
      "<span>" + esc(cur.label) + " 정규리그 " + fmt(cur.played) + "/" + fmt(cur.sched) + "경기</span>";
    $("#footerMeta").textContent =
      "기준일 " + m.updatedText + " · " + m.seasons.length + "개 시즌 · 통산 집계 " + fmt(m.careerGames) +
      "경기 · " + fmt(m.careerPlayers) + "명 선수";

    // 시즌 셀렉트
    var opts = m.seasons.map(function (s) {
      return '<option value="' + s.id + '">' + esc(s.label) + (s.status === "진행 중" ? " (진행 중)" : "") + "</option>";
    }).join("");
    $("#seasonSelect").innerHTML = opts;
    $("#roundSeasonSelect").innerHTML = opts;
    $("#seasonSelect").value = state.season;
    $("#roundSeasonSelect").value = state.roundSeason;

    // 라운드 기본값: 진행 중인 시즌의 마지막 라운드
    var rr = D.rounds[state.roundSeason].rounds;
    state.round = rr.length ? rr[rr.length - 1].r : 1;

    buildStaticControls();
    bindEvents();

    renderHome();
    renderSeason();
    renderRound();
    renderChamp();
    renderCareer();

    // 해시 라우팅
    applyHash();
    window.addEventListener("hashchange", applyHash);
  }

  function buildStaticControls() {
    $("#leaderCats").innerHTML = LEADER_CATS.map(function (c) {
      return '<button class="chip" role="tab" data-cat="' + c.key + '">' + c.label + "</button>";
    }).join("");
    $("#careerCats").innerHTML = CAREER_CATS.map(function (c) {
      return '<button class="chip" role="tab" data-cat="' + c.key + '">' + c.label + "</button>";
    }).join("");
  }

  function bindEvents() {
    // 메인 탭
    $all("#mainTabs .tab").forEach(function (btn) {
      btn.addEventListener("click", function () { setTab(btn.getAttribute("data-tab"), true); });
    });
    // 홈의 바로가기 버튼
    $all("[data-goto]").forEach(function (btn) {
      btn.addEventListener("click", function () { setTab(btn.getAttribute("data-goto"), true); });
    });

    // 연도별: 시즌 선택
    $("#seasonSelect").addEventListener("change", function (e) {
      state.season = e.target.value;
      renderSeason();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
    $("#seasonPrev").addEventListener("click", function () { stepSeason(-1); });
    $("#seasonNext").addEventListener("click", function () { stepSeason(1); });

    // 연도별: 개인 기록 리더
    $("#leaderCats").addEventListener("click", function (e) {
      var b = e.target.closest("[data-cat]");
      if (!b) return;
      state.leaderCat = b.getAttribute("data-cat");
      renderLeaders();
    });
    $("#leaderMode").addEventListener("click", function (e) {
      var b = e.target.closest("[data-mode]");
      if (!b) return;
      state.leaderMode = b.getAttribute("data-mode");
      renderLeaders();
    });

    // 라운드별
    $("#roundSeasonSelect").addEventListener("change", function (e) {
      state.roundSeason = e.target.value;
      var rounds = D.rounds[state.roundSeason].rounds;
      state.round = rounds.length ? rounds[rounds.length - 1].r : 1;
      state.trendTeam = null;
      renderRound();
    });
    $("#roundChips").addEventListener("click", function (e) {
      var b = e.target.closest("[data-round]");
      if (!b || b.disabled) return;
      state.round = Number(b.getAttribute("data-round"));
      renderRound();
    });
    $("#roundTableWrap").addEventListener("click", function (e) {
      var tr = e.target.closest("tr[data-team]");
      if (!tr) return;
      state.trendTeam = tr.getAttribute("data-team");
      renderRound();
    });
    $("#roundBars").addEventListener("click", function (e) {
      var row = e.target.closest("[data-team]");
      if (!row) return;
      state.trendTeam = row.getAttribute("data-team");
      renderRound();
    });
    $("#trendTeamSelect").addEventListener("change", function (e) {
      state.trendTeam = e.target.value;
      renderRound();
    });

    // 우승 기록실 서브탭
    $("#champSubtabs").addEventListener("click", function (e) {
      var b = e.target.closest("[data-sub]");
      if (!b) return;
      setChampSub(b.getAttribute("data-sub"), true);
    });

    // 통산 기록
    $("#careerCats").addEventListener("click", function (e) {
      var b = e.target.closest("[data-cat]");
      if (!b) return;
      state.careerCat = b.getAttribute("data-cat");
      renderCareer();
    });
    var search = $("#careerSearch");
    search.addEventListener("input", function () {
      state.careerQuery = search.value;
      $("#careerClear").hidden = !search.value;
      renderCareerTable();
    });
    $("#careerClear").addEventListener("click", function () {
      search.value = "";
      state.careerQuery = "";
      $("#careerClear").hidden = true;
      renderCareerTable();
      search.focus();
    });
  }

  /* ============================================================
     라우팅
     ============================================================ */
  function setTab(tab, push) {
    if (["home", "season", "round", "champ", "career"].indexOf(tab) < 0) tab = "home";
    state.tab = tab;
    $all("#mainTabs .tab").forEach(function (b) {
      var on = b.getAttribute("data-tab") === tab;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    $all(".panel").forEach(function (p) { p.classList.toggle("is-active", p.id === "panel-" + tab); });
    if (push) {
      var h = "#" + tab + (tab === "champ" && state.champSub !== "finals" ? "/" + state.champSub : "");
      if (location.hash !== h) history.replaceState(null, "", h);
    }
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function setChampSub(sub, push) {
    var valid = ["finals", "clubs", "coaches", "people", "mvp"];
    if (valid.indexOf(sub) < 0) sub = "finals";
    state.champSub = sub;
    $all("#champSubtabs .subtab").forEach(function (b) {
      var on = b.getAttribute("data-sub") === sub;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    $all(".subpanel").forEach(function (p) { p.classList.toggle("is-active", p.id === "sub-" + sub); });
    if (push) {
      var h = "#champ" + (sub === "finals" ? "" : "/" + sub);
      if (location.hash !== h) history.replaceState(null, "", h);
    }
  }

  function applyHash() {
    var raw = (location.hash || "#home").replace(/^#/, "");
    var parts = raw.split("/");
    var tab = parts[0] || "home";
    setTab(tab, false);
    if (tab === "champ") setChampSub(parts[1] || "finals", false);
  }

  /* ============================================================
     홈
     ============================================================ */
  function renderHome() {
    var m = D.meta;
    var seasons = m.seasons;

    // 1) 최근 챔피언 카드 (2025-26)
    var latest = null;
    for (var i = D.champ.finals.length - 1; i >= 0; i--) {
      if (!D.champ.finals[i].cancelled) { latest = D.champ.finals[i]; break; }
    }
    var club = clubByName(latest.champ);
    var vNum = club ? club.titleYears.indexOf(latest.season) + 1 : "";
    var row = standingsRow("S47G01", latest.champ);
    var regTxt = row ? (row[0] + "위 · " + row[3] + "승 " + row[4] + "패") : "";
    $("#heroChamp").innerHTML =
      '<div class="champ-top">' +
        '<div>' +
          '<div class="champ-label">' + esc(latest.season) + " 챔피언</div>" +
          '<div class="champ-team">' + esc(club ? club.name : latest.champ) + "</div>" +
          '<div class="champ-season">통산 ' + vNum + "번째 우승 · 현대모비스와 공동 최다</div>" +
        "</div>" +
        '<div class="champ-big">V' + vNum + "</div>" +
      "</div>" +
      '<div class="champ-rows">' +
        '<div class="champ-row"><span>감독</span><strong>' + esc(latest.coach) + "</strong></div>" +
        '<div class="champ-row"><span>챔프전</span><strong>' + esc(latest.result) + " vs " + esc(latest.runnerUp) + " " + seqHtml(latest.seq) + "</strong></div>" +
        '<div class="champ-row"><span>파이널 MVP</span><strong>' + esc(latest.mvp) + " (" + esc(latest.mvpTeam) + ")</strong></div>" +
        '<div class="champ-row"><span>정규리그</span><strong>' + esc(regTxt) + "</strong></div>" +
      "</div>";

    // 2) 대표 기록 카드
    var players = D.career.players;
    function topOf(idx) {
      var best = players[0];
      for (var k = 1; k < players.length; k++) if (players[k][idx] > best[idx]) best = players[k];
      return best;
    }
    var topPts = topOf(4), topBs = topOf(8), topTp = topOf(9);
    var ddTop = D.special.dd[0], tdTop = D.special.td[0], foTop = D.special.fo[0];
    var mostTitles = Math.max.apply(null, D.champ.clubs.map(function (c) { return c.titles; }));
    var topClubs = D.champ.clubs.filter(function (c) { return c.titles === mostTitles; });
    var topCoach = D.champ.coaches[0];

    var cards = [
      { label: "프로농구 시즌", v: seasons.length, u: "개 시즌", sub: "1997 ~ " + seasons[0].label + " · " + (seasons.length - 1) + "시즌 종료 + 1시즌 진행 중" },
      { label: "역대 최다 우승 구단", v: topClubs.map(function (c) { return c.short; }).join(" · "), u: "", raw: true, sub: "각 " + mostTitles + "회 (공동 1위)" },
      { label: "최다 우승 감독", v: topCoach.name, u: "", raw: true, sub: topCoach.titles + "회 · " + topCoach.titleSeasons[0].team + " 등" },
      { label: "통산 득점 1위", v: fmt(topPts[4]), u: "점", num: true, sub: topPts[1] + " · " + fmt(topPts[3]) + "경기" },
      { label: "통산 블록 1위", v: fmt(topBs[8]), u: "개", num: true, sub: topBs[1] + " · " + fmt(topBs[3]) + "경기" },
      { label: "통산 더블더블 1위", v: fmt(ddTop[2]), u: "회", num: true, sub: ddTop[0] + " · 31개 시즌 직접 집계" },
      { label: "통산 트리플더블 1위", v: fmt(tdTop[2]), u: "회", num: true, sub: tdTop[0] + " · 31개 시즌 직접 집계" },
      { label: "최다 퇴장(5반칙) 1위", v: fmt(foTop[2]), u: "회", num: true, sub: foTop[0] + " · 파울 5개 퇴장 기준" }
    ];
    $("#homeStats").innerHTML = cards.map(function (c) {
      var val = c.num ? fmt(c.v) : esc(c.v);
      return '<div class="stat-card">' +
        '<div class="stat-label">' + esc(c.label) + "</div>" +
        '<div class="stat-value">' + val + (c.u ? "<small>" + esc(c.u) + "</small>" : "") + "</div>" +
        '<div class="stat-sub">' + esc(c.sub) + "</div>" +
      "</div>";
    }).join("");

    // 3) 2026-27 현재 순위
    var curId = m.currentSeason;
    var curMeta = seasonById(curId);
    var curStand = D.standings[curId];
    $("#homeStandDate").textContent = curMeta.played + "/" + curMeta.sched + "경기 · " + curMeta.lastDate + " 기준";
    $("#homeStandings").innerHTML = curStand.rows.map(function (r) {
      return '<div class="mini-row">' +
        '<span class="rk' + (r[0] <= 3 ? " top" : "") + '">' + r[0] + "</span>" +
        dot(r[1]) +
        '<span class="team">' + esc(r[1]) + "</span>" +
        '<span class="rec">' + r[3] + "승 " + r[4] + "패</span>" +
        '<span class="pct">' + f3(r[5]) + "</span>" +
      "</div>";
    }).join("");

    // 4) 2026-27 개인 기록 선두 (경기당 평균)
    var curLeaders = D.leaders[curId];
    $("#homeLeaders").innerHTML = LEADER_CATS.map(function (c) {
      var top = ((curLeaders.cats[c.key] || {}).avg || [])[0];
      if (!top) return "";
      return '<div class="mini-leader">' +
        '<span class="cat">' + esc(c.label) + "</span>" +
        '<span class="who">' + esc(top[0]) + "<small>" + esc(top[1]) + "</small></span>" +
        '<span class="val">' + f1(top[3]) + esc(c.unit === "점" ? "점" : "") + "</span>" +
      "</div>";
    }).join("");

    $("#homeFootnote").textContent =
      "기준일 " + m.updatedText + " · " + curMeta.label + " 정규리그 " + curMeta.played + "/" + curMeta.sched +
      "경기 진행 중 · 통산 기록은 31개 시즌 정규리그 " + fmt(m.careerGames) + "경기 집계 · 더블더블·트리플더블·퇴장은 경기별 기록 직접 집계.";
  }

  /* ============================================================
     연도별 기록
     ============================================================ */
  function stepSeason(delta) {
    var list = D.meta.seasons;
    var cur = list.findIndex(function (s) { return s.id === state.season; });
    var next = cur + delta;
    if (next < 0 || next >= list.length) return;
    state.season = list[next].id;
    $("#seasonSelect").value = state.season;
    renderSeason();
  }

  function renderSeason() {
    var id = state.season;
    var s = seasonById(id);
    $("#seasonSelect").value = id;
    var list = D.meta.seasons;
    var idx = list.findIndex(function (x) { return x.id === id; });
    $("#seasonPrev").disabled = idx <= 0;
    $("#seasonNext").disabled = idx >= list.length - 1;

    renderSeasonBanner(s);
    renderStandings(s);
    renderLeaders();
  }

  function renderSeasonBanner(s) {
    var el = $("#seasonBanner");
    var st = D.standings[s.id];
    var f = finalsByLabel(s.label);
    var rows = st.rows;
    var cls = "", html = "";

    if (s.status === "진행 중") {
      cls = "is-live";
      html =
        '<div class="banner-main">' +
          '<div class="banner-kicker">진행 중 · ' + esc(s.label) + "시즌</div>" +
          '<div class="banner-title">' + esc(s.label) + " 정규리그 진행 중</div>" +
          '<div class="banner-meta">' + fmt(s.played) + " / " + fmt(s.sched) + "경기 완료 · " + esc(s.lastDate) + " 기준 (첫 경기 " + esc(s.firstDate) + ")</div>" +
        "</div>" +
        '<div class="banner-side">' +
          rows.slice(0, 3).map(function (r) {
            return '<div class="banner-stat"><div class="k">' + r[0] + "위 " + esc(r[1]) + '</div><div class="v">' + f3(r[5]) + ' <small>' + r[3] + "승 " + r[4] + "패</small></div></div>";
          }).join("") +
        "</div>";
    } else if (f && f.cancelled) {
      cls = "is-cancelled";
      html =
        '<div class="banner-main">' +
          '<div class="banner-kicker">' + esc(s.label) + "시즌</div>" +
          '<div class="banner-title">플레이오프 미개최 · 우승팀 없음</div>' +
          '<div class="banner-meta">' + esc(f.note) + " · 정규리그 " + fmt(s.played) + "경기(" + esc(s.firstDate) + " ~ " + esc(s.lastDate) + ")만 치르고 종료</div>" +
        "</div>" +
        '<div class="banner-side">' +
          rows.slice(0, 2).map(function (r) {
            var co = rows.length > 1 && rows[0][5] === rows[1][5];
            var lab = co ? "공동 1위 " : (r[0] + "위 ");
            return '<div class="banner-stat"><div class="k">' + lab + esc(r[1]) + '</div><div class="v">' + r[3] + "승 " + r[4] + "패 <small>" + f3(r[5]) + "</small></div></div>";
          }).join("") +
        "</div>";
    } else if (f) {
      var club = clubByName(f.champ);
      var vNum = club ? club.titleYears.indexOf(f.season) + 1 : "";
      var row = standingsRow(s.id, f.champ);
      var regTxt = row ? (row[0] + "위 · " + row[3] + "승 " + row[4] + "패") : "";
      html =
        '<div class="banner-main">' +
          '<div class="banner-kicker">' + esc(s.label) + " 챔피언" + (vNum ? " · V" + vNum : "") + "</div>" +
          '<div class="banner-title">' + esc(f.champ) + '<span class="vs">vs</span>' + esc(f.runnerUp) + " " + seqHtml(f.seq) + "</div>" +
          '<div class="banner-meta">챔피언결정전 <strong>' + esc(f.result) + "</strong> · 우승 감독 <strong>" + esc(f.coach) + "</strong> · 준우승 감독 " + esc(f.runnerCoach) +
            (f.note ? " · " + esc(f.note) : "") + "</div>" +
        "</div>" +
        '<div class="banner-side">' +
          '<div class="banner-stat"><div class="k">파이널 MVP</div><div class="v">' + esc(f.mvp) + "</div></div>" +
          '<div class="banner-stat"><div class="k">정규리그 성적</div><div class="v">' + esc(regTxt) + "</div></div>" +
          '<div class="banner-stat"><div class="k">통산 우승</div><div class="v">' + (vNum ? "V" + vNum + " <small>(" + vNum + "회)</small>" : "-") + "</div></div>" +
        "</div>";
    } else {
      html = '<div class="banner-main"><div class="banner-kicker">' + esc(s.label) + '</div><div class="banner-title">' + esc(s.label) + "시즌</div>" +
        '<div class="banner-meta">' + fmt(s.played) + "경기 · " + esc(s.firstDate) + " ~ " + esc(s.lastDate) + "</div></div>";
    }
    el.className = "season-banner " + cls;
    el.innerHTML = html;
  }

  function renderStandings(s) {
    var st = D.standings[s.id];
    var rows = st.rows;
    var isLive = s.status === "진행 중";
    var head = '<table class="rec-table"><thead><tr>' +
      '<th>순위</th><th class="left">팀명</th><th>경기</th><th>승</th><th>패</th><th>승률</th><th>승차</th>' +
      '<th>평균득점</th><th>평균실점</th><th>득실차</th>' +
      '<th class="hide-sm">홈</th><th class="hide-sm">원정</th>' +
      "</tr></thead><tbody>";
    var body = rows.map(function (r) {
      var rankCls = r[0] === 1 ? " r1" : (r[0] === 2 ? " r2" : (r[0] === 3 ? " r3" : ""));
      return '<tr class="' + (r[0] === 1 ? "is-first" : "") + '">' +
        '<td><span class="rank-badge' + rankCls + '">' + r[0] + "</span></td>" +
        '<td class="teamcell">' + dot(r[1]) + esc(r[1]) + "</td>" +
        "<td>" + r[2] + "</td>" +
        '<td class="strong">' + r[3] + "</td>" +
        "<td>" + r[4] + "</td>" +
        '<td class="strong">' + f3(r[5]) + "</td>" +
        '<td class="dim">' + f1(r[6]) + "</td>" +
        "<td>" + f1(r[7]) + "</td>" +
        "<td>" + f1(r[8]) + "</td>" +
        diffCell(r[9]) +
        '<td class="hide-sm"><span class="homeaway">' + r[10] + "승 " + r[11] + "패</span></td>" +
        '<td class="hide-sm"><span class="homeaway">' + r[12] + "승 " + r[13] + "패</span></td>" +
        "</tr>";
    }).join("");
    $("#standTableWrap").innerHTML = head + body + "</tbody></table>";

    $("#standSub").textContent = isLive
      ? fmt(st.played) + "경기 · " + st.lastDate + " 기준"
      : "정규리그 최종 · " + fmt(st.played) + "경기";

    var notes = ["순위는 KBL 운영규정 제19조(승률 → 동률 팀 간 상대전적 → 상대전적 골득실 → 상대전적 다득점 → 전체 골득실 → 전체 다득점) 순으로 정했습니다."];
    if (s.id === "S1G01") notes.push("1997시즌은 프로농구 원년 시즌으로 8개 구단이 21경기씩 치렀습니다.");
    if (s.id === "S35G01") notes.push("2019-20시즌은 코로나19로 정규리그가 213경기(팀당 42~43경기)에서 조기 종료되었습니다.");
    if (isLive) notes.push("진행 중 시즌이라 팀별 경기 수가 다를 수 있습니다.");
    if (s.id === "S2G01" || s.id === "S3G01" || s.id === "S4G01" || s.id === "S5G01") notes.push("이 시즌은 10개 구단이 팀당 45경기(5라운드)를 치렀습니다.");
    $("#standNote").textContent = notes.join(" ");
  }

  function renderLeaders() {
    var id = state.season;
    var info = D.leaders[id];
    if (!info) return;
    var cat = LEADER_CATS.find(function (c) { return c.key === state.leaderCat; });
    var mode = state.leaderMode;
    var list = (info.cats[cat.key] || { tot: [], avg: [] })[mode] || [];

    // 칩 · 토글 상태
    $all("#leaderCats .chip").forEach(function (b) {
      var on = b.getAttribute("data-cat") === cat.key;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    $all("#leaderMode .seg-btn").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-mode") === mode);
    });

    var valHead = mode === "tot" ? "합계" : "경기당 평균";
    var html = '<table class="rec-table"><thead><tr>' +
      "<th>순위</th><th class=\"left\">선수</th><th class=\"left\">팀</th><th>경기</th><th>" + valHead + "</th>" +
      "</tr></thead><tbody>";
    if (!list.length) {
      html += '<tr><td colspan="5" class="no-data">기록이 없습니다.</td></tr>';
    } else {
      list.forEach(function (p, i) {
        var rankCls = i === 0 ? " r1" : (i === 1 ? " r2" : (i === 2 ? " r3" : ""));
        var val = mode === "tot" ? fmt(p[3]) + " " + cat.unit : f1(p[3]) + " " + cat.unit;
        html += '<tr class="' + (i === 0 ? "is-first" : "") + '">' +
          '<td><span class="rank-badge' + rankCls + '">' + (i + 1) + "</span></td>" +
          '<td class="who">' + esc(p[0]) + "</td>" +
          '<td class="teamcell">' + dot(p[1]) + esc(p[1]) + "</td>" +
          "<td>" + p[2] + "</td>" +
          '<td class="strong">' + val + "</td>" +
          "</tr>";
      });
    }
    html += "</tbody></table>";
    $("#leaderTableWrap").innerHTML = html;

    $("#leadersSub").textContent = mode === "tot"
      ? "TOP 10 · 시즌 합계"
      : "TOP 10 · 경기당 평균 (출전 " + info.minG + "경기 이상)";

    var note = [];
    if (mode === "avg") note.push("평균 순위는 해당 시즌 팀 경기수(" + info.teamGames + "경기)의 50% 이상 출전한 선수(" + info.minG + "경기 이상)를 대상으로 했습니다.");
    if (state.leaderCat === "bs" && id === "S1G01") note.push("1997시즌 블록 기록은 KBL API 원본 데이터의 누락이 있어 실제보다 적게 집계되어 있을 수 있습니다.");
    note.push("정규시즌 기준 · KBL 공식 시즌 선수 기록 집계.");
    $("#leaderNote").textContent = note.join(" ");
  }

  /* ============================================================
     라운드별 기록
     ============================================================ */
  function renderRound() {
    var id = state.roundSeason;
    var s = seasonById(id);
    var R = D.rounds[id];
    var rounds = R.rounds;
    $("#roundSeasonSelect").value = id;

    // 라운드 칩
    var chips = "";
    for (var r = 1; r <= R.numRoundsSched; r++) {
      var rw = rounds.find(function (x) { return x.r === r; });
      if (rw) {
        chips += '<button class="chip" role="tab" data-round="' + r + '"' +
          (state.round === r ? ' aria-selected="true"' : ' aria-selected="false"') + ">" + r + "R" +
          (rw.complete ? "" : " · 진행 중") + "</button>";
      } else {
        chips += '<button class="chip" disabled>' + r + "R</button>";
      }
    }
    $("#roundChips").innerHTML = chips;
    $all("#roundChips .chip").forEach(function (b) {
      b.classList.toggle("is-active", Number(b.getAttribute("data-round")) === state.round);
    });

    var cur = rounds.find(function (x) { return x.r === state.round; }) || rounds[rounds.length - 1];
    if (!cur) return;
    state.round = cur.r;

    // 안내문
    var roundDesc = R.roundSize === 28
      ? "1997시즌(8개 구단)은 1라운드 = 28경기"
      : "10개 구단 1라운드 = 45경기";
    $("#roundInfo").innerHTML = "<strong>" + cur.r + "라운드</strong> · " + cur.games + "/" + cur.planned + "경기 · " +
      esc(cur.start) + " ~ " + esc(cur.end) + (cur.complete ? "" : " (진행 중)") +
      " <span style=\"color:var(--dim)\">· 라운드 구분: 정규리그 경기번호 기준 (" + roundDesc + ")</span>";

    // 선택 팀 유지/기본값
    var teams = cur.rows.map(function (x) { return x[1]; });
    if (!state.trendTeam || teams.indexOf(state.trendTeam) < 0) state.trendTeam = teams[0];

    // 순위표
    $("#roundTableTitle").textContent = s.label + " " + cur.r + "라운드 순위표";
    $("#roundTableSub").textContent = cur.games + "경기" + (cur.complete ? "" : " (진행 중)");
    var html = '<table class="rec-table"><thead><tr>' +
      "<th>순위</th><th class=\"left\">팀명</th><th>경기</th><th>승</th><th>패</th><th>승률</th>" +
      "<th>평균득점</th><th>평균실점</th><th>득실차</th></tr></thead><tbody>";
    cur.rows.forEach(function (x) {
      var rankCls = x[0] === 1 ? " r1" : (x[0] === 2 ? " r2" : (x[0] === 3 ? " r3" : ""));
      var sel = x[1] === state.trendTeam;
      html += '<tr class="is-selectable' + (sel ? " is-selected" : "") + (x[0] === 1 ? " is-first" : "") + '" data-team="' + esc(x[1]) + '" tabindex="0">' +
        '<td><span class="rank-badge' + rankCls + '">' + x[0] + "</span></td>" +
        '<td class="teamcell">' + dot(x[1]) + esc(x[1]) + "</td>" +
        "<td>" + x[2] + "</td>" +
        '<td class="strong">' + x[3] + "</td>" +
        "<td>" + x[4] + "</td>" +
        '<td class="strong">' + f3(x[5]) + "</td>" +
        "<td>" + f1(x[6]) + "</td>" +
        "<td>" + f1(x[7]) + "</td>" +
        diffCell(x[8]) +
        "</tr>";
    });
    html += "</tbody></table>";
    $("#roundTableWrap").innerHTML = html;
    $("#roundNote").textContent =
      "라운드는 KBL 경기번호 기준으로 나눈 값입니다(10개 구단 " + (R.roundSize === 45 ? "45" : R.roundSize) + "경기 단위). EASL·TV 일정 변경으로 팀별 경기 수가 9경기와 다를 수 있습니다. 동률 순위는 KBL 규정에 따라 해당 라운드 상대전적·득실차 순으로 정했습니다.";

    // 가로 막대: 이 라운드 팀별 승률
    $("#roundBarTitle").textContent = cur.r + "라운드 팀별 승률";
    $("#roundBars").innerHTML = cur.rows.map(function (x) {
      var p = x[5];
      var sel = x[1] === state.trendTeam;
      return '<div class="hbar-row' + (sel ? " is-selected" : "") + '" data-team="' + esc(x[1]) + '" title="' + esc(x[1]) + ' ' + x[3] + "승 " + x[4] + "패\">" +
        '<span class="hbar-name">' + dot(x[1]) + esc(x[1]) + "</span>" +
        '<span class="hbar-track"><span class="hbar-fill" style="width:' + (Math.max(0, Math.min(1, p)) * 100).toFixed(1) + '%"></span></span>' +
        '<span class="hbar-val">' + (p * 100).toFixed(1) + "%</span>" +
        "</div>";
    }).join("");

    // 팀 선택 셀렉트
    $("#trendTeamSelect").innerHTML = cur.rows.map(function (x) {
      return '<option value="' + esc(x[1]) + '"' + (x[1] === state.trendTeam ? " selected" : "") + ">" + esc(x[1]) + "</option>";
    }).join("");

    // 꺾은선: 팀별 라운드별 승률 추이
    renderTrend(id, state.trendTeam);
  }

  function renderTrend(seasonId, team) {
    var R = D.rounds[seasonId];
    var pts = [];
    for (var r = 1; r <= R.numRoundsSched; r++) {
      var rw = R.rounds.find(function (x) { return x.r === r; });
      if (!rw) continue;
      var row = null;
      for (var i = 0; i < rw.rows.length; i++) if (rw.rows[i][1] === team) row = rw.rows[i];
      if (row) pts.push({ r: r, pct: row[5], w: row[3], l: row[4], g: row[2] });
    }
    var W = 620, H = 264, L = 48, Rt = 22, T = 34, B = 36;
    var innerW = W - L - Rt, innerH = H - T - B;
    var nR = R.numRoundsSched;
    function xOf(r) { return L + (nR === 1 ? innerW / 2 : innerW * (r - 1) / (nR - 1)); }
    function yOf(p) { return T + innerH * (1 - p); }
    var color = teamColor(team);

    var svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(team) + ' 라운드별 승률 추이">';
    // 그리드
    svg += '<g class="lc-grid">';
    [0, 25, 50, 75, 100].forEach(function (p) {
      var y = yOf(p / 100);
      svg += '<line x1="' + L + '" y1="' + y.toFixed(1) + '" x2="' + (W - Rt) + '" y2="' + y.toFixed(1) + '"></line>';
    });
    svg += "</g>";
    svg += '<g class="lc-axis">';
    [0, 25, 50, 75, 100].forEach(function (p) {
      svg += '<text x="' + (L - 8) + '" y="' + (yOf(p / 100) + 4).toFixed(1) + '" text-anchor="end">' + p + "%</text>";
    });
    for (var r = 1; r <= nR; r++) {
      svg += '<text class="lc-x" x="' + xOf(r).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle">' + r + "R</text>";
    }
    svg += "</g>";
    // 팀 이름
    svg += '<text x="' + L + '" y="18" fill="' + color + '" font-size="14" font-weight="800">' + esc(team) + "</text>";

    if (pts.length >= 1) {
      var d = pts.map(function (p, i) {
        return (i === 0 ? "M" : "L") + xOf(p.r).toFixed(1) + " " + yOf(p.pct).toFixed(1);
      }).join(" ");
      if (pts.length > 1) {
        svg += '<path d="' + d + '" fill="none" stroke="' + color + '" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"></path>';
      }
      // 50% 기준선 강조
      svg += '<line x1="' + L + '" y1="' + yOf(0.5).toFixed(1) + '" x2="' + (W - Rt) + '" y2="' + yOf(0.5).toFixed(1) + '" stroke="rgba(148,163,184,0.35)" stroke-dasharray="4 4" stroke-width="1"></line>';
      pts.forEach(function (p) {
        var x = xOf(p.r), y = yOf(p.pct);
        svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="6" fill="#0b1428" stroke="' + color + '" stroke-width="3"></circle>';
        var label = (p.pct * 100).toFixed(1) + "%";
        var ty = y < T + 18 ? y + 22 : y - 12;
        svg += '<text x="' + x.toFixed(1) + '" y="' + ty.toFixed(1) + '" text-anchor="middle" fill="#e9eefb" font-size="12.5" font-weight="800">' + label + "</text>";
        svg += '<text x="' + x.toFixed(1) + '" y="' + (yOf(0) + (H - B - yOf(0) > -1 ? 0 : 0) + 0).toFixed(1) + '" fill="none"></text>';
      });
      // 경기 수 라벨(아래)
      svg += '<g class="lc-axis">';
      pts.forEach(function (p) {
        svg += '<text x="' + xOf(p.r).toFixed(1) + '" y="' + (H - 12 + 0) + '" text-anchor="middle" fill="none"></text>';
      });
      svg += "</g>";
    } else {
      svg += '<text x="' + (W / 2) + '" y="' + (H / 2) + '" text-anchor="middle" fill="#6b7c9c" font-size="14">이 라운드 기록이 없습니다</text>';
    }
    svg += "</svg>";

    // 하단 요약 (라운드별 전적)
    var summary = pts.map(function (p) {
      return '<span class="year-chip">' + p.r + "R " + p.w + "승 " + p.l + "패</span>";
    }).join(" ");
    $("#roundTrend").innerHTML = svg + (summary ? '<div class="club-years" style="margin-top:10px">' + summary + "</div>" : "");
  }

  /* ============================================================
     우승 기록실
     ============================================================ */
  function renderChamp() {
    renderChampFinals();
    renderChampClubs();
    renderChampCoaches();
    renderChampPeople();
    renderChampMvp();
    setChampSub(state.champSub, false);
  }

  function vLabel(f) {
    var club = clubByName(f.champ);
    if (!club) return "";
    var n = club.titleYears.indexOf(f.season) + 1;
    return n > 0 ? "V" + n : "";
  }

  function renderChampFinals() {
    var latest = null;
    for (var i = D.champ.finals.length - 1; i >= 0; i--) {
      if (!D.champ.finals[i].cancelled) { latest = D.champ.finals[i]; break; }
    }
    var cards = D.champ.finals.map(function (f) {
      if (f.cancelled) {
        return '<article class="final-card is-cancelled">' +
          '<div class="final-season"><span class="yr">' + esc(f.season) + '</span><span class="v">취소</span></div>' +
          '<div class="final-body">' +
            '<div class="final-winner">플레이오프 미개최</div>' +
            '<div class="final-sub">' + esc(f.note) + "</div>" +
          "</div></article>";
      }
      var club = clubByName(f.champ);
      var isLatest = latest && f.season === latest.season;
      return '<article class="final-card' + (isLatest ? " is-latest" : "") + '">' +
        '<div class="final-season"><span class="yr">' + esc(f.season) + '</span><span class="v">' + vLabel(f) + "</span></div>" +
        '<div class="final-body">' +
          '<div class="final-winner">' + dot(f.champ) + esc(f.champ) +
            '<span class="res">' + esc(f.result) + "</span>" + seqHtml(f.seq) + "</div>" +
          '<div class="final-sub">감독 <strong>' + esc(f.coach) + "</strong> · 준우승 <strong>" + esc(f.runnerUp) + "</strong> (감독 " + esc(f.runnerCoach) + ")" +
            ' · <span style="color:var(--dim)">' + esc(club ? club.short : "") + " 계보</span></div>" +
          '<div class="final-mvp">파이널 MVP <strong>' + esc(f.mvp) + "</strong> <span>· " + esc(f.mvpTeam) + "</span></div>" +
          (f.note ? '<div class="final-note">' + esc(f.note) + "</div>" : "") +
        "</div></article>";
    }).join("");

    var src = D.champ.sources.map(function (s) {
      return '<li><a href="' + esc(s.url) + '" target="_blank" rel="noopener noreferrer">' + esc(s.label) + "</a></li>";
    }).join("");

    $("#sub-finals").innerHTML =
      '<div class="finals-legend">' +
        '<span><span class="seq"><i class="o">O</i></span> 우승팀 승리</span>' +
        '<span><span class="seq"><i class="x">X</i></span> 우승팀 패배</span>' +
        '<span>1차전 → 최종전 순서 · 1997시즌부터 2025-26시즌까지 29차례(2019-20 미개최)</span>' +
      "</div>" +
      '<div class="finals-cards">' + cards + "</div>" +
      '<div class="sources"><h4>출처 (교차 확인)</h4><ul>' + src + "</ul></div>";
  }

  function renderChampClubs() {
    var maxT = Math.max.apply(null, D.champ.clubs.map(function (c) { return c.titles; }));
    var cards = D.champ.clubs.map(function (c) {
      var tY = c.titleYears.length
        ? c.titleYears.map(function (y) { return '<span class="year-chip">' + esc(y) + "</span>"; }).join("")
        : '<span class="year-chip none">없음</span>';
      var rY = c.runnerUpYears.length
        ? c.runnerUpYears.map(function (y) { return '<span class="year-chip ru">' + esc(y) + "</span>"; }).join("")
        : '<span class="year-chip none">없음</span>';
      return '<article class="club-card" style="--c:' + c.color + '">' +
        '<div class="club-head">' +
          '<div class="club-name">' + esc(c.name) + (c.titles === maxT && maxT > 0 ? ' <span class="triple-order">공동 최다</span>' : "") + "</div>" +
          '<div class="club-counts">우승 <b>' + c.titles + '</b>회 · <span class="ru">준우승 <b>' + c.runnerUps + "</b>회</span></div>" +
        "</div>" +
        '<div class="club-lineage">' + esc(c.lineage) + "</div>" +
        '<div class="club-years"><span class="years-label">우승</span>' + tY + "</div>" +
        '<div class="club-years"><span class="years-label">준우승</span>' + rY + "</div>" +
        "</article>";
    }).join("");

    $("#sub-clubs").innerHTML =
      '<div class="note-box">' +
        "<strong>구단 계보(프랜차이즈) 기준</strong>으로 이어 셉니다. 부산 기아 → 울산 모비스 → 울산 현대모비스가 7회, 대전 현대 → 전주 KCC → 부산 KCC가 7회로 공동 최다입니다. " +
        "고양 소노는 2022년 오리온을 인수한 데이원이 2023년 제명된 뒤 새로 출범한 구단으로, 오리온 계보(대구 동양 → 고양 오리온, 우승 2회)와 별개로 셉니다." +
      "</div>" +
      '<div class="clubs-grid" style="margin-top:14px">' + cards + "</div>";
  }

  function renderChampCoaches() {
    var rows = D.champ.coaches.map(function (c, i) {
      var seasons = c.titleSeasons.map(function (t) {
        return '<span class="year-chip">' + esc(t.season) + " " + esc(t.team) + "</span>";
      }).join(" ");
      var rankCls = i === 0 ? " r1" : (i === 1 ? " r2" : (i === 2 ? " r3" : ""));
      return "<tr" + (i === 0 ? ' class="is-first"' : "") + ">" +
        '<td><span class="rank-badge' + rankCls + '">' + (i + 1) + "</span></td>" +
        '<td class="who">' + esc(c.name) + "</td>" +
        '<td class="strong">' + c.titles + "회</td>" +
        '<td class="dim">' + (c.runnerUps || "-") + "</td>" +
        '<td class="left">' + seasons + "</td>" +
        "</tr>";
    }).join("");

    var ruOnly = D.champ.coachesRunnerUpOnly.map(function (c) {
      var seasons = c.runnerUpSeasons.map(function (t) { return esc(t.season) + " " + esc(t.team); }).join(", ");
      return "<tr>" +
        '<td class="who">' + esc(c.name) + "</td>" +
        '<td class="strong">' + c.runnerUps + "회</td>" +
        '<td class="left dim" style="text-align:left">' + seasons + "</td>" +
        "</tr>";
    }).join("");

    $("#sub-coaches").innerHTML =
      '<div class="card">' +
        '<div class="card-head"><h3>챔피언결정전 우승 감독</h3><span class="card-sub">우승 횟수 순 · ' + D.champ.coaches.length + '명</span></div>' +
        '<div class="table-wrap"><table class="rec-table"><thead><tr>' +
          '<th>순위</th><th class="left">감독</th><th>우승</th><th>준우승</th><th class="left">우승 시즌 (팀)</th>' +
        "</tr></thead><tbody>" + rows + "</tbody></table></div>" +
        '<p class="footnote">유재학 감독(6회)이 역대 최다이며 전창진 감독(4회), 신선우 감독(3회)이 뒤를 잇습니다. 1회 우승 감독은 준우승 횟수·이름 가나다순입니다.</p>' +
      "</div>" +
      '<div class="card">' +
        '<div class="card-head"><h3>준우승만 기록한 감독</h3><span class="card-sub">' + D.champ.coachesRunnerUpOnly.length + "명</span></div>" +
        '<div class="table-wrap"><table class="rec-table"><thead><tr>' +
          '<th class="left">감독</th><th>준우승</th><th class="left">준우승 시즌 (팀)</th>' +
        "</tr></thead><tbody>" + ruOnly + "</tbody></table></div>" +
      "</div>";
  }

  function renderChampPeople() {
    var triple = D.champ.triple.map(function (t) {
      function rows(role, arr) {
        return arr.map(function (a) {
          return '<div class="path-row"><span class="role">' + role + '</span><span class="val"><b>' + esc(a[0]) + "</b> " + esc(a[1]) + "</span></div>";
        }).join("");
      }
      return '<article class="triple-card">' +
        '<div class="triple-top"><span class="triple-order">' + esc(t.order) + '</span><span class="triple-name">' + esc(t.name) + "</span></div>" +
        '<div class="triple-paths">' + rows("선수", t.player) + rows("코치", t.coach) + rows("감독", t.head) + "</div>" +
        '<div class="triple-note">' + esc(t.note) + "</div>" +
        "</article>";
    }).join("");

    var head = D.champ.playerHead.map(function (p) {
      return "<tr>" +
        '<td class="who">' + esc(p.name) + "</td>" +
        '<td class="left">' + esc(p.player) + "</td>" +
        '<td class="left">' + esc(p.head) + "</td>" +
        '<td class="left dim">' + esc(p.source) + "</td>" +
        "</tr>";
    }).join("");

    var pc = D.champ.playerCoach.map(function (p) {
      return "<tr>" +
        '<td class="who">' + esc(p.name) + "</td>" +
        '<td class="left">' + esc(p.player) + "</td>" +
        '<td class="left">' + esc(p.coach) + "</td>" +
        '<td class="left dim">' + esc(p.source) + "</td>" +
        "</tr>";
    }).join("");

    var cn = D.champ.coachNotes.map(function (c) {
      return '<article class="triple-card">' +
        '<div class="triple-top"><span class="triple-name">' + esc(c.name) + '</span><span class="badge" style="font-size:11.5px;color:var(--sky);background:rgba(56,189,248,.12);padding:2px 9px;border-radius:999px;font-weight:700">코치 기록</span></div>' +
        '<div class="triple-paths"><div class="path-row"><span class="role">기록</span><span class="val">' + esc(c.record) + "</span></div></div>" +
        '<div class="triple-note" style="color:var(--muted)">' + esc(c.note) + " <span style=\"color:var(--dim)\">— " + esc(c.source) + "</span></div>" +
        "</article>";
    }).join("");

    var top = D.champ.players.top.map(function (p, i) {
      var rankCls = i === 0 ? " r1" : (i === 1 ? " r2" : (i === 2 ? " r3" : ""));
      var years = p.years.map(function (y) { return '<span class="year-chip">' + esc(y) + "</span>"; }).join(" ");
      return "<tr" + (i === 0 ? ' class="is-first"' : "") + ">" +
        '<td><span class="rank-badge' + rankCls + '">' + (i + 1) + "</span></td>" +
        '<td class="who">' + esc(p.name) + '<small>' + p.count + "회</small>" + (p.note ? '<div class="sub" style="font-weight:500;color:var(--dim);font-size:12px">' + esc(p.note) + "</div>" : "") + "</td>" +
        '<td class="left">' + years + "</td>" +
        '<td class="left dim">' + esc(p.teams) + "</td>" +
        "</tr>";
    }).join("");

    var three = D.champ.players.three.names.map(function (n) {
      return '<span class="year-chip">' + esc(n) + "</span>";
    }).join(" ");

    $("#sub-people").innerHTML =
      '<h3 class="subhead">선수 → 코치 → 감독 모두 우승 <span class="badge">역대 4명</span></h3>' +
      '<div class="triple-grid">' + triple + "</div>" +
      '<p class="footnote">이상민 감독은 2025-26시즌 우승으로 KBL 최초로 한 구단(현대→KCC)에서 선수·코치·감독으로 모두 우승한 인물이 되었습니다.</p>' +

      '<h3 class="subhead">선수 + 감독 우승 <span class="badge">트리플 제외</span></h3>' +
      '<div class="card" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:0;max-height:none"><table class="rec-table people-table"><thead><tr>' +
        '<th class="left">감독</th><th class="left">선수 시절 우승</th><th class="left">감독 시절 우승</th><th class="left">출처</th>' +
      "</tr></thead><tbody>" + head + "</tbody></table></div></div>" +

      '<h3 class="subhead">선수 + 코치 우승 <span class="badge">KBL 기록북·언론 확인 주요 기록</span></h3>' +
      '<div class="card" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:0;max-height:none"><table class="rec-table people-table"><thead><tr>' +
        '<th class="left">이름</th><th class="left">선수 시절 우승</th><th class="left">코치(감독) 시절 우승</th><th class="left">출처</th>' +
      "</tr></thead><tbody>" + pc + "</tbody></table></div></div>" +
      '<p class="footnote">점프볼(2026-05-01)은 선수-코치로 우승을 경험한 인물을 모두 13명으로 보도했지만 전체 명단은 공개하지 않았습니다. 위 표에는 KBL 기록북(2017-18)과 언론 보도로 개별 확인된 인물만 실었습니다.</p>' +

      '<h3 class="subhead">코치 주요 기록 <span class="badge">확인된 기록</span></h3>' +
      '<div class="triple-grid">' + cn + "</div>" +

      '<h3 class="subhead">선수별 최다 우승 <span class="badge">4회 이상 · 9명</span></h3>' +
      '<div class="card" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:0;max-height:none"><table class="rec-table people-table"><thead><tr>' +
        '<th>순위</th><th class="left">선수</th><th class="left">우승 시즌</th><th class="left">소속 팀</th>' +
      "</tr></thead><tbody>" + top + "</tbody></table></div></div>" +
      '<div class="note-box"><strong>3회 우승 선수</strong> (KBL 기록북 2017-18 ' + "‘" + '플레이오프 최다 우승 선수' + "’" + " 기준): " + three + "</div>" +
      '<div class="note-box"><strong>읽는 법</strong> — 어시스턴트 코치 전체의 우승 이력을 집계한 공식 데이터베이스는 공개되어 있지 않습니다. 이 화면은 KBL 기록북(2017-18)·점프볼·연합뉴스 등으로 확인된 주요 기록만 담았고, 확인되지 않은 수치는 넣지 않았습니다.</div>';
  }

  function renderChampMvp() {
    var multi = D.champ.mvp.multi.map(function (m) {
      return '<div class="mvp-card"><div class="n">' + esc(m.name) + '</div><div class="c">' + m.count + '<small>회 수상</small></div><div class="y">' + esc(m.years.join(" · ")) + "</div></div>";
    }).join("");

    var rows = D.champ.mvp.list.map(function (m) {
      return "<tr>" +
        '<td class="dim">' + esc(m.season) + "</td>" +
        '<td class="who">' + esc(m.name) + "</td>" +
        '<td class="left">' + dot(m.team) + esc(m.team) + "</td>" +
        '<td class="left dim">' + esc(m.note || "-") + "</td>" +
        "</tr>";
    }).join("");

    $("#sub-mvp").innerHTML =
      '<div class="mvp-cards">' + multi + "</div>" +
      '<div class="card" style="padding:0;overflow:hidden"><div class="table-wrap" style="border:0"><table class="rec-table people-table"><thead><tr>' +
        '<th class="left">시즌</th><th class="left">선수</th><th class="left">소속팀</th><th class="left">비고</th>' +
      "</tr></thead><tbody>" + rows + "</tbody></table></div></div>" +
      '<p class="footnote">29차례 챔피언결정전에서 모두 24명이 파이널 MVP(플레이오프 MVP)를 수상했습니다. 1997-98시즌 허재는 준우승팀 소속으로 MVP에 오른 유일한 선수이며, 외국선수 MVP는 마커스 힉스(2001-02)·데이비드 잭슨(2002-03)·테리코 화이트(2017-18)·제러드 설린저(2020-21) 4명입니다.</p>';
  }

  /* ============================================================
     통산 기록
     ============================================================ */
  function getCareerCat(key) {
    return CAREER_CATS.find(function (c) { return c.key === key; }) || CAREER_CATS[0];
  }

  function buildCareerBoard(cat) {
    // 반환: [{pcode, name, team, games, val, extra}] — 정렬·순위 포함
    if (cat.kind === "sum") {
      var idx = cat.idx;
      var sorted = D.career.players.slice().sort(function (a, b) {
        return (b[idx] - a[idx]) || (a[3] - b[3]) || a[1].localeCompare(b[1], "ko");
      });
      return sorted.map(function (p, i) {
        return { rank: i + 1, pcode: p[0], name: p[1], team: p[2], games: p[3], val: p[idx] };
      });
    }
    var arr;
    if (cat.key === "dd") {
      arr = D.special.dd.map(function (a) { return { pcode: a[4] || "", name: a[0], team: a[1], val: a[2], extra: a[3] }; });
    } else if (cat.key === "td") {
      arr = D.special.td.map(function (a) { return { pcode: a[4] || "", name: a[0], team: a[1], val: a[2], extra: a[3] }; });
    } else {
      arr = D.special.fo.map(function (a) { return { pcode: a[3] || "", name: a[0], team: a[1], val: a[2] }; });
    }
    return arr.map(function (o, i) { o.rank = i + 1; return o; });
  }

  function renderCareer() {
    $all("#careerCats .chip").forEach(function (b) {
      var on = b.getAttribute("data-cat") === state.careerCat;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    renderCareerTable();
  }

  function renderCareerTable() {
    var cat = getCareerCat(state.careerCat);
    var board = buildCareerBoard(cat);
    var q = norm(state.careerQuery);
    var filtered = q
      ? board.filter(function (r) { return norm(r.name).indexOf(q) >= 0 || norm(r.team).indexOf(q) >= 0; })
      : board;
    var limit = q ? 60 : (cat.kind === "sum" ? 20 : 5);
    var rows = filtered.slice(0, limit);

    var info;
    if (q) {
      info = "<strong>‘" + esc(state.careerQuery) + "’</strong> 검색 결과 " + fmt(filtered.length) + "명 · " + cat.label + " 순위 기준" +
        (filtered.length > limit ? " (상위 " + limit + "명 표시)" : "");
    } else {
      info = cat.label + " 통산 TOP " + limit + " · 전체 " + fmt(D.career.players.length) + "명";
    }
    $("#careerInfo").innerHTML = info;

    var html = "";
    if (cat.kind === "sum") {
      html = '<table class="rec-table"><thead><tr>' +
        '<th>순위</th><th class="left">선수</th><th class="left">소속</th><th>경기</th><th>합계</th><th>경기당</th>' +
        "</tr></thead><tbody>";
      if (!rows.length) html += '<tr><td colspan="6" class="no-data">검색 결과가 없습니다.</td></tr>';
      rows.forEach(function (r) {
        var rankCls = r.rank === 1 ? " r1" : (r.rank === 2 ? " r2" : (r.rank === 3 ? " r3" : ""));
        var avg = r.games ? (r.val / r.games) : 0;
        html += '<tr class="' + (r.rank === 1 && !q ? "is-first" : "") + '">' +
          '<td><span class="rank-badge' + rankCls + '">' + r.rank + "</span></td>" +
          '<td class="who">' + esc(r.name) + "</td>" +
          '<td class="teamcell">' + dot(r.team) + esc(r.team) + "</td>" +
          "<td>" + fmt(r.games) + "</td>" +
          '<td class="strong">' + fmt(r.val) + " " + cat.unit + "</td>" +
          '<td class="dim">' + f1(avg) + "</td>" +
          "</tr>";
      });
      html += "</tbody></table>";
    } else if (cat.key === "dd" || cat.key === "td") {
      var mainLabel = cat.key === "dd" ? "더블더블" : "트리플더블";
      var subLabel = cat.key === "dd" ? "트리플더블" : "더블더블";
      html = '<table class="rec-table"><thead><tr>' +
        '<th>순위</th><th class="left">선수</th><th class="left">소속</th><th>' + mainLabel + "</th><th>" + subLabel + "</th>" +
        "</tr></thead><tbody>";
      if (!rows.length) html += '<tr><td colspan="5" class="no-data">검색 결과가 없습니다.</td></tr>';
      rows.forEach(function (r) {
        var rankCls = r.rank === 1 ? " r1" : (r.rank === 2 ? " r2" : (r.rank === 3 ? " r3" : ""));
        var extra = (r.extra === undefined ? 0 : r.extra) + "회";
        html += '<tr class="' + (r.rank === 1 && !q ? "is-first" : "") + '">' +
          '<td><span class="rank-badge' + rankCls + '">' + r.rank + "</span></td>" +
          '<td class="who">' + esc(r.name) + "</td>" +
          '<td class="teamcell">' + dot(r.team) + esc(r.team) + "</td>" +
          '<td class="strong">' + fmt(r.val) + " 회</td>" +
          '<td class="dim">' + extra + "</td>" +
          "</tr>";
      });
      html += "</tbody></table>";
    } else {
      html = '<table class="rec-table"><thead><tr>' +
        '<th>순위</th><th class="left">선수</th><th class="left">소속</th><th>5반칙 퇴장</th>' +
        "</tr></thead><tbody>";
      if (!rows.length) html += '<tr><td colspan="4" class="no-data">검색 결과가 없습니다.</td></tr>';
      rows.forEach(function (r) {
        var rankCls = r.rank === 1 ? " r1" : (r.rank === 2 ? " r2" : (r.rank === 3 ? " r3" : ""));
        html += '<tr class="' + (r.rank === 1 && !q ? "is-first" : "") + '">' +
          '<td><span class="rank-badge' + rankCls + '">' + r.rank + "</span></td>" +
          '<td class="who">' + esc(r.name) + "</td>" +
          '<td class="teamcell">' + dot(r.team) + esc(r.team) + "</td>" +
          '<td class="strong">' + fmt(r.val) + " 회</td>" +
          "</tr>";
      });
      html += "</tbody></table>";
    }
    $("#careerTableWrap").innerHTML = html;

    var notes = [];
    if (cat.kind === "sum") {
      notes.push("31개 시즌 정규리그 누적 · 선수 코드(pcode) 기준으로 동명이인을 분리했습니다 · " + D.career.updated + " 기준 " + fmt(D.career.games) + "경기 집계.");
      if (cat.key === "bs") notes.push("1997시즌 블록 기록은 KBL API 원본 데이터 누락이 있어 과소 집계되었을 수 있습니다.");
    } else {
      notes.push("KBL 경기별 기록을 직접 집계한 값입니다(31개 시즌 · " + D.career.updated + " 기준 " + fmt(D.career.games) + "경기).");
      notes.push("더블더블 = 득점·리바운드·어시스트·스틸·블록 중 2개 이상 10+ · 트리플더블 = 3개 이상 10+ · 퇴장 = 경기 중 파울 5개(5반칙) 기준(기술반칙 2회 퇴장은 별도 집계되지 않음).");
    }
    $("#careerNote").textContent = notes.join(" ");
  }

  /* ---------- 시작 ---------- */
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
