import { noteOwner, canRemember, rememberNotes, suggestNotes, forgetNotes } from "../utils/scanNoteMemory.js";
import { applyNameRules, nameSuggestion, suggestNames } from "../utils/scanLearning.js";
import { recordScan, scanReport, savedReport } from "../utils/diagnostics.js";
import { scanTranslation } from "../utils/scanTranslation.js";
import ScanDocumentDetails from "../components/ScanDocumentDetails.jsx";
import { workerTaskInstructions } from "../utils/workerInstructions.js";
import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../supabaseClient";
import { useAdminLists } from "../hooks/useAdminLists";
import { useAlbertaDay } from "../hooks/useAlbertaDay.js";
import { calendarDate } from "../utils/calendarView.js";
import { loadProjectWindow, mergeProjects, projectCoverage } from "../utils/projectWindow.js";
import SkeletonLoader from "../components/SkeletonLoader/SkeletonLoader";
import EmptyState from "../components/EmptyState/EmptyState";
import {
  FaPlus,
  FaEdit,
  FaCheck,
  FaTrash,
  FaMapMarkerAlt,
  FaSearch,
  FaFilter,
  FaTimes,
  FaWrench,
  FaBuilding,
} from "react-icons/fa";
import { MdOutlineChevronRight } from "react-icons/md";
import styles from "./AddressListPage.module.css";
import commonStyles from "../styles/common.module.css";
import toast from "react-hot-toast";
import {
  format,
  addDays,
} from "date-fns";
import { groupProjects, applyProjectDate } from "../utils/projectGroups.js";
import { Formik, Form, Field, ErrorMessage } from "formik";
import * as Yup from "yup";
import { prepareScanFiles, scanFileAccept, scanOriginalExtension, scanPageBase64 } from "../utils/scanFiles.js";
import { applyScanFields, matchScanParty, scanBuilder, scanTotalDiffers, reconcileScanRows, scanImportReview, scannedProjectSaveMessage, scannedRowAmount, verifyScannedProjectSchema } from "../utils/scanImportReview.js";
import { formatSquareFeet, maxCustomWorkNameLength, plannedSquareFeet } from "../utils/workDetails.js";
import { pickupFieldsForCreate } from "../utils/servicePickup.js";

const PAGE_SIZE = 40;
const crewEnabled = import.meta.env.VITE_ENABLE_CREW_ASSIGNMENTS === "true";
const projectWorkFields = crewEnabled ? "person_id, status, work_assignments(status)" : "person_id, status";

const formatScanCurrency = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });

function scanSourceLocation(source) {
  if (source?.page) return "Стор. " + source.page;
  return source?.image ? "Зображення " + source.image : "";
}

const AddProjectSchema = Yup.object().shape({
  project_type: Yup.string().required("Project type is required"),
  work_order_number: Yup.string().nullable(),
  address: Yup.string()
    .trim()
    .min(3, "Address must be at least 3 characters")
    .required("Address is required"),
  date: Yup.date().required("Date is required"),
  time: Yup.string().when("project_type", {
    is: "Service",
    then: (schema) => schema.required("Time is required for services"),
    otherwise: (schema) => schema.notRequired(),
  }),
  total_amount: Yup.number().nullable(),
  planned_sqft: Yup.string().test(
    "planned-area",
    "Введіть невід’ємну площу з точністю до двох десяткових знаків.",
    (value) => {
      try {
        plannedSquareFeet(value);
        return true;
      } catch {
        return false;
      }
    },
  ),
  pending_work_types: Yup.array().of(Yup.object().shape({
    name: Yup.string().when("excluded", {
      is: (excluded) => !excluded,
      then: (schema) => schema.trim().required("Вкажіть назву роботи.")
        .max(maxCustomWorkNameLength, "Назва роботи має містити до 160 символів."),
    }),
    amountEdit: Yup.string().when("excluded", {
      is: (excluded) => !excluded,
      then: (schema) => schema.trim().matches(/^-?\d{1,9}(?:[.,]\d{1,2})?$/, {
        message: "Введіть суму з точністю до двох десяткових знаків.",
        excludeEmptyString: true,
      }),
    }),
  })),
  store_id: Yup.number().nullable(),
  builder_id: Yup.number().nullable(),
});

const scanFieldLabels = {
  work_order_number: "Номер наряду",
  project_type: "Тип проєкту",
  address: "Адреса",
  date: "Дата",
  total_amount: "Сума",
  ai_translation: "Інструкції",
  planned_sqft: "Планова площа (ft²)",
  builder_id: "Білдер",
  store_id: "Магазин",
};

function sameScanFiles(left, right) {
  return left.length === right.length && left.every((file, index) => file === right[index]);
}

function applyScanResult(current, result, replaceRows = false) {
  const { review, fields, originals, sourcePages, importId, orderNumber, sourceAddress, dateEnd, printedLaborTotal, recognizedLaborTotal } = result;
  const previous = current.scan_review;
  const sameOrder = previous?.orderNumber && orderNumber
    ? previous.orderNumber === orderNumber && (
      (sourceAddress && previous.sourceAddress === sourceAddress) || sameScanFiles(current.scan_originals, originals)
    )
    : sameScanFiles(current.scan_originals, originals);
  const { rows, hasUnmatchedEdits } = reconcileScanRows(current.pending_work_types, review.rows, sameOrder);
  if (hasUnmatchedEdits && !replaceRows) {
    return { ...current, scan_review: { ...previous, pendingRescan: result } };
  }

  const { next, appliedFields, clearedFields, suggestions } = applyScanFields(current, fields);
  const issues = [...review.issues];
  if (clearedFields) issues.push("Новий скан не заповнив деякі поля. Перевірте їх перед збереженням.");

  return {
    ...next,
    scan_originals: originals,
    scan_import_id: importId,
    pending_work_types: rows,
    scan_review: {
      issues,
      appliedFields,
      suggestions,
      sourcePages,
      orderNumber,
      sourceAddress,
      evidenceStatus: review.evidenceStatus,
      sourceRowCount: review.sourceRowCount,
      laborRowCount: review.laborRowCount,
      plannedArea: review.plannedArea,
      plannedAreaSource: review.plannedAreaSource,
      documentDetails: review.documentDetails,
      dateEnd,
      printedLaborTotal,
      recognizedLaborTotal,
    },
  };
}

const AddressListPage = () => {
  const { user } = useAuth();
  const viewKey = `flooring:projects:${user.id}`;
  const [savedView] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(viewKey)) || {}; }
    catch { return {}; }
  });
  const restore = useRef(true);
  const queryVersion = useRef(0);
  const pinnedIds = useRef(new Set());

  const [addresses, setAddresses] = useState([]);
  const [addressesLoading, setAddressesLoading] = useState(true);
  const [projectsUnavailable, setProjectsUnavailable] = useState(false);

  useEffect(() => {
    window.dispatchEvent(new Event("assignments:refresh"));
  }, [addresses]);
  const [page, setPage] = useState(savedView.page || 1);
  const [hasMore, setHasMore] = useState(true);

  const [projectTab, setProjectTab] = useState(savedView.projectTab || "Address");

  const { builders, stores, products, workTypeTemplates } = useAdminLists("builders", "stores", "products", "workTypeTemplates");
  const navigate = useNavigate();
  const location = useLocation();

  const [searchTerm, setSearchTerm] = useState(
    savedView.searchTerm ?? location.state?.searchTerm ?? "",
  );
  const [debouncedSearch, setDebouncedSearch] = useState(searchTerm);

  const today = useAlbertaDay();
  const [dateFilter, setDateFilter] = useState(
    savedView.dateFilter ?? location.state?.dateFilter ?? "all",
  );
  const selectedDateOffset = { yesterday: -1, today: 0, tomorrow: 1 }[dateFilter];
  const filterDate = dateFilter === "undated" ? "undated" : selectedDateOffset === undefined ? null : format(addDays(calendarDate(today), selectedDateOffset), "yyyy-MM-dd");
  const [statusFilter, setStatusFilter] = useState(
    savedView.statusFilter ?? location.state?.statusFilter ?? "all",
  );
  const [builderFilter, setBuilderFilter] = useState(savedView.builderFilter || "all");
  const [storeFilter, setStoreFilter] = useState(savedView.storeFilter || "all");
  const [productFilter, setProductFilter] = useState(savedView.productFilter || "all");

  const [isEditing, setIsEditing] = useState(false);
  const [editedAddresses, setEditedAddresses] = useState({});
  const [isAddFormOpen, setIsAddFormOpen] = useState(false);
  const [createdProject, setCreatedProject] = useState(null);

  const [isScanning, setIsScanning] = useState(false);
  const [scanProblem, setScanProblem] = useState(null);
  const [scanSource, setScanSource] = useState(null);
  const scanSourceDialog = useRef(null);
  const [selectedFilesToScan, setSelectedFilesToScan] = useState([]);
  const scanInFlight = useRef(false);
  const uploadedScanFiles = useRef(new WeakMap());
  const attemptedScanImport = useRef(null);
  const extraUpload = useRef(false);
  const [uploadingExtra, setUploadingExtra] = useState(false);
  const savingProject = useRef(false);
  const [isSavingProject, setIsSavingProject] = useState(false);
  const [scanSaveError, setScanSaveError] = useState(null);

  const [duplicateWarning, setDuplicateWarning] = useState(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const toolbarRef = useRef(null);

  useEffect(() => {
    const toolbar = toolbarRef.current;
    const siteHeader = toolbar?.closest("main")?.previousElementSibling;
    if (!siteHeader) return;
    const measureHeader = () => {
      toolbar.style.setProperty("--projects-header-height", `${siteHeader.getBoundingClientRect().height}px`);
    };
    const observer = new ResizeObserver(measureHeader);
    measureHeader();
    observer.observe(siteHeader);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchTerm), 500);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const fetchAddresses = useCallback(
    async (pageNumber = 1, reset = false) => {
      setAddressesLoading(true);
      const version = ++queryVersion.current;
      const fields = ["id,address,date,status,project_type,work_order_number,service_time",
        "builders(name)", "work_types(" + projectWorkFields + ")"];
      if (projectTab === "Service") fields.push("notes");
      if (productFilter !== "all") fields.push("work_orders!inner(product_id)");

      const read = (date, from, to) => {
        let query = supabase
          .from("addresses")
          .select(fields.join(", "))
          .eq("is_deleted", false)
          .eq("project_type", projectTab)
          .order("date", { ascending: false, nullsFirst: false })
          .order("id");

        if (debouncedSearch) {
          query = query.or(
            `address.ilike.%${debouncedSearch}%,work_order_number.ilike.%${debouncedSearch}%`,
          );
        }

        if (statusFilter !== "all") query = query.eq("status", statusFilter);
        if (builderFilter !== "all")
          query = query.eq("builder_id", builderFilter);
        if (storeFilter !== "all") query = query.eq("store_id", storeFilter);

        query = applyProjectDate(query, date);
        if (productFilter !== "all") query = query.eq("work_orders.product_id", productFilter);
        return query.range(from, to);
      };

      const current = () => version === queryVersion.current;
      try {
        const result = await loadProjectWindow(read, {
          page: pageNumber, size: PAGE_SIZE, reset, today, date: filterDate, current, pinnedIds: pinnedIds.current,
        });
        if (!result || !current()) return;
        if (reset) pinnedIds.current = new Set(result.rows.filter(row => row.date === today).map(row => row.id));
        setProjectsUnavailable(false);
        setPage(result.page);
        setAddresses(prev => reset ? result.rows : mergeProjects(prev, result.rows));
        setHasMore(result.more);
      } catch {
        if (!current()) return;
        if (reset) setProjectsUnavailable(true);
        else toast.error("Не вдалося завантажити наступні проєкти. Повторіть спробу.");
      } finally {
        if (current()) setAddressesLoading(false);
      }
    },
    [
      debouncedSearch,
      today,
      statusFilter,
      builderFilter,
      storeFilter,
      filterDate,
      productFilter,
      projectTab,
    ],
  );

  useEffect(() => {
    const pages = restore.current ? Math.max(1, Number(savedView.page) || 1) : 1;
    setPage(pages);
    fetchAddresses(pages, true);
    return () => { queryVersion.current += 1; };
  }, [fetchAddresses, savedView]);

  useEffect(() => {
    if (!addressesLoading && restore.current) {
      restore.current = false;
      const frame = requestAnimationFrame(() => window.scrollTo(0, savedView.scrollY || 0));
      return () => cancelAnimationFrame(frame);
    }
  }, [addressesLoading, savedView]);

  useEffect(() => {
    const save = () => {
      if (restore.current) return;
      try {
        sessionStorage.setItem(viewKey, JSON.stringify({ searchTerm, dateFilter,
          statusFilter, builderFilter, storeFilter, productFilter, projectTab,
          page, scrollY: window.scrollY }));
      } catch { /* Browsers may disable session storage. */ }
    };
    save();
    window.addEventListener("scroll", save, { passive: true });
    return () => window.removeEventListener("scroll", save);
  }, [viewKey, searchTerm, dateFilter, statusFilter, builderFilter, storeFilter,
    productFilter, projectTab, page, addressesLoading]);

  const refetch = () => {
    setPage(1);
    fetchAddresses(1, true);
  };

  const loadMore = () => {
    if (addressesLoading) return;
    const nextPage = page + 1;
    fetchAddresses(nextPage, false);
  };

  const toggleAddForm = () => {
    if (isScanning || savingProject.current || extraUpload.current) return;
    setScanProblem(null);
    if (isAddFormOpen) {
      setSelectedFilesToScan([]);
      setDuplicateWarning(null);
    }
    if (!isAddFormOpen) setCreatedProject(null);
    setIsAddFormOpen(!isAddFormOpen);
  };

  const groupedAddresses = useMemo(() => groupProjects(addresses, today), [addresses, today]);

  const saveProjectToDatabase = async (values, resetForm) => {
    // A lost RPC response can mean the project already exists. Never silently
    // report subsequent edits as saved on an idempotent replay.
    if (values.scan_import_id && attemptedScanImport.current?.id === values.scan_import_id) {
      const { data: prior, error } = await supabase.from("addresses").select("id, address")
        .eq("scan_import_id", values.scan_import_id).maybeSingle();
      if (error) throw new Error("Не вдалося звірити попереднє збереження. Повторіть перевірку після відновлення зв’язку.");
      if (prior) {
        setCreatedProject({ id: prior.id, name: prior.address, recovered: true });
        throw new Error("Попередній запит уже створив проєкт №" + prior.id +
          ". Нові правки не записані. Звірте їх зі збереженим проєктом.");
      }
    }
    const documentDetails = values.scan_review?.documentDetails;
    if (values.scan_import_id) await verifyScannedProjectSchema(supabase, Boolean(documentDetails));
    const pickupFields = await pickupFieldsForCreate(supabase, values);
    const originalUrls = [];
    const bucket = values.scan_originals.length ? supabase.storage.from("original-photos") : null;
    for (const file of values.scan_originals) {
      let url = uploadedScanFiles.current.get(file);
      if (!url) {
        const extension = scanOriginalExtension(file);
        const path = crypto.randomUUID() + "." + extension;
        const contentType = extension === "pdf" ? "application/pdf" : "image/" + (extension === "jpg" ? "jpeg" : extension);
        const { error } = await bucket.upload(path, file, { contentType });
        if (error) throw new Error("Не вдалося зберегти «" + file.name + "»: " + error.message);
        url = bucket.getPublicUrl(path).data.publicUrl;
        uploadedScanFiles.current.set(file, url);
      }
      originalUrls.push(url);
    }
    const combinedFiles = [
      ...originalUrls,
      ...(values.additional_photo_url ? [values.additional_photo_url] : []),
    ];

    const safeProjectType =
      values.project_type === "Service" ? "Service" : "Address";

    const plannedArea = plannedSquareFeet(values.planned_sqft);
    const newAddressObject = {
      ...(plannedArea == null ? {} : { planned_sqft: plannedArea }),
      ...pickupFields,
      work_order_number: values.work_order_number?.trim() || null,
      address: values.address.trim(),
      date: values.date,
      total_amount: values.total_amount == null || values.total_amount === ""
        ? null
        : parseFloat(values.total_amount),
      store_id: values.store_id ? parseInt(values.store_id) : null,
      builder_id: values.builder_id ? parseInt(values.builder_id) : null,
      status: "In Process",
      project_type: safeProjectType,
      service_time: safeProjectType === "Service" ? values.time : null,
      original_photo_url: originalUrls[0] ?? null,
      ai_translation: values.ai_translation || null,
      files: combinedFiles,
    };

    const selectedWorks = values.pending_work_types.filter((row) => !row.excluded);
    const workRows = selectedWorks.map((row) => ({
      name: row.name.trim(),
      payment_amount: scannedRowAmount(row),
      notes: workerTaskInstructions(row.notes) || null,
      sq_ft: row.category === "labor" && row.sq_ft > 0 ? row.sq_ft : null,
      rate: row.category === "labor" ? row.rate : null,
    }));
    if (values.scan_import_id) attemptedScanImport.current = { id: values.scan_import_id, order: newAddressObject.work_order_number };

    const snapshot = documentDetails ?? null;
    const { data: newAddressData, error: addressError } = values.scan_import_id
      ? await supabase.rpc(snapshot ? "save_scanned_project_details" : "save_scanned_project", {
        p_import_id: values.scan_import_id,
        p_address: newAddressObject,
        p_work_rows: workRows,
        ...(snapshot ? { p_scan_details: snapshot } : {}),
      }).single()
      : await supabase.from("addresses").insert([newAddressObject]).select().single();

    if (addressError || !newAddressData) {
      const message = values.scan_import_id
        ? scannedProjectSaveMessage(addressError)
        : "Не вдалося зберегти проєкт" + (addressError?.message ? ": " + addressError.message : ".");
      throw new Error(message);
    }

    if (values.scan_import_id) {
      try {
        const remembered = await rememberNotes(noteOwner(user, supabase), selectedWorks);
        if (remembered > 0) toast.success("Збережено підказки в цьому браузері: " + remembered);
        if (remembered < 0) toast.error("Проєкт збережено, але браузер не зберіг підказки.");
        const learning = await suggestNames(supabase, values.scan_import_id, selectedWorks);
        if (learning === "sent") toast.success("Назви надіслано на підтвердження.");
        if (learning === "error") toast.error("Проєкт збережено, але приклади не вдалося надіслати.");
      } catch {
        toast.error("Проєкт збережено, але підказки оновити не вдалося.");
      }
    }
    toast.success("Project created successfully!");
    setCreatedProject({ id: newAddressData.id, name: newAddressData.address || values.address });
    resetForm();
    setIsAddFormOpen(false);
    setSelectedFilesToScan([]);
    setDuplicateWarning(null);
    refetch();
  };

  const persistProject = async (values, resetForm) => {
    if (savingProject.current || extraUpload.current) return;
    savingProject.current = true;
    setIsSavingProject(true);
    setScanSaveError(null);
    try {
      await saveProjectToDatabase(values, resetForm);
      if (values.scan_import_id) recordScan(values.scan_import_id, () => savedReport(values));
    } catch (error) {
      setDuplicateWarning(null);
      const message = error.message || "Не вдалося зберегти проєкт.";
      if (values.scan_import_id) recordScan(values.scan_import_id, () => ({ kind: "save_failed", tags: ["SAVE"] }));
      if (values.scan_import_id) setScanSaveError({ id: values.scan_import_id, message });
      else toast.error(message);
    } finally {
      savingProject.current = false;
      setIsSavingProject(false);
    }
  };

  const handleAddAddress = async (values, { setSubmitting, resetForm }) => {
    if (isScanning || extraUpload.current || values.scan_review?.pendingRescan ||
        !sameScanFiles(values.scan_originals, selectedFilesToScan)) {
      setSubmitting(false);
      return;
    }
    const order = values.work_order_number?.trim();
    if (order && (!values.scan_import_id || attemptedScanImport.current?.id !== values.scan_import_id || attemptedScanImport.current?.order !== order)) {
      const { data: existingWo, error } = await supabase
        .from("addresses")
        .select("id, address, date")
        .eq("work_order_number", order)
        .eq("is_deleted", false)
        .order("id")
        .limit(1)
        .maybeSingle();

      if (error) {
        toast.error("Не вдалося перевірити номер ордера. Спробуйте ще раз.");
        setSubmitting(false);
        return;
      }
      if (existingWo) {
        setDuplicateWarning({
          existingId: existingWo.id,
          existingAddress: existingWo.address,
          existingDate: existingWo.date,
          valuesToSave: values,
          resetFormFunc: resetForm,
        });
        setSubmitting(false);
        return;
      }
    }

    await persistProject(values, resetForm);
    setSubmitting(false);
  };

  const handleUpdateAddressName = async (id, newName) => {
    if (!newName || newName.trim() === "") {
      toast.error("Name cannot be empty.");
      return;
    }
    const { error } = await supabase
      .from("addresses")
      .update({ address: newName.trim() })
      .eq("id", id);
    if (!error) {
      toast.success("Address updated!");
      refetch();
    }
  };

  const handleDeleteAddress = async (id) => {
    if (!window.confirm("Are you sure you want to delete this address?"))
      return;
    const { error } = await supabase
      .from("addresses")
      .update({ is_deleted: true })
      .eq("id", id);
    if (!error) {
      toast.success("Address deleted!");
      refetch();
    }
  };

  const handleFilesSelected = (event) => {
    const files = Array.from(event.target.files);
    if (files.length === 0) return;
    setScanProblem(null);
    setSelectedFilesToScan((prev) => [...prev, ...files]);
    event.target.value = null;
  };

  const handleRemoveFile = (index) => {
    setScanProblem(null);
    setSelectedFilesToScan((prev) => prev.filter((_, i) => i !== index));
  };

  const handleRunScan = async (setValues) => {
    if (!selectedFilesToScan.length || isScanning || scanInFlight.current || extraUpload.current || savingProject.current) return;
    if (navigator.onLine === false) {
      setScanProblem({ message: "Немає мережі. Документи ще не надіслані." });
      return;
    }

    setScanProblem(null);
    const scanId = crypto.randomUUID();
    const started = Date.now();
    let phase = "PREPARE";
    const scanMetrics = {};
    const conflictTags = [];
    const failed = () => recordScan(scanId, () => ({
      kind: "failed", tags: [phase, ...conflictTags], metrics: { ...scanMetrics, ms: Date.now() - started },
    }));
    scanInFlight.current = true;
    setIsScanning(true);
    const toastId = toast.loading(
      `Підготовка документів · ${selectedFilesToScan.length}`,
    );

    try {
      const originals = selectedFilesToScan;
      const { pages, pageTextHints, pagePdfGroups } = await prepareScanFiles(originals);
      scanMetrics.pages = pages.length;
      const imagesBase64 = [];
      for (const page of pages) imagesBase64.push(await scanPageBase64(page));

      phase = "SCAN_API";
      toast.loading("Розпізнавання сторінок · " + pages.length, { id: toastId });
      const { data, error } = await supabase.functions.invoke(
        "scan-work-order",
        { body: {
          imagesBase64,
          ...(pageTextHints.some(Boolean) ? { pageTextHints } : {}),
          ...(pagePdfGroups.some(group => group !== null) ? { pagePdfGroups } : {}),
        } },
      );

      if (error) {
        const details = typeof error.context?.json === "function"
          ? await error.context.json().catch(() => null) : null;
        scanMetrics.status = error.context?.status;
        if (/^[A-Z_]{3,55}$/.test(details?.code)) phase = details.code;
        const message = details?.error || error.message || "Помилка зв’язку з сервером";
        if (phase === "HEADER_CONFLICT") {
          const fields = [["адреса", "HEADER_ADDRESS"], ["магазин", "HEADER_STORE"],
            ["білдер", "HEADER_BUILDER"], ["номер наряду", "HEADER_NUMBER"]];
          const field = fields.find(([label]) => message.includes("не збігається " + label + "."));
          if (field) conflictTags.push(field[1]);
        }
        const unmatchedPage = /^Сторінка (\d+):/.exec(message);
        const source = unmatchedPage ? pages[Number(unmatchedPage[1]) - 1] : null;
        if (source) {
          scanMetrics.page = Number(unmatchedPage[1]);
          failed();
          setScanProblem({ message, source });
          toast.dismiss(toastId);
          return;
        }
        throw new Error(message);
      }
      if (!data || data.error) throw new Error(data?.error || "Сканер повернув порожню відповідь.");

      phase = "NORMALIZE";
      const translation = scanTranslation(data);
      const review = scanImportReview(data, translation.needsReview, workTypeTemplates);
      // Resolve notes on product lines before discarding the catalog rows.
      review.rows = review.rows.filter(row => !["material", "accessory"].includes(row.category));
      const [named, annotated] = await Promise.all([
        applyNameRules(supabase, review.rows, data.evidence, user),
        suggestNotes(noteOwner(user, supabase), review.rows),
      ]);
      // Approved titles change the local note key. Recheck only the renamed rows.
      const renamed = named.filter((row, i) => row.name !== annotated[i].name);
      const revised = renamed.length ? await suggestNotes(noteOwner(user, supabase), renamed) : [];
      let nextRenamed = 0;
      review.rows = named.map((row, i) => {
        if (row.name !== annotated[i].name) return revised[nextRenamed++];
        return annotated[i].suggestedNotes ? { ...row, suggestedNotes: annotated[i].suggestedNotes } : row;
      });
      const structured = Array.isArray(data.instructions) && data.instructions.length > 0;
      const generalInstructions = structured ? review.generalInstructions : translation.text;
      if (!structured) review.unresolved.push(...translation.unassigned.map(text => ({ text })));
      const { otherTrades, unresolved, jobNumber, reference } = review;
      if (otherTrades.length || unresolved.length || jobNumber || reference || generalInstructions) {
        review.documentDetails = { materials: [], otherTrades, unresolved, jobNumber, reference, scopedGeneral: structured };
      }
      const { name: builderName, match: matchedBuilder } = scanBuilder(data, builders);
      const matchedStore = matchScanParty(data.store_name, stores, "store");
      if (builderName && !matchedBuilder) {
        review.issues.push("Білдер в ордері · " + builderName + ". Виберіть у формі вручну.");
      }
      if (data.store_name && !matchedStore) {
        review.issues.push("Магазин в ордері · " + data.store_name + ". Виберіть у формі вручну.");
      }
      review.needsReview ||= Boolean((builderName && !matchedBuilder) || (data.store_name && !matchedStore));

      const result = {
        review,
        fields: {
          work_order_number: data.work_order_number,
          project_type: ["Address", "Service"].includes(data.type) ? data.type : "",
          address: data.address,
          date: data.date,
          total_amount: data.total_amount,
          ai_translation: generalInstructions,
          builder_id: matchedBuilder?.id,
          store_id: matchedStore?.id,
          planned_sqft: review.prefillArea ?? null,
        },
        originals,
        sourcePages: pages,
        importId: scanId,
        orderNumber: (data.work_order_number || "").trim().toUpperCase(),
        sourceAddress: (data.address || "").trim().toLowerCase(),
        dateEnd: data.date_end && data.date_end !== data.date ? data.date_end : "",
        printedLaborTotal: data.validation?.printed_labor_total,
        recognizedLaborTotal: data.validation?.calculated_labor_total,
      };
      setValues((current) => applyScanResult(current, result));
      recordScan(scanId, () => scanReport(data, review, translation.needsReview,
        builderName && !matchedBuilder, data.store_name && !matchedStore));

      toast.success("Документи проаналізовано.", { id: toastId });
    } catch (error) {
      failed();
      setScanProblem({ message: error.message || "Не вдалося обробити документи." });
      toast.dismiss(toastId);
    } finally {
      scanInFlight.current = false;
      setIsScanning(false);
    }
  };

  const openScanSource = (file, title) => {
    setScanSource({ file, title });
    scanSourceDialog.current?.showModal();
  };

  const handleUploadAdditionalPhoto = async (event, setFieldValue) => {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file || extraUpload.current || savingProject.current || scanInFlight.current) return;
    extraUpload.current = true;
    setUploadingExtra(true);
    const toastId = toast.loading("Uploading additional photo...");
    try {
      const fileExt = file.name.split(".").pop();
      const fileName = `${Math.random().toString(36).substring(2, 15)}_${Date.now()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from("material-photos")
        .upload(fileName, file);

      if (uploadError) throw uploadError;

      const filePath = `material-photos/${fileName}`;
      await setFieldValue("additional_photo_url", filePath, false);

      toast.success("Additional photo uploaded!", { id: toastId });
    } catch {
      toast.error("Upload failed", { id: toastId });
    } finally {
      extraUpload.current = false;
      setUploadingExtra(false);
    }
  };

  const renderStatusBadges = (item) => {
    const coverage = projectCoverage(item.work_types ?? []);
    const completed = ["Ready", "Completed"].includes(item.status);
    const statusText = completed ? "Готово"
      : item.status === "Not Finished" ? "Не завершено" : "В процесі";

    return (
      <div className={styles.cardBadges} role="group" aria-label="Assignment and project status">
        {!completed && (
          <span className={styles.assignmentBadge + " " + (coverage.complete ? styles.assigned : styles.unassigned)}>
            {coverage.label}
          </span>
        )}
        <span
          className={`${styles.statusBadge} ${styles[item.status?.replace(/\s+/g, "")] || ""}`}
        >
          {statusText}
        </span>
      </div>
    );
  };

  const renderAddressList = (list) => {
    const Card = isEditing ? "div" : Link;
    return (
      <div className={styles.cardsList}>
        {list.map((item) => (
          <Card
            key={item.id}
            className={`${styles.card} ${isEditing ? styles.editing : ""}`}
            {...(!isEditing && {
              to: `/address/${item.id}`,
              state: { searchTerm, dateFilter, statusFilter },
            })}
          >
            <div className={styles.cardContent}>
              {isEditing ? (
                <div className={styles.cardEditRow}>
                  <input
                    type="text"
                    value={
                      editedAddresses[item.id] !== undefined
                        ? editedAddresses[item.id]
                        : item.address
                    }
                    onChange={(e) =>
                      setEditedAddresses((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                    onBlur={() =>
                      handleUpdateAddressName(item.id, editedAddresses[item.id])
                    }
                    onClick={(e) => e.stopPropagation()}
                    aria-label="Project address"
                    className={styles.editInput}
                  />
                  <button
                    aria-label={"Delete project " + item.address}
                    className={commonStyles.buttonIcon}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteAddress(item.id);
                    }}
                  >
                    <FaTrash />
                  </button>
                </div>
              ) : (
                <>
                  <div className={styles.cardAddress}>
                    <FaMapMarkerAlt className={styles.pinIcon} aria-hidden="true" />
                    <span>{item.address}</span>
                  </div>

                  <div className={styles.cardTitle}>
                    {[
                      item.work_order_number ? "WO " + item.work_order_number : null,
                      item.builders?.name,
                      item.project_type === "Service" ? item.service_time || "Service" : null,
                    ].filter(Boolean).join(" · ")}
                  </div>

                  {item.project_type === "Service" && item.notes && (
                    <div className={styles.cardNotes}>{item.notes}</div>
                  )}

                </>
              )}
            </div>
            {!isEditing && (
              <>
                {renderStatusBadges(item)}
                <MdOutlineChevronRight className={styles.chevronIcon} aria-hidden="true" />
              </>
            )}
          </Card>
        ))}
      </div>
    );
  };

  const filters = [
    { label: "Builder", value: builderFilter, setValue: setBuilderFilter, options: builders },
    { label: "Store", value: storeFilter, setValue: setStoreFilter, options: stores },
    { label: "Product", value: productFilter, setValue: setProductFilter, options: products },
    {
      label: "Date", value: dateFilter, setValue: setDateFilter,
      options: [{ id: "today", name: "Today" }, { id: "tomorrow", name: "Tomorrow" }, { id: "yesterday", name: "Yesterday" }, { id: "undated", name: "No date" }],
    },
    {
      label: "Status", value: statusFilter, setValue: setStatusFilter,
      options: ["In Process", "Ready", "Not Finished"].map((status) => ({ id: status, name: status })),
    },
  ];
  const activeFilters = filters.filter(({ value }) => value !== "all");

  return (
    <div className={styles.pageContainer}>
      <div className={styles.mobileLayout}>
        <div className={styles.header}>
          <h1 className={styles.pageTitle}>Projects</h1>
          <div className={styles.headerActions}>
            <button
              aria-expanded={isAddFormOpen}
              aria-controls={isAddFormOpen ? "new-project-form" : undefined}
              disabled={isScanning || isSavingProject || uploadingExtra}
              onClick={toggleAddForm}
              className={commonStyles.buttonPrimary}
            >
              {isAddFormOpen ? <FaTimes /> : <FaPlus />}{" "}
              {isAddFormOpen ? "Close" : "New project"}
            </button>
            <button
              aria-pressed={isEditing}
              onClick={() => setIsEditing(!isEditing)}
              className={
                isEditing
                  ? commonStyles.buttonSuccess
                  : commonStyles.buttonSecondary
              }
            >
              {isEditing ? <FaCheck /> : <FaEdit />}{" "}
              {isEditing ? "Done" : "Edit"}
            </button>
          </div>
        </div>

        <div className={styles.filterPanel} ref={toolbarRef}>
          <div className={styles.filterTop}>
            <div className={styles.searchContainer}>
              <FaSearch className={styles.searchIcon} />
              <input
                type="search"
                aria-label="Search projects"
                placeholder="Search by address or WO..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className={styles.searchInput}
              />
            </div>

            <div className={styles.projectTypes} role="group" aria-label="Project type">
              <button type="button" onClick={() => setProjectTab("Address")} aria-pressed={projectTab === "Address"}>
                <FaBuilding aria-hidden="true" /> Адреси
              </button>
              <button type="button" onClick={() => setProjectTab("Service")} aria-pressed={projectTab === "Service"}>
                <FaWrench aria-hidden="true" /> Сервіси
              </button>
            </div>
            <button
              type="button"
              className={styles.filterToggle}
              aria-expanded={filtersOpen}
              aria-controls="project-filters"
              onClick={() => setFiltersOpen((open) => !open)}
            >
              <FaFilter aria-hidden="true" />
              Filters
              <span className={styles.filterCount} aria-label={`${activeFilters.length} active filters`}>{activeFilters.length}</span>
            </button>
          </div>

          <div className={styles.filterGrid} id="project-filters" role="group" aria-label="Project filters" hidden={!filtersOpen}>
            {filters.map(({ label, value, setValue, options }) => (
              <label key={label} className={styles.filterField}>
                <span>{label}</span>
                <select
                  aria-label={"Filter by " + label.toLowerCase()}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                  className={styles.filterSelect}
                >
                  <option value="all">All</option>
                  {(options ?? []).map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
            ))}
          </div>

          {activeFilters.length > 0 && (
            <div className={styles.activeFilters} role="group" aria-label="Active filters">
              {activeFilters.map(({ label, value, options, setValue }) => (
                <button key={label} type="button" onClick={() => setValue("all")} aria-label={"Remove " + label.toLowerCase() + " filter"}>
                  <span>{label} · {options?.find(({ id }) => String(id) === value)?.name ?? value}</span>
                  <FaTimes aria-hidden="true" />
                </button>
              ))}
            </div>
          )}
        </div>

        {duplicateWarning && (
          <div className={styles.duplicateWarningOverlay}>
            <div className={styles.duplicateWarningBox} role="alertdialog" aria-modal="true" aria-labelledby="project-duplicate-title">
              <h3 id="project-duplicate-title" style={{ color: "#b45309", marginTop: 0 }}>
                ⚠️ Увага: Work Order вже існує!
              </h3>
              <p>В системі знайдено проект з таким самим номером WO:</p>
              <div
                style={{
                  background: "#fef3c7",
                  padding: "10px",
                  borderRadius: "6px",
                  marginBottom: "15px",
                }}
              >
                <strong>Адреса:</strong> {duplicateWarning.existingAddress}{" "}
                <br />
                <strong>Дата:</strong> {duplicateWarning.existingDate}
              </div>
              <p>Що ви хочете зробити?</p>
              <div style={{ display: "flex", gap: "10px", marginTop: "20px" }}>
                <button
                  className={commonStyles.buttonPrimary}
                  disabled={isSavingProject}
                  onClick={() => {
                    navigate(`/address/${duplicateWarning.existingId}`);
                  }}
                  style={{ flex: 1 }}
                >
                  Перейти до існуючого
                </button>
                <button
                  className={commonStyles.buttonSecondary}
                  disabled={isSavingProject}
                  onClick={() => persistProject(duplicateWarning.valuesToSave, duplicateWarning.resetFormFunc)}
                  style={{ flex: 1, backgroundColor: "#e2e8f0" }}
                >
                  Все одно створити новий
                </button>
              </div>
              <button
                className={commonStyles.buttonSecondary}
                disabled={isSavingProject}
                onClick={() => setDuplicateWarning(null)}
                style={{ width: "100%", marginTop: "10px", border: "none" }}
              >
                Скасувати створення
              </button>
            </div>
          </div>
        )}

        {createdProject && <div className={styles.projectReceipt} role="status">
          <span>{createdProject.recovered ? "Раніше збережено" : "Project saved"} · {createdProject.name}</span>
          <Link to={"/address/" + createdProject.id}>Open saved project</Link>
        </div>}

        {isAddFormOpen && (
          <div id="new-project-form" className={styles.addFormSection} hidden={Boolean(duplicateWarning)}>
            <h2 id="new-project-title" className={styles.sectionHeaderForm}>Create New Project</h2>
            <p id="new-project-help" className={styles.projectFormHelp}>
              Address and project date are required. Services also need a time. Leave unknown optional fields blank.
            </p>
            <Formik
              initialValues={{
                project_type: "Address",
                work_order_number: "",
                store_id: "",
                builder_id: "",
                address: "",
                date: "",
                time: "",
                material_pickup_required: false,
                total_amount: "",
                ai_translation: "",
                additional_photo_url: "",
                scan_originals: [],
                scan_import_id: null,
                pending_work_types: [],
                planned_sqft: "",
                scan_review: null,
              }}
              validationSchema={AddProjectSchema}
              onSubmit={handleAddAddress}
            >
              {({ isSubmitting, values, setFieldValue, setValues, errors, touched }) => (
                <Form className={styles.addForm} aria-labelledby="new-project-title" aria-describedby="new-project-help" aria-busy={isSubmitting}>
                  <section className={styles.scanPicker} aria-labelledby="scan-picker-title">
                    <h3 id="scan-picker-title">Сканування документів</h3>
                    <p>До 10 сторінок · JPG, PNG, WebP до 8 МіБ або PDF до 24 МіБ. Після підготовки разом до 24 МіБ.</p>
                    {selectedFilesToScan.length > 0 && (
                      <p id="scan-data-notice" className={styles.projectFormHelp}>
                        Коли ви запускаєте сканування, зображення й текст документів передаються до OpenAI для розпізнавання та перекладу.{" "}
                        <a href="https://developers.openai.com/api/docs/guides/your-data" target="_blank" rel="noopener noreferrer">Обробка даних</a>
                      </p>
                    )}

                    <input
                      type="file"
                      id="multiCameraInput"
                      multiple
                      accept={scanFileAccept}
                      disabled={isScanning || isSubmitting}
                      style={{ display: "none" }}
                      onChange={handleFilesSelected}
                    />

                    <div className={styles.formActions}>
                      <button
                        type="button"
                        disabled={isScanning || isSubmitting}
                        onClick={() =>
                          document.getElementById("multiCameraInput").click()
                        }
                        className={commonStyles.buttonSecondary}
                      >
                        <FaPlus /> Додати PDF або фото
                      </button>

                      {selectedFilesToScan.length > 0 && (
                        <button
                          type="button"
                          aria-describedby="scan-data-notice"
                          disabled={isScanning || isSubmitting || uploadingExtra}
                          onClick={() => handleRunScan(setValues)}
                          className={commonStyles.buttonPrimary}
                        >
                          {isScanning
                            ? "Сканування…"
                            : `Запустити сканування (${selectedFilesToScan.length})`}
                        </button>
                      )}
                    </div>

                    {selectedFilesToScan.length > 0 && (
                      <div
                        style={{
                          display: "flex",
                          gap: "10px",
                          flexWrap: "wrap",
                          marginTop: "10px",
                        }}
                      >
                        {selectedFilesToScan.map((file, idx) => (
                          <div
                            key={idx}
                            style={{
                              position: "relative",
                              width: "80px",
                              height: "80px",
                              border: "1px solid #ccc",
                              borderRadius: "6px",
                              overflow: "hidden",
                              background: "#f3f4f6",
                            }}
                          >
                            {file.type === "application/pdf" || /\.pdf$/i.test(file.name) ? (
                              <span className={styles.pdfScanTile} title={file.name}>
                                <strong>PDF</strong>
                                <span>{file.name}</span>
                              </span>
                            ) : (
                              <ScanPhotoPreview file={file} />
                            )}
                            <button
                              type="button"
                              disabled={isScanning || isSubmitting}
                              aria-label={"Прибрати файл " + file.name}
                              onClick={() => handleRemoveFile(idx)}
                              style={{
                                position: "absolute",
                                top: "2px",
                                right: "2px",
                                background: "rgba(0,0,0,0.6)",
                                color: "#fff",
                                border: "none",
                                borderRadius: "50%",
                                width: "32px",
                                height: "32px",
                                fontSize: "14px",
                                cursor: "pointer",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                              }}
                            >
                              ✕
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    {scanProblem && (
                      <div className={styles.scanSaveError} role="alert">
                        <p>{scanProblem.message}</p>
                        {scanProblem.source && (
                          <button type="button" className={commonStyles.buttonSecondary}
                            onClick={() => openScanSource(scanProblem.source, scanProblem.source.name)}>
                            Переглянути проблемну сторінку
                          </button>
                        )}
                      </div>
                    )}
                    {!isScanning && !values.scan_review?.pendingRescan &&
                      !sameScanFiles(values.scan_originals, selectedFilesToScan) && (
                      <div className={styles.scanFileNotice}>
                        <p>{values.scan_import_id
                          ? "Вибрані файли змінилися. Запустіть сканування або поверніть файли поточного скану."
                          : "Запустіть сканування або приберіть вибрані файли, щоб продовжити без скану."}</p>
                        {values.scan_import_id && (
                          <button type="button" className={commonStyles.buttonSecondary}
                            onClick={() => {
                              setSelectedFilesToScan(values.scan_originals);
                              setScanProblem(null);
                            }}>
                            Повернути файли поточного скану
                          </button>
                        )}
                      </div>
                    )}
                  </section>

                  <dialog className={styles.scanSourceDialog} ref={scanSourceDialog}
                    aria-labelledby="scan-source-title" onClose={() => setScanSource(null)}>
                    <header>
                      <h3 id="scan-source-title">{scanSource?.title || "Сторінка ордера"}</h3>
                      <button type="button" className={commonStyles.buttonSecondary}
                        onClick={() => scanSourceDialog.current.close()}>
                        Закрити
                      </button>
                    </header>
                    {scanSource && <ScanPhotoPreview file={scanSource.file} className={styles.scanFullPage} />}
                  </dialog>

                  <div className={styles.formRow}>
                    <div className={styles.inputGroup}>
                      <label htmlFor="new-project-project_type">Type</label>
                      <Field
                        as="select"
                        id="new-project-project_type"
                        name="project_type"
                        className={styles.formInput}
                      >
                        <option value="Address">Address</option>
                        <option value="Service">Service</option>
                      </Field>
                    </div>
                    <div className={styles.inputGroup}>
                      <label htmlFor="new-project-work_order_number">WO Number</label>
                      <Field
                        type="text"
                        id="new-project-work_order_number"
                        name="work_order_number"
                        placeholder="e.g. 47174-1"
                        className={styles.formInput}
                      />
                    </div>
                    <div className={styles.inputGroup}>
                      <label htmlFor="new-project-builder_id">Builder</label>
                      <Field
                        as="select"
                        id="new-project-builder_id"
                        name="builder_id"
                        className={styles.formInput}
                      >
                        <option value="">Select Builder</option>
                        {builders?.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name}
                          </option>
                        ))}
                      </Field>
                    </div>
                    <div className={styles.inputGroup}>
                      <label htmlFor="new-project-store_id">Store</label>
                      <Field
                        as="select"
                        id="new-project-store_id"
                        name="store_id"
                        className={styles.formInput}
                      >
                        <option value="">Select Store</option>
                        {stores?.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </Field>
                    </div>
                  </div>
                  <div className={styles.formRow}>
                    <div className={styles.inputGroup}>
                      <label htmlFor="new-project-address">Address / Service Name</label>
                      <Field
                        type="text"
                        id="new-project-address" aria-required="true" aria-invalid={Boolean(touched.address && errors.address)} aria-describedby="new-project-address-error"
                        name="address"
                        placeholder="Job site address or service name"
                        className={styles.formInput}
                      />
                      <ErrorMessage
                        name="address"
                        id="new-project-address-error"
                        component="div"
                        className={styles.errorMessage}
                      />
                    </div>
                    <div className={styles.inputGroup}>
                      <label htmlFor="new-project-date">Date</label>
                      <Field
                        type="date"
                        id="new-project-date" aria-required="true" aria-invalid={Boolean(touched.date && errors.date)} aria-describedby="new-project-date-error"
                        name="date"
                        className={styles.formInput}
                      />
                      <ErrorMessage name="date" id="new-project-date-error" component="div" className={styles.errorMessage} />
                    </div>
                    {values.project_type === "Service" && (
                      <div className={styles.inputGroup}>
                        <label htmlFor="new-project-time">Time</label>
                        <Field
                          type="time"
                          id="new-project-time" aria-required="true" aria-invalid={Boolean(touched.time && errors.time)} aria-describedby="new-project-time-error"
                        name="time"
                          className={styles.formInput}
                        />
                      <ErrorMessage name="time" id="new-project-time-error" component="div" className={styles.errorMessage} />
                      </div>
                    )}
                  </div>

                  <div className={styles.formRow}>
                    <div
                      className={styles.inputGroup}
                      style={{ width: "100%" }}
                    >
                      <label htmlFor="new-project-total_amount">Total Amount</label>
                      <Field
                        type="number"
                        id="new-project-total_amount"
                        name="total_amount"
                        placeholder="0.00"
                        className={styles.formInput}
                        style={{ width: "100%" }}
                      />
                    </div>
                    <div className={styles.inputGroup}>
                      <label htmlFor="new-project-planned-area">Планова площа (ft²)</label>
                      <Field
                        id="new-project-planned-area"
                        name="planned_sqft"
                        inputMode="decimal"
                        className={styles.formInput}
                        aria-describedby="new-project-planned-area-error"
                        aria-invalid={Boolean(touched.planned_sqft && errors.planned_sqft)}
                      />
                      <ErrorMessage name="planned_sqft" id="new-project-planned-area-error" component="div" className={styles.errorMessage} />
                    </div>
                  </div>

                  {values.project_type === "Service" && <label className={styles.pickupOption}>
                    <Field type="checkbox" name="material_pickup_required" />
                    <span><strong>Забрати матеріал</strong><small>Для цього сервісу потрібно забрати матеріал перед виїздом.</small></span>
                  </label>}

                  <div
                    className={styles.inputGroup}
                    style={{ marginTop: "8px" }}
                  >
                    <label htmlFor="new-project-ai_translation">Загальні інструкції проєкту</label>
                    <Field
                      as="textarea"
                      id="new-project-ai_translation"
                        name="ai_translation"
                      placeholder="Інструкції, які стосуються всієї адреси"
                      className={styles.formInput}
                      style={{ minHeight: "80px", resize: "vertical" }}
                    />
                  </div>

                  {values.scan_review && (
                    <section className={styles.scanReview} aria-labelledby="scan-review-title">
                      <ScanReviewHeading key={values.scan_import_id} />
                      <div className={styles.scanReviewSummary}>
                        <p>Розпізнано рядків — {values.scan_review.sourceRowCount}. Робіт — {values.scan_review.laborRowCount}.<br />
                          До збереження · {values.pending_work_types.filter(row => !row.excluded).length}
                          {values.scan_review.evidenceStatus === "consistent" && !values.scan_review.issues.length &&
                            <small className={styles.scanRowEvidence}>У скані сума робіт збіглася з підсумком ордера</small>}
                        </p>
                        <a href="#new-project-project_type" onClick={(event) => {
                          event.preventDefault();
                          const field = document.getElementById("new-project-project_type");
                          field?.scrollIntoView({ block: "center" });
                          field?.focus({ preventScroll: true });
                        }}>До полів проєкту</a>
                      </div>
                      {values.scan_review.pendingRescan && (
                        <div className={styles.scanFileNotice} role="status">
                          <p>Новий скан містить інші рядки. Поточні правки збережено. Якщо замінити результати, правки для рядків без однозначного збігу буде втрачено.</p>
                          <div className={styles.formActions}>
                            <button type="button" className={commonStyles.buttonSecondary}
                              disabled={isScanning}
                              onClick={() => {
                                setSelectedFilesToScan(values.scan_originals);
                                setValues((current) => ({
                                  ...current,
                                  scan_review: { ...current.scan_review, pendingRescan: null },
                                }));
                              }}>
                              Залишити поточний скан
                            </button>
                            <button type="button" className={commonStyles.buttonSecondary}
                              disabled={isScanning}
                              onClick={() => {
                                const result = values.scan_review.pendingRescan;
                                setSelectedFilesToScan(result.originals);
                                setValues((current) => applyScanResult(current, result, true));
                              }}>
                              Замінити результати
                            </button>
                          </div>
                        </div>
                      )}
                      {values.scan_review.issues.length > 0 && (
                        <ul className={styles.scanIssues}>
                          {values.scan_review.issues.map((issue) => <li key={issue}>{issue}</li>)}
                        </ul>
                      )}
                      {Object.keys(values.scan_review.suggestions).length > 0 && (
                        <div className={styles.scanSuggestions}>
                          <p>Ручні правки збережено. За потреби застосуйте значення з нового скану.</p>
                          {Object.entries(values.scan_review.suggestions).map(([field, value]) => {
                            const display = field === "builder_id" ? builders.find((builder) => builder.id === value)?.name
                              : field === "store_id" ? stores.find((store) => store.id === value)?.name
                              : field === "total_amount" ? formatScanCurrency.format(value)
                              : value;
                            return (
                              <div key={field}>
                                <strong>{scanFieldLabels[field]}</strong>
                                <p>{display ?? value}</p>
                                <button type="button" className={commonStyles.buttonSecondary}
                                  onClick={() => setValues((current) => {
                                    const { [field]: applied, ...suggestions } = current.scan_review.suggestions;
                                    return {
                                      ...current,
                                      [field]: applied,
                                      scan_review: {
                                        ...current.scan_review,
                                        suggestions,
                                        appliedFields: { ...current.scan_review.appliedFields, [field]: applied },
                                      },
                                    };
                                  })}>
                                  Застосувати
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      <ScanDocumentDetails details={values.scan_review.documentDetails}
                        showSource={source => {
                          const file = values.scan_review.sourcePages[source.image - 1];
                          if (file) openScanSource(file, file.name);
                        }} />
                      {values.scan_review.printedLaborTotal != null && (
                        <p>Підсумок робіт в ордері · {formatScanCurrency.format(values.scan_review.printedLaborTotal)}</p>
                      )}
                      {scanTotalDiffers(values.total_amount, values.scan_review.printedLaborTotal) && (
                        <p role="status" className={styles.scanFileNotice}>
                          Сума проєкту відрізняється від підсумку в ордері. Перевірте введене значення.
                        </p>
                      )}
                      {values.scan_review.recognizedLaborTotal != null && (
                        <p>Сума розпізнаних трудових рядків · {formatScanCurrency.format(values.scan_review.recognizedLaborTotal)}</p>
                      )}
                      {values.scan_review.dateEnd && <p>Кінцева дата в ордері · {values.scan_review.dateEnd}</p>}
                      <h4>Роботи до збереження</h4>
                      <details>
                        <summary>Мої підказки для інструкцій</summary>
                        <p>Після правки позначте текст для запам’ятовування. Зберігаються до 100 підказок на 90 днів у цьому браузері. Не додавайте приватних даних.</p>
                        <button type="button" onClick={() => {
                          if (!window.confirm("Очистити свої підказки в цьому браузері?")) return;
                          try {
                            forgetNotes(noteOwner(user, supabase));
                            setValues(current => ({ ...current, pending_work_types: current.pending_work_types.map(item =>
                              ({...item, suggestedNotes: undefined, teachNotes: false})) }));
                            toast.success("Підказки очищено.");
                          } catch { toast.error("Не вдалося очистити підказки."); }
                        }}>Очистити підказки</button>
                      </details>
                      {values.pending_work_types.length > 0 ? (
                        <ul className={styles.scanRows}>
                          {values.pending_work_types.map((row, index) => {
                            const rowPath = "pending_work_types[" + index + "]";
                            const source = row.sources?.[0];
                            const sourceFile = values.scan_review.sourcePages[source?.image - 1];
                            const updateRow = (field, value) => setValues((current) => ({
                              ...current,
                              pending_work_types: current.pending_work_types.map((item, i) =>
                                i === index ? { ...item, [field]: value, ...(["notes","excluded","name"].includes(field) ? { teachNotes: false } : {}), ...(["name", "excluded"].includes(field) ? { teachName: false } : {}) } : item),
                            }));
                            return (
                              <li key={index}>
                                <label className={styles.scanInclude}>
                                  <input
                                    type="checkbox"
                                    aria-label={"Зберегти рядок " + (index + 1)}
                                    checked={!row.excluded}
                                    onChange={(event) => updateRow("excluded", !event.target.checked)}
                                  />
                                  <span>
                                    {row.reviewReasons?.length > 0 && (
                                      <small className={styles.scanRowEvidence}>Звірити · {row.reviewReasons.join(", ")}</small>
                                    )}
                                    {row.categoryLabel}{row.quantityLabel && " · " + row.quantityLabel}
                                    {(row.rate != null || row.sources?.length > 0) && (
                                      <small className={styles.scanRowEvidence}>
                                        {[
                                          row.rate != null ? "Ставка " + formatScanCurrency.format(row.rate) : "",
                                          scanSourceLocation(row.sources?.[0]),
                                        ].filter(Boolean).join(" · ")}
                                      </small>
                                    )}
                                  </span>
                                </label>
                                <label>
                                  <span>{!row.excluded || row.category === "labor" ? "Назва роботи" : "Назва"}</span>
                                  <Field as="textarea" rows={Math.max(1, Math.min(3, Math.ceil(row.name.length / 34)))}
                                    aria-label={"Назва рядка " + (index + 1)}
                                    name={rowPath + ".name"}
                                    placeholder={row.needsNameReview && !row.scanName ? "Вкажіть, що потрібно зробити" : undefined}
                                    disabled={row.excluded} className={styles.formInput}
                                    onChange={(event) => updateRow("name", event.target.value)} />
                                  {row.originalName !== undefined && row.name === row.scanName && (
                                    <small className={styles.scanRowEvidence}>За підтвердженим прикладом · AI пропонував «{row.originalName}»</small>
                                  )}
                                  {row.scanSourceName && row.scanSourceName !== row.name && (
                                    <small className={styles.scanRowEvidence}>З ордера · {row.scanSourceName}</small>
                                  )}
                                  {row.translation && <small className={styles.scanRowEvidence}>Українською · {row.translation}</small>}
                                  <ErrorMessage name={rowPath + ".name"} component="span" className={styles.errorMessage} />
                                </label>
                                <label>
                                  <span>Сума ($)</span>
                                  <input
                                    aria-label={"Сума рядка " + (index + 1)}
                                    inputMode="decimal"
                                    className={styles.formInput}
                                    disabled={row.excluded}
                                    value={row.amountEdit ?? scannedRowAmount(row) ?? ""}
                                    onChange={(event) => updateRow("amountEdit", event.target.value)}
                                  />
                                  <ErrorMessage name={rowPath + ".amountEdit"} component="span" className={styles.errorMessage} />
                                </label>
                                {nameSuggestion(row) && (
                                  <label className={styles.learnName}>
                                    <input type="checkbox" checked={Boolean(row.teachName)}
                                      onChange={event => updateRow("teachName", event.target.checked)} />
                                    Запропонувати цю назву для наступних сканів
                                  </label>
                                )}
                                {!row.excluded && row.suggestedNotes && row.notes === row.scanNotes && (
                                  <details className={styles.scanRowDetails}>
                                    <summary>Ваша попередня правка</summary>
                                    <p style={{ whiteSpace: "pre-wrap" }}>{row.suggestedNotes}</p>
                                    <button type="button" onClick={() => updateRow("notes", row.suggestedNotes)}>Підставити підказку</button>
                                  </details>
                                )}
                                {canRemember(row) && row.notes !== row.suggestedNotes && (
                                  <label className={styles.learnName}>
                                    <input type="checkbox" checked={Boolean(row.teachNotes)}
                                      onChange={event => updateRow("teachNotes", event.target.checked)} />
                                    Запам’ятати інструкцію для схожих сканів на цьому пристрої
                                  </label>
                                )}
                                {(sourceFile || row.description || row.notes || source?.raw_text || !row.excluded) && (
                                  <div className={styles.scanRowDetails}>
                                    {sourceFile && (
                                      <button type="button" className={commonStyles.buttonSecondary}
                                        aria-label={"Джерело рядка " + (index + 1)}
                                        onClick={() => openScanSource(sourceFile, sourceFile.name)}>
                                        Відкрити джерело
                                      </button>
                                    )}
                                    {!row.excluded && <label>Текст для працівника
                                      <textarea rows={Math.min(6, Math.max(2, row.notes.split("\n").length))}
                                        className={styles.formInput} value={row.notes}
                                        onChange={event => updateRow("notes", event.target.value)} />
                                    </label>}
                                    {(row.description || source?.raw_text) && (
                                      <details>
                                        <summary>Текст рядка</summary>
                                        {row.description && <p>{row.description}</p>}
                                        {source?.raw_text && <p>{source.raw_text}</p>}
                                      </details>
                                    )}
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      ) : <p>Сканер не знайшов робіт. Звірте ордер з оригіналом.</p>}
                      {values.scan_review.plannedArea !== null && !String(values.planned_sqft).trim() && (
                        <div className={styles.scanAreaSuggestion}>
                          <button
                            type="button"
                            className={commonStyles.buttonSecondary}
                            onClick={() => {
                              const area = String(values.scan_review.plannedArea);
                              setValues((current) => ({
                                ...current,
                                planned_sqft: area,
                                scan_review: {
                                  ...current.scan_review,
                                  appliedFields: { ...current.scan_review.appliedFields, planned_sqft: area },
                                },
                              }));
                            }}
                          >
                            Заповнити планову площу · {formatSquareFeet(values.scan_review.plannedArea)}
                          </button>
                          <small>
                            Джерело площі · {values.scan_review.plannedAreaSource.name}
                            {scanSourceLocation(values.scan_review.plannedAreaSource) && " · " + scanSourceLocation(values.scan_review.plannedAreaSource)}
                          </small>
                        </div>
                      )}
                      {values.pending_work_types.length > 0 && values.pending_work_types.every((row) => row.excluded) && (
                        <p>Ви виключили всі рядки. Проєкт буде збережено без робіт.</p>
                      )}
                    </section>
                  )}

                  {values.scan_originals.length > 0 && (
                    <p className={styles.projectFormHelp}>
                      Оригінали, які буде прикріплено до проєкту · {values.scan_originals.map((file) => file.name).join(", ")}
                    </p>
                  )}

                  {scanSaveError?.id === values.scan_import_id && scanSaveError && (
                    <p className={styles.scanSaveError} role="alert">{scanSaveError.message}</p>
                  )}
                  <div className={styles.formFooter}>
                    <input
                      type="file"
                      id="additionalPhotoInput"
                      accept="image/*"
                      style={{ display: "none" }}
                      onChange={(e) =>
                        handleUploadAdditionalPhoto(e, setFieldValue)
                      }
                    />
                    <button
                      type="button"
                      onClick={() =>
                        document.getElementById("additionalPhotoInput").click()
                      }
                      className={commonStyles.buttonSecondary}
                      disabled={isSubmitting || uploadingExtra || isScanning}
                    >
                      {uploadingExtra ? "Uploading…" : values.additional_photo_url ? "Replace extra file" : "+ Add Extra File"}
                    </button>

                    <button
                      type="submit"
                      className={commonStyles.buttonPrimary}
                      disabled={isSubmitting || isScanning || uploadingExtra || Boolean(values.scan_review?.pendingRescan) ||
                        !sameScanFiles(values.scan_originals, selectedFilesToScan)}
                    >
                      <FaPlus aria-hidden="true" /> {isSubmitting ? "Saving Project…" : "Save Project"}
                    </button>
                  </div>
                </Form>
              )}
            </Formik>
          </div>
        )}

        <div className={styles.content}>
          {projectsUnavailable ? (
            <div role="alert">
              <p>Не вдалося отримати проєкти для цих фільтрів.</p>
              <button type="button" className={commonStyles.buttonSecondary} disabled={addressesLoading}
                onClick={refetch}>Повторити завантаження</button>
            </div>
          ) : addressesLoading && addresses.length === 0 ? (
            <div style={{ padding: "20px" }}>
              <SkeletonLoader count={5} />
            </div>
          ) : addresses.length > 0 ? (
            <div className={styles.listContainer}>
              {[
                { label: "Today", items: groupedAddresses.today, today: true },
                { label: "Tomorrow", items: groupedAddresses.tomorrow },
                ...groupedAddresses.upcoming.map((group) => ({ ...group, label: "Upcoming · " + group.label, upcoming: true })),
                { label: "No date", items: groupedAddresses.undated },
                ...groupedAddresses.past.map((group) => ({ ...group, label: "Past · " + group.label })),
              ].filter(({ items }) => items.length > 0).map(({ key, label, items, today, upcoming }) => (
                <section key={key == null ? label : (upcoming ? "next-" : "past-") + key} className={styles.dayGroup}>
                  <h2 className={[styles.sectionHeader, today && styles.todayGroup, upcoming && styles.upcomingGroup].filter(Boolean).join(" ")}>
                    {label}
                    <span className={styles.groupCount} aria-label={items.length + " projects"}>{items.length}</span>
                  </h2>
                  {renderAddressList(items)}
                </section>
              ))}
              {hasMore && (
                <div style={{ textAlign: "center", padding: "20px" }}>
                  <button
                    onClick={loadMore}
                    disabled={addressesLoading}
                    className={commonStyles.buttonSecondary}
                  >
                    {addressesLoading ? "Loading..." : "Load More Projects"}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <EmptyState
              message={`No ${projectTab === "Service" ? "services" : "addresses"} found matching your criteria.`}
            />
          )}
        </div>
      </div>
    </div>
  );
};

function ScanReviewHeading() {
  const heading = useRef(null);
  useEffect(() => {
    heading.current?.scrollIntoView({ block: "center" });
    heading.current?.focus({ preventScroll: true });
  }, []);
  return <h3 id="scan-review-title" tabIndex={-1} ref={heading}>Результати сканування</h3>;
}

function ScanPhotoPreview({ file, className = styles.scanPhotoPreview }) {
  const [src, setSrc] = useState("");

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return src ? <img src={src} alt={file.name} className={className} /> : null;
}

export default AddressListPage;
