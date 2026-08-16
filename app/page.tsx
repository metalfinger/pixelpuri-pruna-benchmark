"use client";
/* eslint-disable react-hooks/set-state-in-effect, react-hooks/purity, @next/next/no-img-element */

import { useEffect, useMemo, useRef, useState } from "react";

type StyleKey = "engraving" | "pixel";
type BackgroundKey = "minimal" | "solid" | "blob";
type PreviewKey = "original" | "multiply" | "chroma";
type MultiplyMode = "source" | "lines" | "background";
type LabMode = "generate" | "edit" | "video";
type AppMode = "benchmark" | "pixelpuri";
type RaceStatus = "queued" | "running" | "succeeded" | "failed";

const GENERATION_MODELS = [
  { id: "p-image", label: "P-Image", price: 0.005, note: "Pruna performance model" },
  { id: "p-image-ideogram", label: "P-Image Ideogram · very low", price: 0.003, note: "Fastest Ideogram mode · 1K" },
  { id: "flux-2-klein-4b", label: "FLUX.2 Klein 4B", price: 0.0001, note: "Cheapest endpoint" },
  { id: "qwen-image-fast", label: "Qwen Image Fast", price: 0.005, note: "Fast Qwen variant" },
  { id: "wan-image-small", label: "Wan Image Small", price: 0.005, note: "Compact image model" },
  { id: "z-image-turbo", label: "Z-Image Turbo", price: 0.005, note: "Turbo endpoint" },
  { id: "qwen-image", label: "Qwen Image", price: 0.025, note: "Quality reference" },
  { id: "flux-dev", label: "FLUX.1 Dev · Juiced", price: 0.005, note: "Older quality baseline" },
] as const;

const EDIT_MODELS = [
  { id: "p-image-edit", label: "P-Image Edit", price: 0.01, note: "Pruna performance editor" },
  { id: "qwen-image-edit-plus", label: "Qwen Image Edit Plus", price: 0.03, note: "Advanced edit reference" },
] as const;

const VIDEO_MODELS = [
  { id: "p-video", label: "P-Video · draft 720p", priceLabel: "$0.025 est. / 5s", price: 0.025, needsImage: false, optionalImage: true, prompt: "A single minimal line-art desk fan remains centered on a warm white background. Its blades begin turning slowly, with a very gentle camera push-in. Clean sparse illustration, no new objects, no text." },
  { id: "wan-t2v", label: "Wan Text-to-Video · 480p", priceLabel: "$0.05 / video", price: 0.05, needsImage: false, optionalImage: false, prompt: "A single illustrated desk fan centered on a clean white background, blades rotating smoothly, subtle paper texture, locked camera, minimal motion, no text, no extra objects." },
  { id: "vace", label: "VACE · extra juiced", priceLabel: "Variable price", price: null, needsImage: false, optionalImage: true, prompt: "A single minimal illustrated object centered in frame begins moving gently while the composition and clean background remain unchanged, locked camera, sparse line-art style." },
  { id: "wan-i2v", label: "Wan Image-to-Video · 480p", priceLabel: "$0.05 / video", price: 0.05, needsImage: true, optionalImage: false, prompt: "Keep the subject centered and preserve its exact design. Add one subtle natural motion and a very slow camera push-in. Keep the background clean and unchanged. No new objects or text." },
] as const;

const ANIMATION_PRESETS = [
  { id: "idle", label: "Idle / breathe", prompt: "The character breathes gently, with a tiny natural body sway. Static locked-off camera. Keep the character centered at exactly the same scale and return to the starting pose for a seamless loop. No new objects or background changes." },
  { id: "wave", label: "Wave", prompt: "The character raises one hand, makes one small friendly wave, then returns exactly to the original neutral pose. Static locked-off camera. Keep the character centered, same scale, background unchanged, seamless loop." },
  { id: "nod", label: "Nod", prompt: "The character makes one small affirmative nod, then returns exactly to the original neutral pose. Static locked-off camera. Keep the character centered, same scale, background unchanged, seamless loop." },
  { id: "walk", label: "Walk in place", prompt: "The character takes a subtle walk-in-place cycle without moving across the frame, then returns to the original neutral pose. Static locked-off camera. Keep the character centered, same scale, background unchanged, seamless loop." },
] as const;

type GenerationModelKey = typeof GENERATION_MODELS[number]["id"];
type EditModelKey = typeof EDIT_MODELS[number]["id"];
type VideoModelKey = typeof VIDEO_MODELS[number]["id"];

type RaceResult = {
  model: string;
  label: string;
  price: number;
  status: RaceStatus;
  blob?: Blob;
  url?: string;
  timing?: Timing;
  error?: string;
};

type Timing = {
  generationReadyMs: number;
  prunaDownloadMs: number;
  serverEndToEndMs: number;
  browserEndToEndMs: number;
};

type Run = {
  id: number;
  createdAt: string;
  status: string;
  preset: string | null;
  style: string;
  subject: string;
  background: string;
  browserEndToEndMs: number | null;
  serverEndToEndMs: number | null;
  generationReadyMs: number | null;
  prunaDownloadMs: number | null;
  imageBytes: number | null;
  imageKey: string | null;
  contentType: string | null;
  prompt: string;
  elements: string;
  backgroundColor: string | null;
  model: string;
};

const PRESETS = [
  { label: "Place", subject: "the San Francisco peninsula seen from the water", elements: "hills as a few contour lines, a light suggestion of the street grid, three small sailing boats" },
  { label: "Work", subject: "a quiet studio desk", elements: "a drafting table seen from the side, a few loose sheets of paper, a task lamp, an empty chair" },
  { label: "Gathering", subject: "an empty gathering room", elements: "a few rows of simple folding chairs, a low stage, a garland of small hanging lights overhead. No people" },
  { label: "Quiet", subject: "a still window looking onto open sky", elements: "a simple window frame, one small plant on the sill, a few clouds suggested with single lines. No people, nobody watching" },
  { label: "Product", subject: "a coffee branch in the style of an antique botanical plate", elements: "one sprig with a few leaves and coffee cherries, two loose beans beside it" },
  { label: "Class", subject: "a dhol, the Punjabi barrel drum, resting on its side", elements: "rope lacing and a loose shoulder strap, two slim beaters, a few stalks of wheat" },
] as const;

function backgroundPrompt(background: BackgroundKey, color: string) {
  if (background === "solid") {
    return `A perfectly uniform flat ${color} background extending edge to edge; one exact colour with no gradient, texture, vignette, floor or shadow.`;
  }
  if (background === "blob") {
    return `A pure white background with one simple flat ${color} organic blob centered behind the subject; the blob does not touch the image edges. No other background elements.`;
  }
  return "A clean warm off-white background with no scenery, floor, shadow or decorative elements.";
}

function buildPrompt(style: StyleKey, subject: string, elements: string, background: BackgroundKey, color: string) {
  const backdrop = backgroundPrompt(background, color);
  if (style === "pixel") {
    return `A crisp pixel-art illustration of ${subject}, depicted with ${elements}. Exactly one centered subject, fully visible, with generous even negative space on every side. Chunky deliberate pixel clusters, hard square edges, no antialiasing, a controlled 8-colour palette, readable silhouette, minimal detail, clean sprite-like construction. ${backdrop} No text, labels, logos, border, frame, photorealism, gradients, soft shadows or extra objects.`;
  }
  return `A fine line engraving of ${subject}, drawn very sparsely: ${elements}. Crisp dark warm brown-black ink lines with VERY low ink coverage. Exactly one centered subject, fully visible, with generous even empty space on every side. High key, airy, minimal, restrained, elegant, single ink colour. ${backdrop} No text, labels, logos, border, frame, heavy shading, dense cross-hatching, dark masses or grey wash.`;
}

function hexToRgb(hex: string) {
  const clean = hex.replace("#", "");
  const value = Number.parseInt(clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean, 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

async function chromaKey(blob: Blob, keyColor: string, tolerance: number) {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is unavailable.");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();

  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const key = hexToRgb(keyColor);
  const inner = tolerance * 0.55;
  const outer = Math.max(inner + 1, tolerance);

  for (let index = 0; index < pixels.data.length; index += 4) {
    const distance = Math.hypot(
      pixels.data[index] - key.r,
      pixels.data[index + 1] - key.g,
      pixels.data[index + 2] - key.b,
    );
    if (distance <= inner) pixels.data[index + 3] = 0;
    else if (distance < outer) pixels.data[index + 3] *= (distance - inner) / (outer - inner);
  }
  context.putImageData(pixels, 0, 0);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not create PNG.")), "image/png");
  });
}

async function accentTreatment(blob: Blob, accentColor: string, mode: Exclude<MultiplyMode, "source">) {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is unavailable.");
  context.drawImage(bitmap, 0, 0);
  bitmap.close();

  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const accent = hexToRgb(accentColor);
  const paleMix = mode === "lines" ? 0.91 : 0.68;
  const pale = {
    r: Math.round(accent.r + (255 - accent.r) * paleMix),
    g: Math.round(accent.g + (255 - accent.g) * paleMix),
    b: Math.round(accent.b + (255 - accent.b) * paleMix),
  };

  for (let index = 0; index < pixels.data.length; index += 4) {
    const luminance = (pixels.data[index] * 0.2126 + pixels.data[index + 1] * 0.7152 + pixels.data[index + 2] * 0.0722) / 255;
    const ink = Math.max(0, Math.min(1, (1 - luminance - 0.025) / 0.9));
    const from = mode === "lines" ? pale : accent;
    const to = mode === "lines" ? accent : pale;
    pixels.data[index] = Math.round(from.r + (to.r - from.r) * ink);
    pixels.data[index + 1] = Math.round(from.g + (to.g - from.g) * ink);
    pixels.data[index + 2] = Math.round(from.b + (to.b - from.b) * ink);
  }
  context.putImageData(pixels, 0, 0);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Could not create treatment PNG.")), "image/png");
  });
}

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export default function Home() {
  const defaultPreset = PRESETS[5];
  const [preset, setPreset] = useState<string>(defaultPreset.label);
  const [style, setStyle] = useState<StyleKey>("engraving");
  const [subject, setSubject] = useState(defaultPreset.subject);
  const [elements, setElements] = useState(defaultPreset.elements);
  const [background, setBackground] = useState<BackgroundKey>("minimal");
  const [backgroundColor, setBackgroundColor] = useState("#78F28A");
  const [preview, setPreview] = useState<PreviewKey>("original");
  const [selectedModel, setSelectedModel] = useState<GenerationModelKey>("p-image");
  const [multiplyMode, setMultiplyMode] = useState<MultiplyMode>("lines");
  const [accentColor, setAccentColor] = useState("#C55A3D");
  const [keyColor, setKeyColor] = useState("#78F28A");
  const [tolerance, setTolerance] = useState(82);
  const [sourceBlob, setSourceBlob] = useState<Blob | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [keyedBlob, setKeyedBlob] = useState<Blob | null>(null);
  const [keyedUrl, setKeyedUrl] = useState<string | null>(null);
  const [accentBlob, setAccentBlob] = useState<Blob | null>(null);
  const [accentUrl, setAccentUrl] = useState<string | null>(null);
  const [timing, setTiming] = useState<Timing | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingSavedId, setLoadingSavedId] = useState<number | null>(null);
  const [labMode, setLabMode] = useState<LabMode>("generate");
  const [appMode, setAppMode] = useState<AppMode>("benchmark");
  const [generationRace, setGenerationRace] = useState<RaceResult[]>([]);
  const [raceRunning, setRaceRunning] = useState(false);
  const [editSourceBlob, setEditSourceBlob] = useState<Blob | null>(null);
  const [editSourceUrl, setEditSourceUrl] = useState<string | null>(null);
  const [pixelPuriImages, setPixelPuriImages] = useState<Blob[]>([]);
  const [pixelPuriUserUrl, setPixelPuriUserUrl] = useState<string | null>(null);
  const [editPrompt, setEditPrompt] = useState("Keep the subject centered and preserve its identity. Replace the background with one flat warm cream colour. Keep the same minimal illustration style. No text or extra objects.");
  const [selectedEditModel, setSelectedEditModel] = useState<EditModelKey>("p-image-edit");
  const [pixelEditModels, setPixelEditModels] = useState<EditModelKey[]>(["p-image-edit"]);
  const [editRace, setEditRace] = useState<RaceResult[]>([]);
  const [editRunning, setEditRunning] = useState(false);
  const [selectedVideoModel, setSelectedVideoModel] = useState<VideoModelKey>("p-video");
  const [videoPrompt, setVideoPrompt] = useState(VIDEO_MODELS[0].prompt);
  const [videoSourceBlob, setVideoSourceBlob] = useState<Blob | null>(null);
  const [videoSourceUrl, setVideoSourceUrl] = useState<string | null>(null);
  const [videoResult, setVideoResult] = useState<RaceResult | null>(null);
  const [videoRunning, setVideoRunning] = useState(false);
  const [animationPreset, setAnimationPreset] = useState("idle");
  const lastRun = useRef<Record<string, unknown> | null>(null);
  const sourceUrlRef = useRef<string | null>(null);
  const outputRef = useRef<HTMLDivElement | null>(null);

  const prompt = useMemo(
    () => buildPrompt(style, subject.trim(), elements.trim(), background, backgroundColor),
    [style, subject, elements, background, backgroundColor],
  );
  const pixelPuriEditPrompt = useMemo(
    () => "Use two different roles: Image 1 is the USER IDENTITY and must be the only person in the result. Image 2 is the locked PixelPuri STYLE REFERENCE ONLY. Return a NEW full-body 3:4 pixel-art sprite of the person in Image 1, head to feet visible, neutral standing pose, hands empty, on a solid background. Preserve the face, hair, glasses, facial hair, clothes and body from Image 1. Borrow ONLY the pixel size, outline weight, shading and palette from Image 2. Never return, crop, reproduce or use the person, face, hair, glasses, facial hair, clothes or body from Image 2. Use a uniform pixel grid with large sharp square pixels and no stray pixels.",
    [prompt, style],
  );

  async function loadRuns() {
    const response = await fetch("/api/runs", { cache: "no-store" }).catch(() => null);
    if (!response?.ok) return;
    const body = await response.json() as { runs?: Run[] };
    setRuns(body.runs ?? []);
  }

  useEffect(() => { void loadRuns(); }, []);
  useEffect(() => () => { if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current); }, []);

  useEffect(() => {
    let cancelled = false;
    let generatedUrl: string | null = null;
    if (!sourceBlob) {
      setKeyedBlob(null);
      setKeyedUrl(null);
      return;
    }
    void chromaKey(sourceBlob, keyColor, tolerance).then((blob) => {
      if (cancelled) return;
      generatedUrl = URL.createObjectURL(blob);
      setKeyedBlob(blob);
      setKeyedUrl(generatedUrl);
    });
    return () => {
      cancelled = true;
      if (generatedUrl) URL.revokeObjectURL(generatedUrl);
    };
  }, [sourceBlob, keyColor, tolerance]);

  useEffect(() => {
    let cancelled = false;
    let generatedUrl: string | null = null;
    if (!sourceBlob || multiplyMode === "source") {
      setAccentBlob(null);
      setAccentUrl(null);
      return;
    }
    void accentTreatment(sourceBlob, accentColor, multiplyMode).then((blob) => {
      if (cancelled) return;
      generatedUrl = URL.createObjectURL(blob);
      setAccentBlob(blob);
      setAccentUrl(generatedUrl);
    });
    return () => {
      cancelled = true;
      if (generatedUrl) URL.revokeObjectURL(generatedUrl);
    };
  }, [sourceBlob, accentColor, multiplyMode]);

  function choosePreset(next: typeof PRESETS[number]) {
    setPreset(next.label);
    setSubject(next.subject);
    setElements(next.elements);
  }

  async function logRun(payload: Record<string, unknown>, image?: Blob, refresh = true) {
    const request = image ? (() => {
      const form = new FormData();
      form.append("metadata", JSON.stringify(payload));
      const extension = image.type === "image/png" ? "png" : image.type === "image/webp" ? "webp" : image.type === "video/mp4" ? "mp4" : image.type === "video/webm" ? "webm" : "jpg";
      form.append("image", image, `pruna-${Date.now()}.${extension}`);
      return { method: "POST", body: form };
    })() : {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    };
    await fetch("/api/runs", request).catch(() => null);
    if (refresh) await loadRuns();
  }

  async function requestGeneration(model: GenerationModelKey, promptText: string) {
    const browserStart = performance.now();
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: promptText, model }),
    });
    if (response.status === 202) {
      const submission = await response.json() as { id?: string; submissionMs?: number };
      if (!submission.id) throw new Error("Pruna queued the image without a prediction id.");

      let generationReadyMs = 0;
      const deadline = performance.now() + 5 * 60 * 1000;
      while (performance.now() < deadline) {
        await wait(750);
        const statusResponse = await fetch(`/api/generate/status?id=${encodeURIComponent(submission.id)}`, { cache: "no-store" });
        const status = await statusResponse.json().catch(() => null) as { status?: string; ready?: boolean; error?: unknown } | null;
        if (!statusResponse.ok) throw new Error(typeof status?.error === "string" ? status.error : `Status check failed (${statusResponse.status})`);
        if (status?.status === "failed") throw new Error(typeof status.error === "string" ? status.error : "Pruna image generation failed.");
        if (status?.ready) {
          generationReadyMs = performance.now() - browserStart;
          break;
        }
      }
      if (!generationReadyMs) throw new Error("Pruna image generation timed out after 5 minutes.");

      const fileResponse = await fetch(`/api/generate/file?id=${encodeURIComponent(submission.id)}`, { cache: "no-store" });
      if (!fileResponse.ok) {
        const detail = await fileResponse.json().catch(() => null);
        throw new Error(detail?.error || `Image download failed (${fileResponse.status})`);
      }
      const blob = await fileResponse.blob();
      const browserEndToEndMs = performance.now() - browserStart;
      return {
        blob,
        timing: {
          generationReadyMs,
          prunaDownloadMs: Number(fileResponse.headers.get("X-Pruna-Download-Ms")),
          serverEndToEndMs: browserEndToEndMs,
          browserEndToEndMs,
        } satisfies Timing,
      };
    }
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      throw new Error(detail?.detail ? `${detail.error}: ${String(detail.detail)}` : detail?.error || `Generation failed (${response.status})`);
    }
    const blob = await response.blob();
    return {
      blob,
      timing: {
        generationReadyMs: Number(response.headers.get("X-Generation-Ready-Ms")),
        prunaDownloadMs: Number(response.headers.get("X-Pruna-Download-Ms")),
        serverEndToEndMs: Number(response.headers.get("X-Server-End-To-End-Ms")),
        browserEndToEndMs: performance.now() - browserStart,
      } satisfies Timing,
    };
  }

  function applyResult(blob: Blob, nextTiming: Timing, metadata: Record<string, unknown>, preferredPreview: PreviewKey = "original") {
    const nextUrl = URL.createObjectURL(blob);
    if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    sourceUrlRef.current = nextUrl;
    setSourceBlob(blob);
    setSourceUrl(nextUrl);
    setTiming(nextTiming);
    setKeyColor(typeof metadata.backgroundColor === "string" ? metadata.backgroundColor : backgroundColor);
    setPreview(preferredPreview);
    lastRun.current = metadata;
  }

  async function showSavedRun(run: Run) {
    if (!run.imageKey || loadingSavedId !== null) return;
    setLoadingSavedId(run.id);
    setError(null);
    try {
      const response = await fetch(`/api/run-image?id=${run.id}`);
      if (!response.ok) throw new Error("Could not load this saved image.");
      const blob = await response.blob();
      const nextUrl = URL.createObjectURL(blob);
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
      sourceUrlRef.current = nextUrl;
      setSourceBlob(blob);
      setSourceUrl(nextUrl);
      setPreview("original");
      setKeyColor(run.backgroundColor || backgroundColor);
      lastRun.current = {
        model: run.model,
        preset: run.preset,
        style: run.style,
        subject: run.subject,
        elements: run.elements,
        background: run.background,
        backgroundColor: run.backgroundColor,
        prompt: run.prompt,
      };
      if (run.generationReadyMs != null && run.prunaDownloadMs != null && run.serverEndToEndMs != null && run.browserEndToEndMs != null) {
        setTiming({
          generationReadyMs: run.generationReadyMs,
          prunaDownloadMs: run.prunaDownloadMs,
          serverEndToEndMs: run.serverEndToEndMs,
          browserEndToEndMs: run.browserEndToEndMs,
        });
      }
      outputRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load this saved image.");
    } finally {
      setLoadingSavedId(null);
    }
  }

  async function generate() {
    if (!subject.trim() || !elements.trim() || loading) return;
    const runBase = { model: selectedModel, preset, style, subject: subject.trim(), elements: elements.trim(), background, backgroundColor, prompt };
    lastRun.current = runBase;
    setLoading(true);
    setError(null);

    try {
      const { blob, timing: nextTiming } = await requestGeneration(selectedModel, prompt);
      applyResult(blob, nextTiming, runBase, background === "solid" ? "chroma" : "original");
      void logRun({ ...runBase, status: "succeeded", ...nextTiming, imageBytes: blob.size, contentType: blob.type }, blob);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Generation failed";
      setError(message);
      void logRun({ ...runBase, status: "failed", error: message });
    } finally {
      setLoading(false);
    }
  }

  async function runGenerationRace() {
    if (raceRunning || loading || !subject.trim() || !elements.trim()) return;
    generationRace.forEach((result) => { if (result.url) URL.revokeObjectURL(result.url); });
    const base = { preset, style, subject: subject.trim(), elements: elements.trim(), background, backgroundColor, prompt };
    const initial: RaceResult[] = GENERATION_MODELS.map((model) => ({ model: model.id, label: model.label, price: model.price, status: "queued" }));
    const completed: Array<{ payload: Record<string, unknown>; blob?: Blob }> = [];
    let fastest: { blob: Blob; timing: Timing; metadata: Record<string, unknown> } | null = null;
    setGenerationRace(initial);
    setRaceRunning(true);
    setError(null);

    for (const model of GENERATION_MODELS) {
      setGenerationRace((current) => current.map((item) => item.model === model.id ? { ...item, status: "running" } : item));
      const metadata = { ...base, model: model.id };
      try {
        const result = await requestGeneration(model.id, prompt);
        const url = URL.createObjectURL(result.blob);
        setGenerationRace((current) => current.map((item) => item.model === model.id ? { ...item, status: "succeeded", blob: result.blob, url, timing: result.timing } : item));
        completed.push({ payload: { ...metadata, status: "succeeded", ...result.timing, imageBytes: result.blob.size, contentType: result.blob.type }, blob: result.blob });
        if (!fastest || result.timing.browserEndToEndMs < fastest.timing.browserEndToEndMs) fastest = { blob: result.blob, timing: result.timing, metadata };
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "Generation failed";
        setGenerationRace((current) => current.map((item) => item.model === model.id ? { ...item, status: "failed", error: message } : item));
        completed.push({ payload: { ...metadata, status: "failed", error: message } });
      }
    }

    if (fastest) applyResult(fastest.blob, fastest.timing, fastest.metadata);
    setRaceRunning(false);
    void Promise.all(completed.map((item) => logRun(item.payload, item.blob, false))).then(loadRuns);
  }

  function setEditSource(blob: Blob) {
    if (editSourceUrl) URL.revokeObjectURL(editSourceUrl);
    setEditSourceBlob(blob);
    setEditSourceUrl(URL.createObjectURL(blob));
  }

  async function requestEdit(model: EditModelKey, promptText: string, images: Blob[]) {
    const form = new FormData();
    form.append("model", model);
    form.append("prompt", promptText);
    images.forEach((image, index) => form.append("image", image, `reference-${index + 1}.${image.type === "image/png" ? "png" : image.type === "image/webp" ? "webp" : "jpg"}`));
    const browserStart = performance.now();
    const response = await fetch("/api/edit", { method: "POST", body: form });
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      throw new Error(detail?.detail ? `${detail.error}: ${String(detail.detail)}` : detail?.error || `Edit failed (${response.status})`);
    }
    const blob = await response.blob();
    return {
      blob,
      timing: {
        generationReadyMs: Number(response.headers.get("X-Generation-Ready-Ms")),
        prunaDownloadMs: Number(response.headers.get("X-Pruna-Download-Ms")),
        serverEndToEndMs: Number(response.headers.get("X-Server-End-To-End-Ms")),
        browserEndToEndMs: performance.now() - browserStart,
      } satisfies Timing,
    };
  }

  async function runEditModels(models: readonly typeof EDIT_MODELS[number][], images?: Blob[]) {
    if (!editSourceBlob || !editPrompt.trim() || editRunning) return;
    const editInputs = images?.length ? images : [editSourceBlob];
    editRace.forEach((result) => { if (result.url) URL.revokeObjectURL(result.url); });
    const initial: RaceResult[] = models.map((model) => ({ model: model.id, label: model.label, price: model.price, status: "queued" }));
    const completed: Array<{ payload: Record<string, unknown>; blob?: Blob }> = [];
    let fastest: { blob: Blob; timing: Timing; metadata: Record<string, unknown> } | null = null;
    setEditRace(initial);
    setEditRunning(true);
    setError(null);

    for (const model of models) {
      setEditRace((current) => current.map((item) => item.model === model.id ? { ...item, status: "running" } : item));
      const metadata = { model: model.id, preset: "Edit lab", style: "edit", subject: editPrompt.trim(), elements: "Uploaded source image", background: "source", backgroundColor: null, prompt: editPrompt.trim() };
      try {
        const result = await requestEdit(model.id, editPrompt.trim(), model.id === "p-image-edit" ? editInputs : [editInputs[0]]);
        const url = URL.createObjectURL(result.blob);
        setEditRace((current) => current.map((item) => item.model === model.id ? { ...item, status: "succeeded", blob: result.blob, url, timing: result.timing } : item));
        completed.push({ payload: { ...metadata, status: "succeeded", ...result.timing, imageBytes: result.blob.size, contentType: result.blob.type }, blob: result.blob });
        if (!fastest || result.timing.browserEndToEndMs < fastest.timing.browserEndToEndMs) fastest = { blob: result.blob, timing: result.timing, metadata };
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : "Edit failed";
        setEditRace((current) => current.map((item) => item.model === model.id ? { ...item, status: "failed", error: message } : item));
        completed.push({ payload: { ...metadata, status: "failed", error: message } });
      }
    }

    if (fastest) applyResult(fastest.blob, fastest.timing, fastest.metadata);
    if (fastest && appMode === "pixelpuri") setVideoSource(fastest.blob);
    setEditRunning(false);
    void Promise.all(completed.map((item) => logRun(item.payload, item.blob, false))).then(loadRuns);
  }

  function setVideoSource(blob: Blob) {
    if (videoSourceUrl) URL.revokeObjectURL(videoSourceUrl);
    setVideoSourceBlob(blob);
    setVideoSourceUrl(URL.createObjectURL(blob));
  }

  function setPixelPuriSource(blob: Blob) {
    setEditSource(blob);
    setVideoSource(blob);
  }

  function setPixelPuriSources(images: Blob[]) {
    if (!images.length) return;
    if (pixelPuriUserUrl) URL.revokeObjectURL(pixelPuriUserUrl);
    setPixelPuriImages(images.slice(0, 5));
    setPixelPuriUserUrl(images[0] ? URL.createObjectURL(images[0]) : null);
    setEditSource(images[0]);
  }

  async function setPixelPuriSubjectPhotos(photos: Blob[]) {
    const reference = await fetch("/pixelpuri-style-reference.png", { cache: "force-cache" }).then((response) => {
      if (!response.ok) throw new Error("Locked PixelPuri style reference is unavailable.");
      return response.blob();
    });
    setPixelPuriSources([...photos, reference].slice(0, 5));
  }

  async function runVideo() {
    const config = VIDEO_MODELS.find((model) => model.id === selectedVideoModel)!;
    if (!videoPrompt.trim() || videoRunning || (config.needsImage && !videoSourceBlob)) return;
    if (videoResult?.url) URL.revokeObjectURL(videoResult.url);
    const started = performance.now();
    setVideoRunning(true);
    setError(null);
    setVideoResult({ model: config.id, label: config.label, price: config.price ?? 0, status: "running" });

    try {
      const form = new FormData();
      form.append("model", config.id);
      form.append("prompt", videoPrompt.trim());
      if (videoSourceBlob) form.append("image", videoSourceBlob, `video-source.${videoSourceBlob.type === "image/png" ? "png" : videoSourceBlob.type === "image/webp" ? "webp" : "jpg"}`);
      const submitResponse = await fetch("/api/video", { method: "POST", body: form });
      const submitted = await submitResponse.json() as { id?: string; error?: string; detail?: unknown };
      if (!submitResponse.ok || !submitted.id) throw new Error(submitted.detail ? `${submitted.error}: ${String(submitted.detail)}` : submitted.error || "Video submission failed.");

      let ready = false;
      for (let attempt = 0; attempt < 240; attempt += 1) {
        await wait(2000);
        const statusResponse = await fetch(`/api/video/status?id=${encodeURIComponent(submitted.id)}`, { cache: "no-store" });
        const status = await statusResponse.json() as { status?: string; ready?: boolean; error?: unknown };
        if (!statusResponse.ok) throw new Error(String(status.error || "Could not check video status."));
        if (status.status === "failed" || status.status === "canceled") throw new Error(String(status.error || `Video ${status.status}.`));
        if (status.ready) { ready = true; break; }
      }
      if (!ready) throw new Error("Video did not finish within eight minutes.");

      const generationReadyMs = performance.now() - started;
      const downloadStart = performance.now();
      const fileResponse = await fetch(`/api/video/file?id=${encodeURIComponent(submitted.id)}`);
      if (!fileResponse.ok) throw new Error("Video completed but its file could not be downloaded.");
      const blob = await fileResponse.blob();
      const prunaDownloadMs = performance.now() - downloadStart;
      const nextTiming: Timing = {
        generationReadyMs,
        prunaDownloadMs,
        serverEndToEndMs: generationReadyMs + prunaDownloadMs,
        browserEndToEndMs: performance.now() - started,
      };
      const url = URL.createObjectURL(blob);
      setVideoResult({ model: config.id, label: config.label, price: config.price ?? 0, status: "succeeded", blob, url, timing: nextTiming });
      const metadata = { model: config.id, preset: "Video lab", style: "video", subject: videoPrompt.trim(), elements: videoSourceBlob ? "Image-guided video" : "Text-to-video", background: "video", backgroundColor: null, prompt: videoPrompt.trim() };
      void logRun({ ...metadata, status: "succeeded", ...nextTiming, imageBytes: blob.size, contentType: blob.type }, blob);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Video failed";
      setVideoResult({ model: config.id, label: config.label, price: config.price ?? 0, status: "failed", error: message });
      setError(message);
      void logRun({ model: config.id, preset: "Video lab", style: "video", subject: videoPrompt.trim(), elements: videoSourceBlob ? "Image-guided video" : "Text-to-video", background: "video", prompt: videoPrompt.trim(), status: "failed", error: message });
    } finally {
      setVideoRunning(false);
    }
  }

  function downloadMetadata() {
    if (!timing || !lastRun.current) return;
    download(new Blob([JSON.stringify({ provider: "pruna", model: "p-image", createdAt: new Date().toISOString(), ...lastRun.current, timingMs: timing }, null, 2)], { type: "application/json" }), `pruna-run-${Date.now()}.json`);
  }

  const shownUrl = preview === "chroma"
    ? keyedUrl ?? sourceUrl
    : preview === "multiply" && multiplyMode !== "source"
      ? accentUrl ?? sourceUrl
      : sourceUrl;
  const selectedGenerationConfig = GENERATION_MODELS.find((model) => model.id === selectedModel)!;
  const selectedVideoConfig = VIDEO_MODELS.find((model) => model.id === selectedVideoModel)!;

  return (
    <main>
      <header className="topbar">
        <div className="brand"><span className="brandMark" aria-hidden="true" /><span>Image speed / quality bench</span></div>
        <nav className="topTabs" aria-label="Application mode">
          <button className={appMode === "benchmark" ? "isActive" : ""} onClick={() => setAppMode("benchmark")} type="button">Benchmark</button>
          <button className={appMode === "pixelpuri" ? "isActive" : ""} onClick={() => { setAppMode("pixelpuri"); setEditPrompt(pixelPuriEditPrompt); setSelectedVideoModel("wan-i2v"); setVideoPrompt(VIDEO_MODELS.find((model) => model.id === "wan-i2v")!.prompt); }} type="button">PixelPuri workflow</button>
        </nav>
        <div className="modelChip"><span className="liveDot" aria-hidden="true" />Pruna · live</div>
      </header>

      {appMode === "pixelpuri" && <section className="pixelPuriFlow">
        <div className="pixelPuriHeading"><div><p className="eyebrow">PIXELPURI · REFERENCE-GUIDED EDIT · VIDEO</p><h1>One still. One clean loop.</h1></div><p>Upload the PixelPuri still, edit against that exact reference, then use the approved edit as Wan’s first and last frame.</p></div>
        <div className="pixelPuriGrid">
          <section className="flowStep"><div className="flowStepHeading"><span>1</span><div><strong>Your photo(s)</strong><small>PixelPuri’s style reference is locked and added automatically.</small></div></div><label className="uploadButton">Upload your photo(s)<input type="file" accept="image/*" multiple onChange={(event) => { const files = Array.from(event.target.files ?? []); if (files.length) { void setPixelPuriSubjectPhotos(files).catch((cause) => setError(cause instanceof Error ? cause.message : "Could not load locked reference.")); event.target.value = ""; } }} /></label>{sourceBlob && <button className="textAction" type="button" onClick={() => void setPixelPuriSubjectPhotos([sourceBlob])}>Use benchmark result</button>}<div className="flowPreview">{pixelPuriUserUrl ? <img src={pixelPuriUserUrl} alt="Uploaded user photo" /> : <div className="sourceEmpty">Your uploaded photo appears here</div>}</div><small>{pixelPuriImages.length < 2 ? "Upload at least one user photo" : `${pixelPuriImages.length - 1} user photo(s) ready — click Create full sprite`}</small></section>
          <section className="flowStep"><div className="flowStepHeading"><span>2</span><div><strong>Sprite model queue</strong><small>P‑Image receives user first, locked style second; Qwen uses the user photo.</small></div></div><div className="choiceRow twoUp">{EDIT_MODELS.map((model) => <button type="button" className={pixelEditModels.includes(model.id) ? "isActive" : ""} key={model.id} onClick={() => setPixelEditModels((current) => current.includes(model.id) ? current.filter((id) => id !== model.id) : [...current, model.id])}>{model.id === "p-image-edit" ? "P-Image Edit · 2 refs" : "Qwen Edit · user photo"}</button>)}</div><label className="flowLabel">PixelPuri edit prompt<textarea value={editPrompt} onChange={(event) => setEditPrompt(event.target.value)} /></label><button className="textAction" type="button" onClick={() => setEditPrompt(pixelPuriEditPrompt)}>Reset to PixelPuri prompt</button><button className="labAction" disabled={pixelPuriImages.length < 2 || !pixelEditModels.length || !editPrompt.trim() || editRunning} onClick={() => void runEditModels(EDIT_MODELS.filter((model) => pixelEditModels.includes(model.id)), pixelPuriImages)}>{editRunning ? "Queue running…" : "Queue sprite models"}</button>{editRace.length > 0 && <div className="queueStatus">{editRace.map((result) => <div key={result.model} className={`queue-${result.status}`}><strong>{result.label}</strong><span>{result.status === "running" ? "Generating…" : result.status === "succeeded" ? `${(result.timing!.browserEndToEndMs / 1000).toFixed(2)}s` : result.error || result.status}</span></div>)}</div>}<div className="flowPreview">{editRace.find((result) => result.status === "succeeded")?.url ? <img src={editRace.find((result) => result.status === "succeeded")!.url} alt="Generated sprite" /> : <div className="sourceEmpty">Generated sprites appear here</div>}</div>{editRace.some((result) => result.status === "succeeded") && <div className="spriteGallery">{editRace.filter((result) => result.status === "succeeded" && result.url && result.blob).map((result) => <button type="button" key={result.model} onClick={() => setVideoSource(result.blob!)}><img src={result.url} alt={`${result.label} sprite`} /><span>{result.label} · use for video</span></button>)}</div>}</section>
          <section className="flowStep"><div className="flowStepHeading"><span>3</span><div><strong>Animation + locked loop</strong><small>P‑Video and Wan lock the selected sprite as both first and last frame.</small></div></div><label className="uploadButton">Upload image for video<input type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) { setVideoSource(file); event.target.value = ""; } }} /></label><div className="choiceRow twoUp">{VIDEO_MODELS.map((model) => <button type="button" className={selectedVideoModel === model.id ? "isActive" : ""} key={model.id} onClick={() => setSelectedVideoModel(model.id)}>{model.id === "p-video" ? "P‑Video · locked loop" : model.id === "wan-i2v" ? "Wan · locked loop" : model.id === "vace" ? "VACE · character ref" : "Wan · text only"}</button>)}</div><div className="choiceRow">{ANIMATION_PRESETS.map((item) => <button type="button" className={animationPreset === item.id ? "isActive" : ""} key={item.id} onClick={() => { setAnimationPreset(item.id); setVideoPrompt(item.prompt); }}>{item.label}</button>)}</div><label className="flowLabel">Motion prompt<textarea value={videoPrompt} onChange={(event) => setVideoPrompt(event.target.value)} /></label><button className="labAction" disabled={videoRunning || !videoPrompt.trim() || ((selectedVideoModel === "p-video" || selectedVideoModel === "wan-i2v" || selectedVideoModel === "vace") && !videoSourceBlob)} onClick={() => void runVideo()}>{videoRunning ? "Video queued…" : selectedVideoModel === "p-video" ? "Queue P‑Video locked loop" : selectedVideoModel === "wan-i2v" ? "Queue Wan locked loop" : selectedVideoModel === "vace" ? "Queue VACE reference video" : "Queue Wan text video"}</button><div className="flowPreview flowVideo">{videoResult?.url ? <video src={videoResult.url} controls loop playsInline /> : videoSourceUrl ? <img src={videoSourceUrl} alt="Selected video frame" /> : <div className="sourceEmpty">Upload an image or approve a sprite</div>}</div></section>
        </div>
        {error && <p className="labError" role="alert">{error}</p>}
      </section>}

      {appMode === "benchmark" && <>
      <section className="intro">
        <p className="eyebrow">PRUNA MEDIA LAB · IMAGE · EDIT · VIDEO</p>
        <h1>One prompt.<br />Every relevant model.</h1>
        <p className="lede">Compare real browser latency, output quality and current endpoint price, then reuse any saved image for treatments or editing.</p>
      </section>

      <section className="workbench">
        <div className="controlPanel">
          <div className="panelHeading"><span>Prompt builder</span><span>{prompt.length} chars</span></div>

          <div className="fieldGroup">
            <label>Preset</label>
            <div className="choiceRow presets" aria-label="Form context presets">
              {PRESETS.map((item) => <button className={preset === item.label ? "isActive" : ""} key={item.label} onClick={() => choosePreset(item)} type="button">{item.label}</button>)}
            </div>
          </div>

          <div className="fieldGroup">
            <label>Style</label>
            <div className="choiceRow twoUp">
              <button className={style === "engraving" ? "isActive" : ""} onClick={() => setStyle("engraving")} type="button">Fine engraving</button>
              <button className={style === "pixel" ? "isActive" : ""} onClick={() => setStyle("pixel")} type="button">Pixel art</button>
            </div>
          </div>

          <div className="fieldGroup">
            <label htmlFor="generation-model">Generation model</label>
            <select id="generation-model" className="modelSelect" value={selectedModel} onChange={(event) => setSelectedModel(event.target.value as GenerationModelKey)}>
              {GENERATION_MODELS.map((model) => <option value={model.id} key={model.id}>{model.label} · ${model.price.toFixed(model.price < .001 ? 4 : 3)}</option>)}
            </select>
          </div>

          <div className="builderFields">
            <label>Subject<input value={subject} onChange={(event) => { setPreset("Custom"); setSubject(event.target.value); }} /></label>
            <label>Concrete elements<textarea value={elements} onChange={(event) => { setPreset("Custom"); setElements(event.target.value); }} /></label>
          </div>

          <div className="fieldGroup">
            <label>Background</label>
            <div className="choiceRow threeUp">
              {(["minimal", "solid", "blob"] as BackgroundKey[]).map((item) => <button className={background === item ? "isActive" : ""} key={item} onClick={() => setBackground(item)} type="button">{item}</button>)}
            </div>
            {background !== "minimal" && <label className="colorField">Prompt colour<input type="color" value={backgroundColor} onChange={(event) => setBackgroundColor(event.target.value.toUpperCase())} /><input aria-label="Background hex colour" value={backgroundColor} onChange={(event) => setBackgroundColor(event.target.value)} /></label>}
          </div>

          <details className="promptPreview"><summary>Generated prompt</summary><p>{prompt}</p></details>

          <dl className="settings"><div><dt>Model</dt><dd>{selectedGenerationConfig.label}</dd></div><div><dt>Aspect</dt><dd>1:1</dd></div><div><dt>Price</dt><dd>${selectedGenerationConfig.price.toFixed(selectedGenerationConfig.price < .001 ? 4 : 3)}</dd></div></dl>
          <button className="generateButton" onClick={generate} disabled={loading || !subject.trim() || !elements.trim()}><span>{loading ? "Generating…" : "Generate test image"}</span><span aria-hidden="true">{loading ? "···" : "→"}</span></button>
          {error && <p className="error" role="alert">{error}</p>}
        </div>

        <div className="outputPanel" ref={outputRef}>
          <div className="panelHeading"><span>Output treatment</span><span>{sourceUrl ? "ready" : "waiting"}</span></div>
          <div className="choiceRow treatmentRow">
            {(["original", "multiply", "chroma"] as PreviewKey[]).map((item) => <button className={preview === item ? "isActive" : ""} disabled={!sourceUrl} key={item} onClick={() => setPreview(item)} type="button">{item}</button>)}
          </div>
          {preview === "multiply" && sourceUrl && <div className="multiplyControls">
            <div className="choiceRow threeUp" aria-label="Multiply colour mode">
              <button className={multiplyMode === "source" ? "isActive" : ""} onClick={() => setMultiplyMode("source")} type="button">Original colours</button>
              <button className={multiplyMode === "lines" ? "isActive" : ""} onClick={() => setMultiplyMode("lines")} type="button">Accent lines</button>
              <button className={multiplyMode === "background" ? "isActive" : ""} onClick={() => setMultiplyMode("background")} type="button">Accent background</button>
            </div>
            {multiplyMode !== "source" && <label className="accentField"><span>Accent colour</span><input type="color" value={accentColor} onChange={(event) => setAccentColor(event.target.value.toUpperCase())} /><input aria-label="Accent hex colour" value={accentColor} onChange={(event) => setAccentColor(event.target.value)} /></label>}
          </div>}
          {preview === "chroma" && sourceUrl && <div className="keyControls"><label>Key colour<input type="color" value={keyColor} onChange={(event) => setKeyColor(event.target.value.toUpperCase())} /></label><label>Tolerance <strong>{tolerance}</strong><input type="range" min="8" max="180" value={tolerance} onChange={(event) => setTolerance(Number(event.target.value))} /></label></div>}
          <div className={`canvas ${loading ? "isLoading" : ""} preview-${preview} ${preview === "multiply" ? `multiply-${multiplyMode}` : ""}`}>
            {shownUrl ? <img src={shownUrl} alt="Generated benchmark result" /> : <div className="emptyState"><div className="objectGlyph" aria-hidden="true"><span /><span /><span /></div><p>{loading ? "Pruna is drawing…" : "Your result appears here"}</p></div>}
          </div>
          {sourceBlob && <div className="downloadRow"><button onClick={() => download(sourceBlob, `pruna-source-${Date.now()}.jpg`)}>Source image</button>{accentBlob && preview === "multiply" && <button onClick={() => download(accentBlob, `pruna-accent-${Date.now()}.png`)}>Accent PNG</button>}{keyedBlob && <button onClick={() => download(keyedBlob, `pruna-transparent-${Date.now()}.png`)}>Transparent PNG</button>}<button onClick={downloadMetadata}>Metadata</button></div>}
          {preview === "multiply" && sourceUrl && <p className="treatmentNote">Accent lines use the selected colour on a pale tint. Accent background uses the selected colour with lighter same-hue strokes. The saved source stays unchanged.</p>}
          {preview === "chroma" && sourceUrl && <p className="treatmentNote">Pixel removal is real. Adjust the key colour and tolerance, then download the transparent PNG.</p>}
        </div>
      </section>

      <section className="metrics" aria-label="Latency measurements">
        <div className="metric primaryMetric"><span>Browser end-to-end</span><strong>{timing ? `${(timing.browserEndToEndMs / 1000).toFixed(3)}s` : "—"}</strong><small>click → image bytes received</small></div>
        <div className="metric"><span>Generation ready</span><strong>{timing ? `${(timing.generationReadyMs / 1000).toFixed(3)}s` : "—"}</strong><small>request → delivery URL</small></div>
        <div className="metric"><span>Pruna download</span><strong>{timing ? `${(timing.prunaDownloadMs / 1000).toFixed(3)}s` : "—"}</strong><small>delivery URL → server</small></div>
        <div className="metric"><span>Server end-to-end</span><strong>{timing ? `${(timing.serverEndToEndMs / 1000).toFixed(3)}s` : "—"}</strong><small>API request → image bytes</small></div>
      </section>

      <section className="labSection">
        <div className="labHeading">
          <div><p className="eyebrow">SPEED · QUALITY · PRICE</p><h2>Pruna model race lab</h2></div>
          <div className="choiceRow labTabs" aria-label="Lab mode">
            <button className={labMode === "generate" ? "isActive" : ""} onClick={() => setLabMode("generate")} type="button">Generate · 8</button>
            <button className={labMode === "edit" ? "isActive" : ""} onClick={() => setLabMode("edit")} type="button">Edit · 2</button>
            <button className={labMode === "video" ? "isActive" : ""} onClick={() => setLabMode("video")} type="button">Video · 4</button>
            <button onClick={() => { setAppMode("pixelpuri"); setEditPrompt(pixelPuriEditPrompt); setSelectedVideoModel("wan-i2v"); setVideoPrompt(VIDEO_MODELS.find((model) => model.id === "wan-i2v")!.prompt); }} type="button">PixelPuri Flow</button>
          </div>
        </div>

        {labMode === "generate" && <div className="labBody">
          <div className="labIntroRow">
            <div><strong>Race all standalone image generators</strong><p>Same square prompt, sequential requests, fastest supported configuration. LoRA endpoints are excluded because they require trained weights.</p></div>
            <button className="labAction" onClick={() => void runGenerationRace()} disabled={raceRunning || loading}>{raceRunning ? "Race running…" : "Race all 8 · $0.0531"}</button>
          </div>
          {generationRace.length > 0 && <div className="raceGrid">
            {generationRace.map((result) => <article className={`raceCard race-${result.status}`} key={result.model}>
              <div className="raceMedia">
                {result.url && result.blob ? <button type="button" onClick={() => applyResult(result.blob!, result.timing!, { model: result.model, preset, style, subject: subject.trim(), elements: elements.trim(), background, backgroundColor, prompt })}><img src={result.url} alt={`${result.label} result`} /><span>Use in treatment panel</span></button> : <div className="racePlaceholder"><span>{result.status === "running" ? "Generating…" : result.status}</span></div>}
              </div>
              <div className="raceInfo"><div><h3>{result.label}</h3><span>${result.price.toFixed(result.price < .001 ? 4 : 3)}</span></div>{result.timing ? <dl><div><dt>Browser</dt><dd>{(result.timing.browserEndToEndMs / 1000).toFixed(2)}s</dd></div><div><dt>Server</dt><dd>{(result.timing.serverEndToEndMs / 1000).toFixed(2)}s</dd></div></dl> : <p>{result.error || "Waiting for its turn"}</p>}</div>
            </article>)}
          </div>}
        </div>}

        {labMode === "edit" && <div className="labBody">
          <div className="editWorkbench">
            <div className="sourcePicker">
              <label>Source image<input type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) setEditSource(file); }} /></label>
              {sourceBlob && <button type="button" onClick={() => setEditSource(sourceBlob)}>Use current result</button>}
              {editSourceUrl ? <img src={editSourceUrl} alt="Edit source" /> : <div className="sourceEmpty">Upload an image<br />or use the current result</div>}
            </div>
            <div className="editControls">
              <label>Edit instruction<textarea value={editPrompt} onChange={(event) => setEditPrompt(event.target.value)} /></label>
              <label>Editor<select className="modelSelect" value={selectedEditModel} onChange={(event) => setSelectedEditModel(event.target.value as EditModelKey)}>{EDIT_MODELS.map((model) => <option key={model.id} value={model.id}>{model.label} · ${model.price.toFixed(3)}</option>)}</select></label>
              <div className="editActions"><button className="labAction secondaryAction" disabled={!editSourceBlob || editRunning} onClick={() => void runEditModels(EDIT_MODELS.filter((model) => model.id === selectedEditModel))}>{editRunning ? "Editing…" : "Run selected"}</button><button className="labAction" disabled={!editSourceBlob || editRunning} onClick={() => void runEditModels(EDIT_MODELS)}>{editRunning ? "Race running…" : "Race both · $0.040"}</button></div>
            </div>
          </div>
          {editRace.length > 0 && <div className="raceGrid editRaceGrid">
            {editRace.map((result) => <article className={`raceCard race-${result.status}`} key={result.model}>
              <div className="raceMedia">{result.url && result.blob ? <button type="button" onClick={() => applyResult(result.blob!, result.timing!, { model: result.model, preset: "Edit lab", style: "edit", subject: editPrompt, elements: "Uploaded source image", background: "source", prompt: editPrompt })}><img src={result.url} alt={`${result.label} edit`} /><span>Use in treatment panel</span></button> : <div className="racePlaceholder"><span>{result.status === "running" ? "Editing…" : result.status}</span></div>}</div>
              <div className="raceInfo"><div><h3>{result.label}</h3><span>${result.price.toFixed(3)}</span></div>{result.timing ? <dl><div><dt>Browser</dt><dd>{(result.timing.browserEndToEndMs / 1000).toFixed(2)}s</dd></div><div><dt>Server</dt><dd>{(result.timing.serverEndToEndMs / 1000).toFixed(2)}s</dd></div></dl> : <p>{result.error || "Waiting for its turn"}</p>}</div>
            </article>)}
          </div>}
        </div>}

        {labMode === "video" && <div className="labBody">
          <div className="videoWorkbench">
            <div className="videoControls">
              <label>Video model<select className="modelSelect" value={selectedVideoModel} onChange={(event) => { const next = event.target.value as VideoModelKey; setSelectedVideoModel(next); setVideoPrompt(VIDEO_MODELS.find((model) => model.id === next)!.prompt); }}>{VIDEO_MODELS.map((model) => <option key={model.id} value={model.id}>{model.label} · {model.priceLabel}</option>)}</select></label>
              <label>Model-aware prompt<textarea value={videoPrompt} onChange={(event) => setVideoPrompt(event.target.value)} /></label>
              <div className="videoEstimate"><span>{selectedVideoConfig.needsImage ? "Source image required" : selectedVideoConfig.optionalImage ? "Source image optional" : "Text prompt only"}</span><strong>{selectedVideoConfig.priceLabel}</strong></div>
              <button className="labAction" disabled={videoRunning || !videoPrompt.trim() || (selectedVideoConfig.needsImage && !videoSourceBlob)} onClick={() => void runVideo()}>{videoRunning ? "Generating video…" : `Run ${selectedVideoConfig.label}`}</button>
            </div>
            <div className="sourcePicker videoSourcePicker">
              {(selectedVideoConfig.needsImage || selectedVideoConfig.optionalImage) && <><label>Reference image<input type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) setVideoSource(file); }} /></label>{sourceBlob && <button type="button" onClick={() => setVideoSource(sourceBlob)}>Use current result</button>}</>}
              {videoSourceUrl ? <img src={videoSourceUrl} alt="Video source" /> : <div className="sourceEmpty">{selectedVideoConfig.needsImage ? "Upload a source image" : selectedVideoConfig.optionalImage ? "Optional image reference" : "This model uses text only"}</div>}
            </div>
          </div>
          {videoResult && <article className={`videoResult race-${videoResult.status}`}>
            <div className="videoResultMedia">{videoResult.url ? <video src={videoResult.url} controls loop playsInline /> : <div className="racePlaceholder"><span>{videoResult.status === "running" ? "Pruna is generating the video…" : videoResult.status}</span></div>}</div>
            <div className="raceInfo"><div><h3>{videoResult.label}</h3><span>{selectedVideoConfig.priceLabel}</span></div>{videoResult.timing ? <dl><div><dt>Browser end-to-end</dt><dd>{(videoResult.timing.browserEndToEndMs / 1000).toFixed(2)}s</dd></div><div><dt>Download</dt><dd>{(videoResult.timing.prunaDownloadMs / 1000).toFixed(2)}s</dd></div></dl> : <p>{videoResult.error || "Polling generation status. This can take several minutes."}</p>}</div>
          </article>}
        </div>}
        {false && <div className="labBody">
          <div className="labControls"><div className="eyebrow">1 · Upload → 2 · edit approved still</div><label>Source image<input type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) { setEditSource(file); setVideoSource(file); } }} /></label>{sourceBlob && <button type="button" onClick={() => { setEditSource(sourceBlob); setVideoSource(sourceBlob); }}>Use current generated image</button>}<label>Edit instruction<textarea value={editPrompt} onChange={(event) => setEditPrompt(event.target.value)} /></label><button className="labAction" disabled={!editSourceBlob || editRunning} onClick={() => void runEditModels(EDIT_MODELS.filter((model) => model.id === "p-image-edit"))}>{editRunning ? "Editing…" : "Edit with P-Image"}</button></div>
          <div className="sourcePicker">{editSourceUrl ? <img src={editSourceUrl} alt="PixelPuri source" /> : <div className="sourceEmpty">Upload a still to begin</div>}<p>Use the approved edited still as both first and last frame for a loop.</p></div>
          {editRace.filter((result) => result.status === "succeeded").map((result) => <article className="raceCard" key={result.model}><div className="raceMedia"><img src={result.url} alt="Edited still" /></div><div className="raceInfo"><h3>3 · Approved edited still</h3><button className="labAction" onClick={() => { setVideoSource(result.blob!); setSelectedVideoModel("wan-i2v"); }}>Use as first + last frame</button></div></article>)}
          <div className="labControls"><div className="eyebrow">4 · Generate seamless Wan loop</div><label>Motion prompt<textarea value={videoPrompt} onChange={(event) => setVideoPrompt(event.target.value)} /></label><button className="labAction" disabled={videoRunning || !videoSourceBlob || !videoPrompt.trim()} onClick={() => void runVideo()}>{videoRunning ? "Generating loop…" : "Generate Wan loop"}</button></div>
          <div className="sourcePicker">{videoSourceUrl ? <img src={videoSourceUrl} alt="Loop frame" /> : <div className="sourceEmpty">Approve an edit or upload a frame</div>}{videoResult?.url && <video src={videoResult.url} controls loop playsInline />}</div>
        </div>}
        {error && labMode !== "generate" && <p className="labError" role="alert">{error}</p>}
      </section>

      <section className="historySection">
        <div className="historyHeading"><div><p className="eyebrow">DURABLE BENCHMARK LOG</p><h2>Recent generations</h2></div><button onClick={() => void loadRuns()}>Refresh</button></div>
        {runs.length ? <div className="historyGrid" aria-label="Recent generation comparisons">
          {runs.map((run) => <article className="runCard" key={run.id}>
            {run.imageKey && run.contentType?.startsWith("video/") ? <div className="historyVideo"><video src={`/api/run-image?id=${run.id}`} controls preload="metadata" /></div> : run.imageKey ? <button className="historyImageButton" onClick={() => void showSavedRun(run)} type="button" aria-label={`Load ${run.subject} in the treatment preview`}>
              <img src={`/api/run-image?id=${run.id}`} alt={`${run.style} — ${run.subject}`} loading="lazy" />
              <span>{loadingSavedId === run.id ? "Loading…" : "Load + apply filters"}</span>
            </button> : <div className="missingPreview"><span>Metadata only</span><small>Generated before image saving</small></div>}
            <div className="runCardBody">
              <div className="runCardTop"><span className={`status status-${run.status}`}>{run.status}</span><time>{new Date(`${run.createdAt}Z`).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</time></div>
              <h3>{run.subject}</h3>
              <p>{run.model} · {run.style} · {run.background}{run.preset ? ` · ${run.preset}` : ""}</p>
              <dl><div><dt>Browser</dt><dd>{run.browserEndToEndMs == null ? "—" : `${(run.browserEndToEndMs / 1000).toFixed(2)}s`}</dd></div><div><dt>Server</dt><dd>{run.serverEndToEndMs == null ? "—" : `${(run.serverEndToEndMs / 1000).toFixed(2)}s`}</dd></div></dl>
            </div>
          </article>)}
        </div> : <p className="noRuns">No persisted runs yet. Your next live generation will appear here.</p>}
      </section>
      </>}
    </main>
  );
}
