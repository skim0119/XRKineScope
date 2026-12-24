import { useEffect, useRef, useState, type RefObject } from "react";
import { project, type Lens, type Pixel, type RgbaImage } from "./anchors";
import type { Fit } from "./wand";
import { detect, pathAt, pointsAt, solveSweep, type Observation, type Result, type Sample } from "./sweep";

type Row = Observation & { image: RgbaImage; use: boolean };
type Props = {
  lens: Lens;
  image: RgbaImage;
  date: number | null;
  seed: Fit;
  history: RefObject<Sample[]>;
  disabled: boolean;
  back: () => void;
  save: (result: Result) => void;
};

export function SweepPanel({ lens, image, date, seed, history, disabled, back, save }: Props) {
  const [rows, setRows] = useState<Row[]>([]);
  const [capturing, run] = useState(false);
  const [result, fit] = useState<Result | null>(null);
  const [index, select] = useState(0);
  const [note, tell] = useState("Sweep in both directions at different speeds.");
  const last = useRef(0);
  const canvas = useRef<HTMLCanvasElement>(null);
  const row = rows[index];
  const accepted = rows.filter((s) => s.use);
  const acceptedIndex = accepted.indexOf(row);
  const frame = row?.image ?? image;
  const { width, height } = frame;
  useEffect(() => {
    if (!capturing) return;
    const timer = window.setTimeout(() => run(false), 30000);
    return () => window.clearTimeout(timer);
  }, [capturing]);
  // A mocap sample newer than the video timestamp is needed for interpolation.
  // Wait a frame on fast USB connections where display may lead mocap delivery.
  const pending = useRef<{ image: RgbaImage; date: number } | null>(null);
  useEffect(() => {
    if (!capturing || !date || date - last.current < 240) return;
    const previous = pending.current;
    pending.current = { date, image };
    if (!previous || previous.date - last.current < 240) return;
    const path = pathAt(history.current, previous.date);
    if (!path) {
      tell("Waiting for continuous mocap and timed camera frames.");
      return;
    }
    last.current = previous.date;
    const pixels = detect(previous.image, lens, seed, path);
    setRows([...rows, { image: previous.image, path, pixels: pixels ?? [], use: !!pixels }]);
    select(rows.length);
    tell(pixels ? "Three spheres detected" : "Skipped. Keep all spheres in view.");
    if (rows.length >= 59) run(false);
  }, [date, capturing]);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(frame.rgba), width, height), 0, 0);
    if (!row) return;
    ctx.lineWidth = 2;
    ctx.strokeStyle = "#00ffd0";
    for (const p of row.pixels) {
      ctx.beginPath();
      ctx.arc(p.u, p.v, 10, 0, 2 * Math.PI);
      ctx.stroke();
    }
    if (!result) return;
    ctx.strokeStyle = "#ffae00";
    for (const point of pointsAt(row.path, result.lagMs)) {
      const p = project(lens, result.pose, point);
      if (!p) continue;
      ctx.beginPath();
      ctx.moveTo(p.u - 6, p.v);
      ctx.lineTo(p.u + 6, p.v);
      ctx.moveTo(p.u, p.v - 6);
      ctx.lineTo(p.u, p.v + 6);
      ctx.stroke();
    }
  }, [row, frame, result, width, height, lens]);

  function replace(pixels: Pixel[], use: boolean) {
    fit(null);
    setRows(rows.map((r, i) => (i === index ? { ...r, pixels, use } : r)));
    tell(
      pixels.length === 3
        ? "Fit again to check changes."
        : "Click " + ["short end", "interior", "long end"][pixels.length] + ".",
    );
  }
  return (
    <>
      <canvas
        ref={canvas}
        width={width}
        height={height}
        aria-label="Review sweep"
        onClick={(e) => {
          if (capturing || !row) return;
          const r = e.currentTarget.getBoundingClientRect();
          const p = { u: ((e.clientX - r.left) * width) / r.width, v: ((e.clientY - r.top) * height) / r.height };
          const pixels = row.pixels.slice();
          if (pixels.length === 3) {
            const distances = pixels.map((q) => Math.hypot(p.u - q.u, p.v - q.v));
            pixels[distances.indexOf(Math.min(...distances))] = p;
          } else pixels.push(p);
          replace(pixels, pixels.length === 3);
        }}
      />
      <p role="status">
        {accepted.length} selected · {rows.length - accepted.length} skipped ·{" "}
        {date ? note : "Waiting for camera frame timestamps"}
      </p>
      {!capturing && row && (
        <label>
          Frame {index + 1} · {row.use ? "Selected" : "Skipped"}
          {result && acceptedIndex >= 0 ? " · " + result.errors[acceptedIndex].toFixed(2) + " px RMS" : ""}
          <input
            type="range"
            aria-label="Review frame"
            min={0}
            max={rows.length - 1}
            value={index}
            onChange={(e) => select(+e.target.value)}
          />
          <button onClick={() => replace([], false)}>Remark spheres</button>
          <button disabled={row.pixels.length !== 3} onClick={() => replace(row.pixels, !row.use)}>
            {row.use ? "Exclude" : "Include"}
          </button>
        </label>
      )}
      {result && (
        <p>
          Delay {result.lagMs} ms · RMS {result.rms.toFixed(2)} px · held out {result.validation.toFixed(2)} px ·{" "}
          {result.rejected} training outliers
        </p>
      )}
      <div>
        <button disabled={capturing} onClick={back}>
          Manual views
        </button>
        {capturing ? (
          <button onClick={() => run(false)}>Stop sweep</button>
        ) : (
          <button
            disabled={disabled || !date}
            onClick={() => {
              pending.current = null;
              setRows([]);
              select(0);
              fit(null);
              run(true);
            }}
          >
            {row ? "New sweep" : "Start sweep"}
          </button>
        )}
        <button
          disabled={capturing || accepted.length < 15}
          onClick={() => {
            try {
              fit(solveSweep(lens, seed, accepted));
              tell("Green circles show detections. Gold crosses show mocap.");
            } catch (e) {
              fit(null);
              tell(e instanceof Error ? e.message : "Fit failed");
            }
          }}
        >
          Verify fit
        </button>
        <button disabled={!result || disabled} onClick={() => result && save(result)}>
          Save pose and delay
        </button>
      </div>
    </>
  );
}
