# trading company

**새 대화라면 먼저 `HANDOFF.md`를 끝까지 읽는다.** 회사의 원칙, 팀별 역할, 정해진 것, 아직 안 된 것이 있다. 팀이나 결정이 바뀌면 그 문서도 함께 고친다.

**핵심 원칙:** 한 몸이 아니라 여러 직원의 회사다. 각자 독립적으로 판단하고, 토론하고, 시뮬레이션으로 따지고, 결과에서 배우고, 대표(사용자)가 배울 수 있게 보고한다.

한국어로 답한다. 사용자는 개발자가 아니므로 쉬운 말로 쓴다. 앱은 `public/`(빌드 없음), 계산은 `public/engine.js` 한 곳에만 둔다.

**부서:** 대표와 대화하는 Claude가 HQ이며 `hq` 스킬대로 부서(`.claude/agents/`: 리서치팀, 분석팀, 트레이더, 리스크팀, 포트폴리오 매니저, 트레이딩 스킬팀, 전략기획부, 복기팀)에 일을 나누고 합친다. 스킬: `trading-agents`(종목 분석과 리포트), `day-trader`(당일 확률표), `trendline`(추세선)

**게시 절차:** 작업 전에 `git pull --ff-only`로 자동 채점 결과를 먼저 받는다. 테스트와 검사를 통과한 뒤 `public/`과 `watchlist.json`만 커밋하고 main에 push한다. 2분쯤 뒤 앱에 반영된다. 이 저장소와 앱은 공개라서 키, 계좌, 보유 수량을 절대 넣지 않는다.

**예측 장부:** 리포트와 팀이 제안한 확률표는 `tools/ledger.py`로 `public/ledger/log.jsonl`에 남긴다. 옛 줄은 고치거나 지우지 않는다. 사용자가 직접 준 가격은 기록하지 않는다. 채점은 `docs/scoring-rules.md`를 따르며 GitHub가 장 마감 뒤 자동으로 한다. push가 거절되면 새로 받은 장부 뒤에 기록 명령을 다시 실행하고, 장부를 손으로 합치지 않는다.

**테스트:** `python3 tests/test_tools.py`, `python3 tests/test_ledger.py`, `python3 tools/ledger.py check`, `sh tools/run.sh tests/test_engine.js`, `sh tools/run.sh tests/test_score.js`, `sh tools/run.sh tests/test_lessons.js`, `python3 tests/test_live.py`. 확률 계산을 바꾸면 `sh tools/run.sh tools/calibrate.js`로 실제 결과와 비교한다.

**실시간 화면:** `tools/live.py`와 `live/`는 맥 전용이다. 토스 시세를 `public/`이나 저장소에 넣지 않는다(약관). 토스 키는 키체인에만 두고 출력하지 않는다.

**하지 않는 것:** 주문, 송금, 개인 맞춤 투자 자문.
