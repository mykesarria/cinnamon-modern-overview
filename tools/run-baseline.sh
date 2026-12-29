#!/usr/bin/env bash
# Usage: tools/run-baseline.sh <label> [cycles]   (probe must be installed; see below)
set -u
LABEL=${1:-idle}; N=${2:-15}; OUT=${3:-/tmp/frame-probe.json}
ev(){ gdbus call --session --dest org.Cinnamon --object-path /org/Cinnamon --method org.Cinnamon.Eval "$1" >/dev/null; }
for i in $(seq 1 "$N"); do
  ev "global.__p.measure('open','$LABEL')"; sleep 1.2
  ev "global.__p.measure('close','$LABEL')"; sleep 1.2
done
ev "global.__p.dump('$OUT.$LABEL')"; sleep 0.3
