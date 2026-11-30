import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";

test("Social operations authenticates staff, preserves privacy and bounds its queues", async () => {
  const api = fileURLToPath(new URL("..", import.meta.url));
  const directory = await mkdtemp(join(tmpdir(), "bazunk-social-ops-"));
  const database = new PGlite();
  const originalFetch = globalThis.fetch;
  const env = {
    NODE_ENV: "production",
    RENDER_SERVICE_ID: "srv-db732i2d0e5s73asr0kg",
    SESSION_SECRET: "social-operations-test-fixture-secret",
    CLOUDFLARE_STREAM_ACCOUNT_ID: "a".repeat(32),
    CLOUDFLARE_STREAM_API_TOKEN: "fixture-storage-key",
    CLOUDFLARE_STREAM_ANALYTICS_TOKEN: "fixture-analytics-key",
    CLOUDFLARE_STREAM_CUSTOMER_HOST: "customer-fixture.cloudflarestream.com",
  };
  const previousEnv = Object.fromEntries(
    Object.keys(env).map((key) => [key, process.env[key]]),
  );
  Object.assign(process.env, env);
  globalThis.socialOpsFixtureDb = drizzle(database);
  let server;
  try {
    const outfile = join(directory, "fixture.cjs");
    await build({
      stdin: {
        resolveDir: api,
        contents: `
        import express from "express";
        import featureControls from "./src/routes/adminFeatureControls.ts";
        import { requireAdmin } from "./src/middlewares/adminAuth.ts";
        import socialOps from "./src/routes/socialOps.ts";
        export { shortReferralForCheckout } from "./src/lib/shortReferral.ts";
        export { shortMigrations } from "./src/lib/shortMigrations.ts";
        export { ensureSocialHandle, reserveAccountHandle, syncExistingSocialHandle } from "./src/lib/accountHandle.ts";
        export { socialOpsMigrations } from "./src/lib/socialOpsMigrations.ts";
        export { createAdminToken } from "./src/middlewares/adminAuth.ts";
        export const app=express();
        app.use(express.json(),socialOps);
        app.use("/admin",requireAdmin);
        app.use(featureControls);
      `,
      },
      bundle: true,
      platform: "node",
      format: "cjs",
      outfile,
      plugins: [
        {
          name: "social-ops-fixture",
          setup(builder) {
            builder.onResolve(
              { filter: /^@workspace\/db$|\/affiliates\.js$/ },
              ({ path }) => ({ path, namespace: "fixtures" }),
            );
            builder.onLoad(
              { filter: /.*/, namespace: "fixtures" },
              ({ path }) => ({
                resolveDir: api,
                contents:
                  path === "@workspace/db"
                    ? `export const db=globalThis.socialOpsFixtureDb; export { listingsTable } from ${JSON.stringify(join(api, "../../lib/db/src/schema/listings.ts"))};`
                    : "export const ensureAffiliateReviewTables=async()=>{};",
              }),
            );
          },
        },
      ],
    });
    const { default: fixture } = await import(outfile);
    await database.exec(`
      CREATE TABLE users(id text PRIMARY KEY, email text);
      CREATE TABLE social_posts(id BIGINT,author_id text,body text,created_at timestamptz DEFAULT now());
      CREATE TABLE social_collections(slug text,owner_id text,title text,created_at timestamptz DEFAULT now(),is_public boolean);
      INSERT INTO social_posts(id,author_id,body) VALUES (1,'owner','A product tip'), (2,'reporter','Another post');
      INSERT INTO social_collections(slug,owner_id,title,is_public) VALUES ('public-finds','owner','Public finds',true),
        ('private-finds','owner','Private finds',false);
      CREATE TABLE social_profiles(user_id text PRIMARY KEY,username text);
      CREATE TABLE social_reports(reporter_id text,reported_id text,reason text,created_at timestamptz DEFAULT now());
      CREATE TABLE social_short_reports(resolved_at timestamptz);
      CREATE TABLE social_shorts(status text,created_at timestamptz DEFAULT now());
      CREATE TABLE social_short_events(kind text,created_at timestamptz DEFAULT now());
      CREATE TABLE social_placements(removed_at timestamptz, starts_at timestamptz, expires_at timestamptz);
      CREATE TABLE site_settings(key text PRIMARY KEY,value text,updated_at timestamptz);
      CREATE TABLE social_creators(user_id text, clerk_id text);
      CREATE TABLE orders(id text,buyer_email text,seller_email text,stripe_session_id text,created_at timestamptz,status text);
      CREATE TABLE bazunk_affiliates(user_id text,code text);
      CREATE TABLE bazunk_affiliate_ledger(order_id text, code text, status text);
      CREATE TABLE bazunk_affiliate_attribution(buyer_email text, code text, claimed_at timestamptz, expires_at timestamptz);
      INSERT INTO users VALUES('owner','creator@example.invalid');
      INSERT INTO social_profiles VALUES('owner','creator'),('reporter','reporter');
      INSERT INTO social_reports(reporter_id,reported_id,reason)
        SELECT 'reporter','owner','spam' FROM generate_series(1,43);
      INSERT INTO social_creators VALUES('owner','clerk-owner');
      INSERT INTO bazunk_affiliates VALUES('clerk-owner','creator-code');
      INSERT INTO orders VALUES('order-1','buyer-a@example.invalid','creator@example.invalid','cs_live_shared',now(),'delivered'),
        ('order-2','buyer-b@example.invalid','seller@example.invalid','cs_live_shared',now(),'delivered'),
        ('order-3','buyer-c@example.invalid','seller@example.invalid','cs_live_normal',now(),'delivered'),
        ('order-4','buyer-c@example.invalid','seller@example.invalid','cs_live_normal',now(),'delivered');
      INSERT INTO bazunk_affiliate_ledger VALUES('order-1','creator-code','pending'),('order-2','creator-code','pending'),
        ('order-3','creator-code','pending'),('order-4','creator-code','pending');
    `);
    for (let pass = 0; pass < 2; pass++) {
      for (const [, statement] of fixture.socialOpsMigrations)
        await globalThis.socialOpsFixtureDb.execute(statement);
    }
    await database.exec(`
      INSERT INTO social_copyright_cases(id,contact,claimant,content_path,work_description,network_key,created_at,resolved_at,outcome)
      SELECT md5('historical-'||n)::uuid,'archive@example.invalid','Archive','/social?post=42','Historical fixture','archive',
        now()-interval '10 days',now()-interval '9 days','dismissed' FROM generate_series(1,3000) AS n;
      SET statement_timeout='3s';
    `);
    globalThis.fetch = async (input, init) => {
      const uri = String(input);
      if (uri.endsWith("/stream/storage-usage")) {
        assert.equal(init.headers.Authorization, "Bearer fixture-storage-key");
        return Response.json({
          success: true,
          result: {
            totalStorageMinutes: 135,
            totalStorageMinutesLimit: 1000,
            videoCount: 230,
          },
        });
      }
      if (uri === "https://api.cloudflare.com/client/v4/graphql") {
        assert.equal(
          init.headers.Authorization,
          "Bearer fixture-analytics-key",
        );
        assert.match(
          JSON.parse(init.body).query,
          /streamMinutesViewedAdaptiveGroups/,
        );
        return Response.json({
          data: {
            viewer: {
              accounts: [
                {
                  streamMinutesViewedAdaptiveGroups: [
                    { sum: { minutesViewed: 84 } },
                  ],
                },
              ],
            },
          },
        });
      }
      return originalFetch(input, init);
    };
    server = fixture.app.listen(0, "127.0.0.1");
    await once(server, "listening");
    const root = `http://127.0.0.1:${server.address().port}`;
    const token = fixture.createAdminToken();
    async function request(
      path,
      status,
      { method = "GET", body, admin = false } = {},
    ) {
      const response = await fetch(root + path, {
        method,
        headers: {
          ...(admin ? { Authorization: `Bearer ${token}` } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      const output = await response.text();
      assert.equal(response.status, status, `${method} ${path}: ${output}`);
      return response.headers.get("content-type")?.includes("json")
        ? JSON.parse(output)
        : output;
    }

    const rollout = "/admin/social-rollout";
    await request(rollout, 401);
    await request(rollout, 401, { method: "PATCH", body: {} });
    const initial = await request(rollout, 200, { admin: true });
    assert.equal(initial.environment, "staging");
    assert.equal(initial.readOnly, false);
    assert.ok(initial.flags.length > 20);
    assert.ok(initial.flags.every((flag) => !flag.enabled));
    const expected = (flags) => Object.fromEntries(flags.map((flag) => [flag.key, flag.enabled]));
    const update = (key, enabled, current, status = 200, environment = "staging") =>
      request(rollout, status, { admin: true, method: "PATCH", body: { key, enabled, expected: current, environment } });
    await update("reviews", true, { reviews: true }, 400);
    await update("all", true, { social: false }, 400);
    await update("social", true, { social: false }, 409, "production");
    const single = await update("social", true, { social: false });
    assert.deepEqual(single.flags.filter((flag) => flag.enabled).map((flag) => flag.key), ["social"]);
    const stale = await update("all", true, expected(initial.flags), 409);
    assert.deepEqual(stale.flags, single.flags);
    await database.exec("ALTER TABLE feature_toggle_changes ADD CHECK (feature_key <> 'social_wishlists')");
    await update("all", true, expected(single.flags), 503);
    assert.deepEqual((await request(rollout, 200, { admin: true })).flags, single.flags);
    assert.equal((await database.query("SELECT id FROM feature_toggle_changes")).rows.length, 1);
    await database.exec("ALTER TABLE feature_toggle_changes DROP CONSTRAINT feature_toggle_changes_feature_key_check");
    const allOn = await update("all", true, expected(single.flags));
    assert.ok(allOn.flags.every((flag) => flag.enabled));
    const allOff = await update("all", false, expected(allOn.flags));
    assert.ok(allOff.flags.every((flag) => !flag.enabled));
    assert.equal((await database.query("SELECT id FROM feature_toggle_changes")).rows.length, 2 * initial.flags.length);

    const ops = "/admin/social-ops";
    for (const path of [
      "",
      "/profiles",
      "/copyright",
      "/commission-signals",
      "/media",
    ])
      await request(ops + path, 401);
    const complaint = {
      claimant: "Example Owner",
      contact: "owner@example.invalid",
      url: "https://www.bazunk.com/social?post=42",
      work: "An original drawing published in our catalogue.",
      confirmed: true,
    };
    for (const url of [
      "https://evil.example/social?post=42",
      "https://www.bazunk.com/collections/join",
      "https://www.bazunk.com/social?post=42&post=43",
    ]) {
      await request("/legal/social-copyright", 400, {
        method: "POST",
        body: { ...complaint, url },
      });
    }
    await request("/legal/social-copyright", 400, {
      method: "POST",
      body: { ...complaint, confirmed: false },
    });
    const refs = [];
    for (let i = 0; i < 5; i++) {
      const receipt = await request("/legal/social-copyright", 201, {
        method: "POST",
        body: complaint,
      });
      assert.deepEqual(Object.keys(receipt), ["reference"]);
      refs.push(receipt.reference);
    }
    await request("/legal/social-copyright", 429, {
      method: "POST",
      body: complaint,
    });
    const cases = await request(ops + "/copyright", 200, { admin: true });
    assert.equal(cases.cases.length, 5);
    assert.equal(cases.cases[0].contentPath, "/social?post=42");
    const note = {
      outcome: "actioned",
      note: "Removed content and noted the decision.",
    };
    await request(ops + `/copyright/${refs[0]}`, 401, {
      method: "PATCH",
      body: note,
    });
    await request(ops + `/copyright/${refs[0]}`, 204, {
      method: "PATCH",
      body: note,
      admin: true,
    });
    await request(ops + `/copyright/${refs[0]}`, 409, {
      method: "PATCH",
      body: note,
      admin: true,
    });
    assert.equal(
      (await request(ops + "/copyright?closed=1", 200, { admin: true }))
        .cases[0].outcome,
      "actioned",
    );

    await request(ops + "/content", 401);
    const content = await request(
      ops + "/content?kind=posts&username=creator",
      200,
      { admin: true },
    );
    assert.equal(content.items.length, 1);
    assert.equal(content.items[0].title, "A product tip");
    const collections = await request(ops + "/content?kind=collections", 200, {
      admin: true,
    });
    assert.deepEqual(
      collections.items.map((item) => item.title),
      ["Public finds"],
    );
    await request(ops + "/content?kind=constructor", 400, { admin: true });
    const overview = await request(ops, 200, { admin: true });
    assert.equal(overview.counts.profileReports, 43);
    assert.equal(overview.counts.copyrightCases, 4);
    assert.equal(
      overview.flags.find((flag) => flag.key === "social_shorts").enabled,
      false,
    );
    const profiles = await request(ops + "/profiles", 200, { admin: true });
    assert.equal(profiles.cases.length, 40);
    assert.equal(
      (
        await request(ops + `/profiles?after=${profiles.next}`, 200, {
          admin: true,
        })
      ).cases.length,
      3,
    );
    await request(ops + `/profiles/${profiles.cases[0].id}`, 204, {
      method: "PATCH",
      body: { note: "Reviewed profile evidence." },
      admin: true,
    });

    const signals = await request(ops + "/commission-signals", 200, {
      admin: true,
    });
    assert.equal(signals.signals.length, 3);
    const signal = signals.signals.find(
      (row) => row.signal === "creator_party_to_order",
    );
    await request(ops + "/commission-signals/review", 204, {
      method: "POST",
      body: { ...signal, note: "Referred to affiliate reviewer." },
      admin: true,
    });
    assert.equal(
      (await request(ops + "/commission-signals", 200, { admin: true })).signals
        .length,
      2,
    );
    const generator = ops + "/listing-generator";
    await request(generator, 401);
    await request(generator, 401, { method: "POST", body: {} });
    await database.exec(`
      ALTER TABLE users ADD COLUMN banned boolean NOT NULL DEFAULT false;
      ALTER TABLE social_posts ALTER COLUMN id SET NOT NULL;
      ALTER TABLE social_posts ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (START WITH 3);
      ALTER TABLE social_posts ADD COLUMN listing_id integer,
        ADD COLUMN generated_listing boolean NOT NULL DEFAULT false;
      CREATE UNIQUE INDEX ON social_posts(listing_id) WHERE generated_listing;
      CREATE TABLE listings(id integer PRIMARY KEY, title text, status text, seller_email text,
        quantity integer, category text, subcategory text, price numeric, currency text,
        image text, public_url_token text, public_id text, created_at timestamptz DEFAULT now());
      INSERT INTO listings(id,title,status,seller_email,quantity,category) VALUES
        (1,'Lamp','active','seller@example.invalid',1,'home'),
        (2,'Sold lamp','sold','seller@example.invalid',1,'home'),
        (3,'Out of stock','active','seller@example.invalid',0,'home'),
        (4,'Hidden listing','active','seller@example.invalid',1,'hidden'),
        (5,'Table','active','seller@example.invalid',2,'home');
      INSERT INTO site_settings(key,value) VALUES ('category_visible_hidden','false');
    `);
    const { drafts } = await request(generator, 200, { admin: true });
    assert.deepEqual(drafts.map(draft => draft.id), [5, 1]);
    assert.equal(drafts[1].product.title, "Lamp");
    const publish = (body, status = 200) => request(generator, status, { admin: true, method: "POST", body });
    const batch = { username: "creator", drafts: [{ id: 1, body: "Edited spotlight" }, { id: 5, body: "Table" }] };
    await publish(batch, 409);
    await database.exec("UPDATE site_settings SET value='true' WHERE key IN ('feature_social','feature_social_feed')");
    await publish({ ...batch, username: "missing" }, 400);
    await database.exec("UPDATE listings SET quantity=0 WHERE id=5");
    assert.deepEqual(await publish(batch), { published: [1], skipped: 1 });
    assert.deepEqual(await publish(batch), { published: [], skipped: 2 });
    assert.deepEqual((await request(generator, 200, { admin: true })).drafts, []);
    assert.deepEqual((await database.query("SELECT author_id, body FROM social_posts WHERE generated_listing")).rows, [
      { author_id: "owner", body: "Edited spotlight" },
    ]);

    await database.exec(`
      ALTER TABLE users ADD COLUMN username text;
      ALTER TABLE social_profiles ADD COLUMN display_name text;
      ALTER TABLE social_profiles ADD UNIQUE (username);
      INSERT INTO users(id,email,username) VALUES
        ('first-shop','private@example.invalid','dealz.prices'),
        ('second-shop','other@example.invalid','other_shop');
    `);
    await fixture.ensureSocialHandle("first-shop");
    await fixture.ensureSocialHandle("first-shop");
    assert.deepEqual((await database.query("SELECT username, display_name FROM social_profiles WHERE user_id='first-shop'")).rows, [
      { username: "dealz.prices", display_name: "dealz.prices" },
    ]);
    await assert.rejects(globalThis.socialOpsFixtureDb.transaction(tx =>
      fixture.reserveAccountHandle(tx, "other@example.invalid", "dealz.prices")), /already taken/);
    await globalThis.socialOpsFixtureDb.transaction(async tx => {
      await fixture.reserveAccountHandle(tx, "private@example.invalid", "dealz-prices");
      await fixture.syncExistingSocialHandle(tx, "private@example.invalid", "dealz-prices");
    });
    assert.deepEqual((await database.query("SELECT username, display_name FROM social_profiles WHERE user_id='first-shop'")).rows, [
      { username: "dealz-prices", display_name: "dealz.prices" },
    ]);

    const connection = globalThis.socialOpsFixtureDb;
    await connection.execute(fixture.shortMigrations.find(([name]) => name === "social_short_referrals")[1]);
    await database.exec(`
      INSERT INTO social_short_referrals (buyer_email, listing_id, short_id, affiliate_code, clicked_at) VALUES
        ('buyer@example.invalid', 1, '00000000-0000-0000-0000-000000000001', 'previous', '2026-11-01'),
        ('buyer@example.invalid', 1, '00000000-0000-0000-0000-000000000002', 'tagged', '2026-11-20'),
        ('buyer@example.invalid', 1, '00000000-0000-0000-0000-000000000003', 'after_checkout', '2026-11-25'),
        ('buyer@example.invalid', 2, '00000000-0000-0000-0000-000000000004', 'expired', '2026-10-01');
    `);
    const checkoutCreated = Date.parse("2026-11-23T00:00:00Z") / 1000;
    const lookup = async (email, listingId) =>
      (await connection.execute(fixture.shortReferralForCheckout(email, listingId, checkoutCreated))).rows;
    assert.deepEqual(await lookup("Buyer@example.invalid", 1), [
      { short_id: "00000000-0000-0000-0000-000000000002", affiliate_code: "tagged" },
    ]);
    assert.deepEqual(await lookup("buyer@example.invalid", 2), []);
    assert.deepEqual(await lookup("other@example.invalid", 1), []);

    const usage = await request(ops + "/media", 200, { admin: true });
    assert.deepEqual(usage.storage, { minutes: 135, limit: 1000, videos: 230 });
    assert.equal(usage.deliveryMinutes, 84);
    assert.ok(!JSON.stringify(usage).includes("fixture-"));
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    delete globalThis.socialOpsFixtureDb;
    if (server) await new Promise((resolve) => server.close(resolve));
    await database.close();
    await rm(directory, { recursive: true, force: true });
  }
});
