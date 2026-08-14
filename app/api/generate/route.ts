const PRUNA_API_URL = "https://api.pruna.ai/v1/predictions";

const MODEL_CONFIGS = {
  "p-image": {
    header: "p-image",
    input: (prompt: string) => ({ prompt, aspect_ratio: "1:1", seed: 42 }),
  },
  "p-image-ideogram": {
    header: "p-image-ideogram",
    input: (prompt: string) => ({
      prompt,
      aspect_ratio: "1:1",
      thinking: "very low",
      image_size: "1K",
      prompt_upsampling: false,
    }),
  },
  "flux-2-klein-4b": {
    header: "flux-2-klein-4b",
    input: (prompt: string) => ({ prompt, aspect_ratio: "1:1" }),
  },
  "qwen-image-fast": {
    header: "qwen-image-fast",
    input: (prompt: string) => ({ prompt, aspect_ratio: "1:1" }),
  },
  "wan-image-small": {
    header: "wan-image-small",
    input: (prompt: string) => ({
      prompt,
      aspect_ratio: "1:1",
      juiced: true,
      output_format: "jpg",
      output_quality: 80,
    }),
  },
  "z-image-turbo": {
    header: "z-image-turbo",
    input: (prompt: string) => ({
      prompt,
      width: 1024,
      height: 1024,
      num_inference_steps: 8,
      guidance_scale: 0,
      go_fast: true,
      output_format: "jpg",
      output_quality: 80,
    }),
  },
  "qwen-image": {
    header: "qwen-image",
    input: (prompt: string) => ({ prompt, aspect_ratio: "1:1" }),
  },
  "flux-dev": {
    header: "flux-dev",
    input: (prompt: string) => ({
      prompt,
      speed_mode: "Juiced 🔥 (default)",
      num_inference_steps: 28,
      guidance: 3.5,
      seed: 42,
      aspect_ratio: "1:1",
      image_size: 1024,
      output_format: "jpg",
      output_quality: 80,
    }),
  },
} as const;

type ModelKey = keyof typeof MODEL_CONFIGS;

export async function POST(request: Request) {
  const apiKey = process.env.PRUNA_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: "PRUNA_API_KEY is not configured on the server." },
      { status: 500 },
    );
  }

  let prompt = "";
  let model: ModelKey = "p-image";
  try {
    const body = (await request.json()) as { prompt?: unknown; model?: unknown };
    prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (typeof body.model !== "string" || !(body.model in MODEL_CONFIGS)) {
      return Response.json({ error: "Unknown Pruna model." }, { status: 400 });
    }
    model = body.model as ModelKey;
  } catch {
    return Response.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!prompt || prompt.length > 4000) {
    return Response.json(
      { error: "Prompt must contain between 1 and 4,000 characters." },
      { status: 400 },
    );
  }

  const totalStart = performance.now();

  try {
    const config = MODEL_CONFIGS[model];
    const useAsync = model === "wan-image-small";
    const generationResponse = await fetch(PRUNA_API_URL, {
      method: "POST",
      headers: {
        apikey: apiKey,
        Model: config.header,
        ...(useAsync ? {} : { "Try-Sync": "true" }),
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ input: config.input(prompt) }),
    });

    const generationBody = (await generationResponse.json()) as {
      status?: string;
      generation_url?: string;
      id?: string;
      get_url?: string;
      error?: unknown;
      message?: unknown;
    };
    const generationReadyMs = performance.now() - totalStart;

    if (generationResponse.ok && generationBody.id) {
      return Response.json(
        { id: generationBody.id, submissionMs: generationReadyMs },
        { status: 202, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (
      !generationResponse.ok ||
      generationBody.status !== "succeeded" ||
      !generationBody.generation_url
    ) {
      return Response.json(
        {
          error: "Pruna did not return a completed image.",
          detail: generationBody.error ?? generationBody.message ?? generationBody.status,
        },
        { status: generationResponse.status || 502 },
      );
    }

    const imageUrl = new URL(generationBody.generation_url, PRUNA_API_URL);
    const downloadStart = performance.now();
    const imageResponse = await fetch(imageUrl, {
      headers: { apikey: apiKey },
    });
    const imageBytes = await imageResponse.arrayBuffer();
    const prunaDownloadMs = performance.now() - downloadStart;
    const serverEndToEndMs = performance.now() - totalStart;

    if (!imageResponse.ok) {
      return Response.json(
        { error: `Pruna image download failed (${imageResponse.status}).` },
        { status: 502 },
      );
    }

    return new Response(imageBytes, {
      headers: {
        "Content-Type": imageResponse.headers.get("Content-Type") || "image/jpeg",
        "Cache-Control": "no-store",
        "X-Generation-Ready-Ms": generationReadyMs.toFixed(1),
        "X-Pruna-Download-Ms": prunaDownloadMs.toFixed(1),
        "X-Server-End-To-End-Ms": serverEndToEndMs.toFixed(1),
        "X-Pruna-Model": model,
      },
    });
  } catch (cause) {
    return Response.json(
      { error: cause instanceof Error ? cause.message : "Pruna request failed." },
      { status: 502 },
    );
  }
}
