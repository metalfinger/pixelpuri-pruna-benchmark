const PRUNA_API_URL = "https://api.pruna.ai/v1";

const VIDEO_CONFIGS = {
  "p-video": (prompt: string, image?: string) => ({ prompt, duration: 5, resolution: "720p", draft: true, aspect_ratio: "16:9", ...(image ? { image } : {}) }),
  "wan-t2v": (prompt: string, _image?: string) => ({ prompt, num_frames: 81, resolution: "480p", aspect_ratio: "16:9", frames_per_second: 16, go_fast: true, interpolate_output: true }),
  "vace": (prompt: string, image?: string) => ({ prompt, size: "832*480", frame_num: 81, speed_mode: "Extra Juiced 🚀 (even more speed)", sample_steps: 30, seed: 42, ...(image ? { src_ref_images: [image] } : {}) }),
  // PixelPuri loops use the approved still for both endpoints.
  "wan-i2v": (prompt: string, image?: string) => ({ prompt, image, last_image: image, num_frames: 81, resolution: "480p", frames_per_second: 16, go_fast: true, interpolate_output: false }),
} as const;

type VideoModel = keyof typeof VIDEO_CONFIGS;

export async function POST(request: Request) {
  const apiKey = process.env.PRUNA_API_KEY;
  if (!apiKey) return Response.json({ error: "PRUNA_API_KEY is not configured." }, { status: 500 });

  try {
    const form = await request.formData();
    const modelValue = form.get("model");
    const promptValue = form.get("prompt");
    const source = form.get("image");
    if (typeof modelValue !== "string" || !(modelValue in VIDEO_CONFIGS)) return Response.json({ error: "Unknown video model." }, { status: 400 });
    if (typeof promptValue !== "string" || !promptValue.trim()) return Response.json({ error: "A video prompt is required." }, { status: 400 });
    const model = modelValue as VideoModel;
    const sourceFile = source instanceof File && source.size ? source : null;
    if (model === "wan-i2v" && !sourceFile) return Response.json({ error: "Wan Image-to-Video requires a source image." }, { status: 400 });

    let uploadedUrl: string | undefined;
    if (sourceFile) {
      if (!sourceFile.type.startsWith("image/")) return Response.json({ error: "The source must be an image." }, { status: 400 });
      const uploadForm = new FormData();
      uploadForm.append("content", sourceFile, sourceFile.name || "video-source.jpg");
      const uploadResponse = await fetch(`${PRUNA_API_URL}/files`, { method: "POST", headers: { apikey: apiKey }, body: uploadForm });
      const uploadBody = await uploadResponse.json() as { urls?: { get?: string }; error?: unknown; message?: unknown };
      if (!uploadResponse.ok || !uploadBody.urls?.get) return Response.json({ error: "Pruna image upload failed.", detail: uploadBody.error ?? uploadBody.message }, { status: uploadResponse.status || 502 });
      uploadedUrl = uploadBody.urls.get;
    }

    const submittedAt = performance.now();
    const predictionResponse = await fetch(`${PRUNA_API_URL}/predictions`, {
      method: "POST",
      headers: { apikey: apiKey, Model: model, "Content-Type": "application/json" },
      body: JSON.stringify({ input: VIDEO_CONFIGS[model](promptValue.trim(), uploadedUrl) }),
    });
    const prediction = await predictionResponse.json() as { id?: string; get_url?: string; error?: unknown; message?: unknown };
    if (!predictionResponse.ok || !prediction.id) return Response.json({ error: "Pruna video submission failed.", detail: prediction.error ?? prediction.message }, { status: predictionResponse.status || 502 });
    return Response.json({ id: prediction.id, model, submissionMs: performance.now() - submittedAt }, { status: 202, headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    return Response.json({ error: cause instanceof Error ? cause.message : "Pruna video request failed." }, { status: 502 });
  }
}
