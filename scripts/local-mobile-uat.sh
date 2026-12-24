#!/bin/bash
# Start only after provisioning a dedicated local PostgreSQL DB and Redis.
set -eu
cd "$(dirname "$0")/.."
: "${AIBUS_LOCAL_DB:?Set AIBUS_LOCAL_DB to a dedicated local aibus_uat_* PostgreSQL URL}"
export DATABASE_URL="$AIBUS_LOCAL_DB"
export HOST=127.0.0.1 PORT=4187 NODE_ENV=test SMS_SIMULATE=true RESEND_API_KEY='' LOG_LEVEL=warn
export REDIS_URL=${REDIS_URL:-redis://127.0.0.1:6379} REDIS_TLS=false REDIS_KEY_PREFIX=aiuat1215 BULL_PREFIX=aiuat1215
unset LIVE_SMS_TEST
node --env-file=.env <<'JS'
const e=process.env
const db=new URL(e.DATABASE_URL)
if(!['localhost','127.0.0.1'].includes(db.hostname) || !/^\/aibus_uat_[a-z0-9_]+$/.test(db.pathname) ||
    e.CASHFREE_URL!=='https://sandbox.cashfree.com' || e.GDS_CLIENT_ID!=='50' ||
    e.GDS_PARTNER_BASE_URL!=='https://partnerapi.iamgds.com' ||
    e.GDS_TRANSACTION_BASE_URL!=='https://partnertranapi.iamgds.com' ||
    e.LIVE_SMS_TEST) throw new Error('Expected local database, simulated SMS, UAT supplier and test payment configuration')
JS
npm run build
node_modules/.bin/prisma db push --skip-generate
exec node dist/server.js
