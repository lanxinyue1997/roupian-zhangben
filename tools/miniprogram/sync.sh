#!/bin/bash
# 把网页版里「算钱」和「存数据」的代码复制给小程序用（两边是同一份，改了网页版跑一下这个）
set -e
# v23 起网页版的算法变了（营收为主，去掉单碗成本），小程序的页面还是照旧算法写的，直接复制过去会坏。
# 等小程序页面也改好了再跑：FORCE=1 bash tools/miniprogram/sync.sh
if [ "$FORCE" != "1" ]; then echo "小程序先搁着：页面还没跟上 v23 的算法，没有复制。"; exit 1; fi
R="$(cd "$(dirname "$0")/../.." && pwd)"
cp "$R/calc.js" "$R/store.js" "$R/miniprogram/lib/"
echo "已同步 calc.js store.js → miniprogram/lib/"
