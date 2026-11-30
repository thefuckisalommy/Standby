#!/usr/bin/env bash
# Every Standby test, one after another (the API groups and the page
# tests share ports, so they never run side by side on one machine).
#   bash test/run_all.sh            everything
#   bash test/run_all.sh fast       the quick node checks only
# The page tests need Playwright: npm install --prefix test --no-save playwright
set -euo pipefail
cd "$(dirname "$0")/.."
failed=()
run() {
  echo "=== $* ==="
  "$@" || failed+=("$*")
}
run node test/page_names_check.js
run node test/mirror_check.js
run node test/release_safety_check.js
run node test/bundle_check.js
run node test/autostart_check.js
if [ "${1:-}" != fast ]; then
  run python3 test/verify099.py
  run env TZ=Etc/GMT+5 python3 test/dom_launcher099.py
fi
if [ ${#failed[@]} -gt 0 ]; then
  printf 'FAILED: %s\n' "${failed[@]}"
  exit 1
fi
echo "All passed."
