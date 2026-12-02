#!/usr/bin/env bash
# Standby's tests, one after another (the API groups all use the same
# ports, so two runs never go side by side on one machine).
#
#   bash test/run_all.sh               quick checks, API suite, page suite
#   bash test/run_all.sh fast          the quick node checks only
#   bash test/run_all.sh bundle        ... plus the single-script bundles
#   bash test/run_all.sh docker        ... plus the image and both compose
#                                      installs (needs Docker)
#   bash test/run_all.sh standalone=D  ... plus the built standalone
#                                      programs in D (tools/build-standalone.js)
# Options combine (e.g. "bundle docker"). The page suite needs Playwright:
#   npm install --prefix test --no-save playwright@1.63.0
#   test/node_modules/.bin/playwright install chromium
set -euo pipefail
cd "$(dirname "$0")/.."
fast=0 bundle=0 docker=0 standalone=''
for a in "$@"; do
  case "$a" in
    fast) fast=1 ;;
    bundle) bundle=1 ;;
    docker) docker=1 ;;
    standalone=*) standalone="${a#standalone=}" ;;
    *) echo "unknown option: $a" >&2; exit 2 ;;
  esac
done
failed=()
run() {
  echo "=== $* ==="
  "$@" || failed+=("$*")
}
run node test/page_names_check.js
run node test/mirror_check.js
run node test/release_safety_check.js
run node test/psbt_check.js
run node test/bundle_check.js
run node test/autostart_check.js
if [ "$fast" = 0 ]; then
  run python3 test/run_api.py
  run env TZ=Etc/GMT+5 python3 test/run_page.py
fi
if [ "$bundle" = 1 ]; then
  run bash test/make_bundled_app.sh
  run env STANDBY_TEST_APP_DIR="$PWD/standby-bundled" python3 test/run_api.py
  run bash test/bundle_nolib_check.sh
fi
if [ "$docker" = 1 ]; then
  run shellcheck test/run_all.sh test/smoke_compose.sh test/bundle_nolib_check.sh test/make_bundled_app.sh
  run bash test/smoke_compose.sh
fi
if [ -n "$standalone" ]; then
  run python3 test/standalone_check.py "$standalone"
fi
if [ ${#failed[@]} -gt 0 ]; then
  printf 'FAILED: %s\n' "${failed[@]}"
  exit 1
fi
echo "All passed."
