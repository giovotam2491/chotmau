CREATE TABLE IF NOT EXISTS payos_orders (
  order_code BIGINT PRIMARY KEY CHECK (order_code BETWEEN 1 AND 9007199254740991),
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE RESTRICT,
  request_key UUID NOT NULL,
  term TEXT NOT NULL CHECK (term IN ('1m','6m','1y')),
  days INTEGER NOT NULL CHECK (days IN (30,180,365)),
  amount INTEGER NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'VND' CHECK (currency = 'VND'),
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PAID','CANCELLED','EXPIRED','FAILED','REFUNDED')),
  link_id TEXT UNIQUE,
  checkout_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ,
  UNIQUE(workspace_id,request_key)
);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.payos_orders'::regclass
      AND conname = 'payos_orders_status_check'
      AND pg_get_constraintdef(oid) LIKE '%REFUNDED%'
  ) THEN
    ALTER TABLE payos_orders DROP CONSTRAINT IF EXISTS payos_orders_status_check;
    ALTER TABLE payos_orders ADD CONSTRAINT payos_orders_status_check
      CHECK (status IN ('PENDING','PAID','CANCELLED','EXPIRED','FAILED','REFUNDED'));
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS payos_orders_by_workspace ON payos_orders(workspace_id,created_at DESC,order_code DESC);
