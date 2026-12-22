import { StorageImage } from "../components/StorageMedia";
import { useState, useEffect, useRef } from "react";
import { supabase } from "../supabaseClient";
import {
  FaTrash,
  FaEdit,
  FaPlus,
  FaTimes,
  FaBuilding,
  FaCamera,
} from "react-icons/fa";
import SkeletonLoader from "../components/SkeletonLoader/SkeletonLoader";
import EmptyState from "../components/EmptyState/EmptyState";
import commonStyles from "../styles/common.module.css";
import styles from "./BuildersListPage.module.css";
import toast from "react-hot-toast";

function BuilderDialog({ className, titleId, label, onClose, closeOnBackdrop = false, children }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog ref={dialogRef} className={className} aria-labelledby={titleId} aria-label={label}
      onCancel={event => { event.preventDefault(); onClose(); }}
      onClick={closeOnBackdrop ? event => { if (event.target === event.currentTarget) onClose(); } : undefined}>
      {children}
    </dialog>
  );
}

const BuildersListPage = () => {
  const [builders, setBuilders] = useState([]);
  const [loading, setLoading] = useState(true);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [previewBuilder, setPreviewBuilder] = useState(null);

  const [formData, setFormData] = useState({
    name: "",
    instructions: "",
    instruction_image_url: null,
  });

  const [isUploading, setIsUploading] = useState(false);
  const [lightboxImage, setLightboxImage] = useState(null);
  const fileInputRef = useRef(null);

  const fetchBuilders = async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("builders")
        .select("*")
        .order("name", { ascending: true });

      if (error) throw error;
      setBuilders(data || []);
    } catch (error) {
      console.error("Помилка завантаження білдерів:", error);
      toast.error("Не вдалося завантажити список білдерів.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchBuilders();
  }, []);

  const openAddModal = () => {
    setEditingId(null);
    setFormData({ name: "", instructions: "", instruction_image_url: null });
    setIsModalOpen(true);
  };

  const openEditModal = (builder) => {
    setEditingId(builder.id);
    setFormData({
      name: builder.name || "",
      instructions: builder.instructions || "",
      instruction_image_url: builder.instruction_image_url || null,
    });
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setFormData({ name: "", instructions: "", instruction_image_url: null });
    setEditingId(null);
  };

  const handleImageUpload = async (event) => {
    const file = event.target.files[0];
    if (!file) return;

    setIsUploading(true);
    const toastId = toast.loading("Завантаження фото...");

    try {
      const fileExt = file.name.split(".").pop();
      const fileName = `${Math.random().toString(36).substring(2, 15)}_${Date.now()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from("builder_instruction")
        .upload(fileName, file);

      if (uploadError) throw new Error(uploadError.message);

      setFormData((prev) => ({
        ...prev,
        instruction_image_url: "builder_instruction/" + fileName,
      }));

      toast.success("Фото успішно завантажено!", { id: toastId });
    } catch (error) {
      console.error("Помилка завантаження фото:", error);
      toast.error(`Помилка: ${error.message}`, { id: toastId });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleRemoveImage = () => {
    setFormData((prev) => ({ ...prev, instruction_image_url: null }));
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!formData.name.trim()) {
      toast.error("Назва білдера є обов'язковою.");
      return;
    }

    try {
      const payload = {
        name: formData.name.trim(),
        instructions: formData.instructions.trim() || null,
        instruction_image_url: formData.instruction_image_url,
      };

      if (editingId) {
        const { error } = await supabase
          .from("builders")
          .update(payload)
          .eq("id", editingId);
        if (error) throw error;
        toast.success("Білдера успішно оновлено!");
      } else {
        const { error } = await supabase.from("builders").insert([payload]);
        if (error) throw error;
        toast.success("Нового білдера додано!");
      }

      closeModal();
      fetchBuilders();
    } catch (error) {
      console.error("Помилка збереження білдера:", error);
      toast.error("Не вдалося зберегти білдера.");
    }
  };

  const handleDelete = async (id, name) => {
    if (!window.confirm(`Ви впевнені, що хочете видалити білдера "${name}"?`))
      return;

    try {
      const { error } = await supabase.from("builders").delete().eq("id", id);
      if (error) throw error;
      toast.success("Білдера видалено!");
      fetchBuilders();
    } catch (error) {
      console.error("Помилка видалення:", error);
      toast.error(
        "Помилка видалення. Можливо, до цього білдера вже прив'язані об'єкти.",
      );
    }
  };

  return (
    <div className={styles.pageContainer}>
      <div className={styles.header}>
        <h1 className={styles.pageTitle}>Білдери</h1>
        <button
          onClick={openAddModal}
          className={`${commonStyles.buttonPrimary} ${styles.addBtn}`}
        >
          <FaPlus aria-hidden="true" /> Додати
        </button>
      </div>

      <div className={styles.content}>
        {loading ? (
          <div style={{ padding: "20px" }}>
            <SkeletonLoader count={5} />
          </div>
        ) : builders.length > 0 ? (
          <div className={styles.listContainer}>
            {builders.map((builder) => (
              <article key={builder.id} className={styles.listItem}>
                <button type="button" className={styles.itemMain} onClick={() => setPreviewBuilder(builder)}>
                  <span className={styles.builderIcon}><FaBuilding aria-hidden="true" /></span>
                  <span className={styles.builderDetails}>
                    <strong className={styles.builderName}>{builder.name}</strong>
                    <span className={`${styles.statusBadge} ${builder.instructions || builder.instruction_image_url ? styles.hasInstructions : ""}`}>
                      {builder.instructions || builder.instruction_image_url ? "Є інструкції" : "Без інструкцій"}
                    </span>
                  </span>
                </button>

                <div className={styles.actionsCell}>
                  <button
                    type="button"
                    onClick={() => openEditModal(builder)}
                    aria-label={`Редагувати: ${builder.name}`}
                    className={`${styles.actionBtn} ${styles.editBtn}`}
                    title="Редагувати"
                  >
                    <FaEdit size={16} aria-hidden="true" />
                  </button>
                  <button type="button" onClick={() => handleDelete(builder.id, builder.name)}
                    aria-label={`Видалити: ${builder.name}`} className={`${styles.actionBtn} ${styles.deleteBtn}`} title="Видалити">
                    <FaTrash size={16} aria-hidden="true" />
                  </button>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <EmptyState message="Білдерів ще не додано." />
        )}
      </div>

      {/* МОДАЛКА РЕДАГУВАННЯ / ДОДАВАННЯ */}
      {isModalOpen && (
        <BuilderDialog className={styles.modalContent} titleId="builder-form-title"
          onClose={() => { if (!isUploading) closeModal(); }}>
            <div className={styles.modalHeader}>
              <h2 id="builder-form-title">{editingId ? "Редагувати білдера" : "Новий білдер"}</h2>
              <button type="button" onClick={closeModal} className={styles.closeButton}
                aria-label="Закрити" disabled={isUploading}>
                <FaTimes aria-hidden="true" />
              </button>
            </div>

            <form className={styles.editorForm} onSubmit={handleSave}>
              <div className={styles.formGroup}>
                <div className={styles.inputWrapper}>
                  <label htmlFor="builder-name">Назва білдера *</label>
                  <input
                    type="text"
                    id="builder-name"
                    required
                    value={formData.name}
                    onChange={(e) =>
                      setFormData({ ...formData, name: e.target.value })
                    }
                    placeholder="Наприклад: Pacesetter Homes"
                    className={styles.inputField}
                  />
                </div>

                <div className={styles.inputWrapper}>
                  <label htmlFor="builder-instructions">Текстові інструкції (опціонально)</label>
                  <p>
                    Цей текст автоматично з’являтиметься в мобільному кабінеті
                    працівника для всіх об’єктів цього білдера.
                  </p>
                  <textarea
                    id="builder-instructions"
                    value={formData.instructions}
                    onChange={(e) =>
                      setFormData({ ...formData, instructions: e.target.value })
                    }
                    placeholder="Де брати ключі, куди викидати сміття, правила паркування..."
                    className={styles.textareaField}
                  />
                </div>

                <div className={styles.inputWrapper}>
                  <strong>Фото-інструкція (опціонально)</strong>
                  <p>
                    Додайте фото (наприклад, розташування сміттєвого контейнера
                    чи lockbox).
                  </p>

                  <div>
                    {formData.instruction_image_url ? (
                      <div className={styles.imagePreviewContainer}>
                        <button type="button" className={styles.imageButton} aria-label="Збільшити фото інструкції"
                          onClick={() => setLightboxImage(formData.instruction_image_url)}>
                          <StorageImage bucket="builder_instruction" src={formData.instruction_image_url} alt="" className={styles.instructionImage} />
                        </button>
                        <button
                          type="button"
                          className={styles.removeImageBtn}
                          onClick={handleRemoveImage}
                          title="Видалити фото"
                        >
                          <FaTrash size={14} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className={styles.uploadButton}
                        onClick={() => fileInputRef.current?.click()}
                        disabled={isUploading}
                      >
                        <FaCamera />{" "}
                        {isUploading ? "Завантаження..." : "Завантажити фото"}
                      </button>
                    )}

                    <input
                      type="file"
                      accept="image/*"
                      ref={fileInputRef}
                      style={{ display: "none" }}
                      onChange={handleImageUpload}
                    />
                  </div>
                </div>
              </div>

              <div className={styles.modalFooter}>
                <button
                  type="button"
                  onClick={closeModal}
                  className={commonStyles.buttonSecondary}
                  disabled={isUploading}
                >
                  Скасувати
                </button>
                <button
                  type="submit"
                  className={commonStyles.buttonPrimary}
                  disabled={isUploading}
                >
                  Зберегти
                </button>
              </div>
            </form>
        </BuilderDialog>
      )}

      {/* МОДАЛКА ПОПЕРЕДНЬОГО ПЕРЕГЛЯДУ (PREVIEW ДЛЯ АДМІНА) */}
      {previewBuilder && (
        <BuilderDialog className={styles.modalContent} titleId="builder-preview-title"
          onClose={() => setPreviewBuilder(null)} closeOnBackdrop>
          <div className={styles.modalHeader}>
            <div className={styles.previewHeading}>
              <span>Інструкції для працівника</span>
              <h2 id="builder-preview-title">{previewBuilder.name}</h2>
            </div>
            <button type="button" onClick={() => setPreviewBuilder(null)}
              className={styles.closeButton} aria-label="Закрити"><FaTimes aria-hidden="true" /></button>
          </div>

          <div className={styles.previewBody}>
            {previewBuilder.instructions || previewBuilder.instruction_image_url ? (
              <>
                {previewBuilder.instructions && <p className={styles.previewText}>{previewBuilder.instructions}</p>}
                {previewBuilder.instruction_image_url && (
                  <div className={styles.imagePreviewContainer}>
                    <button type="button" className={styles.imageButton} aria-label="Збільшити фото інструкції"
                      onClick={() => setLightboxImage(previewBuilder.instruction_image_url)}>
                      <StorageImage bucket="builder_instruction" src={previewBuilder.instruction_image_url} alt="" className={styles.instructionImage} />
                    </button>
                  </div>
                )}
              </>
            ) : (
              <EmptyState message="Для цього білдера ще немає інструкцій." />
            )}
          </div>

          <div className={styles.modalFooter}>
            <button type="button" onClick={() => setPreviewBuilder(null)} className={commonStyles.buttonPrimary}>Закрити</button>
          </div>
        </BuilderDialog>
      )}

      {lightboxImage && (
        <BuilderDialog className={styles.lightboxOverlay} label="Фото інструкції"
          onClose={() => setLightboxImage(null)} closeOnBackdrop>
          <button type="button" className={styles.lightboxCloseBtn}
            onClick={() => setLightboxImage(null)} aria-label="Закрити фото"><FaTimes aria-hidden="true" /></button>
          <StorageImage bucket="builder_instruction" src={lightboxImage} alt="Фото інструкції білдера" className={styles.lightboxImage} />
        </BuilderDialog>
      )}
    </div>
  );
};

export default BuildersListPage;
