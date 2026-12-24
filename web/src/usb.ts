/** Append in encoder order. The finished clip goes through normal take finalization. */
export class UsbWriter {
  private offset = 0;
  private queue = Promise.resolve();
  private mime = "";
  private failed = false;
  private pendingBytes = 0;
  private readonly path: string;

  constructor(camera: string, date: number) {
    const suffix = crypto.getRandomValues(new Uint16Array(1))[0].toString().padStart(5, "0");
    this.path = "/api/usb-chunk?camera=" + encodeURIComponent(camera) + "&id=" + date + suffix;
  }

  append(chunk: Blob, mime: string, fail: () => void) {
    if (this.failed) return;
    // Include the in-flight request. Never silently drop a chunk and publish a partial clip.
    if (this.pendingBytes + chunk.size > 32 * 1024 * 1024) {
      this.failed = true;
      fail();
      return;
    }
    this.pendingBytes += chunk.size;
    this.queue = this.queue.then(async () => {
      if (this.failed) return;
      this.mime ||= mime || chunk.type;
      const result = await this.send(chunk);
      if (result.offset !== this.offset + chunk.size) throw Error("USB byte count mismatch");
      this.offset = result.offset;
    }).catch(() => {
      if (this.failed) return;
      this.failed = true;
      fail();
    }).finally(() => { this.pendingBytes -= chunk.size; });
  }

  async finish(): Promise<string> {
    await this.queue;
    if (this.failed || !this.offset) throw Error("Incomplete USB clip. Check capture storage.");
    const result = await this.send();
    if (!result.file) throw Error("Missing USB clip");
    return result.file;
  }

  private async send(body?: Blob) {
    const url = this.path + "&offset=" + this.offset + (body ? "" : "&finish");
    const response = await fetch(url, {method:"POST", headers:{"content-type":this.mime}, body,
      signal: AbortSignal.timeout(30_000)});
    if (!response.ok) throw Error("USB write failed");
    return response.json();
  }
}
