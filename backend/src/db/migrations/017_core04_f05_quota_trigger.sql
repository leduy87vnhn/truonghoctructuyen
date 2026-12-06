-- Bridge the existing F05 ledger to CORE-04 atomic counters. Fold into greenfield baseline.
CREATE FUNCTION reserve_ai_usage_from_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE plan_version uuid; quota bigint; period text; current_used bigint; current_reserved bigint;
BEGIN
  SELECT COALESCE((SELECT s.plan_version_id FROM account_subscriptions s WHERE s.account_id=NEW.account_id AND s.state='ACTIVE' AND s.starts_at<=now() AND (s.ends_at IS NULL OR s.ends_at>now()) ORDER BY s.starts_at DESC LIMIT 1),(SELECT v.id FROM plan_versions v JOIN subscription_plans p ON p.id=v.plan_id WHERE p.code='FREE' AND v.status='ACTIVE' ORDER BY v.version DESC LIMIT 1)) INTO plan_version;
  SELECT quota_units INTO quota FROM ai_routing_policies WHERE plan_version_id=plan_version AND capability=NEW.capability AND provider=NEW.provider AND provider<>'DISABLED';
  IF quota IS NULL THEN RAISE EXCEPTION 'FEATURE_NOT_INCLUDED' USING ERRCODE='P0001'; END IF;
  period:=to_char((now() AT TIME ZONE 'UTC'),'YYYY-MM');
  INSERT INTO ai_usage_counters(account_id,capability,period_key) VALUES(NEW.account_id,NEW.capability,period) ON CONFLICT DO NOTHING;
  SELECT used,reserved INTO current_used,current_reserved FROM ai_usage_counters WHERE account_id=NEW.account_id AND capability=NEW.capability AND period_key=period FOR UPDATE;
  IF current_used+current_reserved+ceil(NEW.units_reserved)::bigint>quota THEN RAISE EXCEPTION 'AI_QUOTA_EXCEEDED' USING ERRCODE='P0001'; END IF;
  UPDATE ai_usage_counters SET reserved=reserved+ceil(NEW.units_reserved)::bigint,row_version=row_version+1 WHERE account_id=NEW.account_id AND capability=NEW.capability AND period_key=period;
  INSERT INTO ai_usage_reservations(job_id,account_id,capability,period_key,reserved_units) VALUES(NEW.job_id,NEW.account_id,NEW.capability,period,ceil(NEW.units_reserved)::bigint);
  RETURN NEW;
END $$;
CREATE TRIGGER ai_usage_ledger_reserve AFTER INSERT ON ai_usage_ledger FOR EACH ROW WHEN(NEW.status='RESERVED') EXECUTE FUNCTION reserve_ai_usage_from_ledger();
CREATE FUNCTION finalize_ai_usage_from_ledger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r ai_usage_reservations%ROWTYPE; actual bigint;
BEGIN
  IF OLD.status<>'RESERVED' OR NEW.status NOT IN('SETTLED','RELEASED','UNKNOWN') THEN RETURN NEW; END IF;
  SELECT * INTO r FROM ai_usage_reservations WHERE job_id=NEW.job_id FOR UPDATE;
  IF NOT FOUND OR r.state<>'RESERVED' THEN RETURN NEW; END IF;
  IF NEW.status='SETTLED' THEN
    actual:=LEAST(r.reserved_units,GREATEST(0,ceil(COALESCE(NEW.units_used,NEW.units_reserved))::bigint));
    UPDATE ai_usage_counters SET reserved=reserved-r.reserved_units,used=used+actual,row_version=row_version+1 WHERE account_id=r.account_id AND capability=r.capability AND period_key=r.period_key;
    UPDATE ai_usage_reservations SET state='SETTLED',actual_units=actual,settled_at=now() WHERE id=r.id;
  ELSIF NEW.status='RELEASED' THEN
    UPDATE ai_usage_counters SET reserved=reserved-r.reserved_units,row_version=row_version+1 WHERE account_id=r.account_id AND capability=r.capability AND period_key=r.period_key;
    UPDATE ai_usage_reservations SET state='RELEASED',settled_at=now() WHERE id=r.id;
  ELSE UPDATE ai_usage_reservations SET state='UNKNOWN' WHERE id=r.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ai_usage_ledger_finalize AFTER UPDATE OF status ON ai_usage_ledger FOR EACH ROW EXECUTE FUNCTION finalize_ai_usage_from_ledger();
