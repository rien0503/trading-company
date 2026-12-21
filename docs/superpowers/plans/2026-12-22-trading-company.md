# 내 트레이딩 회사 Implementation Plan

**Goal:** 승인된 설계를 정적 PWA와 Claude 스킬 3개로 구현한다.
**Architecture:** Python 수집기가 JSON을 만들고, 빌드 없는 정적 앱이 읽는다. 지표와 확률 계산은 `public/engine.js` 한 곳에만 있고 앱과 CLI가 함께 쓴다.
**Tech Stack:** Python 표준 라이브러리, 순수 JS, Lightweight Charts 5.4.0, GitHub Actions/Pages
**Spec:** ../specs/2026-12-22-trading-company-design.md

## Review Focus
- 야후 일봉의 빈 값(null): 5분봉으로 복구하거나 제외
- 장 마감 뒤 실행: 다음 정규장 전체로 계산하고 화면에 표시
- 목표가/손절가 순서가 뒤집힌 입력: 계산하지 않고 이유 표시
- 리포트가 없는 종목: 빈 화면 대신 Claude에 요청할 문구 표시
- 수집 실패: 직전 데이터를 유지하고 기준 시각 표시

## Tasks
- [x] 1. `tools/fetch_data.py`: `parse(raw_daily, raw_5m) -> dict`. 테스트 `tests/test_tools.py`
- [x] 2. `public/engine.js`: sma, ema, rsi, macd, bollinger, autoTrendlines, sessionInfo, simulate. 테스트 `tests/test_engine.js`
- [x] 3. 과거 60일 5분봉으로 확률이 실제 빈도와 맞는지 검증
- [x] 4. 앱 화면: 차트, 리포트, 데이트레이더
- [x] 5. 스킬 3개, 리포트 검증기, 삼성전자 첫 리포트
- [x] 6. 휴대폰 크기 확인, 배포 워크플로
