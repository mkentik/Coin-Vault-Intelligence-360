-- Back to 25 MB for each account. No photograph is touched.
update media.entitlements set bytes = 25000000 where key = 'community';
