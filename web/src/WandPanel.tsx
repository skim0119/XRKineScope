import { useEffect, useRef, useState } from "react";
import { scaledLens, type LensCache, type Marker, type Pixel, type RgbaImage, type Rigid } from "./anchors";
import { bodyPoses, type SceneSample } from "./scene";
import { fitWand, wandPoints, worldPose, type View, type Triple, type Fit } from "./wand";
import { SweepPanel } from "./SweepPanel";
import type { Sample } from "./sweep";

type Props = {
  image: RgbaImage;
  cache: LensCache;
  markers: readonly Marker[];
  samples: readonly SceneSample[];
  initialBody: string;
  date: number | null;
  save: (
    pose: Rigid,
    rms: number,
    width: number,
    height: number,
    body: string,
    at: Rigid,
    lagMs?: number,
  ) => Promise<boolean>;
};

export function WandPanel({ image, cache, markers, samples, initialBody, save, date }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [active, setActive] = useState(false);
  const [body, choose] = useState(initialBody);
  const [views, keep] = useState<View[]>([]);
  const [frozen, freeze] = useState<{ image: RgbaImage; points: Triple } | null>(null);
  const [pixels, click] = useState<Pixel[]>([]);
  const [fit, setFit] = useState<Fit | null>(null);
  const [message, tell] = useState("");
  const [saving, setSaving] = useState(false);
  const bodies = bodyPoses(samples);
  const at = bodies.find((b) => b.name === body)?.pose;
  const shown = frozen?.image ?? image;
  const { width, height } = shown;
  const lens = scaledLens(cache, width, height);
  const points = active && at ? wandPoints(markers, at) : null;
  const history = useRef<Sample[]>([]);
  const [auto, toggle] = useState(false);
  useEffect(() => {
    history.current = [];
  }, [body, active]);
  useEffect(() => {
    if (!points) return;
    const now = Date.now();
    history.current = history.current.filter((s) => s.date > now - 1500 && s.date < now);
    history.current.push({ date: now, points });
  }, [markers]);
  const labels = ["short end", "interior", "long end"];
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!active || !ctx) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(shown.rgba), width, height), 0, 0);
    ctx.strokeStyle = "#ff5830";
    ctx.lineWidth = 2;
    for (const { u, v } of pixels) {
      ctx.beginPath();
      ctx.arc(u, v, 10, 0, 2 * Math.PI);
      ctx.stroke();
    }
  }, [shown, pixels, active, width, height]);

  function update(next: View[]) {
    keep(next);
    click([]);
    freeze(null);
    const result = fitWand(lens, next);
    setFit(result);
    tell(
      next.length < 3
        ? "Vary depth and tilt between views."
        : !result || result.rms > 3
          ? "Check the marker order or add another view."
          : "Manual fit ready.",
    );
  }
  async function publish(result: Fit, lagMs?: number) {
    if (!at) return;
    setSaving(true);
    try {
      const ok = await save(worldPose(result, at), result.rms, width, height, body, at, lagMs);
      tell(ok ? "Camera registration saved." : "Could not save. Check camera body assignment.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <button
        type="button"
        onClick={() => {
          setActive(true);
          dialog.current?.showModal();
        }}
      >
        CW500 calibration
      </button>
      <dialog
        ref={dialog}
        className="wand"
        onClose={() => {
          setActive(false);
          toggle(false);
        }}
      >
        <header>
          <strong>CW500 · configuration A</strong>
          <button type="button" onClick={() => dialog.current?.close()}>
            Close
          </button>
        </header>
        <label>
          Camera body
          <select value={body} disabled={!!views.length || !!frozen} onChange={(e) => choose(e.target.value)}>
            <option value="">Choose a tracked body</option>
            {bodies.map((b) => (
              <option key={b.name} value={b.name}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        <canvas
          hidden={auto}
          ref={canvas}
          width={width}
          height={height}
          aria-label="Wand image"
          style={{ cursor: frozen ? "crosshair" : "default" }}
          onClick={(e) => {
            if (!frozen || pixels.length >= 3) return;
            const r = e.currentTarget.getBoundingClientRect();
            click([
              ...pixels,
              { u: ((e.clientX - r.left) * width) / r.width, v: ((e.clientY - r.top) * height) / r.height },
            ]);
          }}
        />
        {auto && fit ? (
          <SweepPanel
            image={image}
            date={date}
            lens={lens}
            seed={fit}
            history={history}
            disabled={!at || saving}
            back={() => toggle(false)}
            save={(result) => publish(result, result.lagMs)}
          />
        ) : (
          <>
            <p>
              {frozen
                ? pixels.length === 3
                  ? "Check all three centers."
                  : "Click the " + labels[pixels.length] + " sphere."
                : !at
                  ? "Choose the rigid body attached to the camera."
                  : !points
                    ? "Show one complete CW500 to mocap."
                    : "Hold steady, then freeze. Short end is nearest the interior sphere."}
            </p>
            <div>
              {frozen ? (
                <>
                  <button disabled={!pixels.length} onClick={() => click(pixels.slice(0, -1))}>
                    Undo click
                  </button>
                  <button
                    onClick={() => {
                      freeze(null);
                      click([]);
                    }}
                  >
                    Discard
                  </button>
                  <button
                    disabled={pixels.length !== 3}
                    onClick={() => update([...views, { points: frozen.points, pixels }])}
                  >
                    Keep view
                  </button>
                </>
              ) : (
                <>
                  <button
                    disabled={!points}
                    onClick={() => {
                      if (!points) return;
                      const latest = history.current.at(-1);
                      if (!latest || Date.now() - latest.date > 350 || (date && Date.now() - date > 800)) {
                        tell("Waiting for fresh video and mocap.");
                        return;
                      }
                      freeze({ image, points });
                    }}
                  >
                    Freeze view
                  </button>
                  <button disabled={!views.length} onClick={() => update(views.slice(0, -1))}>
                    Undo view
                  </button>
                  <button disabled={!views.length} onClick={() => update([])}>
                    Clear views
                  </button>
                  <button disabled={!fit || fit.rms > 3 || !at || saving} onClick={() => fit && publish(fit)}>
                    Save manual fit
                  </button>
                  <button
                    className="sweep-option"
                    disabled={!fit || fit.rms > 3 || !at || saving}
                    onClick={() => {
                      tell("");
                      toggle(true);
                    }}
                  >
                    Automatic sweep <span className="experimental">Experimental</span>
                  </button>
                </>
              )}
            </div>
          </>
        )}
        <p role="status">
          {views.length} {views.length === 1 ? "view" : "views"} · {fit ? fit.rms.toFixed(2) + " px RMS" : "Minimum 3 views"}
          {message && " · " + message}
        </p>
      </dialog>
    </>
  );
}
