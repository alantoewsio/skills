#!/usr/bin/env bash
# Runs scenarios with the job object and with the old guard at the same time,
# in <sets> processes each of <repeats> runs, and adds up the results.
#
#   bash matrix.sh <x64|arm64> <sets> <repeats> <scenario> ...
arch=$1 sets=$2 repeats=$3
shift 3
cd "$(dirname "$0")" && mkdir -p runs
for scenario in "$@"; do
  for using in guard job; do
    for set in $(seq "$sets"); do
      node check.mjs "$arch" "$using" "$repeats" "$scenario" > "runs/$arch-$using-$scenario-$set.txt" 2>&1 &
    done
  done
  wait
  for using in guard job; do
    cat runs/"$arch-$using-$scenario"-?.txt | awk -v name="$arch $using $scenario" '/^==/ { clean += $5; all += $7 } /^FAIL/ { match($0, /left [^;]*/); left[substr($0, RSTART, RLENGTH)]++ } /NOT CLEANED/ { print } END { printf "%s: %d of %d clean", name, clean, all; for (what in left) printf " | %d x %s", left[what], what; print "" }'
  done
done
