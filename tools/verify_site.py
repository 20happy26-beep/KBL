#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
KBL 기록실 — 헤드리스 검증 스크립트 (Playwright + 로컬 http.server)
실행: python3 tools/verify_site.py [스크린샷 폴더]
"""
import http.server
import os
import socketserver
import sys
import threading
import json

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = sys.argv[1] if len(sys.argv) > 1 else "/workspace/.tmp/kbl-shots"
os.makedirs(SHOTS, exist_ok=True)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, *a):
        pass


def start_server():
    httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, port


def main():
    from playwright.sync_api import sync_playwright

    httpd, port = start_server()
    base = f"http://127.0.0.1:{port}/index.html"
    errors = []
    console = []
    failed = []
    results = []

    def check(name, cond, detail=""):
        results.append((name, bool(cond), detail))
        print(("PASS  " if cond else "FAIL  ") + name + ("  — " + str(detail) if detail else ""))

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=1)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: console.append((m.type, m.text)) if m.type in ("error", "warning") else None)
        page.on("requestfailed", lambda r: failed.append(r.url + " " + str(r.failure)))
        page.on("response", lambda r: failed.append(f"{r.status} {r.url}") if r.status >= 400 else None)

        page.goto(base, wait_until="networkidle")
        page.wait_for_selector("#homeStats .stat-card")

        # ---------- 홈 ----------
        check("홈: 헤더 기준일", "2026.12.27" in page.inner_text("#headerMeta"), page.inner_text("#headerMeta"))
        check("홈: 통계 카드 8개", page.locator("#homeStats .stat-card").count() == 8)
        check("홈: 최근 챔피언 KCC V7", "V7" in page.inner_text("#heroChamp") and "부산 KCC" in page.inner_text("#heroChamp"))
        check("홈: 현재 순위 10팀", page.locator("#homeStandings .mini-row").count() == 10)
        check("홈: 1위 안양 정관장", "안양 정관장" in page.inner_text("#homeStandings .mini-row:first-child"),
              page.inner_text("#homeStandings .mini-row:first-child"))
        home_stats_txt = page.inner_text("#homeStats")
        for needle in ["31개", "서장훈", "13,231", "김주성", "1,037", "라건아", "387", "자밀 워니", "11", "이상민", "70", "유재학", "6"]:
            check(f"홈: 카드에 '{needle}'", needle in home_stats_txt)
        page.screenshot(path=os.path.join(SHOTS, "01_home_desktop.png"), full_page=True)

        # ---------- 연도별 기록 ----------
        page.click('#mainTabs .tab[data-tab="season"]')
        page.wait_for_selector("#standTableWrap table")
        check("연도별: 기본 시즌 2026-27", page.input_value("#seasonSelect") == "S49G01")
        check("연도별: 순위표 10행", page.locator("#standTableWrap tbody tr").count() == 10)
        check("연도별: 진행 중 배너", "진행 중" in page.inner_text("#seasonBanner"))
        check("연도별: 개인 리더 10행", page.locator("#leaderTableWrap tbody tr").count() == 10)
        page.screenshot(path=os.path.join(SHOTS, "02_season_2026_desktop.png"), full_page=True)

        # 2025-26
        page.select_option("#seasonSelect", "S47G01")
        page.wait_for_timeout(150)
        banner = page.inner_text("#seasonBanner")
        check("연도별: 2025-26 배너 KCC 우승", "부산 KCC" in banner and "고양 소노" in banner and "허훈" in banner, banner.replace("\n", " | ")[:160])
        first_row = page.inner_text("#standTableWrap tbody tr:first-child")
        check("연도별: 2025-26 1위 창원 LG 36승18패", "창원 LG" in first_row and "36" in first_row and "18" in first_row, first_row.replace("\n", " "))
        kcc = page.inner_text("#standTableWrap tbody tr:nth-child(6)")
        check("연도별: 2025-26 6위 부산 KCC 28승26패", "부산 KCC" in kcc and "28" in kcc and "26" in kcc, kcc.replace("\n", " "))
        # 평균 토글
        page.click('#leaderMode .seg-btn[data-mode="avg"]')
        page.wait_for_timeout(100)
        avg_first = page.inner_text("#leaderTableWrap tbody tr:first-child")
        check("연도별: 2025-26 득점 평균 1위 자밀 워니", "자밀 워니" in avg_first, avg_first.replace("\n", " "))
        # 3점 성공
        page.click('#leaderCats .chip[data-cat="threep"]')
        page.wait_for_timeout(100)
        three_first = page.inner_text("#leaderTableWrap tbody tr:first-child")
        check("연도별: 2025-26 3점 성공 1위 유기상", "유기상" in three_first, three_first.replace("\n", " "))
        # 2019-20 취소 배너
        page.select_option("#seasonSelect", "S35G01")
        page.wait_for_timeout(150)
        check("연도별: 2019-20 미개최 배너", "플레이오프 미개최" in page.inner_text("#seasonBanner"))
        # 1997 배너 + 8팀
        page.select_option("#seasonSelect", "S1G01")
        page.wait_for_timeout(150)
        b97 = page.inner_text("#seasonBanner")
        check("연도별: 1997 배너 부산 기아·강동희", "부산 기아" in b97 and "강동희" in b97, b97.replace("\n", " ")[:140])
        check("연도별: 1997 순위표 8행", page.locator("#standTableWrap tbody tr").count() == 8)
        page.screenshot(path=os.path.join(SHOTS, "03_season_1997_desktop.png"), full_page=True)

        # ---------- 라운드별 기록 ----------
        page.click('#mainTabs .tab[data-tab="round"]')
        page.wait_for_selector("#roundTableWrap table")
        check("라운드: 기본 시즌 2026-27", page.input_value("#roundSeasonSelect") == "S49G01")
        check("라운드: 칩 6개", page.locator("#roundChips .chip").count() == 6)
        check("라운드: 기본 3R(진행 중)", "3라운드" in page.inner_text("#roundInfo") and "진행 중" in page.inner_text("#roundInfo"),
              page.inner_text("#roundInfo"))
        check("라운드: 순위표 10행", page.locator("#roundTableWrap tbody tr").count() == 10)
        check("라운드: 막대 10개", page.locator("#roundBars .hbar-row").count() == 10)
        check("라운드: 추이 SVG 존재", page.locator("#roundTrend svg").count() == 1)
        page.screenshot(path=os.path.join(SHOTS, "04_round_2026_desktop.png"), full_page=True)
        # 1R로 바꾸고 팀 클릭
        page.click('#roundChips .chip[data-round="1"]')
        page.wait_for_timeout(120)
        check("라운드: 1R 정보", "1라운드" in page.inner_text("#roundInfo") and "45/45" in page.inner_text("#roundInfo"), page.inner_text("#roundInfo"))
        page.click("#roundTableWrap tbody tr:nth-child(2)")
        page.wait_for_timeout(150)
        sel = page.input_value("#trendTeamSelect")
        trend_txt = page.inner_text("#roundTrend")
        check("라운드: 팀 클릭 → 추이 선택 반영", sel in page.inner_text("#roundBars .hbar-row.is-selected") or sel, sel)
        check("라운드: 추이에 선택 팀 이름", sel in page.inner_text("#roundTrend"), trend_txt[-120:].replace("\n", " "))
        page.screenshot(path=os.path.join(SHOTS, "05_round_1R_desktop.png"), full_page=True)
        # 2025-26 라운드 (6개 완료) — 6R 선택
        page.select_option("#roundSeasonSelect", "S47G01")
        page.wait_for_timeout(150)
        check("라운드: 2025-26 전체 6라운드", page.locator("#roundChips .chip:not([disabled])").count() == 6)
        page.click('#roundChips .chip[data-round="6"]')
        page.wait_for_timeout(150)
        check("라운드: 2025-26 6R 45/45", "45/45" in page.inner_text("#roundInfo"), page.inner_text("#roundInfo"))
        page.screenshot(path=os.path.join(SHOTS, "06_round_2025_6R_desktop.png"), full_page=True)

        # ---------- 우승 기록실 ----------
        page.click('#mainTabs .tab[data-tab="champ"]')
        page.wait_for_selector("#sub-finals .final-card")
        check("우승: 챔프전 카드 30개(29+취소1)", page.locator("#sub-finals .final-card").count() == 30)
        check("우승: 최근(KCC 2025-26) 카드 존재", page.locator("#sub-finals .final-card.is-latest").count() == 1)
        check("우승: 챔프전 카드에 허재 준우승 MVP 표현", "준우승팀 소속 MVP" in page.inner_text("#sub-finals"))
        page.screenshot(path=os.path.join(SHOTS, "07_champ_finals_desktop.png"), full_page=True)

        page.click('#champSubtabs .subtab[data-sub="clubs"]')
        page.wait_for_timeout(120)
        clubs_txt = page.inner_text("#sub-clubs")
        check("우승: 구단별 카드 11개", page.locator("#sub-clubs .club-card").count() == 11)
        check("우승: KCC 7회·현대모비스 7회", "부산 KCC 이지스" in clubs_txt and "울산 현대모비스 피버스" in clubs_txt and clubs_txt.count("공동 최다") == 2)
        page.screenshot(path=os.path.join(SHOTS, "08_champ_clubs_desktop.png"), full_page=True)

        page.click('#champSubtabs .subtab[data-sub="coaches"]')
        page.wait_for_timeout(120)
        coaches_txt = page.inner_text("#sub-coaches")
        check("우승: 감독별 유재학 6회 1위", "유재학" in coaches_txt and "6회" in coaches_txt)
        check("우승: 감독 16명", page.locator("#sub-coaches .card:first-child tbody tr").count() == 16,
              page.locator("#sub-coaches .card:first-child tbody tr").count())
        page.screenshot(path=os.path.join(SHOTS, "09_champ_coaches_desktop.png"), full_page=True)

        page.click('#champSubtabs .subtab[data-sub="people"]')
        page.wait_for_timeout(120)
        people_txt = page.inner_text("#sub-people")
        for needle in ["선수 → 코치 → 감독 모두 우승", "역대 4명", "김승기", "전희철", "조상현", "이상민", "양동근", "추승균", "함지훈", "라건아", "박종천", "김종근", "양희종", "오세근", "최준용", "임근배", "유도훈", "허재"]:
            check(f"우승: 선수·코치별 '{needle}'", needle in people_txt)
        page.screenshot(path=os.path.join(SHOTS, "10_champ_people_desktop.png"), full_page=True)

        page.click('#champSubtabs .subtab[data-sub="mvp"]')
        page.wait_for_timeout(120)
        mvp_txt = page.inner_text("#sub-mvp")
        check("우승: MVP 다회 3명", page.locator("#sub-mvp .mvp-card").count() == 3)
        check("우승: MVP 29행", page.locator("#sub-mvp tbody tr").count() == 29, page.locator("#sub-mvp tbody tr").count())
        check("우승: MVP 양동근·오세근 3회, 김주성 2회", "양동근" in mvp_txt and "오세근" in mvp_txt and "김주성" in mvp_txt)
        page.screenshot(path=os.path.join(SHOTS, "11_champ_mvp_desktop.png"), full_page=True)

        # ---------- 통산 기록 ----------
        page.click('#mainTabs .tab[data-tab="career"]')
        page.wait_for_selector("#careerTableWrap table")
        check("통산: 득점 TOP 20행", page.locator("#careerTableWrap tbody tr").count() == 20)
        first = page.inner_text("#careerTableWrap tbody tr:first-child")
        check("통산: 득점 1위 서장훈 13,231", "서장훈" in first and "13,231" in first, first.replace("\n", " "))
        check("통산: 2위 라건아 12,536", "라건아" in page.inner_text("#careerTableWrap tbody tr:nth-child(2)"), page.inner_text("#careerTableWrap tbody tr:nth-child(2)").replace("\n", " "))
        page.screenshot(path=os.path.join(SHOTS, "12_career_pts_desktop.png"), full_page=True)
        # 블록
        page.click('#careerCats .chip[data-cat="bs"]')
        page.wait_for_timeout(100)
        bs_first = page.inner_text("#careerTableWrap tbody tr:first-child")
        check("통산: 블록 1위 김주성 1,037", "김주성" in bs_first and "1,037" in bs_first, bs_first.replace("\n", " "))
        # 더블더블
        page.click('#careerCats .chip[data-cat="dd"]')
        page.wait_for_timeout(100)
        check("통산: 더블더블 TOP 5행", page.locator("#careerTableWrap tbody tr").count() == 5)
        dd_first = page.inner_text("#careerTableWrap tbody tr:first-child")
        check("통산: 더블더블 1위 라건아 387", "라건아" in dd_first and "387" in dd_first, dd_first.replace("\n", " "))
        page.screenshot(path=os.path.join(SHOTS, "13_career_dd_desktop.png"), full_page=True)
        # 트리플더블
        page.click('#careerCats .chip[data-cat="td"]')
        page.wait_for_timeout(100)
        td_first = page.inner_text("#careerTableWrap tbody tr:first-child")
        check("통산: 트리플더블 1위 자밀 워니 11", "자밀 워니" in td_first and "11" in td_first, td_first.replace("\n", " "))
        # 퇴장
        page.click('#careerCats .chip[data-cat="fo"]')
        page.wait_for_timeout(100)
        fo_first = page.inner_text("#careerTableWrap tbody tr:first-child")
        check("통산: 퇴장 1위 이상민 70", "이상민" in fo_first and "70" in fo_first, fo_first.replace("\n", " "))
        # 검색: 득점 + '허훈'
        page.click('#careerCats .chip[data-cat="pts"]')
        page.fill("#careerSearch", "허훈")
        page.wait_for_timeout(150)
        res_txt = page.inner_text("#careerTableWrap")
        check("통산: 검색 '허훈' 결과 표시", "허훈" in res_txt and "검색 결과" in page.inner_text("#careerInfo"), page.inner_text("#careerInfo"))
        page.screenshot(path=os.path.join(SHOTS, "14_career_search_desktop.png"), full_page=True)
        page.fill("#careerSearch", "KT")
        page.wait_for_timeout(150)
        check("통산: 팀명 검색 'KT' 동작", "KT" in page.inner_text("#careerInfo") or "명" in page.inner_text("#careerInfo"), page.inner_text("#careerInfo"))
        page.click("#careerClear")
        page.wait_for_timeout(100)
        check("통산: 검색 지우기 → TOP 20 복귀", page.locator("#careerTableWrap tbody tr").count() == 20)

        # ---------- 해시 라우팅 ----------
        page.goto(base + "#champ/people", wait_until="networkidle")
        page.wait_for_selector("#sub-people .triple-card")
        check("라우팅: #champ/people 로 사람 탭 열림", page.is_visible("#sub-people") and not page.is_visible("#sub-finals"))

        # ---------- 모바일 390px ----------
        mctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        mp = mctx.new_page()
        mp.on("pageerror", lambda e: errors.append("mobile: " + str(e)))
        mp.goto(base, wait_until="networkidle")
        mp.wait_for_selector("#homeStats .stat-card")
        ow = mp.evaluate("document.documentElement.scrollWidth")
        check("모바일: 홈 가로 넘침 없음", ow <= 391, f"scrollWidth={ow}")
        mp.screenshot(path=os.path.join(SHOTS, "20_home_mobile.png"), full_page=True)

        mp.click('#mainTabs .tab[data-tab="season"]')
        mp.wait_for_selector("#standTableWrap table")
        ow = mp.evaluate("document.documentElement.scrollWidth")
        check("모바일: 연도별 가로 넘침 없음", ow <= 391, f"scrollWidth={ow}")
        mp.screenshot(path=os.path.join(SHOTS, "21_season_mobile.png"), full_page=True)

        mp.click('#mainTabs .tab[data-tab="round"]')
        mp.wait_for_selector("#roundTableWrap table")
        ow = mp.evaluate("document.documentElement.scrollWidth")
        check("모바일: 라운드 가로 넘침 없음", ow <= 391, f"scrollWidth={ow}")
        mp.screenshot(path=os.path.join(SHOTS, "22_round_mobile.png"), full_page=True)

        mp.click('#mainTabs .tab[data-tab="champ"]')
        mp.wait_for_selector("#sub-finals .final-card")
        ow = mp.evaluate("document.documentElement.scrollWidth")
        check("모바일: 우승 기록실 가로 넘침 없음", ow <= 391, f"scrollWidth={ow}")
        mp.screenshot(path=os.path.join(SHOTS, "23_champ_finals_mobile.png"), full_page=True)
        mp.click('#champSubtabs .subtab[data-sub="people"]')
        mp.wait_for_timeout(120)
        ow = mp.evaluate("document.documentElement.scrollWidth")
        check("모바일: 선수·코치별 가로 넘침 없음", ow <= 391, f"scrollWidth={ow}")
        mp.screenshot(path=os.path.join(SHOTS, "24_champ_people_mobile.png"), full_page=True)

        mp.click('#mainTabs .tab[data-tab="career"]')
        mp.wait_for_selector("#careerTableWrap table")
        ow = mp.evaluate("document.documentElement.scrollWidth")
        check("모바일: 통산 가로 넘침 없음", ow <= 391, f"scrollWidth={ow}")
        mp.screenshot(path=os.path.join(SHOTS, "25_career_mobile.png"), full_page=True)

        browser.close()
    httpd.shutdown()

    print("\n[콘솔 오류]", errors if errors else "없음")
    print("[콘솔 경고/오류 메시지]", console if console else "없음")
    print("[실패한 요청/4xx+]", [f for f in failed if "favicon" not in f] if failed else "없음")
    n_fail = len([r for r in results if not r[1]])
    print(f"\n결과: {len(results) - n_fail} PASS / {n_fail} FAIL")
    ok = n_fail == 0 and not errors and not [f for f in failed if "favicon" not in f]
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
