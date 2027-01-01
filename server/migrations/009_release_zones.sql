-- Keep scores from before release zones on their original boards.
INSERT INTO boards (id,platform,event,rules,enabled,review_at)
SELECT platform || '-' || event || '-5',platform,event,5,enabled,review_at
FROM boards WHERE rules=4;
