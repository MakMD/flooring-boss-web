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

export default function ScanDocumentDetails({ details, rows = [], showSource, includeAsWork, hideReviewGroups = false }) {
  if (!details) return null;
  const { materials, otherTrades, unresolved, jobNumber, reference } = details;
  const rowById = new Map(rows.map(row => [row.id, row]));
  return (
    <div className={styles.details}>
      {(jobNumber || reference) && <p>{[jobNumber && "Job № " + jobNumber, reference && "Reference · " + reference].filter(Boolean).join(" · ")}</p>}
      {!hideReviewGroups && !!materials?.length && (
        <details className={styles.group}>
          <summary>Матеріали та комплектуючі · {materials.length}</summary>
          <ul>{materials.map((item, index) => (
            <li key={index}>
              <strong>{item.name}</strong>
              {item.quantity != null && <span> · {item.quantity} {item.unit}</span>}
              <small>{[item.kind === "accessory" ? "Комплектуючі" : "Матеріал",
                rows.length ? rowById.get(item.work_id)?.name : item.work_name].filter(Boolean).join(" · ")}</small>
              {showSource && item.sources?.[0] && <button type="button" onClick={() => showSource(item.sources[0])}>Джерело</button>}
              {includeAsWork && item.id && rowById.get(item.id)?.excluded && <button type="button"
                onClick={() => includeAsWork(item.id)}>Позначити як роботу</button>}
            </li>
          ))}</ul>
        </details>
      )}
      <NoteList title="Інформація для інших монтажників" items={otherTrades} showSource={showSource} />
      {!hideReviewGroups && <NoteList title="Нотатки для звірки" items={unresolved} showSource={showSource} />}
    </div>
  );
}
