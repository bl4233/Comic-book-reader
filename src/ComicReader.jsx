import React, { useEffect, useRef, useState } from "react";
import JSZip from "jszip";
import {
  ArrowLeft, Bookmark, BookOpen, Cloud, ChevronLeft, ChevronRight,
  Columns2, Grid3X3, Maximize2, Minimize2, Rows3, UploadCloud, X, ZoomIn, ZoomOut
} from "lucide-react";

const UPLOAD_CHUNK_SIZE = 10 * 1024 * 1024;

function slugify(value) {
  return String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function getObjectKey(issue) {
  const year = String(issue.year || "0000").replace(/[^0-9]/g, "").slice(0, 4);
  const number = String(issue.issue || "0").replace(/[^0-9.]/g, "");
  const padded = number.includes(".") ? number : number.padStart(2, "0");
  return "comics/" + slugify(issue.series) + "/" + year + "/" + padded + ".cbz";
}

export default function ComicReader({ issue, onBack }) {
  const [pages, setPages] = useState([]);
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState("fit");
  const [mode, setMode] = useState(() => {
    try { return localStorage.getItem("dda-reader-mode") || "paged"; } catch { return "paged"; }
  });
  const [controlsVisible, setControlsVisible] = useState(true);
  const [controlsActivity, setControlsActivity] = useState(0);
  const [thumbnailsOpen, setThumbnailsOpen] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [fileName, setFileName] = useState("");
  const [selectedFile, setSelectedFile] = useState(null);
  const [cloudStatus, setCloudStatus] = useState("checking");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const readerRef = useRef(null);
  const scrollRef = useRef(null);
  const activePointers = useRef(new Map());
  const gesture = useRef(null);
  const pageMatRef = useRef(null);
  const lastTap = useRef(0);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [immersiveMode, setImmersiveMode] = useState(false);
  const cinemaMode = immersiveMode || isFullscreen;

  const key = "dda-reader-" + issue.id;
  const completionKey = "dda-complete-" + issue.id;
  const objectKey = issue.storageKey || getObjectKey(issue);
  const [saved, setSaved] = useState(() => {
    try { return Number(localStorage.getItem(key) || 0); } catch { return 0; }
  });
  const [completed, setCompleted] = useState(() => {
    try { return localStorage.getItem(completionKey) === "true"; } catch { return false; }
  });

  function markIssueComplete() {
    setCompleted(true);
    try { localStorage.setItem(completionKey, "true"); } catch {}
  }

  function undoIssueCompletion() {
    setCompleted(false);
    try { localStorage.removeItem(completionKey); } catch {}
  }

  useEffect(() => () => pages.forEach((item) => URL.revokeObjectURL(item.url)), [pages]);

  useEffect(() => {
    const onFullscreenChange = () => {
      const active = Boolean(document.fullscreenElement);
      setIsFullscreen(active);
      if (!active) {
        setImmersiveMode(false);
        setControlsVisible(true);
      }
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    try { localStorage.setItem("dda-reader-mode", mode); } catch {}
  }, [mode]);

  // Cinema mode keeps the page unobstructed. Controls appear briefly after
  // entering fullscreen or tapping the page, then fade away automatically.
  useEffect(() => {
    if (!cinemaMode || !controlsVisible || thumbnailsOpen) return;
    const timer = window.setTimeout(() => setControlsVisible(false), 3200);
    return () => window.clearTimeout(timer);
  }, [cinemaMode, controlsVisible, thumbnailsOpen, controlsActivity]);

  useEffect(() => {
    if (mode === "double" && page > 0 && page % 2 === 0) {
      move(page - 1);
    }
  }, [mode, page]);

  function move(next) {
    const target = Math.max(0, Math.min(pages.length - 1, Number(next)));
    setPage(target);
    setSaved(target);
    setPan({ x: 0, y: 0 });
    try { localStorage.setItem(key, String(target)); } catch {}
  }

  function goToPage(next) {
    let target = Math.max(0, Math.min(pages.length - 1, Number(next)));
    if (mode === "double" && target > 0 && target % 2 === 0) target -= 1;
    move(target);
    if (mode === "vertical") {
      requestAnimationFrame(() => {
        const node = scrollRef.current?.querySelector('[data-page-index="' + target + '"]');
        node?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
    setThumbnailsOpen(false);
  }

  function goNext() {
    goToPage(mode === "double"
      ? (page === 0 ? 1 : Math.min(page + 2, pages.length - 1))
      : page + 1);
  }

  function goPrevious() {
    goToPage(mode === "double"
      ? (page <= 1 ? 0 : Math.max(1, page - 2))
      : page - 1);
  }

  function setZoomPreset(preset) {
    // Keep the page's fitted CSS dimensions stable. Zoom is applied only
    // through the transform, otherwise native image dimensions cause a jump.
    const levels = { small: 0.78, fit: 1, actual: 1.5 };
    setZoom(preset);
    setZoomLevel(levels[preset] || 1);
    setPan({ x: 0, y: 0 });
  }

  function clampPan(x, y, scale = zoomLevel) {
    const viewport = readerRef.current?.querySelector(".reader-page-viewport");
    const pageMat = pageMatRef.current;
    if (!viewport || !pageMat) return { x, y };

    const style = window.getComputedStyle(viewport);
    const availableWidth = Math.max(0,
      viewport.clientWidth - parseFloat(style.paddingLeft || "0") - parseFloat(style.paddingRight || "0"));
    const availableHeight = Math.max(0,
      viewport.clientHeight - parseFloat(style.paddingTop || "0") - parseFloat(style.paddingBottom || "0"));
    const maxX = Math.max(0, (pageMat.offsetWidth * scale - availableWidth) / 2);
    const maxY = Math.max(0, (pageMat.offsetHeight * scale - availableHeight) / 2);

    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  }

  useEffect(() => {
    if (!pages.length) return;
    const onKey = (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target;
      if (target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;
      if (event.key === "ArrowRight" || event.key === "PageDown" || event.key === " ") {
        event.preventDefault();
        goNext();
      } else if (event.key === "ArrowLeft" || event.key === "PageUp" || event.key === "Backspace") {
        event.preventDefault();
        goPrevious();
      } else if (event.key === "Home") {
        event.preventDefault(); goToPage(0);
      } else if (event.key === "End") {
        event.preventDefault(); goToPage(pages.length - 1);
      } else if (event.key.toLowerCase() === "t") {
        setThumbnailsOpen((value) => !value);
      } else if (event.key.toLowerCase() === "m") {
        setMode((value) => value === "paged" ? "vertical" : "paged");
      } else if (event.key.toLowerCase() === "h") {
        setControlsVisible((value) => !value);
      } else if (event.key.toLowerCase() === "f") {
        toggleFullscreen();
      } else if (event.key === "Escape" && immersiveMode) {
        setImmersiveMode(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pages.length, page, mode, immersiveMode]);

  useEffect(() => {
    if (mode !== "vertical" || !pages.length) return;
    requestAnimationFrame(() => {
      const node = scrollRef.current?.querySelector('[data-page-index="' + page + '"]');
      node?.scrollIntoView({ behavior: "auto", block: "start" });
    });
  }, [mode, pages.length]);

  useEffect(() => {
    let active = true;
    async function openCloudCopy() {
      setLoading(true); setError(""); setCloudStatus("checking");
      setPages([]); setPage(0); setSelectedFile(null);
      try {
        const encodedKey = objectKey.split("/").map(encodeURIComponent).join("/");
        const response = await fetch("/api/comics/" + encodedKey, {
          credentials: "same-origin", cache: "no-store",
        });
        if (response.status === 404) {
          if (active) setCloudStatus("missing");
          return;
        }
        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error(data.error || "Could not load cloud comic (" + response.status + ").");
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

  const displayedPageEnd = mode === "double" && page > 0
    ? Math.min(page + 2, pages.length)
    : page + 1;
  const progress = pages.length ? Math.round((displayedPageEnd / pages.length) * 100) : 0;
  const pageReadout = displayedPageEnd > page + 1
    ? (page + 1) + "–" + displayedPageEnd
    : String(page + 1);
  const canGoNext = mode === "double"
    ? (page === 0 ? pages.length > 1 : page + 2 < pages.length)
    : page < pages.length - 1;
  const finalPageVisible = mode === "double" && page > 0
    ? displayedPageEnd === pages.length
    : page === pages.length - 1;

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
    let savedPage = 0;
    try { savedPage = Number(localStorage.getItem(key) || 0); } catch {}
    let initialPage = Math.min(Math.max(0, savedPage), next.length - 1);
    if (mode === "double" && initialPage > 0 && initialPage % 2 === 0) initialPage -= 1;
    setPage(initialPage);
    setSaved(initialPage);
    setPan({ x: 0, y: 0 });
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

  function handleScroll() {
    const container = scrollRef.current;
    if (!container || mode !== "vertical") return;
    const center = container.getBoundingClientRect().top + container.clientHeight / 2;
    const nodes = container.querySelectorAll("[data-page-index]");
    let closest = page;
    let distance = Infinity;
    nodes.forEach((node) => {
      const rect = node.getBoundingClientRect();
      const candidate = Math.abs(rect.top + rect.height / 2 - center);
      if (candidate < distance) {
        distance = candidate;
        closest = Number(node.dataset.pageIndex);
      }
    });
    if (closest !== page) move(closest);
  }

  function handlePointerDown(event) {
    if (!["paged", "double"].includes(mode) || event.button > 0 || event.target.closest(".reader-edge")) return;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is not implemented consistently in every iOS browser.
    }
    activePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (activePointers.current.size >= 2) {
      const points = [...activePointers.current.values()].slice(0, 2);
      const dx = points[1].x - points[0].x;
      const dy = points[1].y - points[0].y;
      const bounds = event.currentTarget.getBoundingClientRect();
      gesture.current = {
        type: "pinch",
        startDistance: Math.max(1, Math.hypot(dx, dy)),
        startZoom: zoomLevel,
        startPan: pan,
        startMidX: (points[0].x + points[1].x) / 2 - bounds.left,
        startMidY: (points[0].y + points[1].y) / 2 - bounds.top,
      };
      return;
    }

    gesture.current = {
      type: zoomLevel > 1.02 ? "pan" : "swipe",
      startX: event.clientX,
      startY: event.clientY,
      startPan: pan,
      moved: false,
    };
  }

  function handlePointerMove(event) {
    if (!activePointers.current.has(event.pointerId)) return;
    event.preventDefault();
    activePointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (activePointers.current.size >= 2 && gesture.current?.type === "pinch") {
      const points = [...activePointers.current.values()].slice(0, 2);
      const dx = points[1].x - points[0].x;
      const dy = points[1].y - points[0].y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const midpointX = (points[0].x + points[1].x) / 2;
      const midpointY = (points[0].y + points[1].y) / 2;
      const bounds = event.currentTarget.getBoundingClientRect();
      const ratio = distance / gesture.current.startDistance;
      const nextZoom = Math.min(4, Math.max(1, gesture.current.startZoom * ratio));
      const scaleRatio = nextZoom / gesture.current.startZoom;
      const startMidX = gesture.current.startMidX - bounds.width / 2;
      const startMidY = gesture.current.startMidY - bounds.height / 2;
      const currentMidX = midpointX - bounds.left - bounds.width / 2;
      const currentMidY = midpointY - bounds.top - bounds.height / 2;
      setZoomLevel(nextZoom);
      const nextPan = {
        x: currentMidX - scaleRatio * (startMidX - gesture.current.startPan.x),
        y: currentMidY - scaleRatio * (startMidY - gesture.current.startPan.y),
      };
      setPan(clampPan(nextPan.x, nextPan.y, nextZoom));
      gesture.current.moved = true;
      return;
    }

    if (activePointers.current.size === 1 && gesture.current) {
      const deltaX = event.clientX - gesture.current.startX;
      const deltaY = event.clientY - gesture.current.startY;
      if (Math.abs(deltaX) > 6 || Math.abs(deltaY) > 6) gesture.current.moved = true;
      if (gesture.current.type === "pan") {
        const nextPan = {
          x: gesture.current.startPan.x + deltaX,
          y: gesture.current.startPan.y + deltaY,
        };
        setPan(clampPan(nextPan.x, nextPan.y, zoomLevel));
      }
    }
  }

  function handlePointerUp(event) {
    if (!activePointers.current.has(event.pointerId)) return;
    const activeGesture = gesture.current;
    const point = { x: event.clientX, y: event.clientY };
    activePointers.current.delete(event.pointerId);

    if (activeGesture?.type === "pinch") {
      const remaining = [...activePointers.current.values()][0];
      gesture.current = remaining ? {
        type: zoomLevel > 1.02 ? "pan" : "swipe",
        startX: remaining.x,
        startY: remaining.y,
        startPan: pan,
        moved: true,
      } : null;
      return;
    }

    gesture.current = null;
    if (activePointers.current.size > 0 || !activeGesture) return;
    if (activeGesture.type === "pan" && activeGesture.moved) return;

    const deltaX = point.x - activeGesture.startX;
    const deltaY = point.y - activeGesture.startY;
    if (zoomLevel <= 1.02 && activeGesture.type === "swipe"
      && Math.abs(deltaX) > 55 && Math.abs(deltaX) > Math.abs(deltaY) * 1.2) {
      deltaX < 0 ? goNext() : goPrevious();
      return;
    }

    if (cinemaMode && !controlsVisible) {
      if (!activeGesture.moved) setControlsVisible(true);
      lastTap.current = 0;
      return;
    }

    if (zoomLevel > 1.02) {
      if (activeGesture.moved) return;
      const now = Date.now();
      if (now - lastTap.current < 320) setZoomPreset("fit");
      lastTap.current = now;
      return;
    }

    if (activeGesture.moved) return;

    const bounds = event.currentTarget.getBoundingClientRect();
    const position = (point.x - bounds.left) / bounds.width;
    const now = Date.now();
    if (position >= 0.3 && position <= 0.7 && now - lastTap.current < 320) {
      setZoomPreset("actual");
      lastTap.current = 0;
    } else if (position < 0.24) {
      goPrevious();
      lastTap.current = 0;
    } else if (position > 0.76) {
      goNext();
      lastTap.current = 0;
    } else {
      lastTap.current = now;
      setControlsVisible((value) => !value);
    }
  }

  function handlePointerCancel(event) {
    activePointers.current.delete(event.pointerId);
    const remaining = [...activePointers.current.values()][0];
    gesture.current = remaining ? {
      type: zoomLevel > 1.02 ? "pan" : "swipe",
      startX: remaining.x,
      startY: remaining.y,
      startPan: pan,
      moved: true,
    } : null;
  }

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen?.();
        setImmersiveMode(false);
        setControlsVisible(true);
        return;
      }
      if (immersiveMode) {
        setImmersiveMode(false);
        setControlsVisible(true);
        return;
      }
      if (document.fullscreenEnabled && readerRef.current?.requestFullscreen) {
        try {
          await readerRef.current.requestFullscreen();
          setImmersiveMode(false);
          setControlsVisible(true);
          return;
        } catch {
          // Fall back to a viewport-filling reader on iPhone browsers.
        }
      }
      setImmersiveMode(true);
      setControlsVisible(true);
    } catch {
      setImmersiveMode(true);
      setControlsVisible(true);
    }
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
        if (!partResponse.ok) throw new Error(partData.error || "Upload failed at part " + partNumber + ".");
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

  const expectedFile = issue.isSegment
    ? (issue.fileSeriesName || issue.series) + " (" + issue.year + ") Part " + String(issue.partNumber).padStart(2, "0")
      + " (Pages " + String(issue.pageStart).padStart(4, "0") + "-" + String(issue.pageEnd).padStart(4, "0") + ").cbz"
    : issue.series + " (" + issue.year + ") #" + issue.issue + ".cbz";

  return (
    <div
      className={"comic-reader-shell" + (cinemaMode ? " immersive" : "") + (cinemaMode && !controlsVisible ? " immersive-controls-hidden" : "")}
      ref={readerRef}
      onClick={() => {
        if (!cinemaMode) return;
        if (controlsVisible) setControlsActivity((value) => value + 1);
        else setControlsVisible(true);
      }}
    >
      <div className="reader-chrome">
        <div className="reader-topbar">
          <button className="reader-back" onClick={onBack} title="Back to library"><ArrowLeft size={17}/><span>Library</span></button>
          <div className="reader-book-title">
            <b>{issue.series}</b>
            <span>{issue.displayLabel || ("#" + issue.issue)} <i>·</i> {issue.year}</span>
          </div>
          {pages.length > 0 && (
            <div className="reader-top-actions">
              <div className="reader-mode-switch" aria-label="Reading mode">
                <button className={mode === "paged" ? "active" : ""} onClick={() => setMode("paged")} title="Single page"><BookOpen size={15}/><span>Page</span></button>
                <button className={mode === "double" ? "active" : ""} onClick={() => setMode("double")} title="Two-page spread"><Columns2 size={15}/><span>Spread</span></button>
                <button className={mode === "vertical" ? "active" : ""} onClick={() => setMode("vertical")} title="Continuous scroll"><Rows3 size={15}/><span>Scroll</span></button>
              </div>
              <button className={thumbnailsOpen ? "reader-icon-button active" : "reader-icon-button"} onClick={() => setThumbnailsOpen((value) => !value)} title="Page thumbnails (T)"><Grid3X3 size={17}/></button>
              <button className="reader-icon-button" onClick={toggleFullscreen} title="Fullscreen / immersive (F)" aria-label={isFullscreen || immersiveMode ? "Exit fullscreen" : "Enter fullscreen"}>{isFullscreen || immersiveMode ? <Minimize2 size={17}/> : <Maximize2 size={17}/>}</button>
            </div>
          )}
        </div>
      </div>

      {pages.length > 0 ? (
        <div className={"reader-stage " + (controlsVisible ? "controls-visible" : "controls-hidden")}>
          <div className="reader-stage-meta">
            <span>{fileName}</span>
            <span>{cloudStatus === "available" ? <><Cloud size={12}/> Private cloud copy</> : "Local file"}</span>
          </div>

          {["paged", "double"].includes(mode) ? (
            <div
              className="reader-page-viewport"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerCancel}
            >
              <button className="reader-edge reader-edge-left" onClick={goPrevious} aria-label="Previous page" disabled={page === 0}><ChevronLeft size={26}/></button>
              <div
                ref={pageMatRef}
                className={"reader-page-mat" + (mode === "double" ? " reader-page-spread" : "")}
                style={{
                  transform: "translate3d(" + pan.x + "px," + pan.y + "px,0) scale(" + zoomLevel + ")",
                  transformOrigin: "center center",
                }}
              >
                {(mode === "double" && page > 0 && page < pages.length - 1
                  ? [pages[page], pages[page + 1]].filter(Boolean)
                  : [pages[page]]
                ).map((pageItem, index) => (
                  <img
                    key={pageItem.url}
                    className="comic-page fit-width"
                    src={pageItem.url}
                    alt={"Page " + (page + index + 1) + " of " + pages.length}
                    draggable="false"
                  />
                ))}
              </div>
              <button className="reader-edge reader-edge-right" onClick={goNext} aria-label="Next page" disabled={!canGoNext}><ChevronRight size={26}/></button>
            </div>
          ) : (
            <div className={"reader-vertical-viewport zoom-" + zoom} ref={scrollRef} onScroll={handleScroll}>
              {pages.map((item, index) => (
                <div className={index === page ? "reader-vertical-page current" : "reader-vertical-page"} data-page-index={index} key={item.url}>
                  <img src={item.url} alt={"Page " + (index + 1)} loading={Math.abs(index - page) > 3 ? "lazy" : "eager"} />
                  <span>{String(index + 1).padStart(2, "0")}</span>
                </div>
              ))}
            </div>
          )}

          {controlsVisible && (
            <>
              <div className="reader-floating-tools">
                <div className="reader-zoom-tools">
                  <button onClick={() => setZoomPreset("small")} title="Smaller page"><ZoomOut size={16}/></button>
                  <button onClick={() => setZoomPreset("fit")} title="Fit width / reset zoom"><Maximize2 size={15}/></button>
                  <button onClick={() => setZoomPreset("actual")} title="Zoom in"><ZoomIn size={16}/></button>
                </div>
              </div>
              <div className="reader-bottom-panel">
                <div className="reader-page-navigation">
                  <button onClick={() => goToPage(0)} disabled={page === 0} title="First page"><ChevronLeft size={16}/><ChevronLeft size={16}/></button>
                  <button onClick={goPrevious} disabled={page === 0} title="Previous page"><ChevronLeft size={19}/></button>
                  <div className="reader-scrubber">
                    <div className="reader-progress-label"><b>{pageReadout}</b><span>/ {pages.length} pages</span><strong>{progress}%</strong></div>
                    <input aria-label="Jump to page" type="range" min="0" max={Math.max(0, pages.length - 1)} value={page} onChange={(event) => goToPage(Number(event.target.value))}/>
                  </div>
                  <button onClick={goNext} disabled={!canGoNext} title="Next page"><ChevronRight size={19}/></button>
                  <button onClick={() => goToPage(pages.length - 1)} disabled={finalPageVisible} title="Last page"><ChevronRight size={16}/><ChevronRight size={16}/></button>
                  <button className="reader-page-number" onClick={() => setThumbnailsOpen(true)} title="Open page navigator">{String(page + 1).padStart(2, "0")}</button>
                </div>
                <div className="reader-bottom-hint">
                  <span>← → TURN PAGE</span><i>·</i><span>SPACE NEXT</span><i>·</i><span>T THUMBNAILS</span><i>·</i><span>F FULLSCREEN</span>
                  {finalPageVisible && (
                    <button className={completed ? "reader-complete is-complete" : "reader-complete"} onClick={completed ? undoIssueCompletion : markIssueComplete}>
                      {completed ? (issue.isSegment ? "PART COMPLETED" : "COMPLETED") : (issue.isSegment ? "MARK PART COMPLETE" : "MARK ISSUE COMPLETE")}
                    </button>
                  )}
                </div>
              </div>
            </>
          )}

          {!controlsVisible && (
            <button className="reader-reveal-controls" onClick={() => setControlsVisible(true)} aria-label="Show reader controls">SHOW CONTROLS</button>
          )}

          {thumbnailsOpen && (
            <div className="reader-thumbnails-panel">
              <div className="reader-thumbnails-header">
                <div><b>PAGE NAVIGATOR</b><span>{pages.length} pages · select a page to jump</span></div>
                <button onClick={() => setThumbnailsOpen(false)} aria-label="Close thumbnails"><X size={18}/></button>
              </div>
              <div className="reader-thumbnails-grid">
                {pages.map((item, index) => (
                  <button className={index === page ? "selected" : ""} key={item.url} onClick={() => goToPage(index)}>
                    <img src={item.url} loading="lazy" alt=""/>
                    <span>{String(index + 1).padStart(2, "0")}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="reader-empty-wrap">
          <div className="reader-title-row">
            <div>
              <div className="eyebrow">{issue.isSegment ? "COLLECTED EDITION SEGMENT" : "ISSUE"} · {issue.year}</div>
              <h1>{issue.series} <span>{issue.displayLabel || ("#" + issue.issue)}</span></h1>
              <div className={"reader-cloud-status status-" + cloudStatus}>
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
          <div className="reader-empty">
            <Bookmark size={24}/>
            <h2>{loading ? "Loading comic pages…" : cloudStatus === "checking" ? "Checking your library…" : "Your comic, privately stored."}</h2>
            <p>{cloudStatus === "missing" ? <>No cloud copy exists yet. Open <b>{expectedFile}</b> from your local library, then select <b>Upload to Backblaze B2</b> to store it under <code>{objectKey}</code>.</> : "Cloud copies are loaded through the authenticated archive Worker. They are not made public."}</p>
            <small>Saved reading position: page {saved + 1}</small>
          </div>
        </div>
      )}

      {error && pages.length > 0 && <div className="reader-error reader-inline-error" role="alert">{error}</div>}
      {controlsVisible && pages.length > 0 && <div className="reader-footer-caption">DOOMSDAY ARCHIVE <span>·</span> {issue.series.toUpperCase()} {issue.displayLabel || ("#" + issue.issue)}</div>}
    </div>
  );
}