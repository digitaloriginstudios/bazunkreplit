# Bazunk Shorts on Cloudflare Stream

Set these variables on the Bazunk API service.

| Variable | Value |
| --- | --- |
| `CLOUDFLARE_STREAM_ACCOUNT_ID` | Cloudflare account ID. |
| `CLOUDFLARE_STREAM_API_TOKEN` | Account-scoped Stream API token with read and edit access. |
| `CLOUDFLARE_STREAM_CUSTOMER_HOST` | Stream delivery hostname, for example `customer-example.cloudflarestream.com`. Supply the hostname without a scheme or path. |
| `CLOUDFLARE_STREAM_SIGNING_KEY_ID` | Optional Stream signing key ID. Set both signing key values to generate playback tokens locally. |
| `CLOUDFLARE_STREAM_SIGNING_KEY_BASE64` | Base64-encoded RSA private key in PEM format for the signing key. Keep this value secret. |

With the optional signing keys absent, the API uses Cloudflare's token endpoint. That endpoint is suitable for a limited rollout and counts against Cloudflare API limits. Locally signed playback tokens avoid a provider API call per open. Both flows issue tokens valid for five minutes.

In a test environment, enable **Bazunk Social** and **Bazunk Shorts and unboxings** under Feature Toggles. A member needs a Social profile to upload. The browser uploads directly to Stream. The API checks the encoded asset for portrait dimensions, duration, size when reported by Stream, and signed playback before publishing automatically. Existing subtitle tracks still play. The API service processes pending videos and retries source deletion after rejection or removal.

Upload a test Short and wait for it to publish. Sign in as another account, watch it, click a product and report it. Use **Bazunk Social → Shorts moderation** to review reports and remove videos. Check the report in moderation and the unique engagement counts in **My videos**. Test an unboxing with a delivered live Stripe order owned by the viewer. Test-mode, refunded and unpaid orders are ineligible. Shorts can tag up to five listings. Unboxing clips use the order for verification and do not accept self-assigned product tags.

The flags default to off. Validate signed playback, captions, upload CORS and moderation against the configured Stream account before enabling customer access.

## Screening and report response

The worker screens the description and five sampled frames through OpenAI Moderation before automatic publication. External screening is disabled by default. After the owner explicitly approves sharing these inputs with OpenAI, set `BAZUNK_SHORTS_EXTERNAL_MODERATION=openai-approved` and configure `OPENAI_API_KEY` on the API. Flagged videos and videos the service could not screen go to the existing review queue. Reviewers watch the whole video, including audio, before clearing it. Sampled frames and text cannot check every scene, spoken audio, or copyright ownership.

Rehearse in staging with an owner, a separate reporter and an admin. Upload a harmless clip, confirm automatic publication, report it from the second account, and verify the report at **Bazunk Social → Shorts moderation**. Preview the clip, remove it, check that the report leaves the queue and that its public playback link stops working. Repeat with another clip and dismiss the report to verify that the video stays available. Use a clearly labelled test case if rehearsing copyright intake. Check that the worker eventually deletes the source of the removed video.

## R2 MP4 provider

Select R2 by setting these variables on the **Bazunk API** Render service. Keep the bucket private. Use a dedicated Standard-storage bucket and an **Object Read & Write** R2 credential scoped to that bucket.

| Variable | Value |
| --- | --- |
| `SHORTS_VIDEO_PROVIDER` | `r2` |
| `SHORTS_R2_ENDPOINT` | Account S3 API endpoint, `https://<account-id>.r2.cloudflarestorage.com` |
| `SHORTS_R2_BUCKET` | Private bucket name, without slashes |
| `SHORTS_R2_ACCESS_KEY_ID` | R2 token's S3 Access Key ID |
| `SHORTS_R2_SECRET_ACCESS_KEY` | R2 token's S3 Secret Access Key |

Set this CORS policy on the R2 bucket. Add the exact origin of any separate staging storefront that will upload to this bucket.

```json
[
  {
    "AllowedOrigins": ["https://www.bazunk.com", "https://bazunk.com"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["Content-Type", "If-None-Match", "Range"],
    "ExposeHeaders": ["ETag", "Content-Range"],
    "MaxAgeSeconds": 3600
  }
]
```

Uploads are write-once via 10-minute signed URLs. The worker validates the original MP4 using FFprobe and uses FFmpeg for five screening frames. It accepts vertical H.264 MP4 (8-bit 4:2:0, optional AAC), up to 90 seconds and 20 MB, with neither dimension above 1920 pixels. Viewing uses five-minute signed MP4 URLs. This path does not transcode or generate adaptive renditions. Cloudflare Stream videos continue using Stream with their existing credentials.

New and retained R2 reservations count against an 8 GB application limit until cleanup. The bucket should only be used for Shorts. Monitor actual R2 storage and request use in Cloudflare because the application limit tracks its own database reservations, including pending uploads, and does not cover other objects or out-of-band changes. No public domain, Workers subscription or event notification is needed.
