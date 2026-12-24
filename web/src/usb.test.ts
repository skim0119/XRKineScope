import { expect, it, vi } from "vitest";
import { UsbWriter } from "./usb";

it("stops once on USB backlog and never publishes the truncated clip", async () => {
  const writer = new UsbWriter("test", 1);
  const stop = vi.fn();
  const chunk = { size: 16 * 1024 * 1024 } as Blob;
  writer.append(chunk, "video/mp4", stop);
  writer.append(chunk, "video/mp4", stop);
  expect(stop).not.toHaveBeenCalled();
  writer.append(chunk, "video/mp4", stop);
  writer.append(chunk, "video/mp4", stop);
  expect(stop).toHaveBeenCalledTimes(1);
  await expect(writer.finish()).rejects.toThrow("Incomplete USB clip");
});
