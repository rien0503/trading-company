# 예측 기록 Implementation Plan

**Goal:** 리포트와 확률표를 고칠 수 없는 장부에 남긴다.
**Architecture:** `tools/ledger.py`가 기록과 검사를 맡고, 확률은 `cli.js simjson`을 통해 `engine.js`에서만 계산한다. 배포 작업이 검사를 실행한다.
**Tech Stack:** Python 표준 라이브러리, 순수 JS, GitHub Actions
**Spec:** ../specs/2026-12-22-prediction-log-design.md

## Review Focus
- 마지막 줄 삭제나 장부 전체 재작성: git 이력과 비교해 발견
- 리포트를 고치고 기록하지 않음: 배포 중단
- 장 마감 뒤나 주말의 기록: 다음 평일이 대상 거래일
- 같은 확률표를 두 번 기록: 중복 없이 안내
- 기간을 읽을 수 없는 리포트: 검사에서 이유 표시

## Tasks
- [x] 1. `ledger.py`: `deadline(asOf, horizon)`, `add(text, entry, now)`, `verify(text)`, `history_errors(text, old_texts)`, `missing_reports(text, reports)`. 테스트 `tests/test_ledger.py`
- [x] 2. `engine.js` `sessionInfo().date`, `cli.js simjson`, `ledger.py sim`. 테스트 `tests/test_engine.js`, `tests/test_ledger.py`
- [x] 3. `validate_report.py` 기간 검사, `pages.yml`에 `ledger.py check`와 전체 이력 받기
- [x] 4. 삼성전자 리포트와 다음 거래일 확률표 기록
- [x] 5. 스킬 2개, CLAUDE.md, HANDOFF.md, README.md 수정
