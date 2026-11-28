BEGIN;
CREATE TABLE IF NOT EXISTS flash_sale_variations (
  sale_id TEXT NOT NULL REFERENCES flash_sales(id) ON DELETE CASCADE,
  variant_sku TEXT NOT NULL,
  source_listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE RESTRICT,
  label TEXT NOT NULL,
  image TEXT,
  original_price NUMERIC(12,2) NOT NULL CHECK (original_price > 0),
  sale_price NUMERIC(12,2) NOT NULL CHECK (sale_price > 0 AND sale_price < original_price),
  currency TEXT NOT NULL CHECK (currency IN ('GBP','USD')),
  allocated_quantity INTEGER NOT NULL CHECK (allocated_quantity > 0),
  sold_quantity INTEGER NOT NULL DEFAULT 0 CHECK (sold_quantity >= 0 AND sold_quantity <= allocated_quantity),
  supplier_sku TEXT,
  PRIMARY KEY (sale_id, variant_sku)
);
CREATE INDEX IF NOT EXISTS flash_sale_variations_source_idx ON flash_sale_variations(source_listing_id, variant_sku);
COMMIT;
