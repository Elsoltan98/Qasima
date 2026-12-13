#!/bin/sh
set -e
# Apply pending migrations before taking traffic; they are idempotent.
node dist/db/migrate.js
if [ "$SEED_DEMO" = "true" ]; then node dist/db/seed.js; fi
exec node dist/main.js
