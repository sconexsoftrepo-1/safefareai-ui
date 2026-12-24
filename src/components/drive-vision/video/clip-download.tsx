"use client";

import { useState } from "react";
import { Download, ExternalLink, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { downloadEvidence, type DownloadDeps, type DownloadResult } from "../alerts/evidence-model";

/**
 * Download MP4 for a READY clip export: the file at the job's `url`, fetched by the alert-evidence downloader
 * (same-origin links save directly; other hosts need CORS; large videos stream to disk where the browser can).
 * The URL is used exactly as the server gave it (signed query kept); no app token is sent to the file host.
 * If the host blocks the download, nothing is claimed: the user can open the real file in a new tab instead.
 */
export function ClipDownload({ url, fileBase }: { url: string; fileBase: string }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DownloadResult | null>(null);

  async function run() {
    if (busy) return;
    setBusy(true);
    setResult(null);
    const picker = (window as unknown as { showSaveFilePicker?: DownloadDeps["showSaveFilePicker"] }).showSaveFilePicker;
    try {
      setResult(
        await downloadEvidence(
          { url, fileBase, contentType: "video/mp4", kind: "video", sizeBytes: null },
          {
            fetch: (u, init) => fetch(u, init),
            origin: location.origin,
            saveLink: (href, fileName) => {
              const a = document.createElement("a");
              a.href = href;
              a.download = fileName;
              a.rel = "noopener";
              a.click();
            },
            createObjectURL: (blob) => URL.createObjectURL(blob),
            revokeObjectURL: (u) => URL.revokeObjectURL(u),
            showSaveFilePicker: picker ? (options) => picker.call(window, options) : undefined,
          }
        )
      );
    } catch {
      setResult({ status: "failed", reason: "refused", message: "The download stopped before it finished, so nothing was saved." });
    } finally {
      setBusy(false);
    }
  }

  const failed = result?.status === "failed";
  const message = failed
    ? result.reason === "blocked"
      ? "The file server doesn't let this app save the file directly. Open it in a new tab and save it from there."
      : result.message
    : result?.status === "saved"
      ? `Saved ${result.fileName}`
      : result?.status === "started"
        ? `Download started: ${result.fileName}`
        : null;

  return (
    <span className="flex flex-wrap items-center justify-end gap-2">
      {message ? (
        <span className={cn("text-xs", failed ? "text-danger" : "text-success")} role="status">
          {message}
        </span>
      ) : null}
      {failed && result.reason === "blocked" ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-brand-deep hover:underline">
          Open file <ExternalLink className="size-3.5" aria-hidden />
        </a>
      ) : null}
      <Button size="sm" variant="outline" onClick={() => void run()} disabled={busy}>
        {busy ? <Loader2 className="animate-spin" /> : <Download />} {busy ? "Downloading…" : "Download MP4"}
      </Button>
    </span>
  );
}
