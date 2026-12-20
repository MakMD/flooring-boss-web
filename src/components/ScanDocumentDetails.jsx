import styles from "./ScanDocumentDetails.module.css";

function NoteList({ title, items, showSource }) {
  if (!items?.length) return null;
  return (
    <details className={styles.group}>
      <summary>{title} · {items.length}</summary>
      <ul>
        {items.map((note, index) => (
          <li key={index}>
            {note.trade && <strong>{note.trade} · </strong>}{note.text}
            {showSource && note.sources?.[0] && <button type="button" onClick={() => showSource(note.sources[0])}>Джерело</button>}
          </li>
        ))}
      </ul>
    </details>
  );
}

export default function ScanDocumentDetails({ details, showSource, hideReviewGroups = false }) {
  if (!details) return null;
  const { otherTrades, unresolved, jobNumber, reference } = details;
  return (
    <div className={styles.details}>
      {(jobNumber || reference) && <p>{[jobNumber && "Job № " + jobNumber, reference && "Reference · " + reference].filter(Boolean).join(" · ")}</p>}
      <NoteList title="Інформація для інших монтажників" items={otherTrades} showSource={showSource} />
      {!hideReviewGroups && <NoteList title="Нотатки для звірки" items={unresolved} showSource={showSource} />}
    </div>
  );
}
