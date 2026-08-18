# PixelPuri × Pruna benchmark

Live app: https://pruna-image-benchmark.hirenk.chatgpt.site/

This is a small Cloudflare/Vinext benchmark and workflow UI for testing Pruna image and video models against PixelPuri's photo-to-sprite flow. It records completed and failed runs in D1 and stores generated assets in R2.

## PixelPuri workflow

1. The app automatically supplies the locked PixelPuri style reference from `public/pixelpuri-style-reference.png`.
2. The operator uploads one or more photos of the user.
3. P-Image Edit receives the **user photo first** and the locked style reference second. This ordering is intentional: live testing showed P-Image prioritizes the first input's identity.
4. Qwen Image Edit Plus receives only the user photo; its API takes `image: [url]`.
5. Generated sprites remain visible in the in-session gallery. Selecting a result makes it the video source.
6. P-Video and Wan I2V submit that selected source as both start and end image (`last_frame_image` / `last_image`) for a loop-oriented animation. VACE offers character-reference animation; Wan T2V is prompt-only.

See [docs/pruna-pixelpuri-workflow.md](docs/pruna-pixelpuri-workflow.md) for the API contracts, observed failures, verification history, persistence, and remaining work.

## Local development

```powershell
npm ci
$env:PRUNA_API_KEY = "your-rotated-key"
npm run dev
```

Open `http://localhost:5174`. Local generation also needs D1/R2 bindings if you want run persistence; the public deployment has those bindings already. Never commit API keys.

## Validation

On Windows, the direct Vite command is the reliable production build path:

```powershell
node_modules\.bin\vite.cmd build
node --test tests\rendered-html.test.mjs
```

