#!/usr/bin/env bash
# Browser QA in one command. Starts a throwaway harness — an in-memory MongoDB on :27117, a
# stand-in for Tiingo on :8787 and one for Finnhub on :8791, the app (`next dev`) on :3000 with
# inline environment variables, the Inngest dev server on :8288 — runs
# the named suites one after another (every suite when none is named), stops everything it
# started, and prints a summary. Nothing here needs a .env, an API key or a real database.
#
#   npm run qa                        every suite, in the order of ALL below
#   npm run qa -- learn income        just these (qa-learn.mjs, qa-income.mjs; "qa-" is optional)
#   npm run qa -- visual-sweep        any other script in scripts/qa, inside the same harness
#   npm run qa -- --up [name ...]     run the names (if any), then keep the harness up until Ctrl-C
#
# Logs: scripts/qa/output/logs/<name>.log, the harness's own in _mongo.log, _tiingo.log,
# _finnhub.log, _dev.log and _inngest.log. The summary is scripts/qa/output/logs/SUMMARY; its last line starts with "DONE".
# The ports must be free: the script refuses to start rather than stop someone else's server. To run
# beside another harness, move every port with its QA_*_PORT variable below, e.g.
#   QA_APP_PORT=3100 QA_MONGO_PORT=27127 QA_INNGEST_PORT=8298 QA_INNGEST_GATEWAY_PORT=8299 \
#   QA_INNGEST_GRPC_PORT=50062 QA_INNGEST_EXECUTOR_PORT=50063 QA_TIINGO_PORT=8797 QA_ALPACA_PORT=8798 \
#   QA_AGENT_WORLD_PORT=8799 QA_PAPERCLIP_PORT=8800 QA_FINNHUB_PORT=8801 npm run qa
set -u

QA_DIR=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(cd "$QA_DIR/../.." && pwd)
LOGS=$QA_DIR/output/logs
APP_PORT=${QA_APP_PORT:-3000}
MONGO_PORT=${QA_MONGO_PORT:-27117}
INNGEST_PORT=${QA_INNGEST_PORT:-8288}
INNGEST_GATEWAY_PORT=${QA_INNGEST_GATEWAY_PORT:-8289}
INNGEST_GRPC_PORT=${QA_INNGEST_GRPC_PORT:-50052}
INNGEST_EXECUTOR_PORT=${QA_INNGEST_EXECUTOR_PORT:-50053}
TIINGO_PORT=${QA_TIINGO_PORT:-8787}
ALPACA_PORT=${QA_ALPACA_PORT:-8788}
AGENT_WORLD_PORT=${QA_AGENT_WORLD_PORT:-8789}
PAPERCLIP_PORT=${QA_PAPERCLIP_PORT:-8790}
FINNHUB_PORT=${QA_FINNHUB_PORT:-8791}
APP_URL=http://localhost:$APP_PORT
# What the suites and the stand-ins read (lib.mjs, tiingo-series.mjs, start-*.mjs), so they follow
# the ports wherever they were moved.
export QA_BASE_URL=$APP_URL QA_MONGO_URL="mongodb://127.0.0.1:$MONGO_PORT/aerotrade" QA_INNGEST_URL="http://localhost:$INNGEST_PORT"
export QA_MONGO_PORT=$MONGO_PORT QA_TIINGO_PORT=$TIINGO_PORT QA_ALPACA_PORT=$ALPACA_PORT QA_AGENT_WORLD_PORT=$AGENT_WORLD_PORT QA_PAPERCLIP_PORT=$PAPERCLIP_PORT QA_FINNHUB_PORT=$FINNHUB_PORT
PORTS="$APP_PORT $MONGO_PORT $INNGEST_PORT $INNGEST_GATEWAY_PORT $INNGEST_GRPC_PORT $INNGEST_EXECUTOR_PORT $TIINGO_PORT $ALPACA_PORT $AGENT_WORLD_PORT $PAPERCLIP_PORT $FINNHUB_PORT"
# The app's owners in this harness: every address scripts/qa/owners.mjs lists (LAB_OWNER_EMAILS).
OWNER_EMAILS=$(cd "$QA_DIR" && node --input-type=module -e "import {OWNER_EMAILS} from './owners.mjs'; process.stdout.write(OWNER_EMAILS.join(','))")
[ -n "$OWNER_EMAILS" ] || { echo "could not read the owners from scripts/qa/owners.mjs"; exit 2; }

# Every suite, in the order a full run takes. The order is load-bearing: qa-auth removes the
# sign-in and sign-up counters it fills before anyone else signs in; qa-home checks that Home draws
# no terrain before any SPY history exists, so it runs before qa-landing seeds one (and the app
# caches the Tiingo stand-in's answer for an hour); qa-learn wipes and reseeds strategyruns, so it
# runs after qa-strategies. A suite missing here runs last.
ALL=(auth account styles shell home landing chat topics-refresh trading steady-prices books job-alerts topics news-feed strategies income learn lab learn-account games poker poker-night poker-night-modes chat-tutor email culture broker agent-world agent-office look)

KEEP_UP=0
NAMES=()
for arg in "$@"; do
    case "$arg" in
        --up) KEEP_UP=1 ;;
        -h|--help) sed -n '2,14p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) NAMES+=("$arg") ;;
    esac
done

# A name is a suite (learn, qa-learn, qa-learn.mjs) or any other script here (visual-sweep).
resolve() {
    local name=${1%.mjs}
    name=${name#qa-}
    if [ -f "$QA_DIR/qa-$name.mjs" ]; then echo "qa-$name"
    elif [ -f "$QA_DIR/$name.mjs" ]; then echo "$name"
    else return 1
    fi
}

RUN=()
if [ ${#NAMES[@]} -eq 0 ] && [ $KEEP_UP -eq 0 ]; then
    for name in "${ALL[@]}"; do RUN+=("qa-$name"); done
    for file in "$QA_DIR"/qa-*.mjs; do
        suite=$(basename "$file" .mjs)
        case " ${RUN[*]} " in *" $suite "*) ;; *) echo "note: $suite is not in run.sh's ALL list; running it last"; RUN+=("$suite") ;; esac
    done
else
    for name in ${NAMES[@]+"${NAMES[@]}"}; do
        script=$(resolve "$name") || { echo "no suite or script named '$name' in scripts/qa"; exit 2; }
        RUN+=("$script")
    done
fi

if [ ! -d "$QA_DIR/node_modules" ]; then
    echo "scripts/qa has no node_modules — run: (cd scripts/qa && npm ci)"
    exit 2
fi

port_busy() {
    if command -v lsof >/dev/null 2>&1; then lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
    else (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null
    fi
}
for port in $PORTS; do
    if port_busy "$port"; then
        echo "port $port is already in use — stop whatever listens there first (lsof -nP -iTCP:$port -sTCP:LISTEN)"
        exit 2
    fi
done

for env_file in .env .env.local .env.development .env.development.local; do
    if [ -f "$ROOT/$env_file" ]; then
        echo "note: next dev also loads $env_file; the harness overrides the database, auth, Finnhub, mail and Ably settings, but any other key in it (GEMINI_API_KEY) reaches the app"
    fi
done

mkdir -p "$LOGS"
rm -f "$LOGS"/*.log "$LOGS/SUMMARY"

# Everything started here, stopped on any exit: each process with its children (npm and npx
# start the real servers as child processes, mongodb-memory-server its mongod).
PIDS=()
tree() {
    local child
    echo "$1"
    for child in $(pgrep -P "$1" 2>/dev/null); do tree "$child"; done
}
# Git Bash on Windows has no pgrep, and its kill reaches only the shell's own wrapper, never the
# node, mongod and inngest processes under it. The ports were free when the run began (checked
# above), so whatever listens on them now was started here: stop those, each with its children.
on_windows() { case "$(uname -s)" in MINGW*|MSYS*|CYGWIN*) return 0 ;; *) return 1 ;; esac; }
stop_windows_listeners() {
    local port pid
    for port in $PORTS; do
        for pid in $(netstat -ano -p TCP 2>/dev/null | awk -v p=":$port" '$2 ~ p"$" && $4 == "LISTENING" {print $5}' | sort -u); do
            taskkill //F //T //PID "$pid" >/dev/null 2>&1
        done
    done
}
stop() {
    local all="" pid
    for pid in ${PIDS[@]+"${PIDS[@]}"}; do all="$all $(tree "$pid")"; done
    [ -z "${all// /}" ] && return 0
    on_windows && stop_windows_listeners
    kill $all 2>/dev/null
    sleep 2
    for pid in $all; do kill -0 "$pid" 2>/dev/null && kill -9 "$pid" 2>/dev/null; done
    PIDS=()
}
trap stop EXIT
trap 'exit 130' INT TERM

summary() { echo "$*" | tee -a "$LOGS/SUMMARY"; }
harness_failed() {
    summary "HARNESS $1 (see $2)"
    tail -20 "$2"
    summary "DONE failures=harness"
    exit 1
}

started=$SECONDS
summary "QA run $(date '+%Y-%m-%d %H:%M') — $(git -C "$ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null)@$(git -C "$ROOT" rev-parse --short HEAD 2>/dev/null)"

# 1. MongoDB, in memory.
(cd "$QA_DIR" && exec node start-mongo.mjs) >"$LOGS/_mongo.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 60); do grep -q 'READY\|FAILED' "$LOGS/_mongo.log" 2>/dev/null && break; sleep 1; done
grep -q READY "$LOGS/_mongo.log" || harness_failed "MongoDB did not start" "$LOGS/_mongo.log"

# 1b. A stand-in for Tiingo (start-tiingo-stub.mjs). The app gets a token and this address, so the
# landing terrain's Tiingo path runs here too; it serves nothing until qa-landing switches it on.
(cd "$QA_DIR" && exec node start-tiingo-stub.mjs) >"$LOGS/_tiingo.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 30); do grep -q 'READY\|FAILED' "$LOGS/_tiingo.log" 2>/dev/null && break; sleep 1; done
grep -q READY "$LOGS/_tiingo.log" || harness_failed "the Tiingo stand-in did not start" "$LOGS/_tiingo.log"

# 1c. A stand-in for Alpaca's trading API (start-alpaca-stub.mjs): the app gets its keys and this
# address (paper mode only), so the broker link runs end to end; qa-broker opens its market.
(cd "$QA_DIR" && exec node start-alpaca-stub.mjs) >"$LOGS/_alpaca.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 30); do grep -q 'READY\|FAILED' "$LOGS/_alpaca.log" 2>/dev/null && break; sleep 1; done
grep -q READY "$LOGS/_alpaca.log" || harness_failed "the Alpaca stand-in did not start" "$LOGS/_alpaca.log"

# 1d. A stand-in for Paperclip (start-paperclip-stub.mjs): the trading agent world's company — its
# agents and keys, the session's issue with its approval stage, cost events, budgets, activity.
(cd "$QA_DIR" && exec env PAPERCLIP_STUB_PORT=$PAPERCLIP_PORT PAPERCLIP_STUB_SERVICE_URL="http://localhost:$AGENT_WORLD_PORT" \
    PAPERCLIP_STUB_APP_URL="$APP_URL" node start-paperclip-stub.mjs) >"$LOGS/_paperclip.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 30); do grep -q 'READY\|FAILED' "$LOGS/_paperclip.log" 2>/dev/null && break; sleep 1; done
grep -q READY "$LOGS/_paperclip.log" || harness_failed "the Paperclip stand-in did not start" "$LOGS/_paperclip.log"

# 1e. A stand-in for the trading agent world's service (start-agent-world-stub.mjs): it checks the
# job's signed POST /runs and plays the service's own exported events back to the app, signed, then
# does the service's part on the Paperclip stand-in. No Python, no model, no key.
(cd "$QA_DIR" && exec env AGENT_WORLD_STUB_PORT=$AGENT_WORLD_PORT PAPERCLIP_URL="http://localhost:$PAPERCLIP_PORT" \
    PAPERCLIP_COMPANY_ID=11111111-1111-4111-8111-111111111111 AEROTRADE_URL="http://localhost:$APP_PORT" \
    AGENT_WORLD_STUB_HEARTBEAT_SECRET=qa-agent-world-heartbeat node start-agent-world-stub.mjs) >"$LOGS/_agent-world.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 30); do grep -q 'READY\|FAILED' "$LOGS/_agent-world.log" 2>/dev/null && break; sleep 1; done
grep -q READY "$LOGS/_agent-world.log" || harness_failed "the agent world stand-in did not start" "$LOGS/_agent-world.log"

# 1f. A stand-in for Finnhub (start-finnhub-stub.mjs). The app gets a key and this address, so the
# quote sheet runs here too; until qa-steady-prices gives it prices it answers every path with its
# empty shape — a quote with no price, which is what the app read when it had no key.
(cd "$QA_DIR" && exec node start-finnhub-stub.mjs) >"$LOGS/_finnhub.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 30); do grep -q 'READY\|FAILED' "$LOGS/_finnhub.log" 2>/dev/null && break; sleep 1; done
grep -q READY "$LOGS/_finnhub.log" || harness_failed "the Finnhub stand-in did not start" "$LOGS/_finnhub.log"

# 2. The app. A .next left by `next build` breaks Turbopack's next/font in dev, so start clean.
# The Finnhub key and address are the stand-in's, so a local .env's own never reach Finnhub;
# QUOTE_SESSION=open has the quote sheet treat every instant as in session, so a run at night
# walks the per-minute path too (lib/prices/quote-store.ts). The empty keys keep a local .env's
# mail and Ably settings out: no mail sent, and every poker night table polls. NEXT_PUBLIC_PN_RT_FAKE=1 opens poker night's realtime seam
# (components/poker-night/realtime-client, compiled out of a production build): a page that defines
# window.__PN_RT_FAKE__ takes its realtime messages from that object — the poker night suite's
# relay — and every other page polls as before.
rm -rf "$ROOT/.next"
(cd "$ROOT" && exec env \
    PORT=$APP_PORT \
    MONGODB_URI="mongodb://127.0.0.1:$MONGO_PORT/aerotrade" \
    BETTER_AUTH_SECRET='local-qa-secret-at-least-32-characters-long' \
    BETTER_AUTH_URL="$APP_URL" \
    SIGN_UP_CLIENT_LIMIT=1000 \
    LAB_OWNER_EMAILS="$OWNER_EMAILS" \
    TIINGO_TOKEN=qa-tiingo-token TIINGO_API_URL="http://localhost:$TIINGO_PORT" \
    ALPACA_API_KEY_ID=qa-alpaca-key ALPACA_API_SECRET_KEY=qa-alpaca-secret ALPACA_BASE_URL="http://localhost:$ALPACA_PORT" \
    ALPACA_MODE= ALPACA_LIVE_ENABLED= BROKER_OWNER_EMAILS= \
    AGENT_WORLD_ENABLED=true AGENT_WORLD_SERVICE_URL="http://localhost:$AGENT_WORLD_PORT" AGENT_WORLD_SERVICE_SECRET=qa-agent-world-secret \
    AGENT_WORLD_HEARTBEAT_SECRET=qa-agent-world-heartbeat AGENT_WORLD_APPROVAL=owner AGENT_WORLD_OWNER_EMAILS= AGENT_WORLD_UNIVERSE=AAPL,MSFT \
    AGENT_WORLD_CALLBACK_ORIGIN= AGENT_WORLD_PAPERCLIP_AGENT_IDS= \
    PAPERCLIP_URL="http://localhost:$PAPERCLIP_PORT" PAPERCLIP_API_KEY=qa-paperclip-key PAPERCLIP_COMPANY_ID=11111111-1111-4111-8111-111111111111 \
    PAPERCLIP_BOARD_URL="http://localhost:$PAPERCLIP_PORT" \
    INNGEST_DEV=1 INNGEST_BASE_URL="http://localhost:$INNGEST_PORT" JOB_CRONS=off \
    FINNHUB_API_KEY=qa-finnhub-key NEXT_PUBLIC_FINNHUB_API_KEY= FINNHUB_API_URL="http://localhost:$FINNHUB_PORT" QUOTE_SESSION=open STOCK_SPLIT_DETECTION=off \
    NODEMAILER_EMAIL= NODEMAILER_PASSWORD= \
    ABLY_API_KEY= POKER_NIGHT_REALTIME= NEXT_PUBLIC_PN_RT_FAKE=1 \
    npm run dev) >"$LOGS/_dev.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 120); do curl -sf -o /dev/null "$APP_URL/sign-in" && break; sleep 2; done
curl -sf -o /dev/null "$APP_URL/sign-in" || harness_failed "the app did not answer on $APP_URL" "$LOGS/_dev.log"

# 3. The Inngest dev server, pointed at the app's /api/inngest. Without it qa-income skips its job
# checks and qa-topics-refresh takes the dead-queue path, so a run says so instead of failing.
# No discovery: it would sync any other app it finds on the usual ports, another harness's included.
(cd "$ROOT" && exec npx --yes inngest-cli@latest dev -p "$INNGEST_PORT" --connect-gateway-port "$INNGEST_GATEWAY_PORT" \
    --connect-gateway-grpc-port "$INNGEST_GRPC_PORT" --connect-executor-grpc-port "$INNGEST_EXECUTOR_PORT" --no-discovery \
    -u "$APP_URL/api/inngest") >"$LOGS/_inngest.log" 2>&1 &
PIDS+=($!)
for _ in $(seq 1 60); do curl -sf -o /dev/null "http://localhost:$INNGEST_PORT/" && break; sleep 2; done
if curl -sf -o /dev/null "http://localhost:$INNGEST_PORT/"; then
    sleep 8   # let the dev server find the app's functions before a suite sends an event
else
    summary "NOTE  no Inngest dev server (see $LOGS/_inngest.log): job checks are skipped"
fi
summary "harness up in $((SECONDS - started))s"

# 4. The suites.
failed=0
passes=0
fails=0
cd "$QA_DIR" || exit 1
for script in ${RUN[@]+"${RUN[@]}"}; do
    t0=$SECONDS
    node "$script.mjs" >"$LOGS/$script.log" 2>&1
    rc=$?
    pass=$(grep -c '^PASS' "$LOGS/$script.log")
    fail=$(grep -c '^FAIL' "$LOGS/$script.log")
    passes=$((passes + pass))
    fails=$((fails + fail))
    summary "$(printf '%-20s exit=%-3s %4d PASS %3d FAIL %5ss' "$script" "$rc" "$pass" "$fail" $((SECONDS - t0)))"
    if [ "$rc" -ne 0 ]; then
        failed=$((failed + 1))
        grep '^FAIL' "$LOGS/$script.log" | head -10 | sed 's/^/    /'
    fi
done
[ ${#RUN[@]} -gt 0 ] && summary "DONE failures=$failed  ($passes PASS, $fails FAIL, $((SECONDS - started))s; logs in ${LOGS#"$ROOT"/})"

if [ $KEEP_UP -eq 1 ]; then
    echo "harness up: $APP_URL (MongoDB :$MONGO_PORT, Inngest :$INNGEST_PORT) — Ctrl-C stops it"
    wait
fi
[ "$failed" -eq 0 ]
