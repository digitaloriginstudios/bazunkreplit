import { logger } from "./logger.js";
import { shortPlayback } from "./shortStream.js";

export type ShortScreeningResult = "clear" | "flagged" | "unavailable";
const sampleFractions = [0.05, 0.25, 0.5, 0.75, 0.95];
const maxFrameBytes = 512_000;

async function getFrame(thumbnail: string, time: number) {
  const url = new URL(thumbnail);
  url.searchParams.set("height", "256");
  url.searchParams.set("time", `${time.toFixed(3)}s`);
  const response = await fetch(url, { signal: AbortSignal.timeout(7_000), redirect: "error" });
  if (!response.ok || response.headers.get("content-type")?.split(";")[0] !== "image/jpeg" || !response.body)
    throw new Error("Screening frame unavailable");

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxFrameBytes) throw new Error("Screening frame exceeded size limit");
      chunks.push(Buffer.from(value));
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  if (!bytes) throw new Error("Screening frame was empty");
  return Buffer.concat(chunks);
}

export const shortScreeningEnabled = () =>
  process.env.BAZUNK_SHORTS_EXTERNAL_MODERATION === "openai-approved" &&
  Boolean(process.env.OPENAI_API_KEY?.trim());

export async function moderateShortFrames(description: string, frames: Buffer[]): Promise<ShortScreeningResult> {
  if (!shortScreeningEnabled()) return "unavailable";
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  try {
    const response = await fetch("https://api.openai.com/v1/moderations", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: "omni-moderation-latest", input: [{ type: "text", text: description }, ...frames.map((frame) => ({ type: "image_url", image_url: { url: `data:image/jpeg;base64,${frame.toString("base64")}` } }))] }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      logger.warn({ status: response.status }, "Short screening provider rejected the request");
      return "unavailable";
    }
    const { results } = await response.json() as { results?: { flagged?: boolean }[] };
    if (!Array.isArray(results) || results.length !== 1 || typeof results[0]?.flagged !== "boolean") {
      logger.warn("Short screening provider returned an invalid result");
      return "unavailable";
    }
    return results[0].flagged ? "flagged" : "clear";
  } catch {
    logger.warn("Short screening provider or frame retrieval was unavailable");
    return "unavailable";
  }
}

export async function screenShort(uid: string, duration: number, description: string): Promise<ShortScreeningResult> {
  if (!shortScreeningEnabled()) return "unavailable";
  try {
    const { thumbnail } = await shortPlayback(uid);
    return await moderateShortFrames(description, await Promise.all(sampleFractions.map((fraction) => getFrame(thumbnail, duration * fraction))));
  } catch {
    logger.warn("Short screening provider or frame retrieval was unavailable");
    return "unavailable";
  }
}
