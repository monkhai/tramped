-- Keep scores from the previous flight models on their original boards.
INSERT INTO boards (id,platform,event,rules,enabled,review_at)
SELECT platform || '-' || event || '-4',platform,event,4,enabled,review_at
FROM boards WHERE rules=3;
