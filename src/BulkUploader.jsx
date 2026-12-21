import React, { useState } from "react";
import { CloudUpload, FileArchive, CheckCircle2, AlertCircle, LoaderCircle } from "lucide-react";

const CHUNK_SIZE = 10 * 1024 * 1024;

function describeFile(file) {
  const issueMatch = file.name.match(/^(.*?)\s*\((\d{4})\)\s*#(\d+(?:\.\d+)?)\.cbz$/i);
  const partMatch = file.name.match(/^(.*?)\s*\((\d{4})\)\s*Part\s*(\d+)\s*\(Pages\s*(\d+)-(\d+)\)\.cbz$/i);
  const match = issueMatch || partMatch;
  if (!match) {
    return {
      key: "",
      error: "Use: Series (Year) #Issue.cbz or Series (Year) Part 01 (Pages 0001-0040).cbz",
    };
  }
  const series = match[1].trim();
  const year = match[2];
  const slug = series.normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!slug) return { key: "", error: "Could not identify the series name." };

  if (issueMatch) {
    const issue = issueMatch[3];
    const issuePart = issue.includes(".") ? issue : issue.padStart(2, "0");
    return {
      key: `comics/${slug}/${year}/${issuePart}.cbz`,
      kind: "Comic issue",
      error: "",
    };
  }

  const partNumber = Number(partMatch[3]);
  const pageStart = Number(partMatch[4]);
  const pageEnd = Number(partMatch[5]);
  if (!Number.isSafeInteger(partNumber) || partNumber < 1
    || !Number.isSafeInteger(pageStart) || !Number.isSafeInteger(pageEnd)
    || pageStart < 1 || pageEnd < pageStart) {
    return { key: "", error: "Invalid part number or source-page range." };
  }
  const part = String(partNumber).padStart(2, "0");
  const first = String(pageStart).padStart(4, "0");
  const last = String(pageEnd).padStart(4, "0");
  return {
    key: `comics/${slug}/${year}/part-${part}-pages-${first}-${last}.cbz`,
    kind: "Collected-edition page segment",
    pageStart,
    pageEnd,
    partNumber,
    error: "",
  };
}

function formatSize(bytes) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function BulkUploader({ onComplete }) {
  const [items, setItems] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [summary, setSummary] = useState("");

  function chooseFiles(event) {
    const next = Array.from(event.target.files || []).filter((file) => /\.cbz$/i.test(file.name)).map((file, index) => {
      const details = describeFile(file);
      return {
        id: `${file.name}:${file.size}:${file.lastModified}:${index}`,
        file,
        ...details,
        status: details.error ? "invalid" : "ready",
        progress: "",
      };
    });
    const seen = new Set();
    for (const item of next) {
      if (!item.key) continue;
      if (seen.has(item.key)) {
        item.status = "invalid";
        item.error = "Two selected files resolve to the same archive path.";
      } else {
        seen.add(item.key);
      }
    }
    setItems(next);
    setSummary("");
    event.target.value = "";
  }

  function updateItem(id, patch) {
    setItems((current) => current.map((item) => item.id === id ? { ...item, ...patch } : item));
  }

  async function uploadOne(item) {
    let uploadId = "";
    try {
      const start = await fetch("/api/uploads/initiate", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: item.key }),
      });
      const startData = await start.json();
      if (!start.ok) throw new Error(startData.error || "Could not start upload.");
      uploadId = startData.uploadId;

      const totalParts = Math.max(1, Math.ceil(item.file.size / CHUNK_SIZE));
      const parts = [];
      for (let partNumber = 1; partNumber <= totalParts; partNumber += 1) {
        const startAt = (partNumber - 1) * CHUNK_SIZE;
        const chunk = item.file.slice(startAt, Math.min(startAt + CHUNK_SIZE, item.file.size));
        const partUrl = new URL("/api/uploads/part", window.location.origin);
        partUrl.searchParams.set("key", item.key);
        partUrl.searchParams.set("uploadId", uploadId);
        partUrl.searchParams.set("partNumber", String(partNumber));
        const response = await fetch(partUrl, {
          method: "PUT",
          credentials: "same-origin",
          headers: { "content-type": "application/octet-stream" },
          body: chunk,
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || `Upload failed on part ${partNumber}.`);
        parts.push(data);
        updateItem(item.id, { progress: `Part ${partNumber} of ${totalParts}` });
      }

      const finish = await fetch("/api/uploads/complete", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: item.key, uploadId, parts }),
      });
      const finishData = await finish.json();
      if (!finish.ok) throw new Error(finishData.error || "Backblaze B2 could not complete the upload.");
      uploadId = "";
      updateItem(item.id, { status: "done", progress: "Stored in Backblaze B2" });
      return true;
    } catch (cause) {
      if (uploadId) {
        fetch("/api/uploads/abort", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ key: item.key, uploadId }),
        }).catch(() => {});
      }
      updateItem(item.id, { status: "error", progress: cause?.message || "Upload failed." });
      return false;
    }
  }

  async function uploadAll() {
    const queue = items.filter((item) => item.status === "ready" || item.status === "error");
    if (!queue.length) return;
    setUploading(true);
    setSummary("");
    let complete = 0;
    for (const item of queue) {
      updateItem(item.id, { status: "uploading", progress: "Starting upload…" });
      if (await uploadOne(item)) complete += 1;
    }
    setUploading(false);
    setSummary(`${complete} of ${queue.length} file(s) uploaded successfully.`);
    if (complete > 0) onComplete?.();
  }

  const readyCount = items.filter((item) => item.status === "ready" || item.status === "error").length;
  const invalidCount = items.filter((item) => item.status === "invalid").length;

  return (
    <section className="bulk-uploader">
      <div className="bulk-uploader-heading">
        <div>
          <div className="eyebrow"><CloudUpload size={13}/> PRIVATE STORAGE</div>
          <h2>Upload comics and parts<span>.</span></h2>
          <p>Select multiple CBZ issues or collected-edition page segments. Filenames preserve series, year, issue or source-page range.</p>
        </div>
        <label className="bulk-select-button">
          Select CBZ files
          <input type="file" accept=".cbz,application/zip" multiple disabled={uploading} onChange={chooseFiles}/>
        </label>
      </div>
      {items.length > 0 && (
        <>
          <div className="bulk-file-list">
            {items.map((item) => (
              <div className="bulk-file-row" key={item.id}>
                <FileArchive size={16}/>
                <div className="bulk-file-meta">
                  <b>{item.file.name}</b>
                  <small>{item.key ? (item.kind || "Comic issue") + " · " + item.key : item.error}</small>
                </div>
                <span>{formatSize(item.file.size)}</span>
                {item.status === "done" ? <CheckCircle2 className="bulk-done" size={17}/> :
                  item.status === "invalid" || item.status === "error" ? <AlertCircle className="bulk-error" size={17}/> :
                  item.status === "uploading" ? <LoaderCircle className="bulk-uploading" size={17}/> : <span className="bulk-ready">READY</span>}
                {item.progress && <small className="bulk-progress">{item.progress}</small>}
              </div>
            ))}
          </div>
          <div className="bulk-uploader-footer">
            <span>{readyCount} ready · {invalidCount} need renaming</span>
            <button onClick={uploadAll} disabled={uploading || readyCount === 0}>
              <CloudUpload size={15}/>{uploading ? "Uploading files…" : "Upload selected files"}
            </button>
          </div>
          {summary && <p className="bulk-summary" role="status">{summary}</p>}
        </>
      )}
      <small className="bulk-hint">Issue: <code>Secret Wars (2015) #01.cbz</code>. Page segment: <code>Doctor Doom The Book of Doom Omnibus (2022) Part 01 (Pages 0001-0040).cbz</code>. Uploads remain private and use 10 MiB parts.</small>
    </section>
  );
}