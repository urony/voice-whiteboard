#!/bin/sh
# כל הבדיקות, במקביל. הלוח צריך להיות פעיל לפני כן.
cd "$(dirname "$0")" || exit 1
out=$(mktemp -d); pids=
node --test engine.test.mjs > "$out/0" 2>&1 & pids="$pids $!"
i=1
for p in "full flow|privacy|routine" "network fault" "retries stop|offline|blocked" "service that|power off|log:"; do
  node --test --test-name-pattern="$p" browser.test.mjs > "$out/$i" 2>&1 & pids="$pids $!"; i=$((i+1))
done
rc=0; for p in $pids; do wait "$p" || rc=1; done
grep -hE '^(✔|✖|  [A-Z].*Error)' "$out"/*
exit $rc
