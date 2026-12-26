-- Preserve published results and open attempts under the original scoring.
-- Copy each board's posting switch and review threshold to the new rules.
INSERT INTO boards (id,platform,event,rules,enabled,review_at)
SELECT platform || '-' || event || '-2',platform,event,2,enabled,review_at
FROM boards WHERE rules=1;
