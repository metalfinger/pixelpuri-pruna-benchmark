const PRUNA_API_URL = "https://api.pruna.ai/v1";

export async function GET(request: Request) {
  const apiKey = process.env.PRUNA_API_KEY;
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!apiKey) return Response.json({ error: "PRUNA_API_KEY is not configured." }, { status: 500 });
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(id)) return Response.json({ error: "Invalid prediction id." }, { status: 400 });
  try {
    const statusResponse = await fetch(`${PRUNA_API_URL}/predictions/status/${id}`, { headers: { apikey: apiKey } });
    const status = await statusResponse.json() as { status?: string; generation_url?: string; error?: unknown };
    if (!statusResponse.ok || status.status !== "succeeded" || !status.generation_url) return Response.json({ error: status.error ?? "Video is not ready." }, { status: 409 });
    const fileResponse = await fetch(new URL(status.generation_url, PRUNA_API_URL), { headers: { apikey: apiKey } });
    if (!fileResponse.ok || !fileResponse.body) return Response.json({ error: `Video download failed (${fileResponse.status}).` }, { status: 502 });
    return new Response(fileResponse.body, { headers: { "Content-Type": fileResponse.headers.get("Content-Type") || "video/mp4", "Cache-Control": "no-store" } });
  } catch (cause) {
    return Response.json({ error: cause instanceof Error ? cause.message : "Video download failed." }, { status: 502 });
  }
}
