#!/bin/bash
# 把网页版里「算钱」和「存数据」的代码复制给小程序用（两边是同一份，改了网页版跑一下这个）
set -e
R="$(cd "$(dirname "$0")/../.." && pwd)"
cp "$R/calc.js" "$R/store.js" "$R/miniprogram/lib/"
echo "已同步 calc.js store.js → miniprogram/lib/"
