// src/Pages/AddressDetailsPage.jsx
import { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { Link, useParams, useNavigate } from "react-router-dom";
import { supabase } from "../supabaseClient";
import {
  FaArrowLeft,
  FaCopy,
  FaPlus,
  FaEdit,
  FaCheck,
  FaTrash,
  FaTimes,
  FaFilePdf,
  FaCheckCircle,
  FaWrench,
  FaInfoCircle,
  FaChevronDown,
  FaChevronUp,
  FaChevronLeft,
  FaChevronRight,
  FaShareAlt,
  FaDownload,
} from "react-icons/fa";
import styles from "./AddressDetailsPage.module.css";
import commonStyles from "../styles/common.module.css";
import toast from "react-hot-toast";
import FileUpload from "../components/FileUpload/FileUpload";
import AddressFileGallery from "../components/AddressFileGallery";
import WorkerVisitBriefEditor from "../components/WorkerVisitBriefEditor";
import { workerTaskInstructions } from "../utils/workerInstructions.js";
import ScanDocumentDetails from "../components/ScanDocumentDetails.jsx";
import { useAdminLists } from "../hooks/useAdminLists";
import WorkTypesManager from "../components/WorkTypesManager/WorkTypesManager";
import { StorageImage, StorageLink } from "../components/StorageMedia";
import { AddressWorkerDailyReports } from "../components/WorkerDailyReport";
import { formatSquareFeet, plannedSquareFeet, readWithCustomWorkName, workDisplayName } from "../utils/workDetails.js";
import { resolveStorageUrl } from "../utils/storageUrl";
import MaterialsManager from "../components/MaterialsManager/MaterialsManager";
import { fileName as displayFileName, floorPlanObjectName, isFloorPlanFile, isImageFile } from "../utils/filePresentation.js";
import { storageReference } from "../utils/storageReference.js";

const isImage = isImageFile;

const getStatusStyle = (status) => {
  if (status === "Ready")
    return { bg: "rgba(40, 167, 69, 0.15)", color: "#28a745" };
  if (status === "Not Finished")
    return { bg: "rgba(220, 53, 69, 0.15)", color: "#dc3545" };
  return { bg: "rgba(255, 193, 7, 0.15)", color: "#d39e00" };
};

const AddressDetailsPage = ({ embeddedAddressId, onSaved, focusWorkId, suggestedWorkDate }) => {
  const { addressId: routeAddressId } = useParams();
  const addressId = embeddedAddressId ?? routeAddressId;
  const embedded = embeddedAddressId != null;
  const [addressError, setAddressError] = useState(false);
  const [showFullAiNotes, setShowFullAiNotes] = useState(false);
  const navigate = useNavigate();

  const [addressData, setAddressData] = useState(null);
  const [scanDetails, setScanDetails] = useState(null);
  const [reviewWorks, setReviewWorks] = useState(null);
  const scannedAddressId = !embedded && addressData?.scan_import_id ? addressData.id : null;
  useEffect(() => {
    if (!scannedAddressId) return;
    const controller = new AbortController();
    supabase.from("work_order_scan_details").select("address_id, details").eq("address_id", scannedAddressId)
      .abortSignal(controller.signal).maybeSingle().then(({ data }) => {
        if (!controller.signal.aborted) setScanDetails(data);
      });
    return () => controller.abort();
  }, [scannedAddressId]);
  const sourceAddressId = addressData?.source_address_id;
  const [sourceAddress, setSourceAddress] = useState(null);
  useEffect(() => {
    if (sourceAddressId == null) return;
    let active = true;
    async function loadSource() {
      const { data, error } = await supabase.from("addresses")
        .select("id, original_photo_url, files, notes, sq_ft_notes")
        .eq("id", sourceAddressId).eq("is_deleted", false).maybeSingle();
      if (active) setSourceAddress(error || !data ? { id: sourceAddressId, unavailable: true } : data);
    }
    loadSource();
    return () => { active = false; };
  }, [sourceAddressId]);
  useEffect(() => {
    if (addressData) window.dispatchEvent(new Event("assignments:refresh"));
  }, [addressData]);
  const [isEditing, setIsEditing] = useState(false);

  const [newSqFtNote, setNewSqFtNote] = useState("");
  const [editedData, setEditedData] = useState({
    address: "",
    sq_ft_notes: [],
    planned_sqft: "",
    date: "",
    status: "",
    builder_id: "",
    store_id: "",
    ai_translation: "",
    work_order_number: "",
  });

  const [reports, setReports] = useState([]);
  const [expandedReports, setExpandedReports] = useState({});

  const [lightboxBucket, setLightboxBucket] = useState("worker-photos");
  const [lightboxImages, setLightboxImages] = useState([]);
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const lightboxRef = useRef(null);
  const lightboxOpen = lightboxImages.length > 0;
  useEffect(() => {
    if (!lightboxOpen) return;
    const trigger = document.activeElement;
    const dialog = lightboxRef.current;
    dialog.showModal();
    return () => {
      dialog.close();
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    };
  }, [lightboxOpen]);

  const [zoomScale, setZoomScale] = useState(1);
  const [imgPosition, setImgPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  const { builders, stores, loading: listsLoading } = useAdminLists("builders", "stores");

  const BUCKET_NAME = "material-photos";
  const fileChanges = useRef(Promise.resolve());

  const fetchData = useCallback(async () => {
    if (!addressId) return;
    setAddressError(false);

    const [addrRes, reportsRes] = await Promise.all([
      supabase
        .from("addresses")
        .select("*, builders(name), stores(name)")
        .eq("id", addressId)
        .single(),
      readWithCustomWorkName(supabase, custom => supabase
        .from("daily_reports")
        .select(`*, work_types (id, status, ${custom}work_type_templates (name))`)
        .eq("address_id", addressId)
        .order("created_at", { ascending: false })),
    ]);

    if (addrRes.error) {
      toast.error("Could not load address data.");
      if (embedded) setAddressError(true);
      else navigate("/addresses");
      return;
    }

    setAddressData(addrRes.data);
    setEditedData({
      address: addrRes.data.address || "",
      sq_ft_notes: addrRes.data.sq_ft_notes || [],
      planned_sqft: addrRes.data.planned_sqft ?? "",
      date: addrRes.data.date || "",
      status: addrRes.data.status || "In Process",
      builder_id: addrRes.data.builder_id || "",
      store_id: addrRes.data.store_id || "",
      ai_translation: addrRes.data.ai_translation || "",
      work_order_number: addrRes.data.work_order_number || "",
    });

    if (reportsRes.error) {
      console.error("Помилка завантаження звітів:", reportsRes.error);
    } else if (reportsRes.data && reportsRes.data.length > 0) {
      const workerIds = [
        ...new Set(reportsRes.data.map((r) => r.worker_id).filter(Boolean)),
      ];

      if (workerIds.length > 0) {
        const { data: peopleData } = await supabase
          .from("people")
          .select("id, user_id, name")
          .in("user_id", workerIds);

        const reportsWithProfiles = reportsRes.data.map((report) => {
          const person = peopleData?.find(
            (p) =>
              p.user_id === report.worker_id && !p.name.includes("Працівник"),
          );
          const fallbackPerson = peopleData?.find(
            (p) => p.user_id === report.worker_id,
          );

          return {
            ...report,
            profiles: {
              first_name: person
                ? person.name
                : fallbackPerson
                  ? fallbackPerson.name
                  : "Невідомий працівник",
              last_name: "",
            },
          };
        });

        setReports(reportsWithProfiles);

        const initialExpandedState = {};
        reportsRes.data.forEach((r) => {
          initialExpandedState[r.id] = false;
        });
        setExpandedReports(initialExpandedState);
      } else {
        setReports(reportsRes.data);
      }
    } else {
      setReports([]);
    }
  }, [addressId, embedded, navigate]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const openLightbox = (imagesArray, startIndex = 0, bucket = "worker-photos") => {
    setLightboxBucket(bucket);
    setLightboxImages(imagesArray);
    setCurrentImageIndex(startIndex);
    setZoomScale(1);
    setImgPosition({ x: 0, y: 0 });
  };

  const closeLightbox = () => {
    setLightboxImages([]);
    setZoomScale(1);
    setImgPosition({ x: 0, y: 0 });
    setIsDragging(false);
  };

  const stepImage = (step) => {
    setCurrentImageIndex(prev => (prev + step + lightboxImages.length) % lightboxImages.length);
    setZoomScale(1);
    setImgPosition({ x: 0, y: 0 });
    setIsDragging(false);
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const zoomFactor = 1.1;
    let newScale =
      e.deltaY < 0 ? zoomScale * zoomFactor : zoomScale / zoomFactor;
    newScale = Math.max(1, Math.min(newScale, 5));
    setZoomScale(newScale);
    if (newScale === 1) {
      setImgPosition({ x: 0, y: 0 });
    }
  };

  const handleMouseDown = (e) => {
    if (zoomScale > 1) {
      setIsDragging(true);
      setDragStart({
        x: e.clientX - imgPosition.x,
        y: e.clientY - imgPosition.y,
      });
    }
  };

  const handleMouseMove = (e) => {
    if (isDragging) {
      setImgPosition({
        x: e.clientX - dragStart.x,
        y: e.clientY - dragStart.y,
      });
    }
  };

  const handleMouseUp = () => setIsDragging(false);

  const toggleReportExpansion = (reportId) => {
    setExpandedReports((prev) => ({
      ...prev,
      [reportId]: !prev[reportId],
    }));
  };

  const updateAddress = async (updates) => {
    const { data, error } = await supabase
      .from("addresses")
      .update(updates)
      .eq("id", addressId)
      .select("*, builders(name), stores(name)")
      .single();
    if (error) {
      toast.error(error.message || "Failed to save changes.");
      return null;
    }
    setAddressData(data);
    onSaved?.();
    return data;
  };

  const handleStatusChange = async (e) => {
    const newStatus = e.target.value;
    setEditedData((prev) => ({ ...prev, status: newStatus }));
    const updated = await updateAddress({ status: newStatus });
    if (updated) {
      toast.success(`Project status updated to ${newStatus}`);
    } else {
      setEditedData((prev) => ({ ...prev, status: addressData?.status }));
    }
  };

  const handleInputChange = (e) => {
    const { name, value } = e.target;
    setEditedData((prev) => ({ ...prev, [name]: value }));
  };

  const handleSaveChanges = async () => {
    let areaUpdate = {};
    if (Object.hasOwn(addressData, "planned_sqft")) {
      try {
        areaUpdate = { planned_sqft: plannedSquareFeet(editedData.planned_sqft) };
      } catch (error) {
        toast.error(error.message);
        return;
      }
    }
    const updates = {
      address: editedData.address.trim(),
      ...areaUpdate,
      date: editedData.date || null,
      status: editedData.status,
      builder_id: editedData.builder_id || null,
      store_id: editedData.store_id || null,
      ai_translation: editedData.ai_translation,
      work_order_number: editedData.work_order_number || null,
    };
    const updated = await updateAddress(updates);
    if (updated) {
      setIsEditing(false);
      toast.success("Project Details saved!");
    }
  };

  const handleAddSqFtNote = async () => {
    if (newSqFtNote.trim() === "") return;
    const updatedNotes = [...editedData.sq_ft_notes, newSqFtNote.trim()];
    const updated = await updateAddress({ sq_ft_notes: updatedNotes });
    if (updated) {
      setEditedData((prev) => ({ ...prev, sq_ft_notes: updatedNotes }));
      setNewSqFtNote("");
      toast.success("Note added!");
    }
  };

  const handleDeleteSqFtNote = async (index) => {
    if (!window.confirm("Are you sure?")) return;
    const updatedNotes = editedData.sq_ft_notes.filter((_, i) => i !== index);
    const updated = await updateAddress({ sq_ft_notes: updatedNotes });
    if (updated) {
      setEditedData((prev) => ({ ...prev, sq_ft_notes: updatedNotes }));
      toast.success("Note deleted!");
    }
  };

  const changeAddressFiles = (change) => {
    // Both attachment panels write the same list.
    const pending = fileChanges.current.then(async () => {
      const { data, error } = await supabase.from("addresses").select("files").eq("id", addressId).single();
      if (error || !data) throw new Error("Не вдалося оновити список вкладень.");
      const files = await change(data.files ?? []);
      if (files && !await updateAddress({ files })) throw new Error("Не вдалося зберегти зміни до вкладень.");
      return Boolean(files);
    });
    fileChanges.current = pending.catch(() => {});
    return pending;
  };

  const handleFileUploaded = async (filePath) => {
    await changeAddressFiles(files => files.includes(filePath) ? null : [...files, filePath]);
    toast.success(isFloorPlanFile(filePath) ? "План будинку додано." : "File uploaded successfully!");
  };

  const handleFileDelete = async (fileIdentifier) => {
    if (!window.confirm("Видалити цей файл?")) return;
    try {
      const changed = await changeAddressFiles(async files => {
        if (!files.includes(fileIdentifier)) return null;
        const reference = storageReference(fileIdentifier, BUCKET_NAME, new URL(supabase.supabaseUrl).origin);
        if (!reference.externalUrl && reference.bucket === BUCKET_NAME) {
          const { error } = await supabase.storage.from(BUCKET_NAME).remove([reference.path]);
          if (error) throw error;
        }
        return files.filter(file => file !== fileIdentifier);
      });
      if (changed) toast.success("Файл видалено.");
    } catch (error) {
      toast.error(error.message || "Не вдалося видалити файл.");
    }
  };

  const handleApproveReport = async (e, report) => {
    e.stopPropagation();
    if (!report.work_type_id) {
      toast.error("Помилка: не знайдено ID завдання для цього звіту.");
      return;
    }
    try {
      const { error: updateError } = await supabase
        .from("work_types")
        .update({ status: "Ready" })
        .eq("id", report.work_type_id);
      if (updateError) throw updateError;
      toast.success("Роботу підтверджено!");
      onSaved?.();
      fetchData();
    } catch (error) {
      toast.error("Помилка підтвердження: " + error.message);
    }
  };

  if (addressError) return <p role="alert">Не вдалося відкрити адресу. <button type="button" onClick={fetchData}>Повторити</button></p>;
  if (!addressData) return <p>Loading...</p>;

  const statusStyle = getStatusStyle(editedData.status);

  const source = sourceAddressId != null && sourceAddress?.id === sourceAddressId ? sourceAddress : null;
  const isService = addressData.project_type === "Service";
  const documentDetails = scanDetails?.address_id === addressData.id ? scanDetails.details : null;
  const addressFiles = (addressData.files ?? []).filter(Boolean);
  const inheritedFiles = (source?.files ?? []).filter(file => file && !addressFiles.includes(file));
  const isOriginalFile = file => !isFloorPlanFile(file) && file.includes("original-photos");
  const isStandardFile = file => !isFloorPlanFile(file) && !isOriginalFile(file);
  const sourceFiles = inheritedFiles.filter(isStandardFile);
  const floorPlans = addressFiles.filter(isFloorPlanFile);
  const sourceFloorPlans = inheritedFiles.filter(isFloorPlanFile);
  const sourceOriginals = [
    source?.original_photo_url,
    ...(source?.files ?? []).filter(file => file && isOriginalFile(file)),
  ].filter(Boolean);

  const originalPhotos = [
    addressData.original_photo_url,
    ...addressFiles.filter(isOriginalFile),
  ].filter(Boolean);
  const uniqueOriginals = [...new Set([...originalPhotos, ...sourceOriginals])];
  const originalImages = uniqueOriginals.filter(isImage);
  const standardFiles = addressFiles.filter(isStandardFile);

  const aiNotes = addressData.ai_translation || "";
  const currentWorks = String(reviewWorks?.addressId) === String(addressId) ? reviewWorks.rows : [];
  const workInstructions = currentWorks.map(work => workerTaskInstructions(work.notes || work.line_notes));
  const workLines = new Set(workInstructions.flatMap(text => text.split("\n")));
  const reviewText = [
    workerTaskInstructions(aiNotes).split("\n").filter(line => !workLines.has(line)).join("\n"),
    currentWorks.length && "Роботи для звірки\n" + currentWorks.map((work, index) =>
      `${index + 1}. ${workDisplayName(work, "Робота")}\n${workInstructions[index]}`.trim()).join("\n\n"),
    documentDetails?.unresolved?.length && "Потребує звірки\n" + documentDetails.unresolved.map(note => workerTaskInstructions(note.text)).filter(Boolean).join("\n"),
  ].filter(Boolean).join("\n\n");
  const notesLimit = embedded ? 240 : 360;
  const notesExcerpt = reviewText.split("\n").slice(0, 4).join("\n").slice(0, notesLimit);
  const hasMoreAiNotes = notesExcerpt.length < reviewText.length;
  const aiNotesPreview = hasMoreAiNotes && !showFullAiNotes ? notesExcerpt.trimEnd() + "…" : reviewText;

  const projectStatus = (
    <select
      name="status"
      aria-label="Project status"
      value={editedData.status}
      onChange={handleStatusChange}
      className={styles.projectStatusSelect}
      style={{ backgroundColor: statusStyle.bg, color: statusStyle.color }}
    >
      <option value="In Process">In Process</option>
      <option value="Ready">Ready</option>
      <option value="Not Finished">Not Finished</option>
    </select>
  );

  const renderProjectDetails = (sections, workContent) => (
    <div className={embedded ? styles.embeddedDetailGrid : styles.detailsGrid}>
          {sections !== "extras" && <div className={embedded ? styles.embeddedPrimaryGrid : styles.projectMain}>
            <div className={styles.detailCard}>
              {embedded ? <h3>General Project Details</h3> : (
                <div className={styles.overviewHeader}>
                  <h3>General Project Details</h3>
                  {projectStatus}
                </div>
              )}
              <div className={styles.cardContentWrapper + (embedded ? "" : " " + styles.overviewInfo)}>
                {embedded && (
                  <div className={styles.detailItem}>
                    <label>Status</label>
                    <div className={styles.statusCell}>{projectStatus}</div>
                  </div>
                )}

                <div className={styles.detailItem}>
                  <label htmlFor="details-work_order_number">Work Order #</label>
                  {isEditing ? (
                    <input
                      type="text"
                      id="details-work_order_number"
                      name="work_order_number"
                      value={editedData.work_order_number}
                      onChange={handleInputChange}
                      className={styles.editInput}
                      placeholder="e.g. WO-12345"
                    />
                  ) : (
                    <p>{addressData.work_order_number || "N/A"}</p>
                  )}
                </div>

                {sourceAddressId != null && (
                  <div className={styles.detailItem}>
                    <label>Вихідний ордер</label>
                    <div>
                      <Link to={"/address/" + sourceAddressId}>
                        {addressData.source_work_order_number || "Відкрити вихідну адресу"}
                      </Link>
                      {addressData.source_order_date && <> · <time dateTime={addressData.source_order_date}>
                        {addressData.source_order_date}
                      </time></>}
                    </div>
                  </div>
                )}

                <div className={styles.detailItem}>
                  <label htmlFor="details-builder_id">Client (Builder)</label>
                  {isEditing ? (
                    <select
                      id="details-builder_id"
                      name="builder_id"
                      value={editedData.builder_id}
                      onChange={handleInputChange}
                      className={styles.editInput}
                      disabled={listsLoading}
                    >
                      <option value="">Select a builder</option>
                      {builders?.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p>{addressData.builders?.name || "N/A"}</p>
                  )}
                </div>
                <div className={styles.detailItem}>
                  <label htmlFor="details-store_id">Store</label>
                  {isEditing ? (
                    <select
                      id="details-store_id"
                      name="store_id"
                      value={editedData.store_id}
                      onChange={handleInputChange}
                      className={styles.editInput}
                      disabled={listsLoading}
                    >
                      <option value="">Select a store</option>
                      {stores?.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p>{addressData.stores?.name || "N/A"}</p>
                  )}
                </div>
                <div className={styles.detailItem}>
                  <label htmlFor="details-date">{isService ? "Дата сервісу" : "Project Date"}</label>
                  {isEditing ? (
                    <input
                      type="date"
                      id="details-date"
                      name="date"
                      value={editedData.date}
                      onChange={handleInputChange}
                      className={styles.editInput}
                    />
                  ) : (
                    <p>{addressData.date || "N/A"}</p>
                  )}
                </div>
                {isService && addressData.service_time && (
                  <div className={styles.detailItem}>
                    <label>Час сервісу</label>
                    <p><time dateTime={addressData.service_time}>{addressData.service_time.slice(0, 5)}</time> · Calgary</p>
                  </div>
                )}
                {isService && addressData.notes && (
                  <div className={styles.detailItem + " " + styles.serviceInstructions}>
                    <label>Інструкція до сервісу</label>
                    <p>{addressData.notes}</p>
                  </div>
                )}
                <div className={styles.detailItem}>
                  <label htmlFor="address-planned-sqft">Planned Area (ft²)</label>
                  {isEditing && Object.hasOwn(addressData, "planned_sqft") ? (
                    <input
                      id="address-planned-sqft"
                      type="text"
                      inputMode="decimal"
                      name="planned_sqft"
                      value={editedData.planned_sqft}
                      onChange={handleInputChange}
                      className={styles.editInput}
                    />
                  ) : (
                    <p>{formatSquareFeet(addressData.planned_sqft)}</p>
                  )}
                </div>
              </div>
            </div>

            {(embedded || uniqueOriginals.length > 0 ||
              addressData.ai_translation || currentWorks.length > 0 || documentDetails || source?.notes ||
              isEditing) && (
              <div className={styles.detailCard}>
                <h3>{sourceAddressId != null ? "Скани та інструкції ордера" : "Scanned Document & AI Notes"}</h3>
                <div className={`${styles.cardContentWrapper} ${styles.scanContent}`}>
                  <div className={`${styles.scanLayout} ${uniqueOriginals.length > 0 ? styles.scanWithOriginals : ""}`}>
                    {uniqueOriginals.length > 0 && (
                      <div className={styles.scanGroup}>
                        <h4>
                          Original Documents ({uniqueOriginals.length})
                        </h4>
                        <div className={styles.scanFiles}>
                          {uniqueOriginals.map((url, idx) => (
                            <div key={url} className={styles.scanFile}>
                              {isImage(url) ? (
                                <>
                                  <StorageImage
                                    bucket="original-photos"
                                    src={url}
                                    alt=""
                                    className={styles.originalPhoto}
                                    loading="lazy"
                                  />
                                  <button type="button" className={styles.scanOpen}
                                    aria-label={`View scanned document ${idx + 1}`}
                                    onClick={() => openLightbox(originalImages, originalImages.indexOf(url), "original-photos")} />
                                </>
                              ) : (
                                <StorageLink
                                  bucket="original-photos"
                                  href={url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className={styles.pdfLinkBox}
                                >
                                  <FaFilePdf size={20} color="#dc3545" aria-hidden="true" />
                                  <span>View PDF {idx + 1}</span>
                                </StorageLink>
                              )}
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {source?.notes && source.notes !== addressData.notes && <div className={styles.scanGroup}>
                      <h4>Нотатки вихідної адреси</h4>
                      <div style={{ whiteSpace: "pre-wrap" }}>{source.notes}</div>
                    </div>}
                    <div className={styles.scanGroup}>
                      <h4>AI Instructions · Зведення для адміністратора</h4>
                      {isEditing ? (
                        <textarea
                          name="ai_translation"
                          aria-label="AI Instructions / Translation"
                          value={editedData.ai_translation}
                          onChange={handleInputChange}
                          className={styles.editInput}
                          style={{ minHeight: "120px", resize: "vertical" }}
                          placeholder="AI translation will appear here..."
                        />
                      ) : (
                        <div className={styles.aiNotesBox}>
                          {reviewText ? (
                            <>
                              <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{aiNotesPreview}</p>
                              {hasMoreAiNotes && <button type="button"
                                className={styles.notesToggle} aria-expanded={showFullAiNotes}
                                onClick={() => setShowFullAiNotes(value => !value)}>
                                {showFullAiNotes ? "Згорнути текст" : "Показати весь текст"}
                              </button>}
                            </>
                          ) : (
                            <span className={styles.noItemsMessage}>
                              Інструкцій та робіт ще немає.
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <ScanDocumentDetails details={documentDetails} hideReviewGroups />
                </div>
              </div>
            )}
            {workContent}
          </div>}

          {sections !== "primary" && <div className={styles.gridColumn}>
            <div className={styles.detailCard}>
              <h3>Worker Daily Reports</h3>
              <div className={`${styles.cardContentWrapper} ${styles.reportsContent}`}>
                <AddressWorkerDailyReports key={addressId} addressId={addressId} />
                {reports.length > 0 ? (
                  <div className={styles.reportsList}>
                    {reports.map((report) => {
                      const isExpanded = !!expandedReports[report.id];
                      return (
                        <div
                          key={report.id}
                          className={styles.reportCard}
                          style={{
                            cursor: "pointer",
                            transition: "all 0.2s",
                            backgroundColor: isExpanded
                              ? "var(--color-surface)"
                              : "var(--color-background)",
                          }}
                          onClick={() => toggleReportExpansion(report.id)}
                        >
                          <div
                            className={styles.reportHeader}
                            style={{
                              borderBottom: isExpanded
                                ? "1px solid var(--color-border)"
                                : "none",
                              paddingBottom: isExpanded ? "12px" : "0",
                              marginBottom: isExpanded ? "12px" : "0",
                            }}
                          >
                            <div style={{ flex: 1 }}>
                              <div
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: "8px",
                                }}
                              >
                                <strong>
                                  {report.profiles?.first_name}{" "}
                                  {report.profiles?.last_name || ""}
                                </strong>
                                <span
                                  style={{
                                    color: "var(--color-text-secondary)",
                                    fontSize: "0.8rem",
                                    paddingTop: "2px",
                                  }}
                                >
                                  {isExpanded ? (
                                    <FaChevronUp />
                                  ) : (
                                    <FaChevronDown />
                                  )}
                                </span>
                              </div>

                              <div style={{ marginTop: "4px" }}>
                                {(() => {
                                  let taskName = workDisplayName(report.work_types);
                                  if (!taskName &&
                                    report.notes &&
                                    report.notes.includes("[Завдання: ")
                                  ) {
                                    const match = report.notes.match(
                                      /\[Завдання:\s*(.*?)\]/,
                                    );
                                    if (match && match[1]) taskName = match[1];
                                  }

                                  if (taskName) {
                                    return (
                                      <span
                                        style={{
                                          display: "inline-flex",
                                          alignItems: "center",
                                          gap: "4px",
                                          backgroundColor:
                                            "rgba(13, 110, 253, 0.1)",
                                          color: "var(--color-primary)",
                                          padding: "4px 8px",
                                          borderRadius: "6px",
                                          fontSize: "0.8rem",
                                          fontWeight: "600",
                                          marginTop: "6px",
                                        }}
                                      >
                                        <FaWrench size={10} /> Виконано:{" "}
                                        {taskName}
                                      </span>
                                    );
                                  }

                                  return (
                                    <span
                                      style={{
                                        display: "inline-flex",
                                        alignItems: "center",
                                        gap: "4px",
                                        backgroundColor:
                                          "rgba(108, 117, 125, 0.1)",
                                        color: "#6c757d",
                                        padding: "4px 8px",
                                        borderRadius: "6px",
                                        fontSize: "0.8rem",
                                        fontWeight: "600",
                                        marginTop: "6px",
                                      }}
                                    >
                                      <FaInfoCircle size={10} /> General Project
                                      Report
                                    </span>
                                  );
                                })()}
                              </div>

                              <div
                                style={{
                                  fontSize: "0.85rem",
                                  color: "var(--color-text-secondary)",
                                  marginTop: "8px",
                                }}
                              >
                                {new Date(report.report_date).toLocaleString()}
                              </div>
                            </div>

                            <div onClick={(e) => e.stopPropagation()}>
                              {report.work_types?.status === "Ready" ? (
                                <span
                                  style={{
                                    color: "#10b981",
                                    fontSize: "0.95rem",
                                    fontWeight: "bold",
                                    display: "flex",
                                    alignItems: "center",
                                    gap: "6px",
                                  }}
                                >
                                  <FaCheckCircle /> Approved
                                </span>
                              ) : (
                                <button
                                  className={commonStyles.buttonSuccess}
                                  style={{
                                    padding: "6px 12px",
                                    fontSize: "0.85rem",
                                  }}
                                  onClick={(e) =>
                                    handleApproveReport(e, report)
                                  }
                                  title="Approve this specific work"
                                >
                                  <FaCheckCircle /> Approve
                                </button>
                              )}
                            </div>
                          </div>

                          {isExpanded && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              style={{ marginTop: "12px" }}
                            >
                              {report.notes && (
                                <div className={styles.reportNotes}>
                                  <p
                                    style={{
                                      margin: 0,
                                      whiteSpace: "pre-wrap",
                                    }}
                                  >
                                    {report.notes
                                      .replace(/\[Завдання:\s*.*?\]\n?/g, "")
                                      .replace(
                                        /\[Статус від працівника:\s*.*?\]\n?/g,
                                        "",
                                      )}
                                  </p>
                                </div>
                              )}

                              {report.photos_before?.length > 0 && (
                                <div className={styles.photoSection}>
                                  <span className={styles.photoSectionTitle}>
                                    Photos Before:
                                  </span>
                                  <div className={styles.photoGrid}>
                                    {report.photos_before.map((url, i) => (
                                      <StorageImage
                                        bucket="worker-photos"
                                        key={`before-${i}`}
                                        src={url}
                                        alt="Before"
                                        className={styles.thumbnail}
                                        onClick={() =>
                                          openLightbox(report.photos_before, i)
                                        }
                                      />
                                    ))}
                                  </div>
                                </div>
                              )}

                              {report.photos_after?.length > 0 && (
                                <div className={styles.photoSection}>
                                  <span className={styles.photoSectionTitle}>
                                    Photos After:
                                  </span>
                                  <div className={styles.photoGrid}>
                                    {report.photos_after.map((url, i) => (
                                      <StorageImage
                                        bucket="worker-photos"
                                        key={`after-${i}`}
                                        src={url}
                                        alt="After"
                                        className={styles.thumbnail}
                                        onClick={() =>
                                          openLightbox(report.photos_after, i)
                                        }
                                      />
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <p className={styles.noItemsMessage}>
                    No legacy completion reports submitted yet.
                  </p>
                )}
              </div>
            </div>

            <div className={styles.detailCard}>
              <h3>Square Feet Notes</h3>
              <div className={styles.cardContentWrapper}>
                <div className={styles.addNoteForm}>
                  <input
                    type="text"
                    value={newSqFtNote}
                    onChange={(e) => setNewSqFtNote(e.target.value)}
                    placeholder="Add a sq ft note..."
                    className={styles.noteInput}
                  />
                  <button
                    onClick={handleAddSqFtNote}
                    className={styles.addButton}
                  >
                    <FaPlus />
                  </button>
                </div>
                {editedData.sq_ft_notes.length > 0 ? (
                  <ul className={styles.notesList}>
                    {editedData.sq_ft_notes.map((note, index) => (
                      <li key={index} className={styles.noteItem}>
                        <span>{note}</span>
                        <button
                          onClick={() => handleDeleteSqFtNote(index)}
                          className={commonStyles.buttonIcon}
                        >
                          <FaTrash />
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={styles.noItemsMessage}>No notes yet.</p>
                )}
                {source?.sq_ft_notes?.length > 0 && (
                  <section className={styles.sourceContext}>
                    <h4>Нотатки про площу з вихідної адреси</h4>
                    <ul className={styles.notesList}>
                      {source.sq_ft_notes.map((note, index) => <li className={styles.noteItem} key={index}>{note}</li>)}
                    </ul>
                  </section>
                )}
              </div>
            </div>

            <div className={styles.detailCard}>
              <div className={styles.filesHeader}>
                <h3>Files & Photos</h3>
                <FileUpload
                  bucketName={BUCKET_NAME}
                  onUploadSuccess={handleFileUploaded}
                />
              </div>
              <div className={styles.cardContentWrapper}>
                <AddressFileGallery key={addressId} files={standardFiles} bucket={BUCKET_NAME}
                  onDelete={handleFileDelete} onImageClick={openLightbox} />
                {sourceFiles.length > 0 && <section className={styles.sourceContext}>
                  <h4>Файли й фото вихідної адреси</h4>
                  <AddressFileGallery key={sourceAddressId} files={sourceFiles} bucket={BUCKET_NAME}
                    onImageClick={openLightbox} />
                </section>}
                {source?.unavailable && <p className={styles.noItemsMessage}>Матеріали й файли вихідної адреси недоступні.</p>}
              </div>
            </div>

            <section className={`${styles.detailCard} ${styles.floorPlanCard}`} aria-label="План будинку">
              <div className={styles.filesHeader}>
                <h3>План будинку</h3>
                <FileUpload
                  bucketName={BUCKET_NAME}
                  label="Додати план"
                  multiple
                  accept=".pdf,.jpg,.jpeg,.png,.gif,.webp,.bmp,.avif"
                  createObjectName={floorPlanObjectName}
                  onUploadSuccess={handleFileUploaded}
                />
              </div>
              <div className={styles.cardContentWrapper}>
                {(floorPlans.length > 0 || sourceFloorPlans.length === 0) &&
                  <AddressFileGallery key={addressId} files={floorPlans} bucket={BUCKET_NAME}
                    emptyMessage="Додайте PDF або фото планів поверхів. Можна вибрати кілька файлів, до 20 МБ кожен."
                    onDelete={handleFileDelete} onImageClick={openLightbox} />}
                {sourceFloorPlans.length > 0 && <section className={styles.sourceContext}>
                  <h4>Плани вихідної адреси</h4>
                  <AddressFileGallery key={sourceAddressId} files={sourceFloorPlans} bucket={BUCKET_NAME}
                    onImageClick={openLightbox} />
                </section>}
                <WorkerVisitBriefEditor key={`brief-${addressId}`} addressId={addressId} defaultOpen
                  files={[...floorPlans, ...sourceFloorPlans]} sourceBucket={BUCKET_NAME} aiNotes={aiNotes}
                  scopedGeneral={documentDetails?.scopedGeneral} />
              </div>
            </section>

            <div className={styles.detailCard}>
              <h3>Materials</h3>
              <div className={styles.cardContentWrapper}>
                <MaterialsManager addressId={addressId} />
                {source && !source.unavailable && <section className={styles.sourceContext}>
                  <h4>Матеріали вихідної адреси</h4>
                  <MaterialsManager addressId={source.id} readOnly />
                </section>}
              </div>
            </div>
          </div>}
        </div>
  );

  const workSection = (
    <div className={styles.fullWidthSection}>
          <div className={styles.detailCard + " " + styles.workCard}>
            <h3>Work Types & Payments</h3>
            <div className={styles.cardContentWrapper}>
              <WorkTypesManager
                key={addressId}
                onWorksChange={setReviewWorks}
                addressId={addressId}
                addressData={addressData}
                onSaved={onSaved}
                focusWorkId={focusWorkId}
                suggestedWorkDate={suggestedWorkDate}
              />
            </div>
          </div>
        </div>
  );

  return (
    <div className={embedded ? styles.embeddedContainer : styles.pageContainer}>
      <div className={styles.mobileLayout}>
        {/* === LIGHTBOX З КНОПКАМИ SHARE ТА DOWNLOAD === */}
        {lightboxOpen && createPortal(
          <dialog
            ref={lightboxRef}
            className={styles.lightbox}
            aria-label="Перегляд фотографій"
            onClick={event => { if (event.target === event.currentTarget) closeLightbox(); }}
            onCancel={event => { event.preventDefault(); closeLightbox(); }}
            onKeyDown={event => {
              if (event.key === "Escape") {
                event.preventDefault();
                event.stopPropagation();
                closeLightbox();
              } else if (lightboxImages.length > 1 && ["ArrowLeft", "ArrowRight"].includes(event.key)) {
                event.preventDefault();
                stepImage(event.key === "ArrowLeft" ? -1 : 1);
              }
            }}
          >
            <div className={styles.lightboxActions}>
              {/* КНОПКА SHARE / WHATSAPP */}
              <button
                type="button"
                onClick={async (e) => {
                  e.stopPropagation();
                  let url;
                  try { url = await resolveStorageUrl(lightboxImages[currentImageIndex], lightboxBucket); }
                  catch { toast.error("File unavailable: check access or try again."); return; }

                  // Перевірка: якщо телефон - нативне меню, якщо ПК - WhatsApp Web
                  if (
                    navigator.share &&
                    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
                  ) {
                    navigator
                      .share({ title: "Worker Photo", url: url })
                      .catch((err) => console.log("Share failed:", err));
                  } else {
                    navigator.clipboard
                      .writeText(url)
                      .then(() => {
                        toast.success(
                          "Посилання скопійовано! Відкриваємо WhatsApp...",
                        );
                        window.open(
                          `https://web.whatsapp.com/send?text=${encodeURIComponent("Фото зі звіту: " + url)}`,
                          "_blank",
                        );
                      })
                      .catch(() => {
                        window.open(
                          `https://web.whatsapp.com/send?text=${encodeURIComponent("Фото зі звіту: " + url)}`,
                          "_blank",
                        );
                      });
                  }
                }}
                title="Відправити фото"
                aria-label="Відправити фото"
              >
                <FaShareAlt />
              </button>

              {/* КНОПКА ЗАВАНТАЖЕННЯ (DOWNLOAD) */}
              <StorageLink
                bucket={lightboxBucket}
                href={lightboxImages[currentImageIndex]}
                download={`photo_${currentImageIndex}.jpg`}
                target="_blank"
                rel="noopener noreferrer"
                title="Завантажити фото на ПК"
                aria-label="Завантажити фото"
                onClick={(e) => e.stopPropagation()}
              >
                <FaDownload />
              </StorageLink>

              {/* КНОПКА ЗАКРИТТЯ */}
              <button
                type="button"
                autoFocus
                onClick={closeLightbox}
                title="Закрити"
                aria-label="Закрити перегляд фото"
              >
                <FaTimes />
              </button>
            </div>

            {lightboxImages.length > 1 && (
              <button type="button" className={styles.navBtnLeft} onClick={() => stepImage(-1)} aria-label="Попереднє фото">
                <FaChevronLeft />
              </button>
            )}

            <div className={styles.lightboxStage} onWheel={handleWheel}
              onClick={event => { if (event.target === event.currentTarget) closeLightbox(); }}>
            <StorageImage
              key={lightboxImages[currentImageIndex]}
              bucket={lightboxBucket}
              src={lightboxImages[currentImageIndex]}
              alt={displayFileName(lightboxImages[currentImageIndex])}
              style={{
                transform: `scale(${zoomScale}) translate(${imgPosition.x / zoomScale}px, ${imgPosition.y / zoomScale}px)`,
              }}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onMouseLeave={handleMouseUp}
              onClick={(e) => e.stopPropagation()}
            />
            </div>

            {lightboxImages.length > 1 && (
              <button type="button" className={styles.navBtnRight} onClick={() => stepImage(1)} aria-label="Наступне фото">
                <FaChevronRight />
              </button>
            )}

            {lightboxImages.length > 1 && (
              <div className={styles.counter} role="status">
                {currentImageIndex + 1} / {lightboxImages.length}
              </div>
            )}
          </dialog>, document.body
        )}

        <div className={styles.header}>
          {!embedded && (
            <button className={commonStyles.buttonSecondary} onClick={() => navigate(-1)} style={{ border: "none" }}>
              <FaArrowLeft /> Back
            </button>
          )}
          {isEditing ? (
            <input
              type="text"
              name="address"
              value={editedData.address}
              onChange={handleInputChange}
              className={styles.titleInput}
            />
          ) : (
            <h1 className={styles.pageTitle}>
              <span>{addressData.address}</span>
              {addressData.address?.trim() && (
                <button type="button" className={styles.copyAddress} aria-label="Скопіювати адресу"
                  title="Скопіювати адресу" onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(addressData.address.trim());
                      toast.success("Адресу скопійовано");
                    } catch {
                      toast.error("Не вдалося скопіювати. Затисніть текст адреси й виберіть «Копіювати».");
                    }
                  }}>
                  <FaCopy aria-hidden="true" />
                </button>
              )}
            </h1>
          )}
          <button
            className={commonStyles.buttonPrimary}
            onClick={() =>
              isEditing ? handleSaveChanges() : setIsEditing(true)
            }
          >
            {isEditing ? <FaCheck /> : <FaEdit />} {isEditing ? "Save" : "Edit"}
          </button>
        </div>

        {embedded && workSection}
        {embedded ? (
          <>
            {renderProjectDetails("primary")}
            <details className={styles.embeddedExtras}>
              <summary>Інші файли, матеріали й звіти</summary>
              {renderProjectDetails("extras")}
            </details>
          </>
        ) : renderProjectDetails("all", workSection)}
      </div>
    </div>
  );
};

export default AddressDetailsPage;
