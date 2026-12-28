-- Start new boards for the updated Double Mini flight and scoring.
INSERT INTO boards (id,platform,event,rules,enabled,review_at)
SELECT platform || '-' || event || '-3',platform,event,3,enabled,review_at
FROM boards WHERE rules=2;
