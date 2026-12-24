#!/usr/bin/env bash
# Commit new data/, then put the latest Shopify sales views into index.html and push.
# Retries when the studio PC (or another run) pushed in between.
set -u
git config user.name "hh-dashboard-bot"; git config user.email "noreply@holohunterz.com"
STAMP=$(TZ=America/Los_Angeles date '+%b %-d %-I:%M %p PT')
git add data
git diff --cached --quiet || git commit -qm "Dashboard data $STAMP [${1:-}]"
for i in 1 2 3 4 5; do
  if ! git pull -q --rebase origin main; then git rebase --abort 2>/dev/null; git reset -q --hard origin/main; fi
  VIEWS=0
  python collector/home_page.py || true
  python collector/shopify_views.py inject
  python collector/shipping.py inject || true
  python collector/fulfillment_tab.py || true
  git add index.html full data/studio.json
  if ! git diff --cached --quiet; then git commit -qm "Sales views $STAMP"; VIEWS=1; fi
  if [ -z "$(git log origin/main..HEAD --oneline)" ]; then exit 0; fi
  git push -q origin HEAD:main && exit 0
  [ "$VIEWS" = 1 ] && git reset -q --hard HEAD~1
  sleep $((i*7))
done
exit 1
