import { desc } from "drizzle-orm";
import { getDb } from "../../../db";
import { generationRuns } from "../../../db/schema";

type RunPayload = {
  model?: unknown;
  status?: unknown;
  preset?: unknown;
  style?: unknown;
  subject?: unknown;
  elements?: unknown;
  background?: unknown;
  backgroundColor?: unknown;
  prompt?: unknown;
  generationReadyMs?: unknown;
  prunaDownloadMs?: unknown;
  serverEndToEndMs?: unknown;
  browserEndToEndMs?: unknown;
  imageBytes?: unknown;
  contentType?: unknown;
  error?: unknown;
};

type R2Bucket = {
  put(key: string, value: ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
};

function stringValue(value: unknown, max = 4000) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function optionalNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export async function GET() {
  try {
    const db = await getDb();
    const rows = await db
      .select()
      .from(generationRuns)
      .orderBy(desc(generationRuns.id))
      .limit(30);
    return Response.json({ runs: rows }, { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    return Response.json(
      { error: cause instanceof Error ? cause.message : "Could not load runs." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  let uploadedKey: string | null = null;
  try {
    const contentType = request.headers.get("content-type") ?? "";
    let body: RunPayload;
    let image: File | null = null;

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const metadata = form.get("metadata");
      const candidate = form.get("image");
      if (typeof metadata !== "string") {
        return Response.json({ error: "Missing run metadata." }, { status: 400 });
      }
      body = JSON.parse(metadata) as RunPayload;
      image = candidate instanceof File ? candidate : null;
    } else {
      body = (await request.json()) as RunPayload;
    }
    const status = stringValue(body.status, 20);
    const style = stringValue(body.style, 40);
    const subject = stringValue(body.subject, 500);
    const elements = stringValue(body.elements, 1000);
    const background = stringValue(body.background, 40);
    const prompt = stringValue(body.prompt, 4000);

    if (!status || !style || !subject || !elements || !background || !prompt) {
      return Response.json({ error: "Incomplete run metadata." }, { status: 400 });
    }

    if (image && image.size) {
      const { env } = await import("cloudflare:workers");
      const bucket = env.BUCKET as unknown as R2Bucket | undefined;
      if (!bucket) throw new Error("Image storage is unavailable.");
      const extension = image.type === "image/png" ? "png" : image.type === "image/webp" ? "webp" : image.type === "video/mp4" ? "mp4" : image.type === "video/webm" ? "webm" : "jpg";
      uploadedKey = `runs/${crypto.randomUUID()}.${extension}`;
      await bucket.put(uploadedKey, await image.arrayBuffer(), {
        httpMetadata: { contentType: image.type || "image/jpeg" },
      });
    }

    const db = await getDb();
    const [run] = await db
      .insert(generationRuns)
      .values({
        status,
        model: stringValue(body.model, 100) || "p-image",
        preset: stringValue(body.preset, 60) || null,
        style,
        subject,
        elements,
        background,
        backgroundColor: stringValue(body.backgroundColor, 20) || null,
        prompt,
        generationReadyMs: optionalNumber(body.generationReadyMs),
        prunaDownloadMs: optionalNumber(body.prunaDownloadMs),
        serverEndToEndMs: optionalNumber(body.serverEndToEndMs),
        browserEndToEndMs: optionalNumber(body.browserEndToEndMs),
        imageBytes: optionalNumber(body.imageBytes),
        contentType: stringValue(body.contentType, 100) || null,
        imageKey: uploadedKey,
        error: stringValue(body.error, 1000) || null,
      })
      .returning();

    return Response.json({ run }, { status: 201 });
  } catch (cause) {
    if (uploadedKey) {
      try {
        const { env } = await import("cloudflare:workers");
        const bucket = env.BUCKET as unknown as R2Bucket | undefined;
        await bucket?.delete(uploadedKey);
      } catch {
        // Best-effort cleanup; preserve the original error response.
      }
    }
    return Response.json(
      { error: cause instanceof Error ? cause.message : "Could not save run." },
      { status: 500 },
    );
  }
}
