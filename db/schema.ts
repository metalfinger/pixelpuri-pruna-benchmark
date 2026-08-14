import { sql } from "drizzle-orm";
import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const generationRuns = sqliteTable("generation_runs", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  status: text("status").notNull(),
  provider: text("provider").notNull().default("pruna"),
  model: text("model").notNull().default("p-image"),
  preset: text("preset"),
  style: text("style").notNull(),
  subject: text("subject").notNull(),
  elements: text("elements").notNull(),
  background: text("background").notNull(),
  backgroundColor: text("background_color"),
  prompt: text("prompt").notNull(),
  aspectRatio: text("aspect_ratio").notNull().default("1:1"),
  seed: integer("seed").notNull().default(42),
  generationReadyMs: real("generation_ready_ms"),
  prunaDownloadMs: real("pruna_download_ms"),
  serverEndToEndMs: real("server_end_to_end_ms"),
  browserEndToEndMs: real("browser_end_to_end_ms"),
  imageBytes: integer("image_bytes"),
  contentType: text("content_type"),
  imageKey: text("image_key"),
  error: text("error"),
});
