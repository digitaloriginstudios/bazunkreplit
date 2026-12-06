import { startPayoutWorker } from "./lib/payoutWorker.js";
import { startShortCommissionVerification } from "./routes/affiliates.js";
import { socialOpsMigrations } from "./lib/socialOpsMigrations.js";
import { startShortProcessing } from "./lib/shortProcessing.js";
import { discoveryMigrations } from "./lib/discoveryMigrations.js";
import { shortMigrations } from "./lib/shortMigrations.js";
import { creatorMigrations } from "./lib/creatorMigrations.js";
import { storyPollMigrations } from "./lib/storyPollMigrations.js";
import { collectionMigrations } from "./lib/collectionMigrations.js";
import app from "./app.js";
import { logger } from "./lib/logger.js";
import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { startSyncJob } from "./lib/syncJob.js";
import { startAdminEbaySyncJob } from "./routes/admin.js";
import { loadRapidApiKeyFromDb, ensureEbayUsageLedger } from "./lib/rapidapi.js";
import { startListingScheduler } from "./lib/scheduler.js";
import { scanSellerCompliance } from "./lib/sellerComplianceScan.js";
import { ensureAdminAuditLog } from "./lib/adminAudit.js";
import { ensureListingAlerts } from "./lib/listingAlerts.js";
import { startDealPilotMonitor } from "./lib/dealPilot.js";
import { startTrustProofRetention } from "./lib/trustProof.js";
import { ensureCashback } from "./lib/cashback.js";

import { aliExpressOAuthMigration, startAliExpressRenewal } from "./lib/aliexpressOAuth.js";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error("PORT environment variable is required but was not provided.");
}

const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

async function runAppMigrations() {
  // Runs each migration statement independently so one missing/failing
  // statement (e.g. a table that references another table that doesn't
  // exist yet) no longer skips every statement after it. Each failure is
  // logged with a label so it's easy to see exactly which one failed.
  const run = async (q: any, label: string) => {
    try {
      await db.execute(q);
    } catch (err) {
      logger.error({ err, label }, "Migration statement failed");
    }
  };

  await run(aliExpressOAuthMigration, "bazunk_aliexpress_connection");

  // ── Base tables (mirror lib/db/src/schema + site_settings) ───────────────
  // These used to be created by `drizzle-kit push` on Replit. Creating them
  // here means a brand-new Render Postgres works with no manual step.
  await run(sql`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      name TEXT,
      stripe_customer_id TEXT,
      stripe_account_id TEXT,
      credits NUMERIC(10,2) NOT NULL DEFAULT 0,
      created_at TIMESTAMP DEFAULT NOW(),
      verification_status TEXT NOT NULL DEFAULT 'unverified',
      verification_date TIMESTAMP WITH TIME ZONE,
      didit_verification_id TEXT
    )
  `, "users");

  await run(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS banned BOOLEAN NOT NULL DEFAULT FALSE`, "users.banned");
  await run(sql`
    CREATE TABLE IF NOT EXISTS social_profiles (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      username TEXT NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9._-]{3,30}$'),
      display_name TEXT NOT NULL CHECK (char_length(btrim(display_name)) BETWEEN 1 AND 60),
      bio TEXT NOT NULL DEFAULT '' CHECK (char_length(bio) <= 280)
    )
  `, "social_profiles");
  await run(sql`
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conrelid = 'social_profiles'::regclass AND conname = 'social_profiles_username_check'
          AND strpos(pg_get_constraintdef(oid), '[a-z0-9._-]{3,30}') > 0
      ) THEN
        ALTER TABLE social_profiles DROP CONSTRAINT IF EXISTS social_profiles_username_check,
          ADD CONSTRAINT social_profiles_username_check CHECK (username ~ '^[a-z0-9._-]{3,30}$');
      END IF;
    END $$;
  `, "social_shared_username_format");
  await run(sql`ALTER TABLE social_profiles
    ADD COLUMN IF NOT EXISTS default_feed TEXT NOT NULL DEFAULT 'latest',
    ADD COLUMN IF NOT EXISTS default_shorts TEXT NOT NULL DEFAULT 'shorts'
  `, "social_profile_preferences");
  await run(sql`ALTER TABLE social_profiles ADD COLUMN IF NOT EXISTS account_settings JSONB NOT NULL DEFAULT '{}'::jsonb`, "social_account_settings");
  await run(sql`ALTER TABLE social_profiles ADD COLUMN IF NOT EXISTS translation_language TEXT NOT NULL DEFAULT 'off'`, "social_translation_language");
  await run(sql`
    CREATE TABLE IF NOT EXISTS social_follows (
      follower_id TEXT REFERENCES social_profiles(user_id) ON DELETE CASCADE,
      followed_id TEXT REFERENCES social_profiles(user_id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (follower_id, followed_id),
      CHECK (follower_id <> followed_id)
    )
  `, "social_follows");
  await run(sql`CREATE INDEX IF NOT EXISTS social_follows_followed_idx
    ON social_follows (followed_id, created_at DESC)`, "social_follows_followed_idx");
  await run(sql`
    CREATE TABLE IF NOT EXISTS social_blocks (
      blocker_id TEXT REFERENCES social_profiles(user_id) ON DELETE CASCADE,
      blocked_id TEXT REFERENCES social_profiles(user_id) ON DELETE CASCADE,
      PRIMARY KEY (blocker_id, blocked_id),
      CHECK (blocker_id <> blocked_id)
    )
  `, "social_blocks");
  await run(sql`
    CREATE TABLE IF NOT EXISTS social_reports (
      reporter_id TEXT REFERENCES social_profiles(user_id) ON DELETE CASCADE,
      reported_id TEXT REFERENCES social_profiles(user_id) ON DELETE CASCADE,
      reason TEXT NOT NULL CHECK (reason IN ('spam', 'harassment', 'impersonation', 'other')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (reporter_id, reported_id),
      CHECK (reporter_id <> reported_id)
    )
  `, "social_reports");
  await run(sql`CREATE INDEX IF NOT EXISTS social_reports_created_idx
    ON social_reports (created_at DESC)`, "social_reports_created_idx");
  await run(sql`
    CREATE TABLE IF NOT EXISTS social_posts (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES social_profiles(user_id) ON DELETE CASCADE,
      body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `, "social_posts");
  await run(sql`ALTER TABLE social_posts
    ADD COLUMN IF NOT EXISTS image_bytes BYTEA,
    ADD COLUMN IF NOT EXISTS image_type TEXT,
    ADD COLUMN IF NOT EXISTS listing_id INTEGER`, "social_posts_media");
  await run(sql`ALTER TABLE social_posts ADD COLUMN IF NOT EXISTS generated_listing BOOLEAN NOT NULL DEFAULT FALSE`, "social_posts_generated_listing");
  await run(sql`CREATE UNIQUE INDEX IF NOT EXISTS social_posts_generated_listing_idx
    ON social_posts (listing_id) WHERE generated_listing`, "social_posts_generated_listing_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS social_posts_author_idx
    ON social_posts (author_id, id DESC)`, "social_posts_author_idx");
  await run(sql`
    CREATE TABLE IF NOT EXISTS social_post_likes (
      post_id BIGINT REFERENCES social_posts(id) ON DELETE CASCADE,
      user_id TEXT REFERENCES social_profiles(user_id) ON DELETE CASCADE,
      PRIMARY KEY (post_id, user_id)
    )
  `, "social_post_likes");
  await run(sql`
    CREATE TABLE IF NOT EXISTS social_post_saves (
      user_id TEXT REFERENCES social_profiles(user_id) ON DELETE CASCADE,
      post_id BIGINT REFERENCES social_posts(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, post_id)
    )
  `, "social_post_saves");
  await run(sql`CREATE INDEX IF NOT EXISTS social_post_saves_post_idx
    ON social_post_saves (post_id)`, "social_post_saves_post_idx");
  await run(sql`
    CREATE TABLE IF NOT EXISTS social_post_comments (
      id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
      post_id BIGINT NOT NULL REFERENCES social_posts(id) ON DELETE CASCADE,
      author_id TEXT NOT NULL REFERENCES social_profiles(user_id) ON DELETE CASCADE,
      body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 500),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `, "social_post_comments");
  await run(sql`CREATE INDEX IF NOT EXISTS social_post_comments_post_idx
    ON social_post_comments (post_id, id DESC)`, "social_post_comments_post_idx");
  await run(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS seller_type TEXT NOT NULL DEFAULT 'private'`, "users.seller_type");
  await run(sql`CREATE TABLE IF NOT EXISTS user_rapidapi_keys (email TEXT PRIMARY KEY, encrypted_key TEXT NOT NULL, key_last4 TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`, "user_rapidapi_keys");

  await run(sql`
    CREATE TABLE IF NOT EXISTS credit_transactions (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL,
      credits_added NUMERIC(10,2) NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    )
  `, "credit_transactions");

  await run(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code TEXT UNIQUE`, "users.referral_code");
  await run(sql`CREATE TABLE IF NOT EXISTS referrals (id TEXT PRIMARY KEY, referrer_email TEXT NOT NULL, referred_email TEXT NOT NULL UNIQUE, referral_code TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW(), joined_rewarded_at TIMESTAMPTZ, purchase_rewarded_at TIMESTAMPTZ, seller_rewarded_at TIMESTAMPTZ)`, "referrals");
  await run(sql`CREATE TABLE IF NOT EXISTS referral_rewards (id TEXT PRIMARY KEY, referral_id TEXT NOT NULL, milestone TEXT NOT NULL, referrer_credits NUMERIC(10,2) NOT NULL DEFAULT 0, friend_credits NUMERIC(10,2) NOT NULL DEFAULT 0, created_at TIMESTAMPTZ DEFAULT NOW())`, "referral_rewards");
  await run(sql`CREATE TABLE IF NOT EXISTS referral_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`, "referral_settings");
  for (const [k,v] of Object.entries({enabled:'1',join_referrer:'5',join_friend:'5',purchase_referrer:'10',purchase_friend:'10',seller_referrer:'15',seller_friend:'10'})) await run(sql`INSERT INTO referral_settings(key,value) VALUES(${k},${v}) ON CONFLICT(key) DO NOTHING`, `referral_settings.${k}`);

  await run(sql`
    CREATE TABLE IF NOT EXISTS listings (
      id SERIAL PRIMARY KEY,
      public_id TEXT UNIQUE,
      title TEXT NOT NULL,
      price NUMERIC(10,2) NOT NULL,
      category TEXT NOT NULL,
      subcategory TEXT,
      description TEXT NOT NULL,
      condition TEXT NOT NULL DEFAULT 'good',
      image TEXT,
      views INTEGER NOT NULL DEFAULT 0,
      watchers INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      seller_email TEXT NOT NULL,
      seller_name TEXT,
      seller_username TEXT,
      tags TEXT,
      extra_categories TEXT,
      specifications TEXT,
      currency TEXT NOT NULL DEFAULT 'GBP',
      price_gbp NUMERIC(10,2),
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    )
  `, "listings");
  await run(sql`CREATE TABLE IF NOT EXISTS third_level_categories (
    category TEXT NOT NULL, subcategory TEXT NOT NULL, slug TEXT NOT NULL,
    name TEXT NOT NULL, visible BOOLEAN NOT NULL DEFAULT TRUE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (category,subcategory,slug)
  )`, "third_level_categories");
  await run(sql`CREATE TABLE IF NOT EXISTS listing_sale_conversions (
    listing_id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('flash','auction')),
    sale_id TEXT NOT NULL UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`, "listing_sale_conversions");
  await run(sql`CREATE TABLE IF NOT EXISTS listing_flash_sale_copies (
    listing_id INTEGER PRIMARY KEY, sale_id TEXT NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`, "listing_flash_sale_copies");
  await run(sql`ALTER TABLE listings ADD COLUMN IF NOT EXISTS subsubcategory TEXT`, "listings.subsubcategory");
  await run(sql`CREATE INDEX IF NOT EXISTS listings_category_levels_idx ON listings (category, subcategory, subsubcategory)`, "listings_category_levels_idx");
  await run(sql`ALTER TABLE listings ADD COLUMN IF NOT EXISTS ship_origin TEXT`, "listings.ship_origin");
  await run(sql`ALTER TABLE listings ADD COLUMN IF NOT EXISTS ship_origin_other TEXT`, "listings.ship_origin_other");
  await run(sql`ALTER TABLE listings ADD COLUMN IF NOT EXISTS ship_zone TEXT`, "listings.ship_zone");
  await run(sql`ALTER TABLE listings ADD COLUMN IF NOT EXISTS carrier TEXT`, "listings.carrier");
  await run(sql`ALTER TABLE listings ADD COLUMN IF NOT EXISTS shipping_price NUMERIC(10,2)`, "listings.shipping_price");
  await run(sql`ALTER TABLE listings ADD COLUMN IF NOT EXISTS handling_charge NUMERIC(10,2)`, "listings.handling_charge");
  await run(sql`ALTER TABLE listings ADD COLUMN IF NOT EXISTS quantity INTEGER`, "listings.quantity");
  await run(sql`ALTER TABLE listings ADD COLUMN IF NOT EXISTS sku TEXT`, "listings.sku");
  for (const [label, statement] of [...collectionMigrations, ...storyPollMigrations, ...creatorMigrations, ...shortMigrations, ...discoveryMigrations, ...socialOpsMigrations]) await run(statement, label);

  await run(sql`
    CREATE TABLE IF NOT EXISTS listing_promotions (
      id SERIAL PRIMARY KEY,
      listing_id INTEGER NOT NULL,
      type TEXT NOT NULL,
      expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    )
  `, "listing_promotions");

  await run(sql`
    CREATE TABLE IF NOT EXISTS classified_ads (
      id SERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      category TEXT NOT NULL,
      subcategory TEXT,
      type TEXT NOT NULL DEFAULT 'offer',
      price NUMERIC(10,2),
      price_label TEXT,
      negotiable BOOLEAN NOT NULL DEFAULT FALSE,
      condition TEXT,
      location TEXT NOT NULL,
      contact_name TEXT NOT NULL,
      contact_email TEXT,
      contact_phone TEXT,
      urgency TEXT,
      photos TEXT,
      external_link TEXT,
      status TEXT NOT NULL DEFAULT 'active',
      expires_at TIMESTAMP WITH TIME ZONE,
      posted_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    )
  `, "classified_ads");

  await run(sql`
    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "site_settings");
  await run(sql`CREATE TABLE IF NOT EXISTS category_display_overrides (
          category_slug TEXT NOT NULL, subcategory_slug TEXT NOT NULL DEFAULT '', name TEXT NOT NULL,
          sort_order INTEGER NOT NULL DEFAULT 0, visible BOOLEAN NOT NULL DEFAULT TRUE,
          PRIMARY KEY(category_slug, subcategory_slug))`, "category_display_overrides");
  // Apply the catalogue activation once on the production API. Later admin changes take precedence.
  if (process.env.RENDER_SERVICE_ID === "srv-dbtl3vtbedkc7386nep0") {
    try {
      await db.transaction(async tx => {
        const marker = await tx.execute(sql`INSERT INTO site_settings (key, value)
          VALUES ('catalogue_activation_20261127', 'done') ON CONFLICT DO NOTHING RETURNING key`);
        if (!marker.rows.length) return;
        await tx.execute(sql`UPDATE category_display_overrides SET visible=TRUE WHERE NOT visible`);
        await tx.execute(sql`UPDATE third_level_categories SET visible=TRUE WHERE NOT visible`);
        await tx.execute(sql`UPDATE site_settings SET value=CASE WHEN starts_with(key,'category_visible_')
          THEN 'true' ELSE 'active' END, updated_at=NOW()
          WHERE starts_with(key,'category_visible_') OR starts_with(key,'category_display_')`);
      });
    } catch (err) {
      logger.error({ err }, "Could not activate catalogue visibility");
    }
  }
  // Owner-requested one-time Chatwoot enablement (17 Oct 2026).
  // Only the production Bazunk API may apply it; never stage/legacy services.
  // The marker prevents future restarts from overriding a later admin choice.
  if (process.env.RENDER_SERVICE_ID === "srv-davd6f3bc2fs73ce9ohg") {
    try {
      await ensureAdminAuditLog();
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('bazunk-chatwoot-one-time-enable-20261017'))`);
        const marker = await tx.execute(sql`SELECT 1 FROM site_settings
          WHERE key='migration_chatwoot_enable_20261017' LIMIT 1`);
        if (marker.rows.length) return "previously_applied";
        const found = await tx.execute(sql`SELECT value FROM site_settings
          WHERE key='feature_chatwoot_support' LIMIT 1`);
        const oldValue = String((found.rows[0] as any)?.value ?? "true");
        if (oldValue !== "true") {
          await tx.execute(sql`INSERT INTO site_settings(key,value,updated_at)
            VALUES('feature_chatwoot_support','true',NOW())
            ON CONFLICT(key) DO UPDATE SET value='true',updated_at=NOW()`);
          await tx.execute(sql`INSERT INTO admin_audit_log
            (actor,category,action,target_type,target_id,summary,before_data,after_data,metadata)
            VALUES ('Owner-approved production enablement','settings','feature_flag.change',
              'feature','chatwoot_support','Owner requested Chatwoot live support re-enabled',
              ${JSON.stringify({enabled:false})}::jsonb,
              ${JSON.stringify({enabled:true})}::jsonb,
              ${JSON.stringify({source:"one_time_production_migration",date:"2026-10-17"})}::jsonb)`);
        }
        await tx.execute(sql`INSERT INTO site_settings(key,value,updated_at)
          VALUES('migration_chatwoot_enable_20261017','applied',NOW())`);
        return oldValue === "true" ? "already_enabled" : "enabled";
      });
      logger.info({ result }, "Owner-approved one-time production Chatwoot toggle change");
    } catch (err) {
      logger.error({ err }, "One-time Chatwoot enablement failed");
    }
  }


  await run(sql`
    CREATE TABLE IF NOT EXISTS user_milestones (
      email TEXT NOT NULL,
      milestone_id TEXT NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      completed BOOLEAN NOT NULL DEFAULT FALSE,
      claimed BOOLEAN NOT NULL DEFAULT FALSE,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      PRIMARY KEY (email, milestone_id)
    )
  `, "user_milestones");

  await run(sql`
    ALTER TABLE user_milestones ADD COLUMN IF NOT EXISTS claimed BOOLEAN NOT NULL DEFAULT FALSE
  `, "user_milestones.claimed");

  await run(sql`
    CREATE TABLE IF NOT EXISTS product_categories (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      description TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "product_categories");

  await run(sql`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      price NUMERIC(10, 2) NOT NULL DEFAULT 0,
      category_id TEXT REFERENCES product_categories(id) ON DELETE SET NULL,
      seller_email TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      inventory INTEGER NOT NULL DEFAULT 0,
      condition TEXT NOT NULL DEFAULT 'new',
      tags TEXT,
      images JSONB NOT NULL DEFAULT '[]',
      variants JSONB NOT NULL DEFAULT '[]',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "products");

  await run(sql`
    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      buyer_email TEXT NOT NULL,
      seller_email TEXT,
      item_title TEXT NOT NULL,
      item_image TEXT,
      price NUMERIC(10,2) NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      tracking_number TEXT,
      carrier TEXT,
      estimated_delivery TEXT,
      address TEXT,
      notes TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "orders");

  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS stripe_session_id TEXT`, "orders.stripe_session_id");
  await run(sql`CREATE INDEX CONCURRENTLY IF NOT EXISTS social_commission_orders_recent_idx
    ON orders(created_at DESC) WHERE stripe_session_id IS NOT NULL`, "social_commission_orders_recent_idx");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS short_referral_id UUID,
    ADD COLUMN IF NOT EXISTS short_affiliate_code TEXT,
    ADD COLUMN IF NOT EXISTS short_commission_checked_at TIMESTAMPTZ`, "orders.short_referral");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS line_no INTEGER`, "orders.line_no");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS buyer_protection_fee NUMERIC(10,2) NOT NULL DEFAULT 0`, "orders.buyer_protection_fee");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS seller_fee NUMERIC(10,2) NOT NULL DEFAULT 0`, "orders.seller_fee");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS seller_type TEXT; ALTER TABLE orders ADD COLUMN IF NOT EXISTS seller_fee_rate NUMERIC(6,2); ALTER TABLE orders ADD COLUMN IF NOT EXISTS seller_net NUMERIC(10,2); ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_fee NUMERIC(10,2) NOT NULL DEFAULT 0; ALTER TABLE orders ADD COLUMN IF NOT EXISTS buyer_total NUMERIC(10,2); ALTER TABLE orders ADD COLUMN IF NOT EXISTS fee_policy TEXT`, "orders.fee_snapshot");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS stripe_transfer_id TEXT; ALTER TABLE orders ADD COLUMN IF NOT EXISTS payout_status TEXT NOT NULL DEFAULT 'awaiting_release'; ALTER TABLE orders ADD COLUMN IF NOT EXISTS refunded_total NUMERIC(10,2) NOT NULL DEFAULT 0`, "orders.settlement");
  await run(sql`CREATE TABLE IF NOT EXISTS checkout_fee_snapshots (id TEXT PRIMARY KEY, payload JSONB NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`, "checkout_fee_snapshots");
  await run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS orders_session_line_uniq ON orders (stripe_session_id, line_no)`,
    "orders_session_line_uniq",
  );

  await run(sql`
    CREATE TABLE IF NOT EXISTS support_tickets (
      id SERIAL PRIMARY KEY,
      email TEXT NOT NULL,
      subject TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT 'general',
      status TEXT NOT NULL DEFAULT 'open',
      priority TEXT NOT NULL DEFAULT 'normal',
      kind TEXT,
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    )
  `, "support_tickets");
  await run(sql`ALTER TABLE support_tickets ADD COLUMN IF NOT EXISTS kind TEXT`, "support_tickets.kind");
  await run(sql`CREATE INDEX IF NOT EXISTS support_tickets_email_idx ON support_tickets (email)`, "support_tickets_email_idx");
  await run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS support_tickets_email_kind_uniq ON support_tickets (email, kind) WHERE kind IS NOT NULL`,
    "support_tickets_email_kind_uniq",
  );
  await run(sql`
    CREATE TABLE IF NOT EXISTS support_ticket_messages (
      id SERIAL PRIMARY KEY,
      ticket_id INTEGER NOT NULL,
      author TEXT NOT NULL,
      author_type TEXT NOT NULL,
      body TEXT NOT NULL,
      read_by_user BOOLEAN NOT NULL DEFAULT FALSE,
      created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
    )
  `, "support_ticket_messages");
  await run(
    sql`ALTER TABLE support_ticket_messages ADD COLUMN IF NOT EXISTS read_by_user BOOLEAN NOT NULL DEFAULT FALSE`,
    "support_ticket_messages.read_by_user",
  );
  await run(
    sql`CREATE INDEX IF NOT EXISTS support_ticket_messages_ticket_idx ON support_ticket_messages (ticket_id)`,
    "support_ticket_messages_ticket_idx",
  );

  await run(sql`
    CREATE TABLE IF NOT EXISTS returns (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL,
      buyer_email TEXT NOT NULL,
      seller_email TEXT,
      item_title TEXT NOT NULL,
      reason TEXT NOT NULL,
      condition TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'requested',
      admin_notes TEXT,
      refund_amount TEXT,
      return_tracking TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "returns");

  await run(sql`
    CREATE TABLE IF NOT EXISTS disputes (
      id TEXT PRIMARY KEY,
      order_id TEXT,
      buyer_email TEXT NOT NULL,
      seller_email TEXT,
      item_title TEXT NOT NULL,
      reason TEXT NOT NULL,
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open',
      resolution_notes TEXT,
      refund_amount TEXT,
      admin_email TEXT,
      seller_response TEXT,
      evidence_urls TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      resolved_at TIMESTAMP WITH TIME ZONE
    )
  `, "disputes");

  await run(sql`
    CREATE TABLE IF NOT EXISTS auctions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      images JSONB NOT NULL DEFAULT '[]',
      category TEXT,
      condition TEXT NOT NULL DEFAULT 'used',
      seller_email TEXT NOT NULL,
      seller_name TEXT NOT NULL,
      starting_bid NUMERIC(10,2) NOT NULL DEFAULT 1.00,
      reserve_price NUMERIC(10,2),
      bid_increment NUMERIC(10,2) NOT NULL DEFAULT 1.00,
      current_bid NUMERIC(10,2),
      bid_count INTEGER NOT NULL DEFAULT 0,
      winner_email TEXT,
      winner_name TEXT,
      winner_bid NUMERIC(10,2),
      end_time TIMESTAMP WITH TIME ZONE NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "auctions");

  await run(sql`
    CREATE TABLE IF NOT EXISTS bids (
      id TEXT PRIMARY KEY,
      auction_id TEXT NOT NULL REFERENCES auctions(id) ON DELETE CASCADE,
      bidder_email TEXT NOT NULL,
      bidder_name TEXT NOT NULL,
      amount NUMERIC(10,2) NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "bids");

  await run(sql`
    CREATE TABLE IF NOT EXISTS flash_sales (
      id TEXT PRIMARY KEY,
      seller_email TEXT NOT NULL,
      seller_name TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT,
      image TEXT,
      category TEXT,
      original_price NUMERIC(10,2) NOT NULL,
      sale_price NUMERIC(10,2) NOT NULL,
      discount_percent INTEGER NOT NULL DEFAULT 0,
      starts_at TIMESTAMP WITH TIME ZONE NOT NULL,
      ends_at TIMESTAMP WITH TIME ZONE NOT NULL,
      status TEXT NOT NULL DEFAULT 'upcoming',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "flash_sales");

  await run(sql`
    ALTER TABLE flash_sales ADD COLUMN IF NOT EXISTS sale_type TEXT NOT NULL DEFAULT 'standard'
  `, "flash_sales.sale_type");

  await run(sql`
    CREATE TABLE IF NOT EXISTS treasure_tokens (
      id TEXT PRIMARY KEY,
      hunt_date DATE NOT NULL,
      position_id TEXT NOT NULL,
      code TEXT NOT NULL UNIQUE,
      page_path TEXT NOT NULL,
      hint TEXT NOT NULL,
      credit_value INTEGER NOT NULL DEFAULT 20,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      UNIQUE(hunt_date, position_id)
    )
  `, "treasure_tokens");

  await run(sql`
    CREATE TABLE IF NOT EXISTS treasure_claims (
      id TEXT PRIMARY KEY,
      token_code TEXT NOT NULL,
      user_email TEXT NOT NULL,
      credit_value INTEGER NOT NULL,
      claimed_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      UNIQUE(token_code, user_email)
    )
  `, "treasure_claims");

  await run(sql`
    CREATE TABLE IF NOT EXISTS user_hunt_credits (
      user_email TEXT PRIMARY KEY,
      total_credits INTEGER NOT NULL DEFAULT 0,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "user_hunt_credits");

  await run(sql`
    CREATE TABLE IF NOT EXISTS supplier_imports (
      id SERIAL PRIMARY KEY,
      listing_id INTEGER REFERENCES listings(id) ON DELETE CASCADE,
      supplier_source TEXT NOT NULL DEFAULT 'aliexpress',
      supplier_id TEXT NOT NULL,
      supplier_url TEXT NOT NULL,
      supplier_price NUMERIC(10,2) NOT NULL,
      supplier_currency TEXT NOT NULL DEFAULT 'USD',
      markup_type TEXT NOT NULL DEFAULT 'percentage',
      markup_value NUMERIC(10,2) NOT NULL DEFAULT 30,
      last_synced_at TIMESTAMP WITH TIME ZONE,
      sync_status TEXT NOT NULL DEFAULT 'pending',
      sync_error TEXT,
      supplier_data JSONB,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "supplier_imports");

  await run(sql`
    CREATE TABLE IF NOT EXISTS reward_games (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      icon TEXT NOT NULL DEFAULT '🎮',
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      credits_min INTEGER NOT NULL DEFAULT 5,
      credits_max INTEGER NOT NULL DEFAULT 50,
      daily_plays_per_user INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "reward_games");

  await run(sql`
    CREATE TABLE IF NOT EXISTS reward_plays (
      id TEXT PRIMARY KEY,
      game_id TEXT NOT NULL REFERENCES reward_games(id) ON DELETE CASCADE,
      user_email TEXT NOT NULL,
      credits_earned INTEGER NOT NULL DEFAULT 0,
      played_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "reward_plays");

  await run(sql`
    CREATE TABLE IF NOT EXISTS reward_game_sessions (
      id UUID PRIMARY KEY,
      user_email TEXT NOT NULL,
      game_id TEXT NOT NULL REFERENCES reward_games(id),
      status TEXT NOT NULL DEFAULT 'started',
      server_result JSONB NOT NULL DEFAULT '{}'::jsonb,
      telemetry JSONB NOT NULL DEFAULT '{}'::jsonb,
      prize_credits INTEGER NOT NULL DEFAULT 0,
      issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      completed_at TIMESTAMPTZ,
      claimed_at TIMESTAMPTZ,
      idempotency_key TEXT,
      CONSTRAINT reward_session_status_valid CHECK (status IN ('started','completed','claimed','expired'))
    )
  `, "reward_game_sessions");
  await run(sql`CREATE INDEX IF NOT EXISTS reward_session_user_game_idx ON reward_game_sessions(user_email,game_id,issued_at DESC)`, "reward_session_index");
  await run(sql`CREATE UNIQUE INDEX IF NOT EXISTS reward_session_idempotency_idx ON reward_game_sessions(user_email,idempotency_key) WHERE idempotency_key IS NOT NULL`, "reward_session_idempotency");
  await run(sql`ALTER TABLE reward_plays ADD COLUMN IF NOT EXISTS session_id UUID REFERENCES reward_game_sessions(id)`, "reward_plays.session_id");
  await run(sql`CREATE UNIQUE INDEX IF NOT EXISTS reward_plays_session_once_idx ON reward_plays(session_id) WHERE session_id IS NOT NULL`, "reward_plays.session_unique");

  await run(sql`
    INSERT INTO reward_games (id, name, description, icon, enabled, credits_min, credits_max, daily_plays_per_user)
    VALUES
      ('daily-checkin',  'Daily Check-In',   'Show up every day and earn free credits instantly.',                              '📅', TRUE, 10, 10,  1),
      ('spin-wheel',     'Spin the Wheel',   'Give the wheel a spin and land on a random credit prize.',                       '🎡', TRUE,  5, 50,  1),
      ('daily-quiz',     'Daily Quiz',       'Answer today''s marketplace question correctly to earn credits.',                '❓', TRUE, 15, 15,  1),
      ('scratch-card',   'Scratch Card',     'Scratch to reveal your prize — 70% chance of winning each card.',               '🎁', TRUE,  5, 30,  3),
      ('mystery-box',    'Mystery Box',      'Pick a mystery box and reveal a surprise credit prize.',                          '🎁', TRUE,  5, 40,  1),
        ('lucky-number',   'Lucky Number',      'Choose a number from 1 to 6. Match the draw for a bigger prize.',                   '🎲', TRUE,  5, 50,  2),
      ('memory-match', 'Memory Match', 'Flip pairs to complete the memory challenge.', '🧩', TRUE, 5, 15, 3),
      ('treasure-tap', 'Treasure Tap', 'Tap treasure chests and dodge bombs for thirty seconds.', '🧰', TRUE, 5, 15, 3)
    ON CONFLICT (id) DO NOTHING
  `, "reward_games.seed");
  await run(sql`UPDATE reward_games SET enabled = FALSE WHERE id = 'parcel-dash'`, "reward_games.disable_parcel_dash");
  await run(sql`DELETE FROM reward_games WHERE id = 'word-scramble'`, "reward_games.remove_word_scramble");

  // ── Didit KYC verification ──────────────────────────────────────────────
  await run(sql`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'unverified'
  `, "users.verification_status");

  await run(sql`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_date TIMESTAMP WITH TIME ZONE
  `, "users.verification_date");

  await run(sql`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS didit_verification_id TEXT
  `, "users.didit_verification_id");

  await run(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_code TEXT`, "users.verification_code");
  await run(sql`CREATE UNIQUE INDEX IF NOT EXISTS users_verification_code_unique ON users (verification_code) WHERE verification_code IS NOT NULL`, "users.verification_code_unique");

  await run(sql`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_account_id TEXT
  `, "users.stripe_account_id");

  await run(sql`
    CREATE TABLE IF NOT EXISTS verification_webhook_logs (
      id          SERIAL PRIMARY KEY,
      session_id  TEXT,
      vendor_data TEXT,
      event_type  TEXT NOT NULL DEFAULT 'webhook',
      status      TEXT NOT NULL DEFAULT 'pending',
      raw_payload JSONB,
      created_at  TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "verification_webhook_logs");

  await run(sql`ALTER TABLE verification_webhook_logs ADD COLUMN IF NOT EXISTS event_id TEXT`, "verification_webhook_logs.event_id");
  await run(sql`CREATE UNIQUE INDEX IF NOT EXISTS verification_webhook_event_id_unique ON verification_webhook_logs (event_id) WHERE event_id IS NOT NULL`, "verification_webhook_event_id_unique");

  await run(sql`
    CREATE INDEX IF NOT EXISTS idx_vwl_session_id   ON verification_webhook_logs (session_id)
  `, "idx_vwl_session_id");

  await run(sql`
    CREATE INDEX IF NOT EXISTS idx_vwl_created_at   ON verification_webhook_logs (created_at DESC)
  `, "idx_vwl_created_at");

  await run(sql`DO $$ BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('bazunk-fee-policy-v1'));
    IF NOT EXISTS (SELECT 1 FROM site_settings WHERE key='fee_policy_private_business_v1') THEN
      UPDATE site_settings SET value='6',updated_at=NOW() WHERE key='buyer_protection_percent';
      UPDATE site_settings SET value='1.00',updated_at=NOW() WHERE key='buyer_protection_fixed_gbp';
      UPDATE site_settings SET value='8',updated_at=NOW() WHERE key='fee_rate_default';
      UPDATE site_settings SET value='8',updated_at=NOW() WHERE key LIKE 'fee_rate_%' AND value='5';
      INSERT INTO site_settings(key,value,updated_at) VALUES('fee_policy_private_business_v1','applied',NOW());
    END IF;
  END $$`, "site_settings.fee_policy_private_business_v1");

  // One-time transition: migrate only legacy 8% defaults, preserving custom rates.
  await run(sql`DO $$ BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('bazunk-universal-buyer-business-five-v2'));
    IF NOT EXISTS (SELECT 1 FROM site_settings WHERE key='fee_policy_universal_business_five_v2') THEN
      UPDATE site_settings SET value='5',updated_at=NOW()
      WHERE (key='fee_rate_default' OR key LIKE 'fee_rate_%') AND value='8';
      INSERT INTO site_settings(key,value,updated_at)
      VALUES('fee_policy_universal_business_five_v2','applied',NOW());
    END IF;
  END $$`, "site_settings.fee_policy_universal_business_five_v2");

  // Seed default fee rates (5% for business categories) — DO NOTHING if already set
  await run(sql`
    INSERT INTO site_settings (key, value, updated_at) VALUES
      ('fee_rate_default',              '5', NOW()),
      ('fee_listing_free',           'true', NOW()),
      ('buyer_protection_percent',      '6', NOW()),
      ('buyer_protection_fixed_gbp',   '1.00', NOW()),
      ('buyer_protection_fixed_usd',   '1.00', NOW()),
      ('buyer_protection_fixed_eur',   '1.00', NOW()),
      ('fee_rate_electronics',           '5', NOW()),
      ('fee_rate_cell-phones',           '5', NOW()),
      ('fee_rate_clothing-shoes-jewelry','5', NOW()),
      ('fee_rate_automotive',            '5', NOW()),
      ('fee_rate_home-garden',           '5', NOW()),
      ('fee_rate_sports-outdoors',       '5', NOW()),
      ('fee_rate_toys-games',            '5', NOW()),
      ('fee_rate_books',                 '5', NOW()),
      ('fee_rate_cds-vinyl',             '5', NOW()),
      ('fee_rate_beauty-personal-care',  '5', NOW()),
      ('fee_rate_health-household',      '5', NOW()),
      ('fee_rate_arts-crafts-sewing',    '5', NOW()),
      ('fee_rate_appliances',            '5', NOW()),
      ('fee_rate_eco-friendly',          '5', NOW()),
      ('fee_rate_digital',               '5', NOW()),
      ('fee_rate_adult',                 '5', NOW())
    ON CONFLICT (key) DO NOTHING
  `, "site_settings.seed");

  // Versioned, once-only policy migration; keep historic orders and cashback earnings unchanged.
  // The advisory lock prevents concurrent Render instances from applying it twice.
  await run(sql`DO $$
  DECLARE previous_policy JSONB;
          new_tiers JSONB;
  BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('bazunk-pricing-20261020-v2'));
    IF NOT EXISTS (SELECT 1 FROM site_settings WHERE key='pricing_policy_20261020_v2') THEN
      INSERT INTO site_settings(key,value,updated_at) VALUES
        ('buyer_protection_percent','6',NOW()),
        ('buyer_protection_fixed_gbp','1.00',NOW()),
        ('buyer_protection_fixed_eur','1.00',NOW()),
        ('buyer_protection_fixed_usd','1.00',NOW())
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW();

      SELECT value::jsonb INTO previous_policy
      FROM site_settings WHERE key='cashback_program_settings' FOR UPDATE;
      IF previous_policy IS NULL OR jsonb_typeof(previous_policy)<>'object' THEN
        previous_policy=jsonb_build_object('enabled',false,
          'payoutPolicy','Cashback payouts are not yet enabled.');
      END IF;
      IF jsonb_typeof(previous_policy->'tiers') IS DISTINCT FROM 'array'
        OR jsonb_array_length(CASE WHEN jsonb_typeof(previous_policy->'tiers')='array'
          THEN previous_policy->'tiers' ELSE '[]'::jsonb END) <> 4 THEN
        previous_policy=jsonb_set(previous_policy,'{tiers}',jsonb_build_array(
          jsonb_build_object('id','bronze','name','Bronze','rate',0.25,'spendGbp',50,'perks',jsonb_build_array()),
          jsonb_build_object('id','silver','name','Silver','rate',0.5,'spendGbp',150,'perks',jsonb_build_array()),
          jsonb_build_object('id','gold','name','Gold','rate',0.75,'spendGbp',350,'perks',jsonb_build_array()),
          jsonb_build_object('id','platinum','name','Platinum','rate',1,'spendGbp',700,'perks',jsonb_build_array())
        ),true);
      ELSE
        SELECT jsonb_agg(jsonb_set(tier,'{rate}',to_jsonb(
          CASE tier->>'id'
            WHEN 'bronze' THEN 0.25::numeric
            WHEN 'silver' THEN 0.5::numeric
            WHEN 'gold' THEN 0.75::numeric
            WHEN 'platinum' THEN 1::numeric
            ELSE 0.25::numeric
          END),true) ORDER BY ord)
        INTO new_tiers
        FROM jsonb_array_elements(previous_policy->'tiers') WITH ORDINALITY AS v(tier,ord);
        previous_policy=jsonb_set(previous_policy,'{tiers}',new_tiers,true);
      END IF;
      INSERT INTO site_settings(key,value,updated_at)
      VALUES('cashback_program_settings',previous_policy::text,NOW())
      ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=NOW();
      INSERT INTO site_settings(key,value,updated_at)
      VALUES('pricing_policy_20261020_v2','applied',NOW());
    END IF;
  END $$`, "site_settings.pricing_policy_20261020_v2");

  // ── Buyer / seller marketplace messaging ──
  await run(sql`CREATE TABLE IF NOT EXISTS marketplace_conversations (
    id BIGSERIAL PRIMARY KEY, listing_id INTEGER NOT NULL REFERENCES listings(id) ON DELETE CASCADE,
    buyer_email TEXT NOT NULL, seller_email TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(listing_id,buyer_email,seller_email)
  )`, "marketplace_conversations");
  await run(sql`CREATE TABLE IF NOT EXISTS marketplace_messages (
    id BIGSERIAL PRIMARY KEY, conversation_id BIGINT NOT NULL REFERENCES marketplace_conversations(id) ON DELETE CASCADE,
    sender_email TEXT NOT NULL, text TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW(), read_at TIMESTAMPTZ
  )`, "marketplace_messages");
  await run(sql`CREATE INDEX IF NOT EXISTS marketplace_conversations_buyer_idx ON marketplace_conversations (LOWER(buyer_email), updated_at DESC)`, "marketplace_conversations_buyer_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS marketplace_conversations_seller_idx ON marketplace_conversations (LOWER(seller_email), updated_at DESC)`, "marketplace_conversations_seller_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS marketplace_messages_conversation_idx ON marketplace_messages (conversation_id, created_at)`, "marketplace_messages_conversation_idx");

  // ── Bazunk live sessions and live-room chat ──
  await run(sql`CREATE TABLE IF NOT EXISTS live_stream_sessions (
    id TEXT PRIMARY KEY, seller_email TEXT NOT NULL, seller_name TEXT NOT NULL, seller_initials TEXT,
    title TEXT NOT NULL, platform TEXT NOT NULL, stream_url TEXT NOT NULL, broadcast_room TEXT,
    is_live BOOLEAN NOT NULL DEFAULT TRUE, product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    viewer_count INTEGER NOT NULL DEFAULT 0, started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), ended_at TIMESTAMPTZ
  )`, "live_stream_sessions");
  await run(sql`CREATE INDEX IF NOT EXISTS live_stream_sessions_live_idx ON live_stream_sessions(is_live, started_at DESC)`, "live_stream_sessions_live_idx");
  await run(sql`CREATE TABLE IF NOT EXISTS live_stream_messages (
    id BIGSERIAL PRIMARY KEY, session_id TEXT NOT NULL REFERENCES live_stream_sessions(id) ON DELETE CASCADE,
    sender_email TEXT NOT NULL, sender_name TEXT NOT NULL, text TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`, "live_stream_messages");
  await run(sql`CREATE INDEX IF NOT EXISTS live_stream_messages_session_idx ON live_stream_messages(session_id, created_at)`, "live_stream_messages_session_idx");

  // ── Reviews & seller reputation ──
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS shipped_at TIMESTAMP WITH TIME ZONE`, "orders.shipped_at");
  await run(sql`CREATE TABLE IF NOT EXISTS web_checkout_attempts (
    id TEXT PRIMARY KEY, email TEXT NOT NULL, params JSONB NOT NULL,
    session_id TEXT UNIQUE, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  ); ALTER TABLE orders ADD COLUMN IF NOT EXISTS payout_retry_at TIMESTAMPTZ;
     ALTER TABLE orders ADD COLUMN IF NOT EXISTS payout_transferred_at TIMESTAMPTZ`, "payment_attempts_and_payout_retry");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMP WITH TIME ZONE`, "orders.delivered_at");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_status TEXT`, "orders.tracking_status");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_eta TIMESTAMP WITH TIME ZONE`, "orders.tracking_eta");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_last_event TEXT`, "orders.tracking_last_event");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_updated_at TIMESTAMP WITH TIME ZONE`, "orders.tracking_updated_at");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_history JSONB NOT NULL DEFAULT '[]'::jsonb`, "orders.tracking_history");
  await run(sql`
    CREATE TABLE IF NOT EXISTS reviews (
      id BIGSERIAL PRIMARY KEY,
      order_id TEXT NOT NULL,
      role TEXT NOT NULL,                -- 'buyer_to_seller' | 'seller_to_buyer'
      reviewer_email TEXT NOT NULL,
      reviewee_email TEXT NOT NULL,
      rating INTEGER NOT NULL,
      comment TEXT,
      item_title TEXT,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      UNIQUE (order_id, role)
    )
  `, "reviews");
  await run(sql`ALTER TABLE reviews ADD COLUMN IF NOT EXISTS seller_reply TEXT`, "reviews.seller_reply");
  await run(sql`ALTER TABLE reviews ADD COLUMN IF NOT EXISTS seller_replied_at TIMESTAMP WITH TIME ZONE`, "reviews.seller_replied_at");
  await run(sql`ALTER TABLE reviews ADD COLUMN IF NOT EXISTS removed_at TIMESTAMP WITH TIME ZONE`, "reviews.removed_at");
  await run(sql`ALTER TABLE reviews ADD COLUMN IF NOT EXISTS removed_reason TEXT`, "reviews.removed_reason");
  await run(sql`ALTER TABLE reviews ADD COLUMN IF NOT EXISTS item_as_described INTEGER`, "reviews.item_as_described");
  await run(sql`ALTER TABLE reviews ADD COLUMN IF NOT EXISTS dispatch_rating INTEGER`, "reviews.dispatch_rating");
  await run(sql`ALTER TABLE reviews ADD COLUMN IF NOT EXISTS packaging_rating INTEGER`, "reviews.packaging_rating");
  await run(sql`ALTER TABLE reviews ADD COLUMN IF NOT EXISTS edited_at TIMESTAMP WITH TIME ZONE`, "reviews.edited_at");
  await run(sql`ALTER TABLE reviews ADD COLUMN IF NOT EXISTS deleted_by_reviewer_at TIMESTAMP WITH TIME ZONE`, "reviews.deleted_by_reviewer_at");
  await run(sql`CREATE TABLE IF NOT EXISTS review_reports (
    id BIGSERIAL PRIMARY KEY,
    review_id BIGINT NOT NULL REFERENCES reviews(id) ON DELETE CASCADE,
    reporter_email TEXT NOT NULL,
    reason TEXT NOT NULL,
    details TEXT,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    UNIQUE(review_id, reporter_email)
  )`, "review_reports");
  await run(sql`CREATE INDEX IF NOT EXISTS review_reports_review_idx ON review_reports (review_id, created_at DESC)`, "review_reports_review_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS reviews_reviewee_idx ON reviews (reviewee_email, role)`, "reviews_reviewee_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS orders_seller_idx ON orders (seller_email)`, "orders_seller_idx");
  // Performance indexes for public listing grids and case-insensitive reputation lookups.
  await run(sql`CREATE INDEX IF NOT EXISTS listings_active_created_idx ON listings (status, created_at DESC)`, "listings_active_created_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS listings_active_category_idx ON listings (status, category, subcategory)`, "listings_active_category_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS reviews_reviewee_lower_role_idx ON reviews (LOWER(reviewee_email), role)`, "reviews_reviewee_lower_role_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS orders_seller_lower_status_idx ON orders (LOWER(seller_email), status)`, "orders_seller_lower_status_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS users_email_lower_idx ON users (LOWER(email))`, "users_email_lower_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS listings_seller_lower_created_idx ON listings (LOWER(seller_email), created_at DESC)`, "listings_seller_lower_created_idx");

  // ── Promotion tools: admin-editable prices, follows, scheduling, analytics, auction add-ons ──
  await run(sql`
    CREATE TABLE IF NOT EXISTS promotion_settings (
      type TEXT PRIMARY KEY,
      cost NUMERIC(10,2) NOT NULL,
      days_valid INTEGER NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "promotion_settings");
  await run(sql`
    CREATE TABLE IF NOT EXISTS seller_follows (
      follower_email TEXT NOT NULL,
      seller_email TEXT NOT NULL,
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
      PRIMARY KEY (follower_email, seller_email)
    )
  `, "seller_follows");
  await run(sql`CREATE INDEX IF NOT EXISTS seller_follows_seller_idx ON seller_follows (seller_email)`, "seller_follows_idx");
  await run(sql`ALTER TABLE listings ADD COLUMN IF NOT EXISTS publish_at TIMESTAMP WITH TIME ZONE`, "listings.publish_at");
  await run(sql`ALTER TABLE auctions ADD COLUMN IF NOT EXISTS extend_enabled BOOLEAN NOT NULL DEFAULT FALSE`, "auctions.extend_enabled");
  await run(sql`
    CREATE TABLE IF NOT EXISTS listing_views (
      id BIGSERIAL PRIMARY KEY,
      listing_id INTEGER NOT NULL,
      visitor TEXT,
      source TEXT NOT NULL DEFAULT 'direct',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
    )
  `, "listing_views");
  await run(sql`CREATE INDEX IF NOT EXISTS listing_views_listing_idx ON listing_views (listing_id, created_at)`, "listing_views_idx");

  // Make the Digital and Adult categories available in the admin product category list
  await run(sql`
    INSERT INTO product_categories (id, name, slug, description) VALUES
      ('cat-digital', 'Digital', 'digital', 'Software, ebooks, design assets, courses and other digital goods'),
      ('cat-adult',   'Adult',   'adult',   'Adult (18+) products')
    ON CONFLICT DO NOTHING
  `, "product_categories.seed_digital_adult");

  // One-off tidy: AliExpress imports made before the importer used the Direct Sale category list
  // carry the old short names (fashion, home, gaming …). Map them onto the site's real category slugs.
  // Safe to run on every start: once mapped, nothing matches again. "other" has no equivalent and is left alone.
  await run(sql`
    UPDATE listings l
    SET category = CASE l.category
      WHEN 'fashion' THEN 'clothing-shoes-jewelry'
      WHEN 'home'    THEN 'home-kitchen'
      WHEN 'gaming'  THEN 'video-games'
      WHEN 'sports'  THEN 'sports-outdoors'
      WHEN 'beauty'  THEN 'beauty-personal-care'
      WHEN 'toys'    THEN 'toys-games'
      ELSE l.category
    END
    WHERE l.category IN ('fashion', 'home', 'gaming', 'sports', 'beauty', 'toys')
      AND EXISTS (
        SELECT 1 FROM supplier_imports si
        WHERE si.listing_id = l.id AND si.supplier_source = 'aliexpress'
      )
  `, "listings.map_aliexpress_old_categories");

  // Seller compliance tables: idempotent startup setup before monitoring begins.
  await run(sql`CREATE TABLE IF NOT EXISTS seller_compliance_cases (
    id BIGSERIAL PRIMARY KEY, seller_email TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','awaiting_information','under_review','resolved','appealed')),
    risk_score SMALLINT CHECK(risk_score BETWEEN 0 AND 100),
    risk_band TEXT CHECK(risk_band IN ('normal','enhanced','review')),
    risk_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,rule_version TEXT NOT NULL DEFAULT 'v1',
    assigned_admin TEXT,opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),closed_at TIMESTAMPTZ
  )`, "seller_compliance_cases");
  await run(sql`CREATE TABLE IF NOT EXISTS seller_declarations (
    id BIGSERIAL PRIMARY KEY,seller_email TEXT NOT NULL,
    declared_type TEXT NOT NULL CHECK(declared_type IN ('private','sole_trader','business')),
    declaration_version TEXT NOT NULL,declared_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    source TEXT NOT NULL DEFAULT 'seller_onboarding'
  )`, "seller_declarations");
  await run(sql`CREATE TABLE IF NOT EXISTS seller_compliance_events (
    id BIGSERIAL PRIMARY KEY,case_id BIGINT NOT NULL REFERENCES seller_compliance_cases(id),
    actor_type TEXT NOT NULL CHECK(actor_type IN ('system','seller','admin')),
    actor_id TEXT,action TEXT NOT NULL,details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`, "seller_compliance_events");
  await run(sql`CREATE TABLE IF NOT EXISTS seller_compliance_appeals (
    id BIGSERIAL PRIMARY KEY,case_id BIGINT NOT NULL REFERENCES seller_compliance_cases(id),
    seller_email TEXT NOT NULL,explanation TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','accepted','rejected')),
    decision_reason TEXT,decided_by TEXT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at TIMESTAMPTZ
  )`, "seller_compliance_appeals");
  await run(sql`CREATE INDEX IF NOT EXISTS seller_compliance_cases_email_idx ON seller_compliance_cases(LOWER(seller_email),status)`, "seller_compliance_cases_email_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS seller_compliance_appeals_case_idx ON seller_compliance_appeals(case_id,status)`, "seller_compliance_appeals_case_idx");
  await run(sql`CREATE UNIQUE INDEX IF NOT EXISTS seller_compliance_active_unique ON seller_compliance_cases(LOWER(seller_email)) WHERE status IN ('open','awaiting_information','under_review','appealed')`, "seller_compliance_active_unique");
  // Global marketplace preparation: nullable metadata, no inferred historical currency.
  await run(sql`ALTER TABLE listings ADD COLUMN IF NOT EXISTS marketplace_country TEXT`, "listings.marketplace_country");
  await run(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS delivery_country TEXT`, "users.delivery_country");
  await run(sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_currency TEXT`, "users.preferred_currency");
  await run(sql`ALTER TABLE orders ADD COLUMN IF NOT EXISTS transaction_currency TEXT`, "orders.transaction_currency");
  await run(sql`ALTER TABLE auctions ADD COLUMN IF NOT EXISTS currency TEXT`, "auctions.currency");
  await run(sql`ALTER TABLE flash_sales ADD COLUMN IF NOT EXISTS currency TEXT`, "flash_sales.currency");
  await run(sql`ALTER TABLE classified_ads ADD COLUMN IF NOT EXISTS currency TEXT`, "classified_ads.currency");
  await run(sql`INSERT INTO site_settings(key,value,updated_at) VALUES('feature_global_marketplace','false',NOW()) ON CONFLICT(key) DO NOTHING`, "site_settings.global_marketplace");
  // Regional activity schema: idempotent, additive and safe on existing databases.
  // Do not backfill historical records on startup: that requires a verified backup
  // and an explicit review of source-country evidence.
  await run(sql`ALTER TABLE auctions ADD COLUMN IF NOT EXISTS marketplace_region TEXT`, "auctions.marketplace_region");
  await run(sql`ALTER TABLE flash_sales ADD COLUMN IF NOT EXISTS marketplace_region TEXT`, "flash_sales.marketplace_region");
  await run(sql`ALTER TABLE classified_ads ADD COLUMN IF NOT EXISTS marketplace_region TEXT`, "classified_ads.marketplace_region");
  await run(sql`CREATE INDEX IF NOT EXISTS auctions_marketplace_region_idx ON auctions(marketplace_region)`, "auctions.marketplace_region_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS flash_sales_marketplace_region_idx ON flash_sales(marketplace_region)`, "flash_sales.marketplace_region_idx");
  await run(sql`CREATE INDEX IF NOT EXISTS classified_ads_marketplace_region_idx ON classified_ads(marketplace_region)`, "classified_ads.marketplace_region_idx");

  // One-time idempotent backfill for listings with an explicit importer market.
  // Never guess from currency, price, seller address, or generic Shopify sources.
  // Keep any manually assigned region unchanged.
  await run(sql`
    UPDATE listings
    SET specifications = jsonb_set(
      specifications::jsonb, '{marketplace_region}',
      to_jsonb(CASE
        WHEN specifications::jsonb->>'source' IN ('eBay UK', 'Amazon UK') THEN 'uk'
        ELSE 'us'
      END), true
    )::text
    WHERE specifications IS NOT NULL
      AND specifications ~ '^\\s*\\{'
      AND jsonb_typeof(specifications::jsonb) = 'object'
      AND NOT (specifications::jsonb ? 'marketplace_region')
      AND specifications::jsonb->>'source' IN ('eBay UK', 'Amazon UK', 'eBay US', 'Amazon US')
  `, "listings.explicit_source_region_backfill");

  // Owner-approved assignment (12 Oct 2026): four verified manual listings to UK.
  // Match BOTH ID and title, and only fill missing specifications/region.
  // This remains idempotent on subsequent starts and never overrides a later choice.
  await run(sql`
    UPDATE listings
    SET specifications = jsonb_set(
      CASE WHEN specifications IS NULL OR BTRIM(specifications) = ''
        THEN '{}'::jsonb ELSE specifications::jsonb END,
      '{marketplace_region}', '"uk"'::jsonb, true
    )::text
    WHERE (
      (id = 2 AND title = 'Abercrombie & Fitch Fierce Cologne Eau de Cologne 200ml Spray')
      OR (id = 4 AND title = 'Abercrombie & Fitch A&F Quarterly Illustrated Lifestyle Magazine')
      OR (id = 7 AND title = 'Xiaomi Red Note 15')
      OR (id = 27 AND title = 'JML Electric Can Opener – Automatic Tin Opener, One Touch Hands Free')
    )
    AND (specifications IS NULL OR BTRIM(specifications) = ''
      OR (specifications ~ '^\\s*\\{' AND NOT (specifications::jsonb ? 'marketplace_region')))
  `, "listings.owner_approved_four_uk_assignments");

  logger.info("App migrations complete");
}

// Start listening immediately so the port is bound and health checks pass
// right away. Migrations and Stripe init run in the background.
app.listen(port, (err?: Error) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({configured:Boolean(process.env.OPENAI_API_KEY),model:process.env.SNAP_SELL_AI_MODEL||"gpt-4o-mini"},"Snap Sell AI readiness");
  const shippoToken = process.env.SHIPPO_API_TOKEN?.trim() || "";
  logger.info({
    port,
    shippoConfigured: shippoToken.length > 0,
    shippoTokenLength: shippoToken.length,
  }, "Server listening");
});

runAppMigrations()
  .then(startPayoutWorker)
  .then(startAliExpressRenewal)
  // Install price-drop/restock change tracking before routine listing edits.
  // Failure is logged without interrupting unrelated storefront services.
  .then(async () => { try { await ensureCashback(); logger.info("Cashback ledger and payout policy ready"); }
    catch (err) { logger.error({err},"Cashback schema setup failed: earning remains disabled until initialized"); }
    try { await ensureListingAlerts(); logger.info("Persistent listing alert tracking ready"); }
    catch (err) { logger.error({err},"Persistent listing alert initialization failed"); } })
  .then(() => ensureEbayUsageLedger())
  .then(() => loadRapidApiKeyFromDb())
  .then(() => {
    startListingScheduler();
    startShortProcessing();
    startShortCommissionVerification();
    startDealPilotMonitor();
    startTrustProofRetention();
    startSyncJob();
    startAdminEbaySyncJob();
    const complianceScan = () => { void scanSellerCompliance().then(result => logger.info({result},"Seller compliance scan complete")).catch(err => logger.error({err},"Seller compliance scan failed")); };
    complianceScan();
    setInterval(complianceScan, 24 * 60 * 60 * 1000).unref();
  })
  .catch((err: unknown) => logger.error({ err }, "Startup initialization error"));
