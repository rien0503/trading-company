# 내 트레이딩 회사

한국어로 답한다. 사용자는 개발자가 아니므로 쉬운 말로 쓴다. 앱은 `public/`(빌드 없음), 계산은 `public/engine.js` 한 곳에만 둔다.

**팀:** `trading-agents`(종목 분석과 리포트), `day-trader`(당일 확률표), `trendline`(추세선)

**게시 절차:** 테스트와 검사를 통과한 뒤 `public/`과 `watchlist.json`만 커밋하고 main에 push한다. 2분쯤 뒤 앱에 반영된다. 이 저장소와 앱은 공개라서 키, 계좌, 보유 수량을 절대 넣지 않는다.

**테스트:** `python3 tests/test_tools.py`, `sh tools/run.sh tests/test_engine.js`. 확률 계산을 바꾸면 `sh tools/run.sh tools/calibrate.js`로 실제 결과와 비교한다.

**하지 않는 것:** 주문, 송금, 개인 맞춤 투자 자문.
