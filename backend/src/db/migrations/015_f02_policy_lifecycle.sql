-- F02 policy draft/preview/activation lifecycle. Fold into greenfield baseline.
ALTER TABLE grading_policy_versions ADD COLUMN status text NOT NULL DEFAULT 'ACTIVE' CHECK(status IN('DRAFT','ACTIVE','RETIRED')),ADD COLUMN preview_hash text;
