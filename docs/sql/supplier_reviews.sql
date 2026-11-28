BEGIN;
CREATE TABLE IF NOT EXISTS supplier_review_summaries (
 provider text NOT NULL, external_product_id text NOT NULL,
 rating numeric(3,2) CHECK (rating BETWEEN 1 AND 5),
 review_count integer CHECK (review_count >= 0),
 fetched_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(provider,external_product_id)
);
CREATE TABLE IF NOT EXISTS supplier_reviews (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 provider text NOT NULL, external_product_id text NOT NULL, external_review_id text NOT NULL,
 rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
 review_text text NOT NULL DEFAULT '', reviewer_alias text, reviewer_country text,
 variation_label text, original_language text, translated_text text, reviewed_at timestamptz,
 publication_allowed boolean NOT NULL DEFAULT false,
 moderation_status text NOT NULL DEFAULT 'pending' CHECK (moderation_status IN ('pending','approved','hidden')),
 fetched_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(provider,external_product_id,external_review_id)
);
CREATE INDEX IF NOT EXISTS supplier_reviews_product_idx ON supplier_reviews(provider,external_product_id,reviewed_at DESC);
CREATE TABLE IF NOT EXISTS supplier_review_media (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 review_id bigint NOT NULL REFERENCES supplier_reviews(id) ON DELETE CASCADE,
 media_type text NOT NULL CHECK (media_type IN ('image','video')),
 source_url text NOT NULL, storage_key text, publication_allowed boolean NOT NULL DEFAULT false,
 UNIQUE(review_id,source_url)
);
CREATE TABLE IF NOT EXISTS supplier_review_listing_links (
 listing_id integer NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
 provider text NOT NULL, external_product_id text NOT NULL,
 PRIMARY KEY(listing_id,provider)
);
CREATE TABLE IF NOT EXISTS supplier_review_jobs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 provider text NOT NULL, external_product_id text NOT NULL,
 status text NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed')),
 attempts integer NOT NULL DEFAULT 0, available_at timestamptz NOT NULL DEFAULT now(),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 last_error text
);
CREATE UNIQUE INDEX IF NOT EXISTS supplier_review_jobs_active_idx ON supplier_review_jobs(provider,external_product_id) WHERE status IN ('queued','running');
CREATE INDEX IF NOT EXISTS supplier_review_jobs_ready_idx ON supplier_review_jobs(status,available_at);
CREATE TABLE IF NOT EXISTS supplier_review_sync_logs (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 job_id bigint REFERENCES supplier_review_jobs(id) ON DELETE SET NULL,
 event text NOT NULL, detail text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS supplier_review_settings (
 key text PRIMARY KEY, value jsonb NOT NULL
);
INSERT INTO supplier_review_settings(key,value) VALUES
 ('enabled','false'),('limit','50'),('refresh_days','7'),('source_label','"External customer review"'),('media_enabled','false')
 ON CONFLICT(key) DO NOTHING;
COMMIT;
