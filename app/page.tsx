"use client";

import { useEffect, useMemo, useRef, useState } from "react";

type StyleKey = "engraving" | "pixel";
type BackgroundKey = "minimal" | "solid" | "blob";
type PreviewKey = "original" | "multiply" | "chroma";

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
  imageBytes: number | null;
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

function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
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
  const [keyColor, setKeyColor] = useState("#78F28A");
  const [tolerance, setTolerance] = useState(82);
  const [sourceBlob, setSourceBlob] = useState<Blob | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [keyedBlob, setKeyedBlob] = useState<Blob | null>(null);
  const [keyedUrl, setKeyedUrl] = useState<string | null>(null);
  const [timing, setTiming] = useState<Timing | null>(null);
  const [runs, setRuns] = useState<Run[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const lastRun = useRef<Record<string, unknown> | null>(null);
  const sourceUrlRef = useRef<string | null>(null);

  const prompt = useMemo(
    () => buildPrompt(style, subject.trim(), elements.trim(), background, backgroundColor),
    [style, subject, elements, background, backgroundColor],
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

  function choosePreset(next: typeof PRESETS[number]) {
    setPreset(next.label);
    setSubject(next.subject);
    setElements(next.elements);
  }

  async function logRun(payload: Record<string, unknown>) {
    await fetch("/api/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }).catch(() => null);
    await loadRuns();
  }

  async function generate() {
    if (!subject.trim() || !elements.trim() || loading) return;
    const runBase = { preset, style, subject: subject.trim(), elements: elements.trim(), background, backgroundColor, prompt };
    lastRun.current = runBase;
    setLoading(true);
    setError(null);
    const browserStart = performance.now();

    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      if (!response.ok) {
        const detail = await response.json().catch(() => null);
        throw new Error(detail?.error || `Generation failed (${response.status})`);
      }

      const blob = await response.blob();
      const nextTiming = {
        generationReadyMs: Number(response.headers.get("X-Generation-Ready-Ms")),
        prunaDownloadMs: Number(response.headers.get("X-Pruna-Download-Ms")),
        serverEndToEndMs: Number(response.headers.get("X-Server-End-To-End-Ms")),
        browserEndToEndMs: performance.now() - browserStart,
      };
      const nextUrl = URL.createObjectURL(blob);
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
      sourceUrlRef.current = nextUrl;
      setSourceBlob(blob);
      setSourceUrl(nextUrl);
      setTiming(nextTiming);
      setKeyColor(backgroundColor);
      setPreview(background === "solid" ? "chroma" : "original");
      void logRun({ ...runBase, status: "succeeded", ...nextTiming, imageBytes: blob.size, contentType: blob.type });
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Generation failed";
      setError(message);
      void logRun({ ...runBase, status: "failed", browserEndToEndMs: performance.now() - browserStart, error: message });
    } finally {
      setLoading(false);
    }
  }

  function downloadMetadata() {
    if (!timing || !lastRun.current) return;
    download(new Blob([JSON.stringify({ provider: "pruna", model: "p-image", createdAt: new Date().toISOString(), ...lastRun.current, timingMs: timing }, null, 2)], { type: "application/json" }), `pruna-run-${Date.now()}.json`);
  }

  const shownUrl = preview === "chroma" ? keyedUrl ?? sourceUrl : sourceUrl;

  return (
    <main>
      <header className="topbar">
        <div className="brand"><span className="brandMark" aria-hidden="true" /><span>Image speed / quality bench</span></div>
        <div className="modelChip"><span className="liveDot" aria-hidden="true" />Pruna · p-image</div>
      </header>

      <section className="intro">
        <p className="eyebrow">PROMPT BUILDER · RUN LOG ENABLED</p>
        <h1>Build the subject.<br />Swap the visual language.</h1>
        <p className="lede">Compare engraving and pixel art, then test CSS blending or export a chroma-keyed transparent PNG.</p>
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

          <dl className="settings"><div><dt>Model</dt><dd>p-image</dd></div><div><dt>Aspect</dt><dd>1:1</dd></div><div><dt>Seed</dt><dd>42</dd></div></dl>
          <button className="generateButton" onClick={generate} disabled={loading || !subject.trim() || !elements.trim()}><span>{loading ? "Generating…" : "Generate test image"}</span><span aria-hidden="true">{loading ? "···" : "→"}</span></button>
          {error && <p className="error" role="alert">{error}</p>}
        </div>

        <div className="outputPanel">
          <div className="panelHeading"><span>Output treatment</span><span>{sourceUrl ? "ready" : "waiting"}</span></div>
          <div className="choiceRow treatmentRow">
            {(["original", "multiply", "chroma"] as PreviewKey[]).map((item) => <button className={preview === item ? "isActive" : ""} disabled={!sourceUrl} key={item} onClick={() => setPreview(item)} type="button">{item}</button>)}
          </div>
          {preview === "chroma" && sourceUrl && <div className="keyControls"><label>Key colour<input type="color" value={keyColor} onChange={(event) => setKeyColor(event.target.value.toUpperCase())} /></label><label>Tolerance <strong>{tolerance}</strong><input type="range" min="8" max="180" value={tolerance} onChange={(event) => setTolerance(Number(event.target.value))} /></label></div>}
          <div className={`canvas ${loading ? "isLoading" : ""} preview-${preview}`}>
            {shownUrl ? <><img src={shownUrl} alt="Generated benchmark result" />{preview === "multiply" && <span className="inkLayer" />}</> : <div className="emptyState"><div className="objectGlyph" aria-hidden="true"><span /><span /><span /></div><p>{loading ? "Pruna is drawing…" : "Your result appears here"}</p></div>}
          </div>
          {sourceBlob && <div className="downloadRow"><button onClick={() => download(sourceBlob, `pruna-source-${Date.now()}.jpg`)}>Source image</button>{keyedBlob && <button onClick={() => download(keyedBlob, `pruna-transparent-${Date.now()}.png`)}>Transparent PNG</button>}<button onClick={downloadMetadata}>Metadata</button></div>}
          {preview === "multiply" && sourceUrl && <p className="treatmentNote">CSS only: grayscale + contrast + multiply + ink tint. The source file stays unchanged.</p>}
          {preview === "chroma" && sourceUrl && <p className="treatmentNote">Pixel removal is real. Adjust the key colour and tolerance, then download the transparent PNG.</p>}
        </div>
      </section>

      <section className="metrics" aria-label="Latency measurements">
        <div className="metric primaryMetric"><span>Browser end-to-end</span><strong>{timing ? `${(timing.browserEndToEndMs / 1000).toFixed(3)}s` : "—"}</strong><small>click → image bytes received</small></div>
        <div className="metric"><span>Generation ready</span><strong>{timing ? `${(timing.generationReadyMs / 1000).toFixed(3)}s` : "—"}</strong><small>request → delivery URL</small></div>
        <div className="metric"><span>Pruna download</span><strong>{timing ? `${(timing.prunaDownloadMs / 1000).toFixed(3)}s` : "—"}</strong><small>delivery URL → server</small></div>
        <div className="metric"><span>Server end-to-end</span><strong>{timing ? `${(timing.serverEndToEndMs / 1000).toFixed(3)}s` : "—"}</strong><small>API request → image bytes</small></div>
      </section>

      <section className="historySection">
        <div className="historyHeading"><div><p className="eyebrow">DURABLE BENCHMARK LOG</p><h2>Recent generations</h2></div><button onClick={() => void loadRuns()}>Refresh</button></div>
        <div className="historyTable" role="table" aria-label="Recent generation runs">
          <div className="historyRow historyLabels" role="row"><span>Time</span><span>Style / subject</span><span>Background</span><span>Browser</span><span>Server</span><span>Status</span></div>
          {runs.length ? runs.map((run) => <div className="historyRow" role="row" key={run.id}><span>{new Date(`${run.createdAt}Z`).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}</span><span><strong>{run.style}</strong>{run.subject}</span><span>{run.background}</span><span>{run.browserEndToEndMs == null ? "—" : `${(run.browserEndToEndMs / 1000).toFixed(2)}s`}</span><span>{run.serverEndToEndMs == null ? "—" : `${(run.serverEndToEndMs / 1000).toFixed(2)}s`}</span><span className={`status status-${run.status}`}>{run.status}</span></div>) : <p className="noRuns">No persisted runs yet. Your next live generation will appear here.</p>}
        </div>
      </section>
    </main>
  );
}
