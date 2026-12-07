import { useId, useState } from "react";
import { FaFileAlt, FaFilePdf, FaTrash } from "react-icons/fa";
import { StorageImage, StorageLink } from "./StorageMedia";
import { fileName, fileType, isImageFile } from "../utils/filePresentation.js";
import styles from "../Pages/AddressDetailsPage.module.css";

const initialPhotoCount = 6;

function DeleteFileButton({ file, onDelete }) {
  return <button type="button" className={styles.deleteMedia} onClick={() => onDelete(file)}
    aria-label={`Видалити ${fileName(file)}`} title="Видалити файл"><FaTrash aria-hidden="true" /></button>;
}

export default function AddressFileGallery({
  files, bucket, onDelete, onImageClick, emptyMessage = "No files uploaded yet.",
}) {
  const [expanded, setExpanded] = useState(false);
  const photoListId = useId();
  const photos = files.filter(isImageFile);
  const documents = files.filter(file => !isImageFile(file));
  const shownPhotos = expanded ? photos : photos.slice(0, initialPhotoCount);

  if (!files.length) return <p className={styles.noItemsMessage}>{emptyMessage}</p>;

  return (
    <div className={styles.fileGallery}>
      {photos.length > 0 && <div>
        <ul className={styles.mediaGrid} id={photoListId} aria-label="Фото адреси">
          {shownPhotos.map((photo, index) => {
            const name = fileName(photo);
            return <li className={styles.mediaItem} key={photo}>
              <div className={styles.mediaPreview}>
                <StorageImage bucket={bucket} src={photo} alt="" className={styles.mediaThumbnail} loading="lazy" />
                <button type="button" className={styles.mediaOpen} aria-label={`Відкрити фото ${name}`}
                  onClick={() => onImageClick(photos, index, bucket)} />
              </div>
              <div className={styles.mediaCaption}>
                <span className={styles.mediaName} title={name}>{name}</span>
                {onDelete && <DeleteFileButton file={photo} onDelete={onDelete} />}
              </div>
            </li>;
          })}
        </ul>
        {photos.length > initialPhotoCount && <button type="button" className={styles.galleryToggle}
          aria-expanded={expanded} aria-controls={photoListId} onClick={() => setExpanded(value => !value)}>
          {expanded ? "Згорнути фото" : `Показати всі (${photos.length})`}
        </button>}
      </div>}
      {documents.length > 0 && <ul className={styles.documentList} aria-label="Інші файли">
        {documents.map(file => {
          const name = fileName(file);
          const type = fileType(file);
          const Icon = type === "PDF" ? FaFilePdf : FaFileAlt;
          return <li key={file} className={styles.documentRow}>
            <Icon aria-hidden="true" />
            <StorageLink bucket={bucket} href={file} target="_blank" rel="noopener noreferrer"
              className={styles.mediaName} title={name}>{name}</StorageLink>
            <span className={styles.documentType}>{type}</span>
            {onDelete && <DeleteFileButton file={file} onDelete={onDelete} />}
          </li>;
        })}
      </ul>}
    </div>
  );
}
