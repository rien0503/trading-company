#!/bin/sh
# 두 번 누르면 실시간 1분봉 화면이 열린다
cd "$(dirname "$0")/.." && exec python3 tools/live.py
