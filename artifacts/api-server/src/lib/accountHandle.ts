import { db } from "@workspace/db";
import { sql } from "drizzle-orm";

export const accountHandlePattern = /^[a-z0-9._-]{3,30}$/i;
export const accountHandleHelp = "Use 3–30 letters, numbers, dots, underscores or hyphens.";

export function normalizeAccountHandle(input: string) {
  return input.trim().replace(/^@/, "").toLowerCase();
}

export class AccountHandleUnavailable extends Error {}

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export async function reserveAccountHandle(tx: Transaction, email: string, username: string) {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${"account-handle:" + username}, 0))`);
  const { rows } = await tx.execute(sql`
    SELECT 1 FROM users WHERE lower(username) = ${username} AND lower(email) <> ${email}
    UNION ALL
    SELECT 1 FROM social_profiles p JOIN users u ON u.id = p.user_id
    WHERE p.username = ${username} AND lower(u.email) <> ${email}
    LIMIT 1`);
  if (rows.length) throw new AccountHandleUnavailable("That username is already taken.");
}

export async function syncExistingSocialHandle(tx: Transaction, email: string, username: string) {
  await tx.execute(sql`
    UPDATE social_profiles p SET username = ${username}
    FROM users u WHERE u.id = p.user_id AND lower(u.email) = ${email}
    AND p.username IS DISTINCT FROM ${username}`);
}

export async function ensureSocialHandle(userId: string) {
  // Lock the account row so a concurrent Dashboard rename cannot leave a
  // newly created Social profile on the previous handle.
  await db.execute(sql`
    INSERT INTO social_profiles (user_id, username, display_name)
    SELECT u.id, lower(u.username), u.username FROM users u
    WHERE u.id = ${userId} AND NOT u.banned AND lower(u.username) ~ '^[a-z0-9._-]{3,30}$'
    FOR UPDATE OF u
    ON CONFLICT DO NOTHING
  `);
}

export function isAccountHandleConflict(error: unknown) {
  if (error instanceof AccountHandleUnavailable) return true;
  for (let current = error; current && typeof current === "object";) {
    if ("code" in current && current.code === "23505") return true;
    current = "cause" in current && current.cause !== current ? current.cause : null;
  }
  return false;
}
