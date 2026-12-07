import { scanTranslation } from "../utils/scanTranslation.js";
import { useState, useMemo, useEffect, useCallback, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../supabaseClient";
import { useAdminLists } from "../hooks/useAdminLists";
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
  subDays,
  parseISO,
  startOfWeek,
  endOfWeek,
} from "date-fns";
import { Formik, Form, Field, ErrorMessage } from "formik";
import * as Yup from "yup";
import { prepareScanFiles, scanFileAccept, scanOriginalExtension, scanPageBase64 } from "../utils/scanFiles.js";
import { applyScanFields, scanImportReview, scannedProjectSaveMessage, scannedRowAmount, verifyScannedProjectSchema } from "../utils/scanImportReview.js";
import { formatSquareFeet, maxCustomWorkNameLength, plannedSquareFeet } from "../utils/workDetails.js";
import { pickupFieldsForCreate } from "../utils/servicePickup.js";

const PAGE_SIZE = 40;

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
  scan_confirmed: Yup.boolean().when(["scan_review", "pending_work_types"], {
    is: (review, rows) => Boolean(review && (review.needsReview || rows?.every((row) => row.excluded))),
    then: (schema) => schema.oneOf([true], "Підтвердьте перевірку результатів сканування."),
  }),
  store_id: Yup.number().nullable(),
  builder_id: Yup.number().nullable(),
});

const normalizeText = (text) => {
  if (!text) return "";
  return text
    .toLowerCase()
    .replace(/the\s|ltd\.?|inc\.?|corp\.?|canada/g, "")
    .replace(/[^a-z0-9]/g, "");
};

const isMatch = (dbName, aiName) => {
  const cleanDb = normalizeText(dbName);
  const cleanAi = normalizeText(aiName);
  if (!cleanDb || !cleanAi) return false;
  if (cleanDb.includes(cleanAi) || cleanAi.includes(cleanDb)) return true;
  if (
    (cleanDb.includes("touchstone") && cleanAi.includes("touchtone")) ||
    (cleanAi.includes("touchstone") && cleanDb.includes("touchtone"))
  )
    return true;
  if (
    (cleanDb.includes("showfloor") && cleanAi.includes("floorshow")) ||
    (cleanAi.includes("showfloor") && cleanDb.includes("floorshow"))
  )
    return true;
  return false;
};

const AddressListPage = () => {
  const { user } = useAuth();
  const viewKey = `flooring:projects:${user.id}`;
  const [savedView] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(viewKey)) || {}; }
    catch { return {}; }
  });
  const restore = useRef(true);
  const queryVersion = useRef(0);

  const [addresses, setAddresses] = useState([]);
  const [addressesLoading, setAddressesLoading] = useState(true);

  useEffect(() => {
    window.dispatchEvent(new Event("assignments:refresh"));
  }, [addresses]);
  const [page, setPage] = useState(savedView.page || 1);
  const [hasMore, setHasMore] = useState(true);

  const [projectTab, setProjectTab] = useState(savedView.projectTab || "Address");

  const { builders, stores, products } = useAdminLists("builders", "stores", "products");
  const navigate = useNavigate();
  const location = useLocation();

  const [searchTerm, setSearchTerm] = useState(
    savedView.searchTerm ?? location.state?.searchTerm ?? "",
  );
  const [debouncedSearch, setDebouncedSearch] = useState(searchTerm);

  const [dateFilter, setDateFilter] = useState(
    savedView.dateFilter ?? location.state?.dateFilter ?? "all",
  );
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
  const [selectedFilesToScan, setSelectedFilesToScan] = useState([]);
  const uploadedScanFiles = useRef(new WeakMap());
  const attemptedScanImport = useRef(null);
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
      const from = reset ? 0 : (pageNumber - 1) * PAGE_SIZE;
      const to = pageNumber * PAGE_SIZE - 1;

      let query = supabase
        .from("addresses")
        .select(
          "*, builders(name), stores(name), work_orders(*), work_types(person_id)",
          {
            count: "exact",
          },
        )
        .eq("is_deleted", false)
        .eq("project_type", projectTab)
        .order("date", { ascending: false, nullsLast: true })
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

      if (dateFilter === "today")
        query = query.eq("date", format(new Date(), "yyyy-MM-dd"));
      else if (dateFilter === "tomorrow")
        query = query.eq("date", format(addDays(new Date(), 1), "yyyy-MM-dd"));
      else if (dateFilter === "yesterday")
        query = query.eq("date", format(subDays(new Date(), 1), "yyyy-MM-dd"));

      // Restore in ordinary page-sized requests, respecting the server row cap.
      let data = [], error = null, count = null;
      for (let offset = from; offset <= to; offset += PAGE_SIZE) {
        const result = await query.range(offset, Math.min(to, offset + PAGE_SIZE - 1));
        if (version !== queryVersion.current) return;
        error = result.error;
        count = result.count;
        if (error) break;
        data.push(...(result.data || []));
        if ((result.data || []).length < PAGE_SIZE) break;
      }

      if (version !== queryVersion.current) return;
      if (error) {
        toast.error(`Error: ${error.message}`);
      } else {
        setPage(pageNumber);
        let newItems = data || [];
        if (productFilter !== "all") {
          newItems = newItems.filter(
            (item) =>
              item.work_orders &&
              item.work_orders.some(
                (wo) => wo.product_id?.toString() === productFilter,
              ),
          );
        }

        if (reset) setAddresses(newItems);
        else {
          setAddresses((prev) => {
            const existingIds = new Set(prev.map((i) => i.id));
            const filteredNew = newItems.filter((i) => !existingIds.has(i.id));
            return [...prev, ...filteredNew];
          });
        }

        setHasMore(
          count !== null
            ? from + (data?.length || 0) < count
            : (data?.length || 0) === PAGE_SIZE,
        );
      }
      setAddressesLoading(false);
    },
    [
      debouncedSearch,
      statusFilter,
      builderFilter,
      storeFilter,
      dateFilter,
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
    if (isAddFormOpen) {
      setSelectedFilesToScan([]);
      setDuplicateWarning(null);
    }
    if (!isAddFormOpen) setCreatedProject(null);
    setIsAddFormOpen(!isAddFormOpen);
  };

  const groupedAddresses = useMemo(() => {
    const todayList = [];
    const tomorrowList = [];
    const upcomingMap = {};
    const pastMap = {};

    const todayStr = format(new Date(), "yyyy-MM-dd");
    const tomorrowStr = format(addDays(new Date(), 1), "yyyy-MM-dd");

    addresses.forEach((item) => {
      if (!item.date) return;

      const itemDateStr = item.date.split("T")[0];
      const dateOnly = parseISO(itemDateStr);
      const todayDate = parseISO(todayStr);

      if (itemDateStr === todayStr) {
        todayList.push(item);
      } else if (itemDateStr === tomorrowStr) {
        tomorrowList.push(item);
      } else if (dateOnly > parseISO(tomorrowStr)) {
        const startChunk = startOfWeek(dateOnly, { weekStartsOn: 1 });
        const endChunk = endOfWeek(dateOnly, { weekStartsOn: 1 });
        const key = startChunk.getTime().toString();

        if (!upcomingMap[key]) {
          upcomingMap[key] = { start: startChunk, end: endChunk, items: [] };
        }
        upcomingMap[key].items.push(item);
      } else if (dateOnly < todayDate) {
        const startChunk = startOfWeek(dateOnly, { weekStartsOn: 1 });
        const endChunk = endOfWeek(dateOnly, { weekStartsOn: 1 });
        const key = startChunk.getTime().toString();

        if (!pastMap[key]) {
          pastMap[key] = { start: startChunk, end: endChunk, items: [] };
        }
        pastMap[key].items.push(item);
      }
    });

    const formatDate = (d) => format(d, "MMM d");

    const sortAndFormat = (map, isPast) =>
      Object.values(map)
        .sort((a, b) => (isPast ? b.start - a.start : a.start - b.start))
        .map((chunk) => ({
          label: `${formatDate(chunk.start)} - ${formatDate(chunk.end)}`,
          items: chunk.items.sort((i1, i2) => {
            const d1 = parseISO(i1.date.split("T")[0]);
            const d2 = parseISO(i2.date.split("T")[0]);
            return isPast ? d2 - d1 : d1 - d2;
          }),
        }));

    return {
      today: todayList,
      tomorrow: tomorrowList,
      upcoming: sortAndFormat(upcomingMap, false),
      past: sortAndFormat(pastMap, true),
    };
  }, [addresses]);

  const saveProjectToDatabase = async (values, resetForm) => {
    if (values.scan_import_id) await verifyScannedProjectSchema(supabase);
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
      notes: row.notes || row.line_notes || null,
      sq_ft: row.category === "labor" && row.sq_ft > 0 ? row.sq_ft : null,
      rate: row.category === "labor" ? row.rate : null,
    }));
    if (values.scan_import_id) attemptedScanImport.current = values.scan_import_id;

    const { data: newAddressData, error: addressError } = values.scan_import_id
      ? await supabase.rpc("save_scanned_project", {
        p_import_id: values.scan_import_id,
        p_address: newAddressObject,
        p_work_rows: workRows,
      }).single()
      : await supabase.from("addresses").insert([newAddressObject]).select().single();

    if (addressError || !newAddressData) {
      const message = values.scan_import_id
        ? scannedProjectSaveMessage(addressError)
        : "Не вдалося зберегти проєкт" + (addressError?.message ? ": " + addressError.message : ".");
      throw new Error(message);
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
    if (savingProject.current) return;
    savingProject.current = true;
    setIsSavingProject(true);
    setScanSaveError(null);
    try {
      await saveProjectToDatabase(values, resetForm);
    } catch (error) {
      const message = error.message || "Не вдалося зберегти проєкт.";
      if (values.scan_import_id) setScanSaveError({ id: values.scan_import_id, message });
      else toast.error(message);
    } finally {
      savingProject.current = false;
      setIsSavingProject(false);
    }
  };

  const handleAddAddress = async (values, { setSubmitting, resetForm }) => {
    const order = values.work_order_number?.trim();
    if (order && (!values.scan_import_id || attemptedScanImport.current !== values.scan_import_id)) {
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
    setSelectedFilesToScan((prev) => [...prev, ...files]);
    event.target.value = null;
  };

  const handleRemoveFile = (index) => {
    setSelectedFilesToScan((prev) => prev.filter((_, i) => i !== index));
  };

  const handleRunScan = async (setValues) => {
    if (selectedFilesToScan.length === 0) return;

    setIsScanning(true);
    const toastId = toast.loading(
      `Підготовка документів · ${selectedFilesToScan.length}`,
    );

    try {
      const originals = selectedFilesToScan;
      const { pages, pageTextHints, pagePdfGroups } = await prepareScanFiles(originals);
      const imagesBase64 = [];
      for (const page of pages) imagesBase64.push(await scanPageBase64(page));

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
        throw new Error(details?.error || error.message || "Помилка зв'язку з сервером");
      }
      if (!data || data.error) throw new Error(data?.error || "Сканер повернув порожню відповідь.");

      const translation = scanTranslation(data);
      const review = scanImportReview(data, translation.needsReview);
      const matchedBuilder = data.builder_name && builders?.find(
        (builder) => isMatch(builder.name, data.builder_name),
      );
      const matchedStore = data.store_name && stores?.find(
        (store) => isMatch(store.name, data.store_name),
      );

      const importId = crypto.randomUUID();
      setValues((current) => {
        const { next, appliedFields, clearedFields } = applyScanFields(current, {
          work_order_number: data.work_order_number,
          project_type: ["Address", "Service"].includes(data.type) ? data.type : "",
          address: data.address,
          date: data.date,
          total_amount: data.total_amount,
          ai_translation: translation.text,
          builder_id: matchedBuilder?.id,
          store_id: matchedStore?.id,
          planned_sqft: null,
        });
        const issues = [...review.issues];
        if (clearedFields) issues.push("Новий скан не заповнив деякі поля. Перевірте їх перед збереженням.");

        return {
          ...next,
          scan_originals: originals,
          scan_import_id: importId,
          pending_work_types: review.rows,
          scan_review: {
            needsReview: review.needsReview || clearedFields,
            issues,
            appliedFields,
            plannedArea: review.plannedArea,
            plannedAreaSource: review.plannedAreaSource,
            dateEnd: data.date_end && data.date_end !== data.date ? data.date_end : "",
            printedLaborTotal: data.validation?.printed_labor_total,
            recognizedLaborTotal: data.validation?.calculated_labor_total,
          },
          scan_confirmed: false,
        };
      });

      toast.success("Документи проаналізовано.", { id: toastId });
    } catch (error) {
      console.error("Full Scanning error:", error);
      toast.error(`Scan failed: ${error.message}`, { id: toastId });
    } finally {
      setIsScanning(false);
    }
  };

  const handleUploadAdditionalPhoto = async (event, setFieldValue) => {
    const file = event.target.files[0];
    if (!file) return;

    const toastId = toast.loading("Uploading additional photo...");
    try {
      const fileExt = file.name.split(".").pop();
      const fileName = `${Math.random().toString(36).substring(2, 15)}_${Date.now()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from("material-photos")
        .upload(fileName, file);

      if (uploadError) throw uploadError;

      const filePath = `material-photos/${fileName}`;
      setFieldValue("additional_photo_url", filePath);

      toast.success("Additional photo uploaded!", { id: toastId });
    } catch (error) {
      toast.error("Upload failed", { id: toastId });
    }
  };

  const renderStatusBadges = (item) => {
    const isAssigned = item.work_types?.some((work) => work.person_id);
    const statusText = item.status === "Ready" ? "Готово"
      : item.status === "Not Finished" ? "Не завершено" : "В процесі";

    return (
      <div className={styles.cardBadges} role="group" aria-label="Assignment and project status">
        {item.status !== "Ready" && (
          <span className={styles.assignmentBadge + " " + (isAssigned ? styles.assigned : styles.unassigned)}>
            {isAssigned ? "Призначено" : "Непризначено"}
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
      options: [{ id: "today", name: "Today" }, { id: "tomorrow", name: "Tomorrow" }, { id: "yesterday", name: "Yesterday" }],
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
          <span>Project saved: {createdProject.name}</span>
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
                scan_confirmed: false,
              }}
              validationSchema={AddProjectSchema}
              onSubmit={handleAddAddress}
            >
              {({ isSubmitting, values, setFieldValue, setValues, errors, touched }) => (
                <Form className={styles.addForm} aria-labelledby="new-project-title" aria-describedby="new-project-help" aria-busy={isSubmitting}>
                  <section className={styles.scanPicker} aria-labelledby="scan-picker-title">
                    <h3 id="scan-picker-title">Сканування документів</h3>
                    <p>PDF або фото · до 10 сторінок разом</p>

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
                          disabled={isScanning || isSubmitting}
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
                                width: "20px",
                                height: "20px",
                                fontSize: "10px",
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
                  </section>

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
                    <label htmlFor="new-project-ai_translation">AI Instructions / Notes</label>
                    <Field
                      as="textarea"
                      id="new-project-ai_translation"
                        name="ai_translation"
                      placeholder="AI will put translation and instructions here..."
                      className={styles.formInput}
                      style={{ minHeight: "80px", resize: "vertical" }}
                    />
                  </div>

                  {values.scan_review && (
                    <section className={styles.scanReview} aria-labelledby="scan-review-title">
                      <h3 id="scan-review-title">Результати сканування</h3>
                      {values.scan_review.printedLaborTotal != null && (
                        <p>Підсумок робіт в ордері · {formatScanCurrency.format(values.scan_review.printedLaborTotal)}</p>
                      )}
                      {values.scan_review.recognizedLaborTotal != null && (
                        <p>Сума розпізнаних трудових рядків · {formatScanCurrency.format(values.scan_review.recognizedLaborTotal)}</p>
                      )}
                      {values.scan_review.dateEnd && <p>Кінцева дата в ордері · {values.scan_review.dateEnd}</p>}
                      {values.pending_work_types.some((row) => row.category === "material" || row.category === "accessory") && (
                        <p>Матеріали й комплектуючі за замовчуванням не імпортуються як роботи.</p>
                      )}
                      {values.pending_work_types.length > 0 ? (
                        <ul className={styles.scanRows}>
                          {values.pending_work_types.map((row, index) => {
                            const rowPath = "pending_work_types[" + index + "]";
                            return (
                              <li key={index}>
                                <label className={styles.scanInclude}>
                                  <input
                                    type="checkbox"
                                    aria-label={"Зберегти рядок " + (index + 1)}
                                    checked={!row.excluded}
                                    onChange={(event) => setFieldValue(rowPath + ".excluded", !event.target.checked)}
                                  />
                                  <span>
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
                                  <span>Назва</span>
                                  <Field aria-label={"Назва рядка " + (index + 1)} name={rowPath + ".name"} disabled={row.excluded} className={styles.formInput} />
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
                                    onChange={(event) => setFieldValue(rowPath + ".amountEdit", event.target.value)}
                                  />
                                  <ErrorMessage name={rowPath + ".amountEdit"} component="span" className={styles.errorMessage} />
                                </label>
                              </li>
                            );
                          })}
                        </ul>
                      ) : <p>Сканер не знайшов рядків в ордері.</p>}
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
                      {values.scan_review.issues.length > 0 && (
                        <ul className={styles.scanIssues}>
                          {values.scan_review.issues.map((issue) => <li key={issue}>{issue}</li>)}
                        </ul>
                      )}
                      {values.pending_work_types.length > 0 && values.pending_work_types.every((row) => row.excluded) && (
                        <p>Ви виключили всі рядки. Проєкт буде збережено без робіт.</p>
                      )}
                      {(values.scan_review.needsReview || values.pending_work_types.every((row) => row.excluded)) && (
                        <>
                          <label className={styles.pickupOption}>
                            <Field type="checkbox" name="scan_confirmed" aria-describedby="scan-confirmation-error" />
                            <span>Я звірив поля й розпізнані рядки з ордером.</span>
                          </label>
                          <ErrorMessage name="scan_confirmed" id="scan-confirmation-error" component="div" className={styles.errorMessage} />
                        </>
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
                      disabled={isSubmitting}
                    >
                      + Add Extra File
                    </button>

                    <button
                      type="submit"
                      className={commonStyles.buttonPrimary}
                      disabled={isSubmitting || isScanning}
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
          {addressesLoading && addresses.length === 0 ? (
            <div style={{ padding: "20px" }}>
              <SkeletonLoader count={5} />
            </div>
          ) : addresses.length > 0 ? (
            <div className={styles.listContainer}>
              {[
                { label: "Today", items: groupedAddresses.today, today: true },
                { label: "Tomorrow", items: groupedAddresses.tomorrow },
                ...groupedAddresses.upcoming.map((group) => ({ ...group, label: "Upcoming · " + group.label, upcoming: true })),
                ...groupedAddresses.past.map((group) => ({ ...group, label: "Past · " + group.label })),
              ].filter(({ items }) => items.length > 0).map(({ label, items, today, upcoming }) => (
                <section key={label} className={styles.dayGroup}>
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

function ScanPhotoPreview({ file }) {
  const [src, setSrc] = useState("");

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return src ? <img src={src} alt={file.name} className={styles.scanPhotoPreview} /> : null;
}

export default AddressListPage;
