const PRUNA_API_URL = "https://api.pruna.ai/v1";

export async function GET(request: Request) {
  const apiKey = process.env.PRUNA_API_KEY;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!apiKey) return Response.json({ error: "PRUNA_API_KEY is not configured." }, { status: 500 });
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) return Response.json({ error: "Invalid prediction id." }, { status: 400 });

  try {
    const response = await fetch(`${PRUNA_API_URL}/predictions/status/${id}`, {
      headers: { apikey: apiKey },
    });
    const body = await response.json() as {
      status?: string;
      generation_url?: string;
      error?: unknown;
      message?: unknown;
    };
    if (!response.ok) {
      return Response.json(
        { error: body.error ?? body.message ?? "Status request failed." },
        { status: response.status },
      );
    }
    return Response.json(
      {
        status: body.status,
        ready: body.status === "succeeded" && Boolean(body.generation_url),
        error: body.error ?? (body.status === "failed" ? body.message : null),
      },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (cause) {
    return Response.json(
      { error: cause instanceof Error ? cause.message : "Status request failed." },
      { status: 502 },
    );
  }
}
