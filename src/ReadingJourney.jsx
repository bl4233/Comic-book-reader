import React from "react";
import { BookOpen, CheckCircle2, ShieldAlert } from "lucide-react";

function Status({ complete }) {
  return complete
    ? <span className="journey-status ready"><CheckCircle2 size={13}/> IN PRIVATE CLOUD</span>
    : <span className="journey-status pending">IMPORT PENDING</span>;
}

export default function ReadingJourney({ storedRecords = [] }) {
  const doomParts = storedRecords.filter((record) =>
    record.isSegment && record.series === "Doctor Doom: The Book of Doom Omnibus"
  ).sort((a, b) => a.partNumber - b.partNumber);
  const complete = doomParts.length === 33
    && doomParts.every((part, index) => part.partNumber === index + 1);

  return (
    <div className="reading-journey">
      <div className="page-kicker">DOOMSDAY ARCHIVE / CURRENT LIBRARY</div>
      <div className="journey-heading">
        <div>
          <div className="eyebrow">THE READING ROOM</div>
          <h1>THE BOOK OF <em>DOOM.</em></h1>
          <p>The library is currently limited to Doctor Doom: The Book of Doom Omnibus.</p>
        </div>
        <div className="journey-count"><b>{String(doomParts.length).padStart(2, "0")}</b><span>OF 33 PARTS</span></div>
      </div>

      <section className="journey-start">
        <div className="journey-start-mark"><BookOpen size={24}/></div>
        <div className="journey-start-copy">
          <div className="eyebrow">YOUR FIRST AND ONLY STOP</div>
          <h2>Doctor Doom: The Book of Doom Omnibus</h2>
          <p>All 1,296 EPUB spine pages are stored as 33 numbered CBZ page segments. The segments preserve original EPUB order; they are not verified individual issue boundaries.</p>
          <span className="journey-caution"><ShieldAlert size={14}/> Do not treat the 40-page segment edges as comic issue boundaries.</span>
        </div>
      </section>

      <div className="journey-timeline">
        <section className="journey-chapter">
          <div className="journey-node-column">
            <div className="journey-node first">01</div>
          </div>
          <div className="journey-chapter-content">
            <div className="journey-chapter-heading">
              <div>
                <div className="eyebrow">CURRENT COLLECTION</div>
                <h2>Doctor Doom Foundations</h2>
              </div>
              <Status complete={complete}/>
            </div>
            <p className="journey-intro">The complete collected edition is available in the private cloud library.</p>
            <div className="journey-items">
              <article className="journey-item">
                <div className="journey-item-head">
                  <div>
                    <b>Doctor Doom: The Book of Doom Omnibus</b>
                    <p>1,296 source pages · 33 technical CBZ segments · 2,097,432,053 bytes staged and verified in private B2.</p>
                  </div>
                </div>
                <div className="journey-item-footer">
                  <span>Private cloud parts · {doomParts.length} of 33 visible</span>
                  <small>Page/story boundary review remains separate from storage verification.</small>
                </div>
              </article>
            </div>
          </div>
        </section>
      </div>

      <div className="journey-footnote">
        <b>More collections are temporarily hidden.</b> Secret Wars remains in private storage as a retained copy, but it is not listed or readable through the active archive. Only the Doom omnibus is exposed at this stage.
      </div>
    </div>
  );
}
