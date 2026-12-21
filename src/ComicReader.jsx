import React, { useEffect, useState } from "react";
import JSZip from "jszip";
import { ArrowLeft, ChevronLeft, ChevronRight, Maximize2, ZoomIn, ZoomOut, Bookmark, Cloud, UploadCloud } from "lucide-react";

const UPLOAD_CHUNK_SIZE = 10 * 1024 * 1024;

function slugify(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function getObjectKey(issue) {
  const year = String(issue.year || "0000").replace(/[^0-9]/g, "").slice(0, 4);
  const number = String(issue.issue || "0").replace(/[^0-9.]/g, "");
  const padded = number.includes(".") ? number : number.padStart(2, "0");
  return `comics/${slugify(issue.series)}/${year}/${padded}.cbz`;
}

export default function ComicReader({ issue, onBack }) {
  const [pages, setPages] = useState([]);
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState("fit");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fileName, setFileName] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [cloudStatus, setCloudStatus] = useState("checking");
  const key = "dda-reader-" + issue.id;
  const objectKey = getObjectKey(issue);
  const [saved, setSaved] = useState(() => {
    try { return Number(localStorage.getItem(key) || 0); } catch { return 0; }
  });

  useEffect(() => () => pages.forEach((item) => URL.revokeObjectURL(item.url)), [pages]);

  useEffect(() => {
    if (!pages.length) return;
    const onKey = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault(); move(page + 1);
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault(); move(page - 1);
      } else if (event.key === "Home") {
        event.preventDefault(); move(0);
      } else if (event.key === "End") {
        event.preventDefault(); move(pages.length - 1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pages.length, page]);

  useEffect(() => {
    let active = true;
    async function openCloudCopy() {
      setLoading(true); setError(""); setCloudStatus("checking");
      setPages([]); setPage(0); setSelectedFile(null);
      try {
        const encodedKey = objectKey.split("/").map(encodeURIComponent).join("/");
        const response = await fetch(`/api/comics/${encodedKey}`, {
          credentials: "same-origin", cache: "no-store",
        });
        if (response.status === 404) {
          if (active) setCloudStatus("missing");
          return;
        }
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error || `Could not load cloud comic (${response.status}).`);
        }
        const blob = await response.blob();
        if (!active) return;
        await loadBlob(blob, objectKey.split("/").pop());
        if (active) setCloudStatus("available");
      } catch (cause) {
        if (active) {
          setError(cause.message || "Could not load the cloud copy.");
          setCloudStatus("error");
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    openCloudCopy();
    return () => { active = false; };
  }, [objectKey]);

  const progress = pages.length ? Math.round(((page + 1) / pages.length) * 100) : 0;

  async function loadBlob(blob, name) {
    const zip = await JSZip.loadAsync(blob);
    const entries = Object.values(zip.files)
      .filter((file) => !file.dir && /\.(jpe?g|png|webp|gif)$/i.test(file.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
    if (!entries.length) throw new Error("No image pages found in this CBZ.");
    const next = [];
    try {
      for (const entry of entries) {
        const pageBlob = await entry.async("blob");
        next.push({ name: entry.name, url: URL.createObjectURL(pageBlob) });
      }
    } catch (cause) {
      next.forEach((item) => URL.revokeObjectURL(item.url));
      throw cause;
    }
    setPages(next);
    setFileName(name);
    const savedPage = Number(localStorage.getItem(key) || 0);
    setPage(Math.min(Math.max(0, savedPage), next.length - 1));
  }

  async function loadFile(file) {
    if (!file) return;
    setLoading(true); setError(""); setPages([]); setPage(0);
    setFileName(file.name); setSelectedFile(file); setCloudStatus("missing");
    try {
      await loadBlob(file, file.name);
    } catch (cause) {
      setError(cause?.message || "Could not open this CBZ.");
    } finally {
      setLoading(false);
    }
  }

  function move(next) {
    const target = Math.max(0, Math.min(pages.length - 1, next));
    setPage(target);
    try { localStorage.setItem(key, String(target)); } catch {}
    setSaved(target);
  }

  async function uploadToCloud() {
    if (!selectedFile) return;
    setUploading(true); setError("");
    let uploadId = "";
    try {
      const start = await fetch("/api/uploads/initiate", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: objectKey }),
      });
      const startData = await start.json();
      if (!start.ok) throw new Error(startData.error || "Could not start upload.");
      uploadId = startData.uploadId;

      const parts = [];
      const totalParts = Math.max(1, Math.ceil(selectedFile.size / UPLOAD_CHUNK_SIZE));
      for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
        const startAt = (partNumber - 1) * UPLOAD_CHUNK_SIZE;
        const chunk = selectedFile.slice(startAt, Math.min(startAt + UPLOAD_CHUNK_SIZE, selectedFile.size));
        const partUrl = new URL("/api/uploads/part", window.location.origin);
        partUrl.searchParams.set("key", objectKey);
        partUrl.searchParams.set("uploadId", uploadId);
        partUrl.searchParams.set("partNumber", String(partNumber));
        const partResponse = await fetch(partUrl, {
          method: "PUT", credentials: "same-origin",
          headers: { "content-type": "application/octet-stream" }, body: chunk,
        });
        const partData = await partResponse.json();
        if (!partResponse.ok) throw new Error(partData.error || `Upload failed at part ${partNumber}.`);
        parts.push(partData);
      }

      const finish = await fetch("/api/uploads/complete", {
        method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: objectKey, uploadId, parts }),
      });
      const finishData = await finish.json();
      if (!finish.ok) throw new Error(finishData.error || "Backblaze B2 could not finish the upload.");
      uploadId = "";
      setCloudStatus("available");
    } catch (cause) {
      if (uploadId) {
        fetch("/api/uploads/abort", {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ key: objectKey, uploadId }),
        }).catch(() => {});
      }
      setError(cause?.message || "Upload failed.");
    } finally {
      setUploading(false);
    }
  }

  const expectedFile = `${issue.series} #${issue.issue}.cbz`;

  return (
    <div className="page-wrap inner-page comic-reader-page">
      <div className="reader-header">
        <button className="text-link" onClick={onBack}><ArrowLeft size={16}/> Back to library</button>
        <div className="page-kicker">PRIVATE CLOUD READER / BACKBLAZE B2</div>
      </div>
      <div className="reader-title-row">
        <div>
          <div className="eyebrow">ISSUE {String(issue.issue).padStart(2, "0")} · {issue.year}</div>
          <h1>{issue.series} <span>#{issue.issue}</span></h1>
          <p>Cloud copy: <code>{objectKey}</code>. Local files can be opened without uploading, or sent to your private Backblaze B2 bucket.</p>
          <div className={`reader-cloud-status status-${cloudStatus}`}>
            <Cloud size={14}/>
            {cloudStatus === "checking" ? "Checking Backblaze B2 storage…" : cloudStatus === "available" ? "Cloud copy available" : cloudStatus === "missing" ? "Not uploaded yet" : "Cloud connection issue"}
          </div>
        </div>
        <div className="reader-file-actions">
          <label className="reader-file-button">
            {loading ? "Opening…" : "Open local CBZ"}
            <input type="file" accept=".cbz,.zip,application/zip" disabled={loading || uploading} onChange={(event) => loadFile(event.target.files?.[0])}/>
          </label>
          <button className="reader-upload-button" onClick={uploadToCloud} disabled={!selectedFile || uploading}>
            <UploadCloud size={15}/>{uploading ? "Uploading…" : "Upload to Backblaze B2"}
          </button>
        </div>
      </div>
      {error && <div className="reader-error" role="alert">{error}</div>}
      {!pages.length ? (
        <div className="reader-empty">
          <Bookmark size={24}/>
          <h2>{loading ? "Loading comic pages…" : cloudStatus === "checking" ? "Checking your library…" : "Your comic, privately stored."}</h2>
          <p>{cloudStatus === "missing" ? <>No cloud copy exists yet. Open <b>{expectedFile}</b> from your local library, then select <b>Upload to Backblaze B2</b> to store it under <code>{objectKey}</code>.</> : "Cloud copies are loaded through the authenticated archive Worker. They are not made public."}</p>
          <small>Saved reading position: page {saved + 1}</small>
        </div>
      ) : (
        <>
          <div className="reader-toolbar">
            <span>{fileName}</span>
            <div>
              <button onClick={() => setZoom("fit")} title="Fit to width" aria-label="Fit to width"><Maximize2 size={16}/></button>
              <button onClick={() => setZoom("actual")} title="Actual size" aria-label="Actual size"><ZoomIn size={16}/></button>
              <button onClick={() => setZoom("small")} title="Smaller" aria-label="Smaller"><ZoomOut size={16}/></button>
            </div>
          </div>
          <div className="reader-canvas">
            <img className={`comic-page ${zoom === "fit" ? "fit-width" : zoom === "small" ? "small-page" : "actual-page"}`} src={pages[page].url} alt={`Page ${page + 1} of ${pages.length}`}/>
          </div>
          <div className="reader-controls">
            <button disabled={page === 0} onClick={() => move(page - 1)}><ChevronLeft size={17}/> Previous</button>
            <div className="reader-progress">
              <b>{page + 1} / {pages.length}</b>
              <div><span style={{ width: progress + "%" }}/></div>
              <small>{progress}% · position saved on this device · ← → to turn pages</small>
            </div>
            <button disabled={page === pages.length - 1} onClick={() => move(page + 1)}>Next <ChevronRight size={17}/></button>
          </div>
        </>
      )}
    </div>
  );
}
