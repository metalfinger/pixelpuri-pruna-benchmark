const PRUNA_API_URL = "https://api.pruna.ai/v1";

const EDIT_CONFIGS = {
  "p-image-edit": (images: string[], prompt: string) => ({ images, reference_image: "1", prompt, aspect_ratio: "3:4", seed: 42 }),
  "qwen-image-edit-plus": (image: string, prompt: string) => ({ images: [image], prompt, aspect_ratio: "3:4", go_fast: true, output_format: "jpg", output_quality: 95 }),
} as const;

type EditModel = keyof typeof EDIT_CONFIGS;

export async function POST(request: Request) {
  const apiKey = process.env.PRUNA_API_KEY;
  if (!apiKey) return Response.json({ error: "PRUNA_API_KEY is not configured." }, { status: 500 });
  const totalStart = performance.now();

  try {
    const form = await request.formData();
    const modelValue = form.get("model");
    const promptValue = form.get("prompt");
    const images = form.getAll("image").filter((value): value is File => value instanceof File && value.size > 0);
    if (typeof modelValue !== "string" || !(modelValue in EDIT_CONFIGS)) return Response.json({ error: "Unknown edit model." }, { status: 400 });
    if (typeof promptValue !== "string" || !promptValue.trim()) return Response.json({ error: "An edit prompt is required." }, { status: 400 });
    if (!images.length || images.length > 5 || images.some((image) => !image.type.startsWith("image/"))) return Response.json({ error: "Provide one to five source images." }, { status: 400 });
    const uploaded = await Promise.all(images.map(async (image) => {
      const uploadForm = new FormData(); uploadForm.append("content", image, image.name || "source.jpg");
      const response = await fetch(`${PRUNA_API_URL}/files`, { method: "POST", headers: { apikey: apiKey }, body: uploadForm });
      const body = await response.json() as { urls?: { get?: string }; error?: unknown; message?: unknown };
      if (!response.ok || !body.urls?.get) throw new Error(`Pruna image upload failed: ${String(body.error ?? body.message ?? response.status)}`);
      return body.urls.get;
    }));

    const generationStart = performance.now();
    const model = modelValue as EditModel;
    const generationResponse = await fetch(`${PRUNA_API_URL}/predictions`, {
      method: "POST",
      headers: { apikey: apiKey, Model: model, "Try-Sync": "true", "Content-Type": "application/json" },
      body: JSON.stringify({ input: model === "p-image-edit" ? EDIT_CONFIGS[model](uploaded, promptValue.trim()) : EDIT_CONFIGS[model](uploaded[0], promptValue.trim()) }),
    });
    const generationBody = await generationResponse.json() as { status?: string; generation_url?: string; error?: unknown; message?: unknown };
    const generationReadyMs = performance.now() - generationStart;
    if (!generationResponse.ok || generationBody.status !== "succeeded" || !generationBody.generation_url) {
      return Response.json({ error: "Pruna did not return a completed edit.", detail: generationBody.error ?? generationBody.message ?? generationBody.status }, { status: generationResponse.status || 502 });
    }

    const downloadStart = performance.now();
    const imageResponse = await fetch(new URL(generationBody.generation_url, PRUNA_API_URL), { headers: { apikey: apiKey } });
    const imageBytes = await imageResponse.arrayBuffer();
    const prunaDownloadMs = performance.now() - downloadStart;
    if (!imageResponse.ok) return Response.json({ error: `Pruna edit download failed (${imageResponse.status}).` }, { status: 502 });

    return new Response(imageBytes, {
      headers: {
        "Content-Type": imageResponse.headers.get("Content-Type") || "image/jpeg",
        "Cache-Control": "no-store",
        "X-Generation-Ready-Ms": generationReadyMs.toFixed(1),
        "X-Pruna-Download-Ms": prunaDownloadMs.toFixed(1),
        "X-Server-End-To-End-Ms": (performance.now() - totalStart).toFixed(1),
        "X-Pruna-Model": model,
      },
    });
  } catch (cause) {
    return Response.json({ error: cause instanceof Error ? cause.message : "Pruna edit request failed." }, { status: 502 });
  }
}
