#!/bin/sh
# Prints the LOCAL stack's test keys as exports:  eval "$(scripts/test-env.sh)"
${SUPABASE_BIN:-supabase} status -o env 2>/dev/null | sed -n \
  -e 's/^PUBLISHABLE_KEY=/export SUPABASE_TEST_PUBLISHABLE_KEY=/p' \
  -e 's/^SECRET_KEY=/export SUPABASE_TEST_SECRET_KEY=/p'
