import { eq } from "drizzle-orm";
import { getDb } from "../../../db";
import { generationRuns } from "../../../db/schema";

type StoredObject = {
  body: ReadableStream;
  httpMetadata?: { contentType?: string };
};

type R2Bucket = {
  get(key: string): Promise<StoredObject | null>;
};

export async function GET(request: Request) {
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!Number.isInteger(id) || id < 1) {
    return Response.json({ error: "Invalid run id." }, { status: 400 });
  }

  try {
    const db = await getDb();
    const [run] = await db
      .select({ imageKey: generationRuns.imageKey, contentType: generationRuns.contentType })
      .from(generationRuns)
      .where(eq(generationRuns.id, id))
      .limit(1);

    if (!run?.imageKey) return Response.json({ error: "This run has no saved image." }, { status: 404 });

    const { env } = await import("cloudflare:workers");
    const bucket = env.BUCKET as unknown as R2Bucket | undefined;
    if (!bucket) throw new Error("Image storage is unavailable.");
    const object = await bucket.get(run.imageKey);
    if (!object) return Response.json({ error: "Saved image not found." }, { status: 404 });

    return new Response(object.body, {
      headers: {
        "Content-Type": object.httpMetadata?.contentType || run.contentType || "image/jpeg",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (cause) {
    return Response.json(
      { error: cause instanceof Error ? cause.message : "Could not load image." },
      { status: 500 },
    );
  }
}
