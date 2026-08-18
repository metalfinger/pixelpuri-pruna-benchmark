---
title: PixelPuri × Pruna implementation record
date: 2026-08-18
status: deployed
---

# PixelPuri × Pruna implementation record

## Scope

The objective was a minimal, reusable PixelPuri workflow in the existing Pruna benchmark UI: user photo to square/centered sprite, model comparison, persistent outputs and timing, then image-to-video animation. The implementation lives in this repository and is deployed at https://pruna-image-benchmark.hirenk.chatgpt.site/.

## Code map

| Area | Source |
| --- | --- |
| PixelPuri workflow UI, prompt, upload, gallery and timing cards | `app/page.tsx` |
| Pruna multi-image and Qwen edit proxy | `app/api/edit/route.ts` |
| Pruna video submission proxy | `app/api/video/route.ts` |
| Async status/download proxies | `app/api/*/status/route.ts`, `app/api/*/file/route.ts` |
| Run logging, D1 metadata and R2 output storage | `app/api/runs/route.ts`, `app/api/run-image/route.ts`, `db/` |
| Locked style anchor | `public/pixelpuri-style-reference.png` |

## Verified request contracts

### P-Image Edit

```json
{
  "input": {
    "images": ["USER_PHOTO_URL", "PIXELPURI_STYLE_REFERENCE_URL"],
    "prompt": "...",
    "aspect_ratio": "3:4",
    "seed": 42
  }
}
```

The endpoint rejects `reference_image`; it is not a supported property. Real run inspection also established that P-Image copies identity predominantly from the first supplied image. The user image must therefore be first; style is enforced through the second reference plus prompt.

### Qwen Image Edit Plus

```json
{
  "input": {
    "image": ["USER_PHOTO_URL"],
    "prompt": "...",
    "aspect_ratio": "3:4",
    "go_fast": true,
    "output_format": "jpg",
    "output_quality": 95
  }
}
```

The key is singular `image`, but the value is an array. `image: "url"` and `images: ["url"]` both failed live validation.

### Loop-capable video models

| Model | Source handling |
| --- | --- |
| P-Video | `image` + the same `last_frame_image` |
| Wan I2V | `image` + the same `last_image` |
| VACE | `src_ref_images` supports character consistency but no locked last-frame field |
| Wan T2V | Prompt-only; does not use uploaded stills |
| P-Video Animate | Separate workflow: requires motion-source video plus subject image |

## Failures found and fixed

1. P-Image rejected `reference_image` with “additional properties forbidden.” Removed it.
2. Qwen first failed because a string was given where an image array was expected; a second attempt used the wrong plural key. The final contract is `image: [url]`.
3. P-Image returned the green-shirt style-reference person rather than the user because style was sent first. Reversed input ordering to user-first and rewrote the prompt to make the identity/style roles explicit.
4. Completed edit results were only shown in a transient preview. Added an in-session gallery; selecting a sprite loads it as the video source.
5. P-Video had image-to-video support but was not receiving its supported `last_frame_image`. Added it and exposed P-Video, Wan, VACE, and Wan T2V with capability-specific labels.
6. `localhost:5174` returns a missing `PRUNA_API_KEY` error until the user configures a local secret. The public deployment has the configured server secret and D1/R2 bindings.

## Persistence and timing

Each completed or failed generation records model, prompt, status, error, byte size, content type and browser/server timing values. Completed image/video bytes are stored in R2 and referenced by D1 run metadata. The UI measures browser end-to-end latency around its request; the server additionally returns Pruna-ready and download timing headers.

## Verification

The production build and rendered HTML test passed on the implementation revisions. A real P-Image output was retrieved from R2/D1 and visually inspected; it proved the reference-first identity failure and motivated the user-first revision.

## Commits and deployment

- `ad22083` — queue progress and direct video upload.
- `8c07656` — initial Qwen edit payload correction.
- `558781f` — remove unsupported P-Image `reference_image` field.
- `022967e` — correct Qwen `image: [url]` and retain sprite results.
- `b04db44` — user-first P-Image ordering and P-Video locked first/last frame.

The currently deployed public version was built from `b04db44`.

## Remaining work

- The original Gemini PixelPuri pipeline is not instrumented for reliable request-to-output timing yet. No historical Gemini timing number should be claimed until its caller captures it.
- P-Image behavior improved by input ordering but still needs a fresh user-photo A/B run to establish whether its identity fidelity is sufficient versus Gemini.
- The UI's selected-model processing is sequential, despite legacy “queue” wording. True parallel submission should be added only after model-specific rate/cost limits are decided.
- Local persistence requires configured D1/R2 development bindings in addition to `PRUNA_API_KEY`.

