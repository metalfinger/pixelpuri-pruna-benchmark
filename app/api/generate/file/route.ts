const PRUNA_API_URL = "https://api.pruna.ai/v1";

export async function GET(request: Request) {
  const apiKey = process.env.PRUNA_API_KEY;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!apiKey) return Response.json({ error: "PRUNA_API_KEY is not configured." }, { status: 500 });
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) return Response.json({ error: "Invalid prediction id." }, { status: 400 });

  try {
    const statusResponse = await fetch(`${PRUNA_API_URL}/predictions/status/${id}`, {
      headers: { apikey: apiKey },
    });
    const status = await statusResponse.json() as {
      status?: string;
      generation_url?: string;
      error?: unknown;
      message?: unknown;
    };
    if (!statusResponse.ok || status.status !== "succeeded" || !status.generation_url) {
      return Response.json(
        { error: status.error ?? status.message ?? "Image is not ready." },
        { status: statusResponse.ok ? 409 : statusResponse.status },
      );
    }

    const downloadStart = performance.now();
    const fileResponse = await fetch(new URL(status.generation_url, PRUNA_API_URL), {
      headers: { apikey: apiKey },
    });
    if (!fileResponse.ok || !fileResponse.body) {
      return Response.json({ error: `Image download failed (${fileResponse.status}).` }, { status: 502 });
    }
    return new Response(fileResponse.body, {
      headers: {
        "Content-Type": fileResponse.headers.get("Content-Type") || "image/jpeg",
        "Cache-Control": "no-store",
        "X-Pruna-Download-Ms": (performance.now() - downloadStart).toFixed(1),
      },
    });
  } catch (cause) {
    return Response.json(
      { error: cause instanceof Error ? cause.message : "Image download failed." },
      { status: 502 },
    );
  }
}
