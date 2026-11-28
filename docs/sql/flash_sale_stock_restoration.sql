ALTER TABLE flash_sale_variations ADD COLUMN IF NOT EXISTS restored_at timestamptz;
CREATE INDEX IF NOT EXISTS flash_sale_variations_unrestored_idx ON flash_sale_variations(sale_id) WHERE restored_at IS NULL;
