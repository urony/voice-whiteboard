#!/bin/sh
# כל הבדיקות, במקביל. כל קבוצה מפעילה לעצמה שרת ותיקייה זמניים.
cd "$(dirname "$0")" || exit 1
out=$(mktemp -d); pids=
node --test engine.test.mjs > "$out/0" 2>&1 & pids="$pids $!"
i=1
for p in "full flow|privacy|routine|toolbox" "network fault" "live strip|log is copied|tab columns" "fonts change|one window|pen tools" "five minute|quick fix" "tables and diagrams|keyboard and" "settings:|caret|boards by|keyboard" "retries stop|offline|blocked" "service that|power off|log:|export" "saving|another|server gone"; do
  node --test --test-name-pattern="$p" browser.test.mjs > "$out/$i" 2>&1 & pids="$pids $!"; i=$((i+1))
done
rc=0; for p in $pids; do wait "$p" || rc=1; done
cat "$out"/* | grep -E '^(✔|✖)' | sort -u
[ $rc = 0 ] || sed -n '/failing tests/,$p' "$out"/* | grep -vE 'node:internal' | cut -c1-260 | head -${LINES_MAX:-120}
exit $rc
