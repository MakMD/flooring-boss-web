import { useState } from "react";
import { FaExternalLinkAlt, FaFileAlt, FaFileImage, FaFilePdf } from "react-icons/fa";
import { fileName, isImageFile, workerDocumentSource } from "../utils/filePresentation";
import { StorageLink } from "./StorageMedia";
import PhotoUploader from "./PhotoUploader/PhotoUploader";
import { formatWorkerDate } from "../utils/workerDate";
import styles from "../Pages/WorkerPortal.module.css";

export default function WorkerDocuments({ documents, loading, error, onRetry, onUpload }) {
  const [filter, setFilter] = useState("all");
  const entries = [...(documents ?? [])]
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""))
    .map(doc => {
      const source = workerDocumentSource(doc);
      const name = fileName(source);
      const type = /\.pdf$/i.test(name) ? "pdf" : isImageFile(name) ? "image" : "file";
      const generic = type === "pdf" ? "PDF-документ" : type === "image" ? "Фото документа" : "Документ";
      const title = doc.title?.trim() || (/^[a-z0-9]+_\d{13}\.[a-z0-9]+$/i.test(name) ? generic : name);
      return { doc, title, type, source };
    }).filter(entry => entry.source);
  const visible = entries.filter(entry => filter === "all" || entry.type === filter);

  return (
    <section className={styles.profileSection} aria-labelledby="worker-docs-heading">
      <div className={styles.profileSectionHeader}>
        <h3 id="worker-docs-heading">Мої документи{entries.length > 0 && <span className={styles.documentCount}>{entries.length}</span>}</h3>
        {onUpload && <PhotoUploader label="Додати документ" bucketName="worker-documents"
          showPreviews={false} onUploadComplete={onUpload} />}
      </div>
      {entries.length > 0 && <div className={styles.notifFilters} role="group" aria-label="Тип документа">
        {[["all", "Усі"], ["pdf", "PDF"], ["image", "Фото"]].map(([id, title]) => (
          <button key={id} type="button" aria-pressed={id === filter} onClick={() => setFilter(id)}>{title}</button>
        ))}
      </div>}
      {error ? <p className={styles.profileMuted} role="alert">
        Не вдалося завантажити документи.{" "}
        <button className={styles.profileRetry} type="button" onClick={onRetry}>Повторити</button>
      </p> : loading ? <p className={styles.profileMuted} role="status">Завантаження документів…</p>
        : visible.length > 0 ? <ul className={styles.documentList}>
          {visible.map(({ doc, title, type, source }) => {
            const Icon = type === "pdf" ? FaFilePdf : type === "image" ? FaFileImage : FaFileAlt;
            const added = doc.created_at && formatWorkerDate(doc.created_at);
            const label = type === "pdf" ? "PDF" : type === "image" ? "Зображення" : "Файл";
            return <li key={doc.id ?? source}>
              <StorageLink bucket="worker-documents" href={source}
                target="_blank" rel="noopener noreferrer" className={styles.docCard}>
                <span className={styles.docIcon}><Icon aria-hidden="true" /></span>
                <span className={styles.docText}><strong>{title}</strong>
                  <span>{label}{added && " · " + added}</span>
                </span>
                <FaExternalLinkAlt className={styles.docArrow} aria-hidden="true" />
              </StorageLink>
            </li>;
          })}
        </ul> : <p className={styles.profileMuted}>{entries.length ? "Документів цього типу немає." :
          onUpload ? "Додайте PDF або фото документа." : "Документів ще немає."}</p>}
    </section>
  );
}
