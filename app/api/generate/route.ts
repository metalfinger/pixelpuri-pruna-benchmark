const PRUNA_API_URL = "https://api.pruna.ai/v1/predictions";

export async function POST(request: Request) {
  const apiKey = process.env.PRUNA_API_KEY;
  if (!apiKey) {
    return Response.json(
      { error: "PRUNA_API_KEY is not configured on the server." },
      { status: 500 },
    );
  }

  let prompt = "";
  try {
    const body = (await request.json()) as { prompt?: unknown };
    prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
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
    const generationResponse = await fetch(PRUNA_API_URL, {
      method: "POST",
      headers: {
        apikey: apiKey,
        Model: "p-image",
        "Try-Sync": "true",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        input: { prompt, aspect_ratio: "1:1", seed: 42 },
      }),
    });

    const generationBody = (await generationResponse.json()) as {
      status?: string;
      generation_url?: string;
      error?: unknown;
      message?: unknown;
    };
    const generationReadyMs = performance.now() - totalStart;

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
      },
    });
  } catch (cause) {
    return Response.json(
      { error: cause instanceof Error ? cause.message : "Pruna request failed." },
      { status: 502 },
    );
  }
}
