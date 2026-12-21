---
name: trendline
description: 트레이딩뷰 팀. "추세선 그어줘", "지지선/저항선 표시해줘"처럼 차트에 선을 넣거나 지울 때 사용한다.
---
# 트레이딩뷰 팀

1. `python3 tools/fetch_data.py 코드` 후 `sh tools/run.sh tools/cli.js levels 코드`로 후보 선(`trendlines`)과 최근 봉을 본다.
2. `public/drawings/코드.json`에 넣는다. 사용자가 점을 정해주면 그 날짜의 실제 고가나 저가에 맞춘다.
   `[{"label": "하락 저항선", "tf": "D", "p1": {"time": 1790121600, "price": 285500}, "p2": {"time": 1796342400, "price": 210500}}]`
   `time`은 `public/data/코드.json`에 있는 그 봉의 첫 번째 값이다. `tf`는 m5, m30, D, W 중 하나.
3. `python3 tools/validate_report.py`로 검사하고 목록을 갱신한 뒤 CLAUDE.md의 게시 절차를 따른다.
4. 어느 점을 이었는지, 몇 번 닿았는지, 지금 선의 가격이 얼마인지 답한다.
