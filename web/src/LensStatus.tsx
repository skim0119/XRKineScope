import { sameFrameShape } from "./camera";
import { parseCalibrationCache, type CalibrationCache } from "./session";

export function readLens(body: unknown) {
  if (!body || typeof body !== "object" || !("cache" in body)) throw Error("Missing lens response");
  if (body.cache === null) return null;
  const cache = parseCalibrationCache(body.cache);
  if (!cache) throw Error("Invalid lens calibration");
  return cache;
}

type Props = {
  ready: boolean;
  failed: boolean;
  cache: CalibrationCache | null;
  frame?: { width: number; height: number } | null;
};

export function LensStatus({ ready, failed, cache, frame }: Props) {
  const mismatch = cache && frame && frame.width > 0 && frame.height > 0 &&
    !sameFrameShape(frame.width, frame.height, cache.width, cache.height);
  const message = !ready ? "Checking lens…"
    : failed ? "Could not load lens calibration"
    : !cache ? "Lens not calibrated"
    : mismatch ? `Frame shape differs · Recalibrate lens (saved at ${cache.width}×${cache.height})`
    : `Lens calibrated · ${cache.width}×${cache.height} · ${cache.rms.toFixed(2)} px RMS`;
  return <p role="status" className={`lens-status ${!ready ? "" : failed || !cache || mismatch ? "warn" : "ok"}`}>{message}</p>;
}
