#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
KBL 기록실 — 데이터 생성 스크립트
원본: /workspace/kbl-standings-video/data/career/ (KBL 공식 API 캐시)
출력: /workspace/kbl-records-site/data/*.json

실행: python3 tools/build_data.py
"""
import json
import glob
import os
import collections
from datetime import datetime

SRC = "/workspace/kbl-standings-video/data/career"
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")
os.makedirs(OUT, exist_ok=True)


def J(name, data):
    path = os.path.join(OUT, name)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"  wrote {name}  ({os.path.getsize(path):,} bytes)")


def load(name):
    with open(os.path.join(SRC, name), encoding="utf-8") as f:
        return json.load(f)


# ---------------------------------------------------------------------------
# 1. 시즌 목록 & 정규시즌 경기 로드
# ---------------------------------------------------------------------------
raw_seasons = load("seasons.json")  # {"S1G01": "1997", ..., "S49G01": "2026-2027"}

list_files = sorted(glob.glob(os.path.join(SRC, "list_*.json")))
all_games = {}  # gmkey -> game (regular season only, keyed by season glkey)
for lf in list_files:
    for g in json.load(open(lf, encoding="utf-8")):
        gl = g.get("glkey")
        if gl in raw_seasons and g.get("gameCode") == "01":
            all_games[g.get("gmkey")] = g

season_games_sched = collections.defaultdict(dict)  # gl -> {gmkey: game} (all scheduled)
for k, g in all_games.items():
    season_games_sched[g["glkey"]][k] = g


def label_of(full):
    if "-" not in full:
        return full
    a, b = full.split("-")
    return f"{a}-{b[2:]}"


def date_str(d):
    return f"{d[0:4]}-{d[4:6]}-{d[6:8]}"


# ---------------------------------------------------------------------------
# 2. 순위 계산 (KBL 규정 제19조 동률 처리)
#   ① 승률 ② 동률 팀 간 상대전적 승률 ③ 동률 팀 간 상대전적 골득실
#   ④ 동률 팀 간 상대전적 다득점 ⑤ 전체 골득실 ⑥ 전체 다득점
# ---------------------------------------------------------------------------
def build_stats(games):
    st = collections.defaultdict(
        lambda: dict(g=0, w=0, l=0, pf=0, pa=0, hw=0, hl=0, aw=0, al=0,
                    hpf=0, hpa=0, apf=0, apa=0)
    )
    for g in games:
        sh, sa = g["scoreH"], g["scoreA"]
        h, a = g["tnameH"], g["tnameA"]
        for t, s, so in ((h, sh, sa), (a, sa, sh)):
            r = st[t]
            r["g"] += 1
            r["pf"] += s
            r["pa"] += so
            if s > so:
                r["w"] += 1
            else:
                r["l"] += 1
        st[h]["hw"] += 1 if sh > sa else 0
        st[h]["hl"] += 1 if sh < sa else 0
        st[a]["aw"] += 1 if sa > sh else 0
        st[a]["al"] += 1 if sa < sh else 0
    return st


def h2h_record(teams, games):
    res = {t: dict(g=0, w=0, l=0, pf=0, pa=0) for t in teams}
    for g in games:
        h, a = g["tnameH"], g["tnameA"]
        if h in res and a in res:
            sh, sa = g["scoreH"], g["scoreA"]
            for t, s, so in ((h, sh, sa), (a, sa, sh)):
                r = res[t]
                r["g"] += 1
                r["pf"] += s
                r["pa"] += so
                if s > so:
                    r["w"] += 1
                else:
                    r["l"] += 1
    return res


def rank_tied(teams, games, overall):
    """teams: 같은 승률로 묶인 팀 목록. KBL 규정 순서로 정렬해 반환."""
    if len(teams) == 1:
        return list(teams)

    def hkey(t, h):
        r = h[t]
        wp = (r["w"] / r["g"]) if r["g"] else 0.0
        return (round(wp, 6), r["pf"] - r["pa"], r["pf"])

    h = h2h_record(teams, games)
    keys = {t: hkey(t, h) for t in teams}
    ordered = sorted(teams, key=lambda t: keys[t], reverse=True)
    if len(set(keys.values())) == 1:
        # ⑤ 전체 골득실 ⑥ 전체 다득점
        return sorted(
            teams,
            key=lambda t: (overall[t]["pf"] - overall[t]["pa"], overall[t]["pf"], t),
            reverse=True,
        )
    groups = []
    for t in ordered:
        if groups and keys[groups[-1][0]] == keys[t]:
            groups[-1].append(t)
        else:
            groups.append([t])
    out = []
    for grp in groups:
        out.extend(rank_tied(grp, games, overall) if len(grp) > 1 else grp)
    return out


def rank_teams(games):
    st = build_stats(games)
    teams = sorted(st.keys())
    # 승률이 같은 팀끼리 묶기 (유리수 비교)
    def wp(r):
        return r["w"] / r["g"] if r["g"] else 0.0

    order = sorted(teams, key=lambda t: (-wp(st[t]), -(st[t]["w"]), t))
    groups = []
    for t in order:
        placed = False
        for grp in groups:
            f = grp[0]
            if st[f]["w"] * st[t]["g"] == st[t]["w"] * st[f]["g"]:
                grp.append(t)
                placed = True
                break
        if not placed:
            groups.append([t])
    ranked = []
    for grp in groups:
        ranked.extend(rank_tied(grp, games, st))
    # 승차 계산
    lead = st[ranked[0]]
    rows = []
    for i, t in enumerate(ranked):
        r = st[t]
        gb = ((lead["w"] - r["w"]) + (r["l"] - lead["l"])) / 2
        pct = r["w"] / r["g"] if r["g"] else 0.0
        rows.append(dict(
            rank=i + 1, team=t, g=r["g"], w=r["w"], l=r["l"], pct=pct, gb=gb,
            apf=r["pf"] / r["g"], apa=r["pa"] / r["g"], diff=(r["pf"] - r["pa"]) / r["g"],
            hw=r["hw"], hl=r["hl"], aw=r["aw"], al=r["al"],
            pf=r["pf"], pa=r["pa"],
        ))
    return rows


# ---------------------------------------------------------------------------
# 3. 시즌별 데이터 생성
# ---------------------------------------------------------------------------
meta_seasons = []
standings_out = {}
rounds_out = {}
leaders_out = {}

career = {}  # pcode -> {...}
career_games_counted = 0

for gl, full in raw_seasons.items():
    label = label_of(full)
    sched_games = list(season_games_sched[gl].values())
    done = [g for g in sched_games if g.get("scoreH") is not None and g.get("scoreA") is not None]
    done.sort(key=lambda g: (g["gameDate"], g.get("gameStart") or "", g["gameNo"]))
    teams = set()
    for g in sched_games:
        teams.add(g["tnameH"])
        teams.add(g["tnameA"])
    nteams = len(teams)
    round_size = nteams * (nteams - 1) // 2 if nteams <= 10 else 45
    # 1997(8팀)은 28경기씩 3라운드, 10팀 시즌은 45경기씩
    if gl == "S1G01":
        round_size = 28
    else:
        round_size = 45
    num_rounds = round((len(sched_games)) / round_size) if sched_games else 6
    last_date = date_str(max(g["gameDate"] for g in done)) if done else None
    first_date = date_str(min(g["gameDate"] for g in done)) if done else None

    # --- 시즌 순위표
    rows = rank_teams(done)
    standings_out[gl] = {
        "played": len(done),
        "lastDate": last_date,
        "firstDate": first_date,
        "rows": [
            [r["rank"], r["team"], r["g"], r["w"], r["l"], round(r["pct"], 3), r["gb"],
             round(r["apf"], 1), round(r["apa"], 1), round(r["diff"], 1),
             r["hw"], r["hl"], r["aw"], r["al"]]
            for r in rows
        ],
    }

    # --- 라운드별 순위 (KBL 경기번호 기준: 10개 구단 라운드당 45경기, 1997시즌 8개 구단 28경기)
    rounds = []
    max_gno = max((g["gameNo"] for g in sched_games), default=0)
    n_rounds_sched = (max_gno + round_size - 1) // round_size
    for ri in range(1, n_rounds_sched + 1):
        rg = [g for g in done if (g["gameNo"] - 1) // round_size + 1 == ri]
        if not rg:
            continue
        rrows = rank_teams(rg)
        rounds.append({
            "r": ri,
            "games": len(rg),
            "planned": round_size,
            "complete": len(rg) >= round_size,
            "start": date_str(min(g["gameDate"] for g in rg)),
            "end": date_str(max(g["gameDate"] for g in rg)),
            "rows": [
                [x["rank"], x["team"], x["g"], x["w"], x["l"], round(x["pct"], 3),
                 round(x["apf"], 1), round(x["apa"], 1), round(x["diff"], 1)]
                for x in rrows
            ],
        })
    rounds_out[gl] = {"roundSize": round_size, "numRoundsSched": n_rounds_sched, "rounds": rounds}

    # --- 개인 기록 리더
    stats_path = os.path.join(SRC, f"stats_{gl}.json")
    if os.path.exists(stats_path):
        sd = json.load(open(stats_path, encoding="utf-8"))
    else:
        sd = []
    team_games_max = max((r["g"] for r in rows), default=0)
    min_g = max(1, int(team_games_max * 0.5 + 0.4999))
    cats = {}
    for cat in ["score", "rb", "ast", "stl", "bs", "threep"]:
        arr = []
        for x in sd:
            p = x["player"]
            rec = x.get("records") or {}
            gcount = x.get("gameCount") or 0
            val = rec.get(cat, 0) or 0
            if gcount <= 0:
                continue
            arr.append((val, gcount, p["pname"], p.get("tname", "")))
        tot = sorted(arr, key=lambda a: (-a[0], a[1], a[2]))[:10]
        avg = sorted([a for a in arr if a[1] >= min_g], key=lambda a: (-(a[0] / a[1]), -a[1], a[2]))[:10]
        cats[cat] = {
            "tot": [[a[2], a[3], a[1], a[0]] for a in tot],
            "avg": [[a[2], a[3], a[1], round(a[0] / a[1], 1)] for a in avg],
        }
    leaders_out[gl] = {"minG": min_g, "teamGames": team_games_max, "cats": cats}

    # --- 통산 누적
    for x in sd:
        p = x["player"]
        rec = x.get("records") or {}
        pc = p["pcode"]
        c = career.setdefault(pc, dict(name=p["pname"], team=p.get("tname", ""),
                                       g=0, score=0, rb=0, ast=0, stl=0, bs=0, threep=0,
                                       first=label, last=label, teams=[]))
        c["name"] = p["pname"]
        c["team"] = p.get("tname", c["team"])
        c["last"] = label
        c["g"] += x.get("gameCount") or 0
        for k in ["score", "rb", "ast", "stl", "bs", "threep"]:
            c[k] += rec.get(k, 0) or 0
        if p.get("tname") and p.get("tname") not in c["teams"]:
            c["teams"].append(p.get("tname"))
    career_games_counted += len(done)

    status = "진행 중" if gl == "S49G01" else "종료"
    meta_seasons.append({
        "id": gl, "label": label, "full": full,
        "startYear": int(full.split("-")[0]),
        "sched": len(sched_games), "played": len(done),
        "firstDate": first_date, "lastDate": last_date,
        "roundSize": round_size, "roundsStarted": len(rounds),
        "status": status,
    })

# 최신 시즌부터 표시
meta_seasons.sort(key=lambda s: -s["startYear"] if s["label"] != "1997" else 0)
meta_seasons.sort(key=lambda s: (s["full"] == "1997", -s["startYear"]))

latest_dates = [s["lastDate"] for s in meta_seasons if s["lastDate"]]
UPDATED = max(latest_dates)

# ---------------------------------------------------------------------------
# 4. 통산 기록
# ---------------------------------------------------------------------------
players = []
for pc, c in career.items():
    players.append([pc, c["name"], c["team"], c["g"], c["score"], c["rb"], c["ast"], c["stl"], c["bs"], c["threep"]])
players.sort(key=lambda a: (-a[4], -a[3], a[1]))

# 더블더블 / 트리플더블 / 5반칙 퇴장 (경기별 기록 직접 집계 캐시)
dd_prog = load("dd_progress.json")
fo_prog = load("foul_progress.json")
dd_agg = collections.defaultdict(lambda: dict(dd=0, td=0, name="", pcode=""))
for gk, pl in dd_prog["agg"].items():
    for pc, a in pl.items():
        r = dd_agg[pc]
        r["dd"] += a.get("dd", 0)
        r["td"] += a.get("td", 0)
        r["name"] = a.get("name", r["name"])
        r["pcode"] = pc
fo_agg = collections.defaultdict(lambda: dict(fo=0, name="", pcode=""))
for gk, pl in fo_prog["agg"].items():
    for pc, a in pl.items():
        r = fo_agg[pc]
        r["fo"] += a.get("fo", 0)
        r["name"] = a.get("name", r["name"])
        r["pcode"] = pc


def team_of(pcode, fallback=""):
    c = career.get(pcode)
    return c["team"] if c else fallback


dd_list = sorted(
    ([r["name"], team_of(pc), r["dd"], r["td"], pc] for pc, r in dd_agg.items() if r["dd"] > 0),
    key=lambda a: (-a[2], -a[3], a[0]),
)
td_list = sorted(
    ([r["name"], team_of(pc), r["td"], r["dd"], pc] for pc, r in dd_agg.items() if r["td"] > 0),
    key=lambda a: (-a[2], -a[3], a[0]),
)
fo_list = sorted(
    ([r["name"], team_of(pc), r["fo"], pc] for pc, r in fo_agg.items() if r["fo"] > 0),
    key=lambda a: (-a[2], a[0]),
)

meta = {
    "title": "KBL 기록실",
    "updated": UPDATED,
    "updatedText": UPDATED.replace("-", "."),
    "currentSeason": "S49G01",
    "careerGames": career_games_counted,
    "careerPlayers": len(players),
    "ddGamesInProgress": len(dd_prog.get("done", [])),
    "seasons": meta_seasons,
}

J("meta.json", meta)
J("standings.json", standings_out)
J("rounds.json", rounds_out)
J("season_leaders.json", leaders_out)
J("career.json", {"updated": UPDATED, "games": career_games_counted, "players": players})
J("career_special.json", {
    "updated": UPDATED,
    "dd": [a[:4] + [a[4]] for a in dd_list],
    "td": [a[:4] + [a[4]] for a in td_list],
    "fo": [a[:3] + [a[3]] for a in fo_list],
})

# ---------------------------------------------------------------------------
# 5. 우승 기록실 (KBL 기록북·언론·위키 교차 확인 데이터)
# ---------------------------------------------------------------------------
FINALS = [
    # season, champ, coach, result, seq, runnerUp, runnerCoach, mvp, mvpTeam, note
    ("1997", "부산 기아", "최인선", "4승 1패", "XOOOO", "원주 나래", "최명룡", "강동희", "기아", "프로농구 원년"),
    ("1997-98", "대전 현대", "신선우", "4승 3패", "XXOOXOO", "부산 기아", "최인선", "허재", "기아", "준우승팀 소속 MVP (역대 유일)"),
    ("1998-99", "대전 현대", "신선우", "4승 1패", "OXOOO", "부산 기아", "박인규", "조성원", "현대", ""),
    ("1999-00", "청주 SK", "최인선", "4승 2패", "OXXOOO", "대전 현대", "신선우", "서장훈", "SK", ""),
    ("2000-01", "수원 삼성", "김동광", "4승 1패", "OXOOO", "창원 LG", "김태환", "주희정", "삼성", ""),
    ("2001-02", "대구 동양", "김진", "4승 3패", "OXOXXOO", "서울 SK", "최인선", "마커스 힉스", "동양", "외국선수 MVP"),
    ("2002-03", "원주 TG", "전창진", "4승 2패", "OOXXOO", "대구 동양", "김진", "데이비드 잭슨", "TG", "외국선수 MVP"),
    ("2003-04", "전주 KCC", "신선우", "4승 3패", "OOXXOXO", "원주 TG삼보", "전창진", "이상민", "KCC", ""),
    ("2004-05", "원주 TG삼보", "전창진", "4승 2패", "OOXXOO", "전주 KCC", "신선우", "김주성", "TG삼보", ""),
    ("2005-06", "서울 삼성", "안준호", "4승 0패", "OOOO", "울산 모비스", "유재학", "강혁", "삼성", ""),
    ("2006-07", "울산 모비스", "유재학", "4승 3패", "OOXOXXO", "부산 KTF", "추일승", "양동근", "모비스", ""),
    ("2007-08", "원주 동부", "전창진", "4승 1패", "OOXOO", "서울 삼성", "안준호", "김주성", "동부", ""),
    ("2008-09", "전주 KCC", "허재", "4승 3패", "XOOOXXO", "서울 삼성", "안준호", "추승균", "KCC", ""),
    ("2009-10", "울산 모비스", "유재학", "4승 2패", "OOXOXO", "전주 KCC", "허재", "함지훈", "모비스", ""),
    ("2010-11", "전주 KCC", "허재", "4승 2패", "XOXOOO", "원주 동부", "강동희", "하승진", "KCC", ""),
    ("2011-12", "안양 KGC", "이상범", "4승 2패", "XOXOOO", "원주 동부", "강동희", "오세근", "KGC", ""),
    ("2012-13", "울산 모비스", "유재학", "4승 0패", "OOOO", "서울 SK", "문경은", "양동근", "모비스", ""),
    ("2013-14", "울산 모비스", "유재학", "4승 2패", "OXXOOO", "창원 LG", "김진", "문태영", "모비스", ""),
    ("2014-15", "울산 모비스", "유재학", "4승 0패", "OOOO", "원주 동부", "김영만", "양동근", "모비스", ""),
    ("2015-16", "고양 오리온", "추일승", "4승 2패", "XOOOXO", "전주 KCC", "추승균", "이승현", "오리온", ""),
    ("2016-17", "안양 KGC", "김승기", "4승 2패", "OXOXOO", "서울 삼성", "이상민", "오세근", "KGC", ""),
    ("2017-18", "서울 SK", "문경은", "4승 2패", "XXOOOO", "원주 DB", "이상범", "테리코 화이트", "SK", "외국선수 MVP"),
    ("2018-19", "울산 현대모비스", "유재학", "4승 1패", "OXOOO", "인천 전자랜드", "유도훈", "이대성", "현대모비스", ""),
    ("2019-20", None, None, None, None, None, None, None, None, "코로나19 여파로 정규리그 조기 종료 · 플레이오프 미개최"),
    ("2020-21", "안양 KGC", "김승기", "4승 0패", "OOOO", "전주 KCC", "전창진", "제러드 설린저", "KGC", "외국선수 MVP"),
    ("2021-22", "서울 SK", "전희철", "4승 1패", "OOXOO", "안양 KGC", "김승기", "김선형", "SK", ""),
    ("2022-23", "안양 KGC", "김상식", "4승 3패", "XOOXXOO", "서울 SK", "전희철", "오세근", "KGC", ""),
    ("2023-24", "부산 KCC", "전창진", "4승 1패", "OXOOO", "수원 KT", "송영진", "허웅", "KCC", "정규리그 5위 우승 (최초)"),
    ("2024-25", "창원 LG", "조상현", "4승 3패", "OOOXXXO", "서울 SK", "전희철", "허일영", "LG", ""),
    ("2025-26", "부산 KCC", "이상민", "4승 1패", "OOOXO", "고양 소노", "손창환", "허훈", "KCC", "정규리그 6위 우승 (최초)"),
]

FRANCHISE = {
    # 구단명(key): (현재 구단명, 짧은 이름, 계보, 색)
    "mobis": ("울산 현대모비스 피버스", "현대모비스",
              "부산 기아 엔터프라이즈(1997~2001) → 울산 모비스 오토몬스(2001~2004) → 울산 모비스 피버스(2004~2017) → 울산 현대모비스 피버스(2017~)",
              "#ef4444"),
    "kcc": ("부산 KCC 이지스", "KCC",
            "대전 현대 다이냇(1997~1999) → 대전 현대 걸리버스(1999~2001) → 전주 KCC 이지스(2001~2023) → 부산 KCC 이지스(2023~)",
            "#60a5fa"),
    "kgc": ("안양 정관장 레드부스터스", "정관장",
            "안양 SBS 스타즈 → 안양 KT&G 카이츠 → 안양 KGC인삼공사 → 안양 정관장 레드부스터스",
            "#d946ef"),
    "db": ("원주 DB 프로미", "DB",
           "원주 나래 블루버드 → 원주 TG(TG삼보) → 원주 동부 프로미 → 원주 DB 프로미",
           "#22c55e"),
    "sk": ("서울 SK 나이츠", "SK",
           "청주 SK 나이츠(1997~2001) → 서울 SK 나이츠(2001~)",
           "#f97316"),
    "samsung": ("서울 삼성 썬더스", "삼성",
                "수원 삼성 썬더스(1997~2001) → 서울 삼성 썬더스(2001~)",
                "#38bdf8"),
    "orion": ("동양 → 오리온 (데이원 해체)", "동양·오리온",
              "대구 동양 오리온스 → 고양 오리온(오리온스) → 2022년 데이원에 인수 → 2023년 데이원 제명·해체 (오리온 계보 종료)",
              "#fb923c"),
    "lg": ("창원 LG 세이커스", "LG",
           "경남 LG 세이커스(1997~1998) → 창원 LG 세이커스(1998~)",
           "#e879f9"),
    "kt": ("수원 KT 소닉붐", "KT",
           "부산 KTF 매직윙스 → 부산 KT 소닉붐 → 수원 KT 소닉붐(2021~)",
           "#2dd4bf"),
    "gas": ("대구 한국가스공사 페가수스", "한국가스공사",
            "인천 대우증권 → 인천 신세기 → 인천 SK → 인천 전자랜드 → 대구 한국가스공사(2021~)",
            "#fbbf24"),
    "sono": ("고양 소노 스카이거너스", "소노",
             "2023년 창단 (데이원 제명 후 새로 출범한 신생 구단 — 오리온 계보와 별개)",
             "#7dd3fc"),
}

FR_OF_TEAM = {
    "부산 기아": "mobis", "울산 모비스": "mobis", "울산 현대모비스": "mobis",
    "대전 현대": "kcc", "전주 KCC": "kcc", "부산 KCC": "kcc",
    "안양 KGC": "kgc",
    "원주 나래": "db", "원주 TG": "db", "원주 TG삼보": "db", "원주 동부": "db", "원주 DB": "db",
    "청주 SK": "sk", "서울 SK": "sk",
    "수원 삼성": "samsung", "서울 삼성": "samsung",
    "대구 동양": "orion", "고양 오리온": "orion",
    "창원 LG": "lg", "경남 LG": "lg",
    "부산 KTF": "kt", "부산 KT": "kt", "수원 KT": "kt",
    "인천 전자랜드": "gas", "대구 한국가스공사": "gas",
    "고양 소노": "sono",
}

finals_out = []
clubs = {k: dict(key=k, name=v[0], short=v[1], lineage=v[2], color=v[3],
                 titles=0, runnerUps=0, titleYears=[], runnerUpYears=[]) for k, v in FRANCHISE.items()}
coaches = collections.OrderedDict()

for (season, champ, coach, result, seq, ru, rcoach, mvp, mvpTeam, note) in FINALS:
    if champ is None:
        finals_out.append({"season": season, "cancelled": True, "note": note})
        continue
    cf = FR_OF_TEAM[champ]
    rf = FR_OF_TEAM[ru]
    finals_out.append({
        "season": season, "champ": champ, "champFr": cf, "coach": coach,
        "result": result, "seq": seq,
        "runnerUp": ru, "runnerFr": rf, "runnerCoach": rcoach,
        "mvp": mvp, "mvpTeam": mvpTeam, "note": note,
    })
    clubs[cf]["titles"] += 1
    clubs[cf]["titleYears"].append(season)
    clubs[rf]["runnerUps"] += 1
    clubs[rf]["runnerUpYears"].append(season)
    c = coaches.setdefault(coach, dict(name=coach, titles=0, runnerUps=0, titleSeasons=[], runnerUpSeasons=[]))
    c["titles"] += 1
    c["titleSeasons"].append({"season": season, "team": champ})
    rc = coaches.setdefault(rcoach, dict(name=rcoach, titles=0, runnerUps=0, titleSeasons=[], runnerUpSeasons=[]))
    rc["runnerUps"] += 1
    rc["runnerUpSeasons"].append({"season": season, "team": ru})

clubs_list = sorted(clubs.values(), key=lambda c: (-c["titles"], -c["runnerUps"], c["name"]))
coaches_won = sorted([c for c in coaches.values() if c["titles"] > 0], key=lambda c: (-c["titles"], -c["runnerUps"], c["name"]))
coaches_ru_only = sorted([c for c in coaches.values() if c["titles"] == 0], key=lambda c: (-c["runnerUps"], c["name"]))

# 파이널 MVP
mvp_count = collections.defaultdict(list)
mvp_list = []
for f in finals_out:
    if f.get("cancelled"):
        continue
    mvp_list.append({"season": f["season"], "name": f["mvp"], "team": f["mvpTeam"], "note": f["note"]})
    mvp_count[f["mvp"]].append(f["season"])
mvp_multi = [
    {"name": n, "count": len(ys), "years": ys}
    for n, ys in sorted(mvp_count.items(), key=lambda kv: (-len(kv[1]), kv[0])) if len(ys) >= 2
]

# 선수별 최다 우승 (4회 이상, 언론·기록북·위키 교차 확인)
PLAYER_TOP = [
    {"name": "양동근", "count": 6, "years": ["2006-07", "2009-10", "2012-13", "2013-14", "2014-15", "2018-19"],
     "teams": "울산 모비스·현대모비스", "note": "역대 최다 (단독 1위)"},
    {"name": "추승균", "count": 5, "years": ["1997-98", "1998-99", "2003-04", "2008-09", "2010-11"],
     "teams": "대전 현대·전주 KCC", "note": ""},
    {"name": "함지훈", "count": 5, "years": ["2009-10", "2012-13", "2013-14", "2014-15", "2018-19"],
     "teams": "울산 모비스·현대모비스", "note": "현대모비스 원클럽맨"},
    {"name": "라건아", "count": 5, "years": ["2012-13", "2013-14", "2014-15", "2018-19", "2023-24"],
     "teams": "울산 모비스·현대모비스·부산 KCC", "note": "외국선수 최다 (2012-13시즌 '리카르도 라틀리프'로 입단)"},
    {"name": "박종천", "count": 4, "years": ["2009-10", "2012-13", "2013-14", "2014-15"],
     "teams": "울산 모비스", "note": ""},
    {"name": "김종근", "count": 4, "years": ["2009-10", "2013-14", "2014-15", "2016-17"],
     "teams": "울산 모비스·안양 KGC", "note": ""},
    {"name": "양희종", "count": 4, "years": ["2011-12", "2016-17", "2020-21", "2022-23"],
     "teams": "안양 KGC", "note": "KGC 원클럽맨"},
    {"name": "오세근", "count": 4, "years": ["2011-12", "2016-17", "2020-21", "2022-23"],
     "teams": "안양 KGC", "note": ""},
    {"name": "최준용", "count": 4, "years": ["2017-18", "2021-22", "2023-24", "2025-26"],
     "teams": "서울 SK·부산 KCC", "note": "출전한 챔프전 4회 모두 우승"},
]
PLAYER_THREE = {
    "note": "KBL 공식 기록북(2017-18) '플레이오프 최다 우승 선수' 3회 명단 (라틀리프=현 라건아는 이후 5회로 늘어 위 4회 이상 표에 포함)",
    "names": ["강병현", "김재훈", "김주성", "양경민", "이상민", "이지승", "조성원", "문태영", "박구영", "천대현"],
}

# 선수-코치-감독(트리플) 우승
TRIPLE = [
    {"name": "김승기", "order": "1호", "role": "감독",
     "player": [["2002-03", "원주 TG"]], "coach": [["2007-08", "원주 동부"]],
     "head": [["2016-17", "안양 KGC"], ["2020-21", "안양 KGC"]],
     "note": "역대 최초 (선수 TG → 코치 동부 → 감독 KGC)"},
    {"name": "전희철", "order": "2호", "role": "감독",
     "player": [["2001-02", "대구 동양"]], "coach": [["2017-18", "서울 SK"]],
     "head": [["2021-22", "서울 SK"]],
     "note": "선수 동양 → 코치 SK → 감독 SK"},
    {"name": "조상현", "order": "3호", "role": "감독",
     "player": [["1999-00", "청주 SK"]], "coach": [["2015-16", "고양 오리온"]],
     "head": [["2024-25", "창원 LG"]],
     "note": "선수 SK → 코치 오리온 → 감독 LG"},
    {"name": "이상민", "order": "4호", "role": "감독",
     "player": [["1997-98", "대전 현대"], ["1998-99", "대전 현대"], ["2003-04", "전주 KCC"]],
     "coach": [["2023-24", "부산 KCC"]],
     "head": [["2025-26", "부산 KCC"]],
     "note": "KBL 최초 단일 구단(현대→KCC) 선수·코치·감독 모두 우승"},
]

# 선수+코치 우승 (KBL 기록북 2017-18 · 언론 확인)
PLAYER_COACH = [
    {"name": "강동희", "player": "1997 (부산 기아)", "coach": "2007-08 (원주 동부)", "source": "KBL 기록북 2017-18"},
    {"name": "유도훈", "player": "1997-98·1998-99 (대전 현대)", "coach": "2003-04 (전주 KCC)", "source": "KBL 기록북 2017-18 · 점프볼 2020"},
    {"name": "김병철", "player": "2001-02 (대구 동양)", "coach": "2015-16 (고양 오리온)", "source": "KBL 기록북 2017-18 · 점프볼 2016"},
    {"name": "임재현", "player": "2008-09·2010-11 (전주 KCC)", "coach": "2015-16 (고양 오리온)", "source": "KBL 기록북 2017-18"},
    {"name": "조상현", "player": "1999-00 (청주 SK)", "coach": "2015-16 (고양 오리온) · 감독 2024-25 (창원 LG)", "source": "KBL 기록북 2017-18 · 점프볼 2026"},
    {"name": "김승기", "player": "2002-03 (원주 TG)", "coach": "2007-08 (원주 동부) · 감독 2016-17·2020-21 (안양 KGC)", "source": "KBL 기록북 2017-18 · 점프볼 2026"},
    {"name": "전희철", "player": "2001-02 (대구 동양)", "coach": "2017-18 (서울 SK) · 감독 2021-22 (서울 SK)", "source": "점프볼 2026 · 연합뉴스 2026"},
    {"name": "이상민", "player": "1997-98·1998-99 (대전 현대) · 2003-04 (전주 KCC)", "coach": "2023-24 (부산 KCC) · 감독 2025-26 (부산 KCC)", "source": "연합뉴스 2026 · 매일경제 2026"},
    {"name": "박구영", "player": "2012-13·2013-14·2014-15 (울산 모비스)", "coach": "2018-19 (울산 현대모비스 · D리그 코치·스카우트)", "source": "KBL 기록북 2017-18 · 점프볼 2026"},
    {"name": "신명호", "player": "2008-09·2010-11 (전주 KCC)", "coach": "2023-24·2025-26 (부산 KCC)", "source": "점프볼 2026 · 바스켓코리아 2020"},
]

PLAYER_HEAD = [
    {"name": "허재", "player": "1997 (부산 기아) · 2002-03 (원주 TG)", "head": "2008-09·2010-11 (전주 KCC)", "source": "KBL 기록북 2017-18"},
]

COACH_NOTES = [
    {"name": "임근배", "record": "선수 1997-98 (대전 현대) 우승 · 코치 2006-07·2009-10·2012-13 (울산 모비스) 3회 우승",
     "note": "유재학 감독을 1999년부터 보좌(인천 전자랜드·현대모비스). 이후 여자프로농구 용인 삼성생명 감독으로 2020-21시즌 우승.",
     "source": "연합뉴스 2021-03-22 · 한겨레 2021-03-16 · 바스켓코리아 2021-03-07"},
    {"name": "유도훈", "record": "선수 1997-98·1998-99 (대전 현대) · 코치 2003-04 (전주 KCC)",
     "note": "감독으로는 2018-19 인천 전자랜드 준우승(챔프전 우승은 없음).",
     "source": "점프볼 2020-12-24 · KBL 기록북 2017-18"},
]

champ_data = {
    "updated": UPDATED,
    "finals": finals_out,
    "clubs": clubs_list,
    "coaches": coaches_won,
    "coachesRunnerUpOnly": coaches_ru_only,
    "mvp": {"multi": mvp_multi, "list": mvp_list},
    "players": {"top": PLAYER_TOP, "three": PLAYER_THREE},
    "triple": TRIPLE,
    "playerCoach": PLAYER_COACH,
    "playerHead": PLAYER_HEAD,
    "coachNotes": COACH_NOTES,
    "sources": [
        {"label": "KBL 챔피언 결정전 — 위키백과", "url": "https://ko.wikipedia.org/wiki/KBL_%EC%B1%94%ED%94%BC%EC%96%B8%EA%B2%B0%EC%A0%95%EC%A0%84"},
        {"label": "한국프로농구 챔피언 결정전 — 나무위키", "url": "https://namu.wiki/w/%ED%95%9C%EA%B5%AD%ED%94%84%EB%A1%9C%EB%86%8D%EA%B5%AC%20%EC%B1%94%ED%94%BC%EC%96%B8%20%EA%B2%B0%EC%A0%95%EC%A0%84"},
        {"label": "KBL 기록북 2017-2018 (플레이오프 기록 PDF)", "url": "https://www.kbl.or.kr/upfiles/ebook/2017-2018_kbl_recordbook.pdf"},
        {"label": "KBL 챔피언결정전 PDF (2020-21 시즌)", "url": "https://kbl.or.kr/files/kbl/article/2021/04/12/_2020-2021_playoff_record.pdf"},
        {"label": "연합뉴스 2026-05-13 — KCC 6위 첫 우승·이상민 선수·코치·감독 우승", "url": "https://www.yna.co.kr/view/AKR20260513173051007"},
        {"label": "점프볼 2026-05-01 — 선수-코치-감독 우승·선수-코치 우승 13명", "url": "http://www.jumpball.co.kr/news/newsview.php?ncode=1065618698588025"},
        {"label": "연합뉴스 2020-03-31 — 양동근 역대 최다 6회 우승", "url": "https://www.yna.co.kr/view/AKR20200331151500007"},
        {"label": "연합뉴스 2019-04-21 — 현대모비스 역대 최다 7번째 우승", "url": "https://www.yna.co.kr/view/AKR20190421058451007"},
        {"label": "연합뉴스 2026-04-08 — 함지훈 챔프전 5회 우승", "url": "https://www.yna.co.kr/view/AKR20260408171500007"},
        {"label": "마이데일리 2026-12-04 — 최준용 우승 반지 4개(2018·2022·2024·2026)", "url": "https://www.mydaily.co.kr/page/view/2026120416084609997"},
        {"label": "연합뉴스 2021-03-22 — 임근배 코치 3회 우승", "url": "https://www.yna.co.kr/view/AKR20210323016500007"},
        {"label": "KBL 운영규정 제19조 (순위 결정)", "url": "https://kbl.or.kr/files/kbl/article/2020/10/19/2021guid.pdf"},
    ],
}
J("championships.json", champ_data)

# ---------------------------------------------------------------------------
# 6. 검증 출력
# ---------------------------------------------------------------------------
print("\n[검증]")
meta_by = {s["id"]: s for s in meta_seasons}
print("  기준일:", UPDATED, "| 시즌 수:", len(meta_seasons), "| 집계 경기:", career_games_counted)
s49 = standings_out["S49G01"]["rows"]
print("  2026-27 1위:", s49[0][1], f"{s49[0][3]}승{s49[0][4]}패", "| 경기", standings_out["S49G01"]["played"])
s47 = standings_out["S47G01"]["rows"]
print("  2025-26 1~6위:", [(r[0], r[1], f"{r[3]}-{r[4]}") for r in s47[:6]])
by_name = {p[1]: p for p in players}
for n, idx, exp in [("서장훈", 4, 13231), ("김주성", 8, 1037), ("주희정", 3, 1029), ("문경은", 9, 1669)]:
    print(f"  {n}: {by_name[n][idx]:,} (기대 {exp:,})")
print("  DD 1~3위:", [(a[0], a[2]) for a in dd_list[:3]])
print("  TD 1~3위:", [(a[0], a[2]) for a in td_list[:3]])
print("  퇴장 1~3위:", [(a[0], a[2]) for a in fo_list[:3]])
print("  구단 우승:", [(c["short"], c["titles"]) for c in clubs_list])
print("  감독 우승:", [(c["name"], c["titles"]) for c in coaches_won])
print("  MVP 다회:", [(m["name"], m["count"]) for m in mvp_multi])
print("  챔프전 시즌수:", len([f for f in finals_out if not f.get("cancelled")]), "+ 취소 1")
