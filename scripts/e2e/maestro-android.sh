#!/usr/bin/env bash
# Runs the Android Maestro flows on a booted emulator (nightly-e2e.yml, job `mobile`, inside
# reactivecircus/android-emulator-runner). Expects dist/norte.apk (the one app, com.norte:
# customers and riders sign in on it in turn) and scripts/e2e/.seed.json (seed-devices.mjs). Run
# from the repo root. See docs/TESTING.md.
#
#   bash scripts/e2e/maestro-android.sh
#
# Each flow is retried once; a retry resumes from where the errand is (the flows check state).
# Every flow runs even if an earlier one failed (rider-job is skipped when customer-pabili
# failed: it needs that errand); the script exits non-zero if any failed. side-switch runs last,
# since it leaves the rider offline.
# Output goes to maestro-out/ (uploaded when the job fails): per attempt, Maestro's log, commands
# and screenshots, plus after a failure the screen, view tree and logcat (save_diagnostics); and
# one cold start of the app before the flows (startup-<package>/).
set -euo pipefail

OUT="${MAESTRO_OUT:-maestro-out}"
SEED=scripts/e2e/.seed.json
FLOWS=apps/mobile/.maestro
mkdir -p "$OUT"

APPS=(com.norte)

adb install -r dist/norte.apk

# No system dialog may cover the app: unlock, close open dialogs, and turn off "isn't responding"
# and crash dialogs (a slow swiftshader emulator often shows one for System UI or the launcher).
# A crash still shows in logcat, which save_diagnostics keeps.
adb shell input keyevent 82 >/dev/null 2>&1 || true
adb shell settings put global hide_error_dialogs 1 >/dev/null 2>&1 || true
adb shell settings put secure anr_show_background 0 >/dev/null 2>&1 || true
adb shell settings put secure show_first_crash_dialog_dev_option 0 >/dev/null 2>&1 || true
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true

# Grant every runtime permission each package asks for (location, camera, notifications…), so
# no permission prompt sits on top of the app. Install-time permissions just fail to grant.
grant_all() {
  local pkg="$1" perm
  for perm in $(adb shell dumpsys package "$pkg" | tr -d '\r' \
      | sed -n '/requested permissions:/,/install permissions:/p' \
      | grep -o 'android\.permission\.[A-Z_]*' | sort -u); do
    adb shell pm grant "$pkg" "$perm" >/dev/null 2>&1 && echo "granted $pkg $perm" || true
  done
}
for pkg in "${APPS[@]}"; do grant_all "$pkg"; done
# The emulator's camera app asks for these on first launch (camera-photo.yaml still taps through
# any prompt that shows).
for p in CAMERA RECORD_AUDIO ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION; do
  adb shell pm grant com.android.camera2 "android.permission.$p" >/dev/null 2>&1 || true
done

# What is on screen, the view tree and the log, into $OUT/<label>/. Used after a failed attempt,
# and once after a plain cold start of the app before any flow runs.
save_diagnostics() {
  local dir="$OUT/$1"
  mkdir -p "$dir"
  adb exec-out screencap -p > "$dir/screen.png" 2>/dev/null || true
  adb shell uiautomator dump /sdcard/window.xml >/dev/null 2>&1 \
    && adb pull /sdcard/window.xml "$dir/window.xml" >/dev/null 2>&1 || true
  adb shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' > "$dir/focus.txt" 2>/dev/null || true
  for pkg in "${APPS[@]}"; do
    echo "$pkg pid: $(adb shell pidof "$pkg" 2>/dev/null | tr -d '\r')" >> "$dir/processes.txt"
  done
  adb logcat -d > "$dir/logcat.txt" 2>/dev/null || true
  adb logcat -d -s ReactNativeJS:V ReactNative:V AndroidRuntime:E ActivityManager:I \
    > "$dir/logcat-app.txt" 2>/dev/null || true
}

# Cold start the app once without Maestro: shows what a release build draws first (and warms it
# up), so a failure at the first wait can be told apart from a crash or a covering dialog.
for pkg in "${APPS[@]}"; do
  adb logcat -c || true
  adb shell monkey -p "$pkg" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true
  sleep 30
  save_diagnostics "startup-$pkg"
  adb shell am force-stop "$pkg" || true
done

# GPS at the Bogo map centre (PHASE1_BOGO.mapCenter / BOGO_CENTER in lib.mjs), re-sent every few
# seconds so a location request always gets a fresh fix. The app shares this position while the
# rider is online, and riders are matched within the zone.
( while true; do adb emu geo fix 124.0057 11.0517 >/dev/null 2>&1 || true; sleep 5; done ) &
GEO_PID=$!
trap 'kill "$GEO_PID" 2>/dev/null || true' EXIT

export MAESTRO_CLI_NO_ANALYTICS=1
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true
# Pinned to the version of the last green nightly (run 48302428624); bump it on purpose.
export MAESTRO_VERSION=2.13.0
curl -fsSL "https://get.maestro.mobile.dev" | bash
export PATH="$PATH:$HOME/.maestro/bin"
maestro --version

# Phones are stored as 63XXXXXXXXXX; the app's field takes the part after +63.
local_part() { jq -er ".$1" "$SEED" | sed 's/^63//'; }
CUSTOMER_PHONE="$(local_part customerPhone)"
RIDER_PHONE="$(local_part riderPhone)"
PADELIVER_PHONE="$(local_part padeliverCustomerPhone)"
ENV_ARGS=(
  -e "CUSTOMER_PHONE=$CUSTOMER_PHONE"
  -e "RIDER_PHONE=$RIDER_PHONE"
  -e "PADELIVER_PHONE=$PADELIVER_PHONE"
)

run_flow() {
  local name="$1"
  for attempt in 1 2; do
    echo "::group::$name (attempt $attempt)"
    adb logcat -c || true
    # Riders are offered only with a location from the last 10 minutes (20251217090000); the seeded
    # rider's presence is older than that by now.
    node scripts/e2e/refresh-device-rider.mjs || echo "::warning::could not refresh the device rider's location"
    # Both dirs the same, flattened: maestro.log, commands JSON and failure screenshots together.
    if maestro test "${ENV_ARGS[@]}" \
      --format junit --output "$OUT/$name-$attempt.xml" \
      --debug-output "$OUT/$name-$attempt" \
      --test-output-dir "$OUT/$name-$attempt" \
      --flatten-debug-output \
      "$FLOWS/$name.yaml"; then
      echo "::endgroup::"
      return 0
    fi
    echo "::endgroup::"
    echo "::warning::Maestro flow $name failed on attempt $attempt"
    save_diagnostics "$name-$attempt/device"
  done
  return 1
}

# Order matters: rider-job accepts the errand customer-pabili creates.
failed=()
if run_flow customer-pabili; then
  run_flow rider-job || failed+=(rider-job)
else
  failed+=(customer-pabili)
  echo "::warning::Skipping rider-job: it needs the errand customer-pabili creates"
fi
run_flow padeliver || failed+=(padeliver)
run_flow side-switch || failed+=(side-switch)

if [ ${#failed[@]} -gt 0 ]; then
  echo "::error::Maestro flows failed: ${failed[*]}"
  exit 1
fi
echo "All Maestro flows passed."
