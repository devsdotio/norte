#!/usr/bin/env bash
# Runs the Android Maestro flows on a booted emulator (nightly-e2e.yml, job `mobile`, inside
# reactivecircus/android-emulator-runner). Expects dist/norte-customer.apk, dist/norte-rider.apk
# and scripts/e2e/.seed.json (seed-devices.mjs). Run from the repo root. See docs/TESTING.md.
#
#   bash scripts/e2e/maestro-android.sh
#
# Each flow is retried once; a retry resumes from where the errand is (the flows check state).
# Every flow runs even if an earlier one failed (rider-job is skipped when customer-pabili
# failed: it needs that errand); the script exits non-zero if any failed. Maestro's output goes to maestro-out/ (uploaded when the job fails).
set -euo pipefail

OUT="${MAESTRO_OUT:-maestro-out}"
SEED=scripts/e2e/.seed.json
FLOWS=apps/mobile/.maestro
mkdir -p "$OUT"

adb install -r dist/norte-customer.apk
adb install -r dist/norte-rider.apk

# The emulator's camera app asks for these on first launch; grant them up front (camera-photo.yaml
# still taps through any prompt that shows).
for p in CAMERA RECORD_AUDIO ACCESS_FINE_LOCATION ACCESS_COARSE_LOCATION; do
  adb shell pm grant com.android.camera2 "android.permission.$p" >/dev/null 2>&1 || true
done

# GPS at the Bogo map centre (PHASE1_BOGO.mapCenter / BOGO_CENTER in lib.mjs), re-sent every few
# seconds so a location request always gets a fresh fix. The rider app shares this position while
# online, and riders are matched within the zone.
( while true; do adb emu geo fix 124.0057 11.0517 >/dev/null 2>&1 || true; sleep 5; done ) &
GEO_PID=$!
trap 'kill "$GEO_PID" 2>/dev/null || true' EXIT

export MAESTRO_CLI_NO_ANALYTICS=1
export MAESTRO_CLI_ANALYSIS_NOTIFICATION_DISABLED=true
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
    if maestro test "${ENV_ARGS[@]}" \
      --format junit --output "$OUT/$name-$attempt.xml" \
      --debug-output "$OUT/$name-$attempt" \
      "$FLOWS/$name.yaml"; then
      echo "::endgroup::"
      return 0
    fi
    echo "::endgroup::"
    echo "::warning::Maestro flow $name failed on attempt $attempt"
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

if [ ${#failed[@]} -gt 0 ]; then
  echo "::error::Maestro flows failed: ${failed[*]}"
  exit 1
fi
echo "All Maestro flows passed."
