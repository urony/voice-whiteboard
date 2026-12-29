#!/bin/sh
# כל הבדיקות, בשלושה מסלולים מקבילים (יותר מזה מעמיס על המחשב ומכשיל בדיקות בגלל זמן). כל מסלול מפעיל לעצמו שרת ותיקייה זמניים.
cd "$(dirname "$0")" || exit 1
out=$(mktemp -d); pids=
node --test engine.test.mjs > "$out/0" 2>&1 & pids="$pids $!"
i=1
for p in "full flow|privacy|routine|toolbox|network fault|five minute|quick fix|retries stop|offline|blocked" "live strip|log is copied|tab columns|fonts change|one window|pen tools|tables and diagrams|add button|images:" "settings:|caret|boards by|keyboard|service that|power off|log:|export|saving|another|server gone"; do
  node --test --test-name-pattern="$p" browser.test.mjs > "$out/$i" 2>&1 & pids="$pids $!"; i=$((i+1))
done
rc=0; for p in $pids; do wait "$p" || rc=1; done
cat "$out"/* | grep -E '^(✔|✖)' | sort -u
[ $rc = 0 ] || for f in "$out"/*; do sed -n '/failing tests/,$p' "$f"; done | grep -vE 'node:internal' | cut -c1-260 | head -${LINES_MAX:-120}
exit $rc
