import React, { useEffect, useMemo, useState } from "react";
import ComicReader from "./ComicReader.jsx";
import ReadingJourney from "./ReadingJourney.jsx";
import { BookOpen, ChevronLeft, ChevronRight, Grid2X2, Library, List, Search, Shield } from "lucide-react";

const palettes = ["doom", "blue", "gold", "violet", "red"];

function titleFromSlug(slug) {
  return slug.split("-").filter(Boolean).map((part) => {
    if (/^(x|ff)$/i.test(part)) return part.toUpperCase();
    return part.charAt(0).toUpperCase() + part.slice(1);
  }).join(" ");
}

function formatSize(bytes) {
  if (!Number.isFinite(Number(bytes))) return "—";
  const value = Number(bytes);
  if (value < 1024 * 1024) return (value / 1024).toFixed(0) + " KB";
  return (value / (1024 * 1024)).toFixed(1) + " MiB";
}

function Cover({ title, index = 0 }) {
  return (
    <div className={"art-cover art-" + palettes[index % palettes.length]}>
      <div className="art-top"><span>MARVEL ARCHIVE</span><span>FILE / {String(index + 1).padStart(2, "0")}</span></div>
      <div className="art-orbit" />
      <div className="art-copy"><small>STORED COMIC SERIES</small><strong>{title}</strong><i>DOOMSDAY ARCHIVE</i></div>
      <div className="art-bottom">PRIVATE COLLECTION</div>
    </div>
  );
}

function recordFromStoredObject(object) {
  const match = String(object.key || "").match(/^comics\/(.+)\/(\d{4})\/([^/]+)\.cbz$/i);
  if (!match) return null;
  const [, slug, year, filename] = match;
  const fileBase = filename.replace(/\.cbz$/i, "");
  const isDoomOmnibus = slug.toLowerCase() === "doctor-doom-the-book-of-doom-omnibus";
  const series = isDoomOmnibus
    ? "Doctor Doom: The Book of Doom Omnibus"
    : titleFromSlug(slug);
  const fileSeriesName = isDoomOmnibus ? "Doctor Doom The Book of Doom Omnibus" : titleFromSlug(slug);
  const segment = fileBase.match(/^part-(\d+)-pages-(\d+)-(\d+)$/i);
  if (segment) {
    const partNumber = Number(segment[1]);
    const pageStart = Number(segment[2]);
    const pageEnd = Number(segment[3]);
    return {
      id: object.key,
      series,
      fileSeriesName,
      year,
      issue: "part-" + String(partNumber).padStart(2, "0"),
      displayLabel: "Part " + String(partNumber).padStart(2, "0")
        + " · pages " + pageStart + "–" + pageEnd,
      isSegment: true,
      partNumber,
      pageStart,
      pageEnd,
      type: "Collected edition page segment",
      storageKey: object.key,
      size: Number(object.size || 0),
      lastModified: object.lastModified || null,
    };
  }
  const issue = fileBase.replace(/^0+(?=\d)/, "");
  return {
    id: object.key,
    series,
    year,
    issue: issue || fileBase,
    isSegment: false,
    type: "Comic issue",
    storageKey: object.key,
    size: Number(object.size || 0),
    lastModified: object.lastModified || null,
  };
}

function compareIssues(a, b) {
  const yearDiff = Number(a.year) - Number(b.year);
  if (yearDiff) return yearDiff;
  return String(a.issue).localeCompare(String(b.issue), undefined, { numeric: true });
}

export default function App({ profile, onSwitchProfile }) {
  const [activePage, setActivePage] = useState("library");
  const [query, setQuery] = useState("");
  const [view, setView] = useState("grid");
  const [selectedSeries, setSelectedSeries] = useState("");
  const [readerIssue, setReaderIssue] = useState(null);
  const [storedObjects, setStoredObjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const refreshStoredObjects = async () => {
    setLoading(true);
    setLoadError("");
    try {
      const response = await fetch("/api/comics", {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Could not load archive (" + response.status + ").");
      }
      const data = await response.json();
      setStoredObjects(Array.isArray(data.objects) ? data.objects : []);
    } catch (cause) {
      setLoadError(cause.message || "Could not reach your private archive.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { refreshStoredObjects(); }, []);

  const storedRecords = useMemo(() => storedObjects
    .map(recordFromStoredObject)
    .filter(Boolean)
    .sort(compareIssues), [storedObjects]);

  const totalSize = useMemo(
    () => storedRecords.reduce((sum, record) => sum + record.size, 0),
    [storedRecords]
  );

  const seriesGroups = useMemo(() => {
    const groups = new Map();
    for (const record of storedRecords) {
      if (!groups.has(record.series)) groups.set(record.series, []);
      groups.get(record.series).push(record);
    }
    return [...groups.entries()]
      .map(([name, records]) => ({ name, records: records.sort(compareIssues) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [storedRecords]);

  const visibleGroups = useMemo(() => seriesGroups.filter((group) => {
    const haystack = [group.name, ...group.records.map((record) =>
      record.year + " " + record.issue
    )].join(" ").toLowerCase();
    return haystack.includes(query.toLowerCase());
  }), [seriesGroups, query]);

  const activeGroup = seriesGroups.find((group) => group.name === selectedSeries);
  const visibleIssues = (activeGroup?.records || []).filter((record) =>
    (record.series + " " + record.year + " " + record.issue).toLowerCase().includes(query.toLowerCase())
  );

  if (readerIssue) {
    return (
      <div className="app-shell">
        <ComicReader
          profileId={profile?.id || "guest"}
          issue={readerIssue}
          onBack={() => {
            setReaderIssue(null);
            refreshStoredObjects();
          }}
        />
      </div>
    );
  }

  return (
    <div className="app-shell">
      <aside className="rail">
        <button className="mark" onClick={() => { setSelectedSeries(""); setQuery(""); }} aria-label="My library">
          <Shield size={23} />
        </button>
        <div className="rail-rule" />
        <button className={"rail-link " + (activePage === "library" ? "is-active" : "")} title="My library" aria-label="My library" onClick={() => setActivePage("library")}>
          <Library size={19} />
        </button>
        <button className={"rail-link " + (activePage === "journey" ? "is-active" : "")} title="Reading journey" aria-label="Reading journey" onClick={() => { setActivePage("journey"); setSelectedSeries(""); setQuery(""); }}>
          <BookOpen size={19} />
        </button>
        <div className="rail-spacer" />
        <div className="avatar">{(profile?.name || "D").charAt(0).toUpperCase()}</div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="wordmark">
            <span>DOOMSDAY</span>
            <small>THE FAMILY MARVEL ARCHIVE</small>
          </div>
          <div className="top-links">
            <span>{profile?.name?.toUpperCase() || "PROFILE"} / PROFILE</span>
            <span className="top-divider" />
            <span>BACKBLAZE B2</span>
            <span className="top-divider" />
            <span>{storedRecords.length} STORED ITEMS</span>
            <button className="profile-switch-button" onClick={onSwitchProfile}>SWITCH PROFILE</button>
          </div>
        </header>

        <div className="page-wrap inner-page">
          {activePage === "journey" ? <ReadingJourney storedRecords={storedRecords} /> : <>
          <div className="page-kicker">YOUR COLLECTION / {storedRecords.length} STORED ITEMS</div>
          <div className="inner-heading">
            <div>
              <div className="eyebrow">THE ARCHIVE SHELVES</div>
              <h1>{selectedSeries || "MY LIBRARY"}<span>.</span></h1>
              <p>
                {selectedSeries
                  ? "Only issues currently stored in the family archive."
                  : "Your family Doctor Doom collection. Only its 33 stored page segments are available right now."}
              </p>
            </div>
            <div className="progress-block">
              <b>{storedRecords.length.toString().padStart(2, "0")}</b>
              <span>ITEMS IN STORAGE</span>
              <span className="library-total-size">{formatSize(totalSize)} TOTAL</span>
            </div>
          </div>


          {loadError && <div className="reader-error" role="alert">{loadError}</div>}

          <div className="library-controls">
            <label className="search-field">
              <Search size={17} />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={selectedSeries ? "Search stored issues" : "Search your stored comics"}
              />
            </label>
            {!selectedSeries && (
              <div className="view-toggle">
                <button className={view === "grid" ? "active" : ""} onClick={() => setView("grid")} aria-label="Grid view"><Grid2X2 size={16}/></button>
                <button className={view === "list" ? "active" : ""} onClick={() => setView("list")} aria-label="List view"><List size={16}/></button>
              </div>
            )}
          </div>

          {selectedSeries ? (
            <>
              <button className="text-link" onClick={() => { setSelectedSeries(""); setQuery(""); }}>
                <ChevronLeft size={15}/> All stored series
              </button>
              <div className="reading-list stored-issue-list">
                {visibleIssues.map((record, index) => (
                  <div className="reading-row stored-issue-row" key={record.storageKey}>
                    <span className="row-index">{String(index + 1).padStart(2, "0")}</span>
                    <div className="row-title">
                      <b>{record.series} <em>{record.displayLabel || ("#" + record.issue)}</em></b>
                      <small>{record.year} · {formatSize(record.size)}{record.isSegment ? " · Source pages " + record.pageStart + "–" + record.pageEnd : ""}</small>
                    </div>
                    <span className="stored-indicator">IN CLOUD</span>
                    <button className="reader-open-button" onClick={() => setReaderIssue(record)}>
                      {record.isSegment ? "Read part" : "Read comic"} <ChevronRight size={14}/>
                    </button>
                  </div>
                ))}
                {!visibleIssues.length && <div className="archive-empty">No stored issues match that search.</div>}
              </div>
            </>
          ) : loading ? (
            <div className="archive-empty">Loading your private collection…</div>
          ) : !storedRecords.length ? (
            <div className="archive-empty">
              <Library size={26}/>
              <h2>Your archive is empty.</h2>
              <p>Upload CBZ files above. Only successfully stored comics will appear here.</p>
            </div>
          ) : (
            <div className={"library-grid " + (view === "list" ? "list-mode" : "")}>
              {visibleGroups.map((group, index) => (
                <button className="library-card" onClick={() => { setSelectedSeries(group.name); setQuery(""); }} key={group.name}>
                  <Cover title={group.name} index={index}/>
                  <div className="library-card-info">
                    <span>{group.records.length} STORED {group.records[0]?.isSegment ? (group.records.length === 1 ? "PART" : "PARTS") : (group.records.length === 1 ? "ISSUE" : "ISSUES")}</span>
                    <b>{group.name}</b>
                    <p>{[...new Set(group.records.map((record) => record.year))].join(", ")}</p>
                    <small>{formatSize(group.records.reduce((sum, record) => sum + record.size, 0))} · Open series <i>›</i></small>
                  </div>
                </button>
              ))}
              {!visibleGroups.length && <div className="archive-empty">No stored comics match that search.</div>}
            </div>
          )}

          <footer className="site-footer">
            <span>DOOMSDAY ARCHIVE</span>
            <span>FAMILY LIBRARY · ONLY UPLOADED ISSUES ARE SHOWN</span>
          </footer>
          </>}
        </div>
      </main>
    </div>
  );
}