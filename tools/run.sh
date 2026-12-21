#!/bin/sh
# 자바스크립트 실행기 고르기: node가 있으면 node, 없으면 맥에 내장된 jsc
# 사용: sh tools/run.sh tools/cli.js levels 005930.KS
cd "$(dirname "$0")/.." || exit 1
f=$1; shift
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc
if command -v node >/dev/null 2>&1; then
  node -e 'const fs=require("fs"),vm=require("vm");globalThis.readFile=p=>fs.readFileSync(p,"utf8");globalThis.print=console.log;globalThis.load=p=>vm.runInThisContext(readFile(p),p);globalThis.args=process.argv.slice(2);load(process.argv[1])' "$f" "$@"
else
  "$JSC" "$f" -- "$@"
fi
