// src/components/FileUpload/FileUpload.jsx

import { useId, useRef, useState } from "react";
import { supabase } from "../../supabaseClient";
import styles from "./FileUpload.module.css";
import { FaUpload } from "react-icons/fa";
import toast from "react-hot-toast";

const FileUpload = ({ bucketName, onUploadSuccess, label = "Upload File", accept, createObjectName, multiple = false }) => {
  const inputId = useId();
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState("");
  const busy = useRef(false);

  const handleFileUpload = async (event) => {
    const input = event.target;
    const files = Array.from(input.files || []);
    if (!files.length || busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      // Validate the whole selection before uploading any file.
      const pending = files.map(file => ({ file,
        name: createObjectName ? createObjectName(file) : `${Date.now()}_${file.name}` }));
      for (let index = 0; index < pending.length; index++) {
        const { file, name } = pending[index];
        setProgress(`${index + 1}/${pending.length}`);
        const { data, error } = await supabase.storage.from(bucketName).upload(name, file);
        if (error) throw new Error(`${file.name}: ${error.message}`);
        await onUploadSuccess(data.path);
      }
    } catch (error) {
      toast.error(error.message || "Не вдалося завантажити файл.");
    } finally {
      input.value = "";
      busy.current = false;
      setProgress("");
      setLoading(false);
    }
  };

  return (
    <div className={styles.fileUploadContainer} aria-busy={loading}>
      <label htmlFor={inputId} className={styles.uploadButton}>
        <FaUpload aria-hidden="true" /> {loading ? `Завантаження ${progress}…` : label}
      </label>
      <input
        id={inputId}
        type="file"
        accept={accept}
        multiple={multiple}
        aria-label={label}
        onChange={handleFileUpload}
        disabled={loading}
        className={styles.fileInput}
      />
    </div>
  );
};

export default FileUpload;
