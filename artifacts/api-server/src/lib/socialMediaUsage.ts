import { shortStreamConfigIssues, stream } from "./shortStream.js";

type Storage = {
  totalStorageMinutes?: number;
  totalStorageMinutesLimit?: number;
  videoCount?: number;
};
type DeliveryResponse = {
  errors?: unknown[];
  data?: {
    viewer?: {
      accounts?: {
        streamMinutesViewedAdaptiveGroups?: {
          sum?: { minutesViewed?: number };
        }[];
      }[];
    };
  };
};
type Usage = {
  observedAt: string;
  from: string;
  to: string;
  storage: { minutes: number; limit: number | null; videos: number } | null;
  deliveryMinutes: number | null;
  configured: boolean;
  analyticsConfigured: boolean;
};

let summary: { expires: number; pending: Promise<Usage> } | undefined;

async function fetchUsage(): Promise<Usage> {
  const now = new Date();
  const from = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 7),
  )
    .toISOString()
    .slice(0, 10);
  const to = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  )
    .toISOString()
    .slice(0, 10);
  const account = (process.env.CLOUDFLARE_STREAM_ACCOUNT_ID ?? "").trim();
  const issues = shortStreamConfigIssues();
  const configured = issues.length === 0;
  const storageConfigured = !issues.includes("CLOUDFLARE_STREAM_ACCOUNT_ID") &&
    !issues.includes("CLOUDFLARE_STREAM_API_TOKEN");
  const token =
    process.env.CLOUDFLARE_STREAM_ANALYTICS_TOKEN?.trim() ||
    process.env.CLOUDFLARE_STREAM_API_TOKEN?.trim();
  const analyticsConfigured = /^[a-f0-9]{32}$/.test(account) && Boolean(token);
  const checks = await Promise.allSettled([
    storageConfigured ? stream<Storage>("/storage-usage") : null,
    analyticsConfigured
      ? (async () => {
          const response = await fetch(
            "https://api.cloudflare.com/client/v4/graphql",
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
              },
              signal: AbortSignal.timeout(6500),
              body: JSON.stringify({
                variables: { account, start: from, end: to },
                query: `
          query StreamDelivery($account: string!, $start: Date!, $end: Date!) {
            viewer { accounts(filter:{accountTag:$account}) {
              streamMinutesViewedAdaptiveGroups(limit:1, filter:{date_geq:$start,date_lt:$end}) {
                sum { minutesViewed }
              }
            } }
          }`,
              }),
            },
          );
          if (!response.ok) return null;
          const result = (await response.json()) as DeliveryResponse;
          const rows =
            result.data?.viewer?.accounts?.[0]
              ?.streamMinutesViewedAdaptiveGroups;
          if (result.errors?.length || !rows) return null;
          const value = rows[0]?.sum?.minutesViewed ?? 0;
          return Number.isFinite(value) ? value : null;
        })()
      : null,
  ]);
  const storage = checks[0].status === "fulfilled" ? checks[0].value : null;
  const minutes = storage?.totalStorageMinutes,
    videos = storage?.videoCount;
  return {
    observedAt: now.toISOString(),
    from,
    to,
    configured,
    analyticsConfigured,
    storage:
      typeof minutes === "number" && typeof videos === "number"
        ? { minutes, videos, limit: storage?.totalStorageMinutesLimit ?? null }
        : null,
    deliveryMinutes: checks[1].status === "fulfilled" ? checks[1].value : null,
  };
}

export function socialMediaUsage() {
  if (!summary || summary.expires <= Date.now()) {
    summary = { expires: Date.now() + 120_000, pending: fetchUsage() };
  }
  return summary.pending;
}
