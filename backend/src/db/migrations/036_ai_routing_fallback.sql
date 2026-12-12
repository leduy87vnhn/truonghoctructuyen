-- 036: Định tuyến AI hai tầng. Tầng 1 (provider + quota) dùng trước; hết quota tầng 1 thì dùng tầng 2.
-- Ví dụ: tầng 1 = OpenAI 20 lượt/tháng (mất phí), tầng 2 = AI Local 200 lượt/tháng.
-- Lượt dùng tầng 2 đếm riêng trong ai_usage_counters với capability '<CAP>:FALLBACK'.
-- Model luôn lấy theo cấu hình máy chủ (ENV), không đặt trên web nữa.
ALTER TABLE ai_routing_policies ADD COLUMN IF NOT EXISTS fallback_provider text NOT NULL DEFAULT 'DISABLED';
ALTER TABLE ai_routing_policies ADD COLUMN IF NOT EXISTS fallback_quota_units bigint NOT NULL DEFAULT 0;
ALTER TABLE ai_routing_policies DROP CONSTRAINT IF EXISTS ai_routing_fallback_provider_check;
ALTER TABLE ai_routing_policies ADD CONSTRAINT ai_routing_fallback_provider_check CHECK (fallback_provider IN ('DISABLED','LOCAL','OPENAI'));
ALTER TABLE ai_routing_policies DROP CONSTRAINT IF EXISTS ai_routing_fallback_quota_check;
ALTER TABLE ai_routing_policies ADD CONSTRAINT ai_routing_fallback_quota_check CHECK (fallback_quota_units >= 0);
UPDATE ai_routing_policies SET model = NULL WHERE model IS NOT NULL;

-- Sổ lượt AI theo job (chấm bài nền): chọn tầng theo provider của job.
CREATE OR REPLACE FUNCTION reserve_ai_usage_from_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE plan_version uuid; pol ai_routing_policies%ROWTYPE; quota bigint; counter_key text; period text; current_used bigint; current_reserved bigint;
BEGIN
  SELECT COALESCE((SELECT s.plan_version_id FROM account_subscriptions s WHERE s.account_id=NEW.account_id AND s.state='ACTIVE' AND s.starts_at<=now() AND (s.ends_at IS NULL OR s.ends_at>now()) ORDER BY s.starts_at DESC LIMIT 1),(SELECT v.id FROM plan_versions v JOIN subscription_plans p ON p.id=v.plan_id WHERE p.code='FREE' AND v.status='ACTIVE' ORDER BY v.version DESC LIMIT 1)) INTO plan_version;
  SELECT * INTO pol FROM ai_routing_policies WHERE plan_version_id=plan_version AND capability=NEW.capability;
  IF NOT FOUND THEN RAISE EXCEPTION 'FEATURE_NOT_INCLUDED' USING ERRCODE='P0001'; END IF;
  IF pol.provider=NEW.provider AND pol.provider<>'DISABLED' THEN quota:=pol.quota_units; counter_key:=NEW.capability;
  ELSIF pol.fallback_provider=NEW.provider AND pol.fallback_provider<>'DISABLED' THEN quota:=pol.fallback_quota_units; counter_key:=NEW.capability||':FALLBACK';
  ELSE RAISE EXCEPTION 'FEATURE_NOT_INCLUDED' USING ERRCODE='P0001';
  END IF;
  period:=to_char((now() AT TIME ZONE 'UTC'),'YYYY-MM');
  INSERT INTO ai_usage_counters(account_id,capability,period_key) VALUES(NEW.account_id,counter_key,period) ON CONFLICT DO NOTHING;
  SELECT used,reserved INTO current_used,current_reserved FROM ai_usage_counters WHERE account_id=NEW.account_id AND capability=counter_key AND period_key=period FOR UPDATE;
  IF current_used+current_reserved+ceil(NEW.units_reserved)::bigint>quota THEN RAISE EXCEPTION 'AI_QUOTA_EXCEEDED' USING ERRCODE='P0001'; END IF;
  UPDATE ai_usage_counters SET reserved=reserved+ceil(NEW.units_reserved)::bigint,row_version=row_version+1 WHERE account_id=NEW.account_id AND capability=counter_key AND period_key=period;
  INSERT INTO ai_usage_reservations(job_id,account_id,capability,period_key,reserved_units) VALUES(NEW.job_id,NEW.account_id,counter_key,period,ceil(NEW.units_reserved)::bigint);
  RETURN NEW;
END $$;
