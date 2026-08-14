"use client";

import { useEffect, useRef, useState } from "react";

const TREATMENT =
  "Crisp dark warm brown-black ink lines but VERY low ink coverage. High key, airy, minimal, restrained, elegant. Single ink colour. Square composition with the subject centered and fully visible, with generous even empty paper on every side. No text, no labels, no logos, no border or frame, no heavy shading, no dense cross-hatching, no dark masses, no grey wash.";

const PRESETS = [
  {
    label: "Place",
    prompt: `A fine line engraving of the San Francisco peninsula seen from the water on clean warm off-white paper, drawn very sparsely: hills as a few contour lines, a light suggestion of the street grid, three small sailing boats. ${TREATMENT}`,
  },
  {
    label: "Work",
    prompt: `A fine line engraving of a quiet studio desk on clean warm off-white paper, drawn very sparsely: a drafting table seen from the side, a few loose sheets of paper, a task lamp, an empty chair. ${TREATMENT}`,
  },
  {
    label: "Gathering",
    prompt: `A fine line engraving of an empty gathering room on clean warm off-white paper, drawn very sparsely: a few rows of simple folding chairs, a low stage, a garland of small hanging lights overhead. No people. ${TREATMENT}`,
  },
  {
    label: "Quiet",
    prompt: `A fine line engraving of a still window looking onto open sky on clean warm off-white paper, drawn very sparsely: a simple window frame, one small plant on the sill, a few clouds suggested with single lines. No people, nobody watching. ${TREATMENT}`,
  },
  {
    label: "Product",
    prompt: `A fine line engraving of a coffee branch in the style of an antique botanical plate on clean warm off-white paper, drawn very sparsely: one sprig with a few leaves and coffee cherries, and two loose beans beside it. ${TREATMENT}`,
  },
  {
    label: "Class",
    prompt: `A fine line engraving of a dhol, the Punjabi barrel drum, resting on its side on clean warm off-white paper, drawn very sparsely: its rope lacing and shoulder strap loose beside it, two slim beaters, and a few stalks of wheat. ${TREATMENT}`,
  },
] as const;

const DEFAULT_PROMPT = PRESETS[5].prompt;

type Timing = {
  generationReadyMs: number;
  prunaDownloadMs: number;
  serverEndToEndMs: number;
  browserEndToEndMs: number;
};

export default function Home() {
  const [prompt, setPrompt] = useState(DEFAULT_PROMPT);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [timing, setTiming] = useState<Timing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const lastUrl = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
    };
  }, []);

  async function generate() {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || loading) return;

    setLoading(true);
    setError(null);
    const browserStart = performance.now();

    try {
      const response = await fetch("/api/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: cleanPrompt }),
      });

      if (!response.ok) {
        const detail = await response.json().catch(() => null);
        throw new Error(detail?.error || `Generation failed (${response.status})`);
      }

      const blob = await response.blob();
      const browserEndToEndMs = performance.now() - browserStart;
      const nextUrl = URL.createObjectURL(blob);
      if (lastUrl.current) URL.revokeObjectURL(lastUrl.current);
      lastUrl.current = nextUrl;
      setImageUrl(nextUrl);
      setTiming({
        generationReadyMs: Number(response.headers.get("X-Generation-Ready-Ms")),
        prunaDownloadMs: Number(response.headers.get("X-Pruna-Download-Ms")),
        serverEndToEndMs: Number(response.headers.get("X-Server-End-To-End-Ms")),
        browserEndToEndMs,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Generation failed");
    } finally {
      setLoading(false);
    }
  }

  function downloadMetadata() {
    if (!timing) return;
    const metadata = {
      provider: "pruna",
      model: "p-image",
      createdAt: new Date().toISOString(),
      prompt: prompt.trim(),
      input: { aspect_ratio: "1:1", seed: 42 },
      timingMs: timing,
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(metadata, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `pruna-p-image-${Date.now()}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main>
      <header className="topbar">
        <div className="brand">
          <span className="brandMark" aria-hidden="true" />
          <span>Image speed / quality bench</span>
        </div>
        <div className="modelChip">
          <span className="liveDot" aria-hidden="true" />
          Pruna · p-image
        </div>
      </header>

      <section className="intro">
        <p className="eyebrow">RUN 001 · ISOLATED LINE ART</p>
        <h1>One prompt. One object.<br />Real end-to-end time.</h1>
        <p className="lede">
          The clock starts before the API request and stops after the image reaches this browser.
        </p>
      </section>

      <section className="workbench">
        <div className="controlPanel">
          <div className="panelHeading">
            <span>Prompt</span>
            <span>{prompt.length} chars</span>
          </div>
          <div className="presets" aria-label="Form context prompt presets">
            {PRESETS.map((preset) => (
              <button
                className={prompt === preset.prompt ? "isActive" : ""}
                key={preset.label}
                onClick={() => setPrompt(preset.prompt)}
                type="button"
              >
                {preset.label}
              </button>
            ))}
          </div>
          <textarea
            aria-label="Image prompt"
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            spellCheck={false}
          />

          <dl className="settings">
            <div><dt>Model</dt><dd>p-image</dd></div>
            <div><dt>Aspect</dt><dd>1:1</dd></div>
            <div><dt>Seed</dt><dd>42</dd></div>
          </dl>

          <button className="generateButton" onClick={generate} disabled={loading || !prompt.trim()}>
            <span>{loading ? "Generating…" : "Generate test image"}</span>
            <span aria-hidden="true">{loading ? "···" : "→"}</span>
          </button>
          {error && <p className="error" role="alert">{error}</p>}
        </div>

        <div className="outputPanel">
          <div className="panelHeading">
            <span>Output</span>
            <span>{imageUrl ? "ready" : "waiting"}</span>
          </div>
          <div className={`canvas ${loading ? "isLoading" : ""}`}>
            {imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={imageUrl} alt="Generated line-art result" />
            ) : (
              <div className="emptyState">
                <div className="objectGlyph" aria-hidden="true">
                  <span /><span /><span />
                </div>
                <p>{loading ? "Pruna is drawing…" : "Your first result appears here"}</p>
              </div>
            )}
          </div>
          {imageUrl && (
            <div className="downloadRow">
              <a href={imageUrl} download={`pruna-p-image-${Date.now()}.jpg`}>Download image</a>
              <button onClick={downloadMetadata}>Download metadata</button>
            </div>
          )}
        </div>
      </section>

      <section className="metrics" aria-label="Latency measurements">
        <div className="metric primaryMetric">
          <span>Browser end-to-end</span>
          <strong>{timing ? `${(timing.browserEndToEndMs / 1000).toFixed(3)}s` : "—"}</strong>
          <small>click → image bytes received</small>
        </div>
        <div className="metric">
          <span>Generation ready</span>
          <strong>{timing ? `${(timing.generationReadyMs / 1000).toFixed(3)}s` : "—"}</strong>
          <small>request → delivery URL</small>
        </div>
        <div className="metric">
          <span>Pruna download</span>
          <strong>{timing ? `${(timing.prunaDownloadMs / 1000).toFixed(3)}s` : "—"}</strong>
          <small>delivery URL → server</small>
        </div>
        <div className="metric">
          <span>Server end-to-end</span>
          <strong>{timing ? `${(timing.serverEndToEndMs / 1000).toFixed(3)}s` : "—"}</strong>
          <small>API request → image bytes</small>
        </div>
      </section>
    </main>
  );
}
