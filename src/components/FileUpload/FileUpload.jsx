// src/components/FileUpload/FileUpload.jsx

import { useId, useState } from "react";
import { supabase } from "../../supabaseClient";
import styles from "./FileUpload.module.css";
import { FaUpload } from "react-icons/fa";
import toast from "react-hot-toast";

const FileUpload = ({ bucketName, onUploadSuccess, label = "Upload File", accept, createObjectName }) => {
  const inputId = useId();
  const [loading, setLoading] = useState(false);

  const handleFileUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    setLoading(true);
    try {
      const fileName = createObjectName ? createObjectName(file) : `${Date.now()}_${file.name}`;
      const { data, error } = await supabase.storage.from(bucketName).upload(fileName, file);
      if (error) throw error;
      await onUploadSuccess(data.path);
    } catch (error) {
      toast.error(error.message || "Failed to upload file.");
    } finally {
      event.target.value = "";
      setLoading(false);
    }
  };

  return (
    <div className={styles.fileUploadContainer}>
      <label htmlFor={inputId} className={styles.uploadButton}>
        <FaUpload aria-hidden="true" /> {loading ? "Завантаження…" : label}
      </label>
      <input
        id={inputId}
        type="file"
        accept={accept}
        onChange={handleFileUpload}
        disabled={loading}
        className={styles.fileInput}
      />
    </div>
  );
};

export default FileUpload;
