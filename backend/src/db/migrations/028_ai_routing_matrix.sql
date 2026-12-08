-- Complete AI routing matrix for every active subscription tier.
INSERT INTO plan_versions(plan_id,version,annual_price_vnd,status,effective_at)
SELECT p.id,1,NULL,'ACTIVE',now() FROM subscription_plans p
WHERE p.code IN ('VIP','SUPER_VIP')
  AND NOT EXISTS (SELECT 1 FROM plan_versions v WHERE v.plan_id=p.id AND v.status='ACTIVE');

WITH defaults(plan_code,capability,provider,model,quota_units) AS (VALUES
 ('FREE','WEB_ASSISTANT','LOCAL',NULL,1000),
 ('FREE','QUESTION_GENERATION','LOCAL',NULL,100),
 ('FREE','EXAM_GENERATION','LOCAL',NULL,30),
 ('FREE','ASSIST_TEXT','LOCAL',NULL,100),
 ('FREE','GRADE_TEXT','LOCAL',NULL,100),
 ('FREE','GRADE_VISION','DISABLED',NULL,0),
 ('VIP','WEB_ASSISTANT','LOCAL',NULL,5000),
 ('VIP','QUESTION_GENERATION','OPENAI',NULL,500),
 ('VIP','EXAM_GENERATION','OPENAI',NULL,150),
 ('VIP','ASSIST_TEXT','LOCAL',NULL,1000),
 ('VIP','GRADE_TEXT','OPENAI',NULL,1000),
 ('VIP','GRADE_VISION','OPENAI',NULL,300),
 ('SUPER_VIP','WEB_ASSISTANT','OPENAI',NULL,10000),
 ('SUPER_VIP','QUESTION_GENERATION','OPENAI',NULL,2000),
 ('SUPER_VIP','EXAM_GENERATION','OPENAI',NULL,500),
 ('SUPER_VIP','ASSIST_TEXT','OPENAI',NULL,5000),
 ('SUPER_VIP','GRADE_TEXT','OPENAI',NULL,5000),
 ('SUPER_VIP','GRADE_VISION','OPENAI',NULL,2000)
)
INSERT INTO ai_routing_policies(plan_version_id,capability,provider,model,quota_units)
SELECT v.id,d.capability,d.provider,d.model,d.quota_units
FROM defaults d JOIN subscription_plans p ON p.code=d.plan_code
JOIN plan_versions v ON v.plan_id=p.id AND v.status='ACTIVE'
ON CONFLICT(plan_version_id,capability) DO NOTHING;
