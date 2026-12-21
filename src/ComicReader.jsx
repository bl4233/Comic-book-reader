import React, { useEffect, useState } from 'react';
import JSZip from 'jszip';
import { ArrowLeft, ChevronLeft, ChevronRight, Maximize2, ZoomIn, ZoomOut, Bookmark } from 'lucide-react';

export default function ComicReader({ issue, onBack }) {
  const [pages, setPages] = useState([]);
  const [page, setPage] = useState(0);
  const [zoom, setZoom] = useState('fit');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [fileName, setFileName] = useState('');
  const key = 'dda-reader-' + issue.id;
  const [saved, setSaved] = useState(() => {
    try { return Number(localStorage.getItem(key) || 0); } catch { return 0; }
  });

  useEffect(() => () => pages.forEach(p => URL.revokeObjectURL(p.url)), [pages]);

  useEffect(() => {
    if (!pages.length) return;
    const onKey = event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key === 'ArrowRight' || event.key === 'PageDown') {
        event.preventDefault();
        move(page + 1);
      } else if (event.key === 'ArrowLeft' || event.key === 'PageUp') {
        event.preventDefault();
        move(page - 1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        move(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        move(pages.length - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pages.length, page]);

  const progress = pages.length ? Math.round(((page + 1) / pages.length) * 100) : 0;

  async function loadFile(file) {
    if (!file) return;
    setLoading(true);
    setError('');
    setPages([]);
    setPage(0);
    setFileName(file.name);
    try {
      const zip = await JSZip.loadAsync(file);
      const entries = Object.values(zip.files)
        .filter(f => !f.dir && /\.(jpe?g|png|webp|gif)$/i.test(f.name))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
      if (!entries.length) throw new Error('No image pages found in this CBZ.');
      const next = [];
      for (const entry of entries) {
        const blob = await entry.async('blob');
        next.push({ name: entry.name, url: URL.createObjectURL(blob) });
      }
      setPages(next);
      const savedPage = Number(localStorage.getItem(key) || 0);
      setPage(Math.min(Math.max(0, savedPage), next.length - 1));
    } catch (e) {
      setError(e?.message || 'Could not open this CBZ.');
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

  const expectedFile = `Secret Wars (2015) - ${String(issue.issue).padStart(2, '0')}.cbz`;

  return (
    <div className="page-wrap inner-page comic-reader-page">
      <div className="reader-header">
        <button className="text-link" onClick={onBack}><ArrowLeft size={16}/> Back to library</button>
        <div className="page-kicker">LOCAL READER / SECRET WARS (2015)</div>
      </div>
      <div className="reader-title-row">
        <div>
          <div className="eyebrow">ISSUE {String(issue.issue).padStart(2, '0')} · {issue.year}</div>
          <h1>{issue.series} <span>#{issue.issue}</span></h1>
          <p>Choose the matching CBZ from your private split folder. The file is opened locally in this browser and is not uploaded.</p>
        </div>
        <label className="reader-file-button">
          {loading ? 'Opening…' : 'Open local CBZ'}
          <input type="file" accept=".cbz,.zip,application/zip" disabled={loading} onChange={e => loadFile(e.target.files?.[0])}/>
        </label>
      </div>
      {error && <div className="reader-error" role="alert">{error}</div>}
      {!pages.length ? (
        <div className="reader-empty">
          <Bookmark size={24}/>
          <h2>{loading ? 'Loading comic pages…' : 'Your comic, locally.'}</h2>
          <p>Select <b>{expectedFile}</b> from <code>D:\Downloads\Marvel comics\Doomsday_Private_Splits\Secret_Wars_2015\issues</code>. The original archive remains untouched; nothing is sent to the website.</p>
          <small>Saved reading position: page {saved + 1}</small>
        </div>
      ) : (
        <>
          <div className="reader-toolbar">
            <span>{fileName}</span>
            <div>
              <button onClick={() => setZoom('fit')} title="Fit to width" aria-label="Fit to width"><Maximize2 size={16}/></button>
              <button onClick={() => setZoom('actual')} title="Actual size" aria-label="Actual size"><ZoomIn size={16}/></button>
              <button onClick={() => setZoom('small')} title="Smaller" aria-label="Smaller"><ZoomOut size={16}/></button>
            </div>
          </div>
          <div className="reader-canvas">
            <img className={`comic-page ${zoom === 'fit' ? 'fit-width' : zoom === 'small' ? 'small-page' : 'actual-page'}`} src={pages[page].url} alt={`Page ${page + 1} of ${pages.length}`}/>
          </div>
          <div className="reader-controls">
            <button disabled={page === 0} onClick={() => move(page - 1)}><ChevronLeft size={17}/> Previous</button>
            <div className="reader-progress">
              <b>{page + 1} / {pages.length}</b>
              <div><span style={{ width: progress + '%' }}/></div>
              <small>{progress}% · saved locally · ← → to turn pages</small>
            </div>
            <button disabled={page === pages.length - 1} onClick={() => move(page + 1)}>Next <ChevronRight size={17}/></button>
          </div>
        </>
      )}
    </div>
  );
}
