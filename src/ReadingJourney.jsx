import React from "react";
import { BookOpen, CheckCircle2, CircleDashed, Clock3, LockKeyhole, ShieldAlert } from "lucide-react";

const chapters = [
  {
    number: "01",
    title: "Doctor Doom Foundations",
    subtitle: "Start with Victor von Doom",
    intro: "The journey begins with Doctor Doom: The Book of Doom Omnibus. Read it as the collected source; do not treat unverified page ranges as complete individual issues.",
    items: [
      {
        title: "Doctor Doom: The Book of Doom Omnibus",
        description: "Selected Doom origin and history stories. The original EPUB contains 1,296 page images, but its navigation only labels pages; the audit does not establish issue-by-issue boundaries.",
        source: "1,296 EPUB spine pages staged as 33 verified CBZ page segments",
        status: "staged",
        note: "The 33 local parts preserve EPUB spine order. They are technical page segments, not verified issue/story boundaries. Upload to private cloud storage is still pending."
      }
    ]
  },
  {
    number: "02",
    title: "Fantastic Four by Jonathan Hickman",
    subtitle: "The family, the future and the foundation",
    intro: "Follow the Fantastic Four and FF material in collected-edition order. The exact issue boundaries still need confirmation against the source volumes.",
    items: [
      {
        title: "Dark Reign: Fantastic Four #1–5",
        description: "Collected in Fantastic Four by Jonathan Hickman Omnibus Vol. 1.",
        source: "Vol. 1 EPUB source and extracted pages found",
        status: "pending",
        note: "Issue-level start and end pages are not verified."
      },
      {
        title: "Fantastic Four #570–588 · FF (2011) #1–5",
        description: "Continue the Hickman Fantastic Four arc in the source omnibus sequence.",
        source: "Vol. 1 EPUB source and extracted pages found",
        status: "pending",
        note: "Preserve omnibus narrative order; boundaries are still pending."
      },
      {
        title: "FF (2011) #6–23 · Fantastic Four #600–611 · #605.1",
        description: "Continue with Fantastic Four by Jonathan Hickman Omnibus Vol. 2.",
        source: "Vol. 2 extracted CBZ page assets found",
        status: "pending",
        note: "Interleaving and issue boundaries are not yet safely mapped."
      }
    ]
  },
  {
    number: "03",
    title: "Avengers, New Avengers & Infinity",
    subtitle: "The scale expands",
    intro: "Read the Hickman Avengers and New Avengers material with Infinity integrated in the collected sequence.",
    items: [
      {
        title: "Avengers #1–23 · New Avengers #1–12 · Infinity #1–6",
        description: "Avengers Hickman Omnibus Vol. 1.",
        source: "Original archive and extracted source pages found",
        status: "pending",
        note: "The volume audit is incomplete: 128 of 1,174 images have individual native-resolution review; 28 candidate groups remain Probable and none are Verified."
      }
    ]
  },
  {
    number: "04",
    title: "Incursions & Time Runs Out",
    subtitle: "The final countdown",
    intro: "The incursions accelerate and the Avengers and Illuminati stories converge toward the final event.",
    items: [
      {
        title: "Avengers #24–44 · New Avengers #13–33",
        description: "Avengers Hickman Omnibus Vol. 2, including Time Runs Out.",
        source: "Original archive and extracted source pages found",
        status: "pending",
        note: "Candidate boundaries still need source-level verification."
      }
    ]
  },
  {
    number: "05",
    title: "Secret Wars (2015)",
    subtitle: "The end of everything",
    intro: "The central event. The nine main issues are already in private cloud storage.",
    items: [
      {
        title: "Secret Wars #0 (FCBD)",
        description: "The supplied complete 19-image CBR includes the prologue and Attack on Avengers bonus story.",
        source: "Reader copy found in the final local package",
        status: "pending",
        note: "Not yet uploaded to private cloud storage."
      },
      {
        title: "Secret Wars (2015) #1–9",
        description: "The complete nine-issue main event in numerical order.",
        source: "All nine verified CBZs are in Backblaze B2",
        status: "ready",
        note: "Available in My Library now."
      }
    ]
  }
];

function Status({ status, uploadedCount = 0 }) {
  if (status === "ready") return <span className="journey-status ready"><CheckCircle2 size={13}/> IN PRIVATE CLOUD</span>;
  if (status === "partial") return <span className="journey-status staged"><CheckCircle2 size={13}/> {uploadedCount}/33 PARTS IN CLOUD</span>;
  if (status === "staged") return <span className="journey-status staged"><CheckCircle2 size={13}/> 33 PARTS STAGED · UPLOAD PENDING</span>;
  return <span className="journey-status pending"><Clock3 size={13}/> SOURCE FOUND · IMPORT PENDING</span>;
}

export default function ReadingJourney({ storedRecords = [] }) {
  const doomParts = storedRecords.filter((record) => record.isSegment && record.series === "Doctor Doom: The Book of Doom Omnibus");
  const doomStatus = doomParts.length >= 33 ? "ready" : doomParts.length > 0 ? "partial" : "staged";

  return (
    <div className="reading-journey">
      <div className="page-kicker">THE DOOM TO SECRET WARS SAGA / SOURCE-VERIFIED READING ORDER</div>
      <div className="journey-heading">
        <div>
          <div className="eyebrow">THE ROADMAP</div>
          <h1>EVERYTHING <em>ENDS.</em></h1>
          <p>Begin with Doom. Follow Hickman's story through the incursions and into Secret Wars.</p>
        </div>
        <div className="journey-count"><b>05</b><span>CHAPTERS</span></div>
      </div>

      <section className="journey-start">
        <div className="journey-start-mark"><BookOpen size={24}/></div>
        <div className="journey-start-copy">
          <div className="eyebrow">YOUR FIRST STOP</div>
          <h2>Doctor Doom: The Book of Doom Omnibus</h2>
          <p>This is the correct starting source in the final reading-order CSV. Its 1,296 EPUB spine pages are staged in 33 numbered CBZ parts. {doomParts.length} of 33 parts are currently in your private cloud. These are page segments, not individual issues.</p>
          <span className="journey-caution"><ShieldAlert size={14}/> Issue boundaries are unresolved — do not treat candidate page ranges as complete issues.</span>
        </div>
      </section>

      <div className="journey-timeline">
        {chapters.map((chapter, index) => (
          <section className="journey-chapter" key={chapter.number}>
            <div className="journey-node-column">
              <div className={index === 0 ? "journey-node first" : "journey-node"}>{chapter.number}</div>
              {index < chapters.length - 1 && <div className="journey-connector"/>}
            </div>
            <div className="journey-chapter-content">
              <div className="journey-chapter-heading">
                <div>
                  <div className="eyebrow">CHAPTER {chapter.number} / {chapter.subtitle.toUpperCase()}</div>
                  <h2>{chapter.title}</h2>
                </div>
              </div>
              <p className="journey-intro">{chapter.intro}</p>
              <div className="journey-items">
                {chapter.items.map((item) => (
                  <article className="journey-item" key={item.title}>
                    <div className="journey-item-head">
                      <div>
                        <b>{item.title}</b>
                        <p>{item.description}</p>
                      </div>
                      <Status status={item.title === "Doctor Doom: The Book of Doom Omnibus" ? doomStatus : item.status} uploadedCount={doomParts.length}/>
                    </div>
                    <div className="journey-item-footer">
                      <span>{item.title === "Doctor Doom: The Book of Doom Omnibus" ? "Local staged parts · " + doomParts.length + " of 33 uploaded" : item.source}</span>
                      <small>{item.title === "Doctor Doom: The Book of Doom Omnibus" ? "33 checked CBZ page segments preserve EPUB spine order. Issue/story boundaries remain unverified; segment edges are not issue boundaries." : item.note}</small>
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </section>
        ))}
      </div>

      <section className="journey-optional">
        <div><CircleDashed size={19}/></div>
        <div>
          <div className="eyebrow">OPTIONAL · SEPARATE FROM THE MAIN STORY</div>
          <h3>Marvel Super Heroes: Secret Wars (1984) #1–12</h3>
          <p>The original event is recorded as present in a separate PDF. Its 340-page content audit remains outstanding, so it stays optional and outside the Hickman sequence.</p>
        </div>
        <span className="journey-status pending"><LockKeyhole size={13}/> NOT IMPORTED</span>
      </section>

      <div className="journey-footnote">
        <b>Roadmap and catalogue are separate.</b> Source availability is not the same as a verified issue split or a cloud reader copy. Family profiles, synchronized avatars, checkpoint locks and cross-device progress need the D1/profile milestone; this view does not pretend those features are active yet.
      </div>
    </div>
  );
}