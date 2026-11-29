import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { AwsClient } from "aws4fetch";
import ffmpeg from "@ffmpeg-installer/ffmpeg";
import ffprobe from "@ffprobe-installer/ffprobe";
import { logger } from "./logger.js";
import { moderateShortFrames, shortScreeningEnabled } from "./shortScreening.js";

export const r2ShortMaxBytes = 20_000_000;
export const r2ShortQuota = 8_000_000_000;
export const r2UploadSeconds = 600;
export const r2Selected = () => process.env.SHORTS_VIDEO_PROVIDER === "r2";
const exec = promisify(execFile);

function config() {
  return {
    endpoint: process.env.SHORTS_R2_ENDPOINT?.trim().replace(/\/$/, "") ?? "",
    bucket: process.env.SHORTS_R2_BUCKET?.trim() ?? "",
    accessKeyId: process.env.SHORTS_R2_ACCESS_KEY_ID?.trim() ?? "",
    secretAccessKey: process.env.SHORTS_R2_SECRET_ACCESS_KEY?.trim() ?? "",
  };
}

export function r2ShortConfigIssues() {
  const { endpoint, bucket, accessKeyId, secretAccessKey } = config();
  const issues = [];
  if (!/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com$/.test(endpoint)) issues.push("SHORTS_R2_ENDPOINT");
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket)) issues.push("SHORTS_R2_BUCKET");
  if (!accessKeyId) issues.push("SHORTS_R2_ACCESS_KEY_ID");
  if (!secretAccessKey) issues.push("SHORTS_R2_SECRET_ACCESS_KEY");
  return issues;
}

function object(id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id) || r2ShortConfigIssues().length)
    throw new Error("R2 Shorts configuration unavailable");
  const { endpoint, bucket, accessKeyId, secretAccessKey } = config();
  const client = new AwsClient({ accessKeyId, secretAccessKey, service: "s3", region: "auto", retries: 0 });
  return { client, url: new URL(`${endpoint}/${bucket}/shorts/${id}.mp4`) };
}

async function sign(id: string, method: "GET" | "PUT", seconds: number, headers?: Record<string, string>) {
  const { client, url } = object(id);
  url.searchParams.set("X-Amz-Expires", String(seconds));
  return (await client.sign(url, { method, headers, aws: { signQuery: true, allHeaders: true } })).url;
}

export async function reserveR2Short(id: string, bytes: number) {
  const uploadHeaders = { "Content-Type": "video/mp4", "If-None-Match": "*" };
  const uploadUrl = await sign(id, "PUT", r2UploadSeconds, { ...uploadHeaders, "Content-Length": String(bytes) });
  return { uploadUrl, uploadMethod: "PUT", uploadHeaders };
}

export async function r2ShortPlayback(id: string) {
  const mp4 = await sign(id, "GET", 300);
  return { player: "", manifest: mp4, thumbnail: "", mp4, expiresAt: Date.now() + 300_000 };
}

export async function deleteR2Short(id: string) {
  const { client, url } = object(id);
  const result = await client.fetch(url, { method: "DELETE", redirect: "error", signal: AbortSignal.timeout(8000) });
  if (!result.ok && result.status !== 404) throw new Error("Could not delete R2 Short");
}

type Probe = { format?: { duration?: string }; streams?: {
  codec_type?: string; codec_name?: string; pix_fmt?: string; width?: number; height?: number; duration?: string; avg_frame_rate?: string;
  tags?: { rotate?: string }; side_data_list?: { rotation?: number }[];
}[] };

export async function inspectR2Short(id: string, expected: number, description: string) {
  const { client, url } = object(id);
  const response = await client.fetch(url, { redirect: "error", signal: AbortSignal.timeout(12_000) });
  if (response.status === 404) return { state: "pending" } as const;
  if (!response.ok || !response.body) throw new Error("Could not read R2 Short");
  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > expected || size > r2ShortMaxBytes) return { state: "invalid" } as const;
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const data = Buffer.concat(chunks, size);
  if (size !== expected || data.toString("ascii", 4, 8) !== "ftyp") return { state: "invalid" } as const;
  const directory = await mkdtemp(join(tmpdir(), "bazunk-short-"));
  const file = join(directory, "video.mp4");
  try {
    await writeFile(file, data);
    let probe: Probe;
    try {
      const { stdout } = await exec(ffprobe.path, ["-v", "error", "-max_alloc", "33554432", "-format_whitelist", "mov", "-protocol_whitelist", "file", "-show_streams", "-show_format", "-of", "json", file], { timeout: 8000, maxBuffer: 128_000, env: {} });
      probe = JSON.parse(stdout);
    } catch {
      return { state: "invalid" } as const;
    }
    const videos = probe.streams?.filter((stream) => stream.codec_type === "video") ?? [];
    const video = videos[0];
    const audio = probe.streams?.filter((stream) => stream.codec_type === "audio") ?? [];
    const duration = Number(probe.format?.duration);
    const rotate = Number(video?.side_data_list?.find((entry) => entry.rotation !== undefined)?.rotation ?? video?.tags?.rotate ?? 0);
    const width = video?.width ?? 0;
    const height = video?.height ?? 0;
    const portrait = Math.abs(rotate % 180) === 90 ? width > height : height > width;
    if (videos.length !== 1 || video.codec_name !== "h264" || video.pix_fmt !== "yuv420p" ||
        audio.length > 1 || audio.some((stream) => stream.codec_name !== "aac") ||
        width < 1 || height < 1 || width > 1920 || height > 1920 || !portrait ||
        !Number.isFinite(duration) || duration <= 0 || duration > 90)
      return { state: "invalid" } as const;
    if (!shortScreeningEnabled()) {
      logger.warn({ id }, "R2 Short screening configuration unavailable");
      return { state: "ready", screening: "unavailable" } as const;
    }
    try {
      const frames = [];
      const [numerator, denominator] = (video.avg_frame_rate ?? "").split("/").map(Number);
      const fps = numerator / denominator;
      const videoDuration = Math.min(duration, Number(video.duration) || duration);
      const lastSample = Math.max(0, videoDuration - (Number.isFinite(fps) && fps > 0 ? 1 / fps : 0.25));
      for (const fraction of [0.05, 0.25, 0.5, 0.75, 0.95]) {
        const time = Math.min(lastSample, videoDuration * fraction);
        const { stdout } = await exec(ffmpeg.path, ["-nostdin", "-v", "error", "-max_alloc", "33554432", "-threads", "1", "-protocol_whitelist", "file,pipe",
          "-format_whitelist", "mov", "-ss", time.toFixed(3), "-i", file, "-frames:v", "1",
          "-vf", "scale=256:-2", "-an", "-f", "image2pipe", "-c:v", "mjpeg", "-threads", "1", "pipe:1"],
          { timeout: 6500, maxBuffer: 512_000, encoding: "buffer", env: {} });
        if (!stdout.length) throw new Error("Missing screening frame");
        frames.push(stdout);
      }
      return { state: "ready", screening: await moderateShortFrames(description, frames) } as const;
    } catch {
      logger.warn({ id }, "R2 Short screening frame extraction was unavailable");
      return { state: "ready", screening: "unavailable" } as const;
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}
