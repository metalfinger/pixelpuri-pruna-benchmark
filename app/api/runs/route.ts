import { desc } from "drizzle-orm";
import { getDb } from "../../../db";
import { generationRuns } from "../../../db/schema";

type RunPayload = {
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
  try {
    const body = (await request.json()) as RunPayload;
    const status = stringValue(body.status, 20);
    const style = stringValue(body.style, 40);
    const subject = stringValue(body.subject, 500);
    const elements = stringValue(body.elements, 1000);
    const background = stringValue(body.background, 40);
    const prompt = stringValue(body.prompt, 4000);

    if (!status || !style || !subject || !elements || !background || !prompt) {
      return Response.json({ error: "Incomplete run metadata." }, { status: 400 });
    }

    const db = await getDb();
    const [run] = await db
      .insert(generationRuns)
      .values({
        status,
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
        error: stringValue(body.error, 1000) || null,
      })
      .returning();

    return Response.json({ run }, { status: 201 });
  } catch (cause) {
    return Response.json(
      { error: cause instanceof Error ? cause.message : "Could not save run." },
      { status: 500 },
    );
  }
}
