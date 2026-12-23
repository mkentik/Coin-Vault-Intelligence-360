-- The owner halves the most that one account may keep in the cloud: 25 MB -> 12.5 MB (2026-12-23).
-- 24 full accounts, not 12, now fill the 300 MB shared part. No photograph is touched: an account above the limit keeps everything and only cannot add more.
update media.entitlements set bytes = 12500000 where key = 'community';
