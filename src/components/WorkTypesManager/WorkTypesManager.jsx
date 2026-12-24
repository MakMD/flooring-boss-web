import { sameStoredWork } from "../../utils/billingReview.js";
import { useAuth } from "../../contexts/AuthContext";
import { canRemember, rememberNotes, noteOwner } from "../../utils/scanNoteMemory.js";
import { workerTaskInstructions } from "../../utils/workerInstructions.js";
import CrewEditor from "./CrewEditor";
import CreateServiceDialog from "./CreateServiceDialog";
import { maxCustomWorkNameLength, workDisplayName } from "../../utils/workDetails.js";
// src/components/WorkTypesManager/WorkTypesManager.jsx
import { useState, useEffect, useCallback, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../../supabaseClient";
import toast from "react-hot-toast";
import styles from "./WorkTypesManager.module.css";
import {
  FaPlus,
  FaTrash,
  FaSave,
  FaInfoCircle,
  FaCopy,
  FaRegCommentDots,
  FaWrench,
} from "react-icons/fa";
import { useAdminLists } from "../../hooks/useAdminLists";
import {
  addWorkTypeAndInvoice,
  updateWorkTypeAndInvoice,
  deleteWorkTypeAndInvoice,
} from "../../services/workTypeService";

const SearchableSelect = ({ options, value, customName, onChange, onCustomName, placeholder }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const wrapperRef = useRef(null);
  const selectedName = customName || options.find(opt => opt.id === value)?.name || "";

  useEffect(() => {
    if (!isOpen) setSearchTerm(selectedName);
  }, [selectedName, isOpen]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
        setIsOpen(false);
        setSearchTerm(selectedName);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [selectedName]);

  const filteredOptions = options.filter((opt) =>
    opt.name.toLowerCase().includes(searchTerm.toLowerCase()),
  );

  const typedName = searchTerm.trim();
  const exactOption = options.find(opt => opt.name.trim().toLowerCase() === typedName.toLowerCase());
  const canUseCustom = Boolean(onCustomName && typedName && typedName.length <= maxCustomWorkNameLength);
  const select = (template) => {
    onChange(template.id);
    setSearchTerm(template.name);
    setIsOpen(false);
  };
  const selectCustomName = () => {
    if (!canUseCustom) return;
    onCustomName(typedName);
    setSearchTerm(typedName);
    setIsOpen(false);
  };

  return (
    <div
      ref={wrapperRef}
      className={styles.searchableSelectWrapper}
      style={{ zIndex: isOpen ? 99999 : 1 }}
    >
      <input
        type="text"
        className={styles.searchableInput}
        placeholder={placeholder}
        value={searchTerm}
        aria-label={placeholder}
        onKeyDown={(event) => {
          if (event.key === "Escape") setIsOpen(false);
          if (event.key !== "Enter" || !isOpen || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (exactOption) select(exactOption);
          else selectCustomName();
        }}
        onChange={(e) => {
          setSearchTerm(e.target.value);
          setIsOpen(true);
        }}
        onFocus={(e) => {
          setIsOpen(true);
          e.target.select();
        }}
      />
      {isOpen && (
        <ul className={styles.searchableDropdown}>
          {filteredOptions.length > 0 ? (
            filteredOptions.map((opt) => (
              <li
                key={opt.id}
                className={styles.searchableOption}
                onClick={() => select(opt)}
              >
                {opt.name}
              </li>
            ))
          ) : null}
          {canUseCustom && <li>
            <button type="button" className={styles.createTemplateOption} onClick={selectCustomName}>
              {"Використати разову назву «" + typedName + "»"}
            </button>
          </li>}
          {onCustomName && customName && <li>
            <button type="button" className={styles.createTemplateOption} onClick={() => {
              onCustomName(null);
              setIsOpen(false);
            }}>Прибрати разову назву</button>
          </li>}
        </ul>
      )}
    </div>
  );
};

const WorkTypesManager = ({ addressId, addressData, onSaved, focusWorkId, suggestedWorkDate = "", quickWorkIds = null, onWorksChange }) => {
  const { hash } = useLocation();
  const navigate = useNavigate();
  const [serviceWork, setServiceWork] = useState(null);
  const canOpenService = addressData?.project_type === "Address";
  const serviceAvailable = canOpenService && Object.hasOwn(addressData, "source_work_type_id");
  const managerRef = useRef(null);
  const [workTypes, setWorkTypes] = useState([]);
  useEffect(() => {
    onWorksChange?.({ addressId, rows: workTypes });
  }, [addressId, workTypes, onWorksChange]);
  const saving = useRef(new Set());
  const refreshAfterSave = () => {
    window.dispatchEvent(new Event("assignments:refresh"));
    onSaved?.();
  };
  const [people, setPeople] = useState([]);
  const { workTypeTemplates, loading: listsLoading } = useAdminLists("workTypeTemplates");
  const customNamesAvailable = Object.hasOwn(addressData ?? {}, "planned_sqft");
  const [loading, setLoading] = useState(true);
  const [quickSaved, setQuickSaved] = useState([]);

  const { user } = useAuth();
  const initialWorks = useRef(new Map());
  const originalNotes = useRef(new Map());
  const [teach, setTeach] = useState({});
  const [visibleNoteIds, setVisibleNoteIds] = useState({});

  const [newWorkType, setNewWorkType] = useState({
    work_type_template_id: "",
    custom_name: null,
    person_id: "",
    payment_amount: "",
    date: suggestedWorkDate,
  });

  useEffect(() => {
    const fetchData = async () => {
      setLoading(true);
      try {
        const [workTypesRes, peopleRes] = await Promise.all([
          supabase
            .from("work_types")
            .select("*, people(name), work_type_templates(name)")
            .eq("address_id", addressId)
            .order("created_at"),
          supabase.from("people").select("id, name, status").order("name"),
        ]);

        if (workTypesRes.error) throw workTypesRes.error;
        if (peopleRes.error) throw peopleRes.error;

        const rows = workTypesRes.data ?? [];
        initialWorks.current = new Map(rows.map(row => [row.id, row]));
        originalNotes.current = new Map(rows.map(w => [w.id, w.notes ?? w.line_notes ?? ""]));
        setTeach({});
        setWorkTypes(quickWorkIds ? rows.filter(work => quickWorkIds.includes(work.id) && work.person_id == null) : rows);
        setPeople(peopleRes.data);
      } catch (error) {
        toast.error("Failed to load work types.");
        console.error(error);
      } finally {
        setLoading(false);
      }
    };

    fetchData();
  }, [addressId, quickWorkIds]);

  const sendNotification = async (personId) => {
    if (!personId || !addressData?.address || !addressData?.date) {
      return;
    }

    try {
      const { data, error } = await supabase.functions.invoke(
        "send-whatsapp-notification",
        {
          body: {
            personId: personId,
            address: addressData.address,
            date: addressData.date,
          },
        },
      );

      if (error) {
        let errorDetails = error;
        try {
          if (error.context && typeof error.context.json === "function") {
            const errorJson = await error.context.json();
            errorDetails = errorJson.error || errorJson;
          }
        } catch {
          /* ignore */
        }
        console.error("SERVER ERROR DETAILS:", errorDetails);
        toast.error(
          `Помилка: ${typeof errorDetails === "string" ? errorDetails : "Не вдалося відправити SMS"}`,
        );
      } else if (data?.messageId === 'skipped_past_date') {
        toast("SMS пропущено через минулу дату.");
      } else if (data?.success === true && data.messageId) {
        toast.success("Сервіс прийняв SMS до відправлення.");
      } else {
        toast.error("Відправлення SMS не підтверджено.");
      }
    } catch (err) {
      console.error("Error invoking notification function:", err);
      toast.error("Помилка відправки SMS.");
    }
  };

  const handleInputChange = useCallback((e, id) => {
    const { name, value } = e.target;
    setWorkTypes((prev) =>
      prev.map((wt) => (wt.id === id ? { ...wt, [name]: value } : wt)),
    );
  }, []);

  const handleNewInputChange = useCallback((e) => {
    const { name, value } = e.target;
    setNewWorkType((prev) => ({ ...prev, [name]: value }));
  }, []);

  const toggleNoteInput = (id) => {
    setVisibleNoteIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleDuplicateWorkType = async (wt) => {
    if (Number(wt.payment_amount) > 0 && !window.confirm(
      "Копія створить ще одну роботу із сумою $" + Number(wt.payment_amount).toFixed(2) +
      ". Якщо потрібно додати напарника, скористайтеся «Виконавці та періоди». Створити копію?"
    )) return;
    const activeTemplate = workTypeTemplates.some(template => template.id === wt.work_type_template_id);
    if (wt.work_type_template_id != null && !activeTemplate && !wt.custom_name) {
      toast.error("Для копії виберіть активний тип роботи.");
      return;
    }
    const payload = {
      address_id: addressId,
      work_type_template_id: activeTemplate ? wt.work_type_template_id : null,
      ...(customNamesAvailable ? { custom_name: wt.custom_name || null } : {}),
      person_id: null,
      payment_amount: wt.payment_amount ? parseFloat(wt.payment_amount) : 0,
      notes: wt.notes || wt.line_notes || null,
      admin_note: wt.admin_note || null,
      date: wt.date || null,
    };

    const addedWorkType = await addWorkTypeAndInvoice(payload);

    if (addedWorkType) {
      initialWorks.current.set(addedWorkType.id, addedWorkType);
      setWorkTypes(current => [...current, addedWorkType]);
      refreshAfterSave();
      toast.success("Роботу здубльовано!");
    } else {
      toast.error("Помилка дублювання.");
    }
  };

  const handleAddWorkType = async () => {
    if (!newWorkType.work_type_template_id && !newWorkType.custom_name) {
      toast.error("Виберіть шаблон або використайте разову назву.");
      return;
    }

    const payload = {
      address_id: addressId,
      work_type_template_id: newWorkType.work_type_template_id || null,
      ...(customNamesAvailable ? { custom_name: newWorkType.custom_name } : {}),
      person_id: newWorkType.person_id || null,
      payment_amount: newWorkType.payment_amount
        ? parseFloat(newWorkType.payment_amount)
        : 0,
      date: newWorkType.date || null,
    };

    const addedWorkType = await addWorkTypeAndInvoice(payload, (savedWork) => {
      initialWorks.current.set(savedWork.id, savedWork);
      setWorkTypes(current => [...current, savedWork]);
      refreshAfterSave();
      setNewWorkType({
        work_type_template_id: "",
        custom_name: null,
        person_id: "",
        payment_amount: "",
        date: suggestedWorkDate,
      });
    });
    if (addedWorkType?.person_id) await sendNotification(addedWorkType.person_id);
  };

  const handleUpdateWorkType = async (id) => {
    const workTypeToUpdate = workTypes.find((wt) => wt.id === id);
    if (!workTypeToUpdate) return;

    const { data: originalWorkType, error } = await supabase
      .from("work_types")
      .select("*")
      .eq("id", id)
      .single();
    if (error || !originalWorkType) {
      toast.error("Failed to confirm the existing work.");
      return;
    }
    if (!sameStoredWork(initialWorks.current.get(id), originalWorkType)) {
      toast.error("Дані роботи змінилися. Скопіюйте свої правки й відкрийте проєкт повторно для звірки.");
      return;
    }
    if ((originalWorkType.work_type_template_id || originalWorkType.custom_name) &&
        !workTypeToUpdate.work_type_template_id && !workTypeToUpdate.custom_name) {
      toast.error("Виберіть шаблон або використайте разову назву.");
      return;
    }

    const oldPersonId = originalWorkType.person_id;

    const noteToSave =
      workTypeToUpdate.notes !== undefined && workTypeToUpdate.notes !== null
        ? workTypeToUpdate.notes
        : workTypeToUpdate.line_notes || null;

    const updatePayload = {
      ...workTypeToUpdate,
      work_type_template_id: workTypeToUpdate.work_type_template_id || null,
      ...(customNamesAvailable ? { custom_name: workTypeToUpdate.custom_name || null } : {}),
      person_id: workTypeToUpdate.person_id || null,
      payment_amount: workTypeToUpdate.payment_amount
        ? parseFloat(workTypeToUpdate.payment_amount)
        : originalWorkType.payment_amount == null ? null : 0,
      notes: noteToSave,
      admin_note: workTypeToUpdate.admin_note || null,
      date: workTypeToUpdate.date || null,
    };
    const nameChanged = (originalWorkType.custom_name ?? null) !== (updatePayload.custom_name ?? null) ||
      String(originalWorkType.work_type_template_id ?? "") !== String(updatePayload.work_type_template_id ?? "");
    const billingChanged = String(oldPersonId ?? "") !== String(updatePayload.person_id ?? "") ||
      (originalWorkType.date || null) !== updatePayload.date ||
      (originalWorkType.payment_amount == null ? null : Number(originalWorkType.payment_amount)) !== updatePayload.payment_amount;
    const syncInvoice = !nameChanged || billingChanged;

    let workSaved = false;
    try {
      const invoiceSaved = await updateWorkTypeAndInvoice(updatePayload, () => {
        workSaved = true;
        initialWorks.current.set(id, quickWorkIds
          ? { ...originalWorkType, person_id: updatePayload.person_id }
          : { ...originalWorkType, ...updatePayload });
        if (quickWorkIds) setQuickSaved(previous => [...previous, id]);
        refreshAfterSave();
      }, { syncInvoice, skipUnpricedInvoice: Boolean(addressData?.service_request_id), assignUnassigned: Boolean(quickWorkIds) });
      if (invoiceSaved) {
        toast.success(syncInvoice ? "Work type & invoice updated successfully!" : "Work name updated successfully!");
      } else if (workSaved) {
        toast.error("Work saved. Invoice sync failed; review the invoice.");
      }
      if (workSaved) {
        const before = originalWorkType.notes ?? originalWorkType.line_notes ?? "";
        if (teach[id] && teach[id].before === before && teach[id].after === noteToSave &&
            teach[id].name === workDisplayName(workTypeToUpdate)) {
          const count = await rememberNotes(noteOwner(user, supabase), [{
            category: "labor", scanName: teach[id].name, scanNotes: workerTaskInstructions(before),
            notes: noteToSave, teachNotes: true,
          }]);
          if (count > 0) toast.success("Інструкцію запам’ятовано для наступних сканів.");
          if (count < 0) toast.error("Роботу збережено, браузер не зберіг підказку.");
        }
        originalNotes.current.set(id, noteToSave || "");
        setTeach(prev => ({...prev, [id]: null}));
        setVisibleNoteIds(prev => ({ ...prev, [id]: false }));
        if (updatePayload.person_id && String(updatePayload.person_id) !== String(oldPersonId)) {
          await sendNotification(updatePayload.person_id);
        }
      }
    } catch {
      toast.error(workSaved ? "Work saved. Check the invoice before retrying." : "Failed to update work type.");
    }
  };

  const handleDeleteWorkType = async (id) => {
    if (await deleteWorkTypeAndInvoice(id)) {
      setWorkTypes(current => current.filter(wt => wt.id !== id));
      refreshAfterSave();
    }
  };

  const runOnce = async (key, operation) => {
    if (saving.current.has(key)) return;
    saving.current.add(key);
    try {
      await operation();
    } catch {
      toast.error("The result could not be confirmed. Refresh the project before retrying.");
    } finally {
      saving.current.delete(key);
    }
  };

  useEffect(() => {
    const target = focusWorkId != null ? "work-date-" + focusWorkId : hash.slice(1);
    if (loading || listsLoading || !target.startsWith("work-date-")) return;
    const field = document.getElementById(target);
    if (!field || !managerRef.current?.contains(field)) return;
    if (focusWorkId == null) field.scrollIntoView({ block: "center" });
    field.focus({ preventScroll: true });
  }, [hash, addressId, focusWorkId, loading, listsLoading]);

  const optionsForExistingWork = work => {
    const id = work.work_type_template_id;
    const name = work.work_type_templates?.name;
    if (!name || workTypeTemplates.some(template => template.id === id)) return workTypeTemplates;
    return [...workTypeTemplates, { id, name }];
  };

  if (loading || (!quickWorkIds && listsLoading)) return <p role="status">Завантаження робіт…</p>;

  if (quickWorkIds) {
    const available = people.filter(person => person.status === "active");
    const pending = workTypes.filter(work => !quickSaved.includes(work.id));
    return (
      <div className={styles.quickAssignments}>
        {pending.length ? pending.map(work => {
          const name = workDisplayName(work, "Робота");
          return (
            <form key={work.id} className={styles.quickAssignmentRow} onSubmit={event => {
              event.preventDefault();
              if (work.person_id) runOnce(work.id, () => handleUpdateWorkType(work.id));
            }}>
              <label htmlFor={`quick-worker-${work.id}`}>{name}</label>
              <select id={`quick-worker-${work.id}`} name="person_id" className={styles.selectWorker}
                value={work.person_id || ""} onChange={event => handleInputChange(event, work.id)}>
                <option value="">{available.length ? "Вибрати працівника" : "Немає активних працівників"}</option>
                {available.map(person => <option value={person.id} key={person.id}>{person.name}</option>)}
              </select>
              <button type="submit" className={styles.quickAssignButton} disabled={!work.person_id}>Призначити</button>
            </form>
          );
        }) : <p role="status">{quickSaved.length ? "Призначення збережено." : "Немає доступних непризначених робіт."}</p>}
      </div>
    );
  }

  return (
    <div ref={managerRef} className={styles.container}>
      {canOpenService && serviceWork && (
        <CreateServiceDialog
          workId={serviceWork.id}
          available={serviceAvailable}
          workName={workDisplayName(serviceWork, "Робота")}
          address={addressData.address}
          people={people}
          onClose={() => setServiceWork(null)}
          onCreated={serviceId => {
            setServiceWork(null);
            refreshAfterSave();
            toast.success("Сервіс створено.");
            navigate("/address/" + serviceId);
          }}
        />
      )}
      <div className={styles.workTypeList}>
        {workTypes.map((wt) => {
          const rawNote = wt.notes ?? wt.line_notes ?? "";
          const translatedNote = workerTaskInstructions(rawNote);
          const before = originalNotes.current.get(wt.id);
          const name = workDisplayName(wt);
          const selected = focusWorkId != null
            ? String(wt.id) === String(focusWorkId)
            : hash === "#work-date-" + wt.id;
          const serviceAction = canOpenService && (
            <button type="button" className={styles.createServiceButton} onClick={() => setServiceWork(wt)}
              aria-label={"Створити сервіс: " + workDisplayName(wt, "робота")}>
              <FaWrench aria-hidden="true" /> Створити сервіс
            </button>
          );
          return (
          <div key={wt.id} className={selected ? styles.selectedWork + " " + styles.workTypeBlock : styles.workTypeBlock}>
            {selected && <span className={styles.selectedWorkLabel}>Вибрана робота</span>}
            <div className={styles.workTypeItem}>
              <SearchableSelect
                options={optionsForExistingWork(wt)}
                customName={wt.custom_name}
                onCustomName={customNamesAvailable ? name => setWorkTypes(current =>
                  current.map(work => work.id === wt.id ? { ...work, custom_name: name } : work)) : undefined}
                value={wt.work_type_template_id}
                placeholder="Пошук роботи..."
                onChange={val => setWorkTypes(current => current.map(work => work.id === wt.id
                  ? { ...work, work_type_template_id: val, ...(customNamesAvailable ? { custom_name: null } : {}),
                    work_type_templates: optionsForExistingWork(wt).find(template => template.id === val) }
                  : work))}
              />

              <select
                name="person_id"
                value={wt.person_id || ""}
                onChange={(e) => handleInputChange(e, wt.id)}
                className={styles.selectWorker}
              >
                <option value="">Unassigned</option>
                {people.map((p) => {
                  if (p.status === "active" || p.id === wt.person_id) {
                    return (
                      <option key={p.id} value={p.id}>
                        {p.name} {p.status !== "active" ? "(Inactive)" : ""}
                      </option>
                    );
                  }
                  return null;
                })}
              </select>

              <input
                type="date"
                name="date"
                id={"work-date-" + wt.id}
                aria-label={"Дата виконання: " + workDisplayName(wt, "робота")}
                title="Дата виконання цієї роботи"
                value={wt.date || ""}
                onChange={(e) => handleInputChange(e, wt.id)}
                className={styles.inputDate}
              />

              <input
                type="number"
                name="payment_amount"
                placeholder="0.00"
                value={wt.payment_amount || ""}
                onChange={(e) => handleInputChange(e, wt.id)}
                className={styles.inputAmount}
              />

              <div className={styles.actions}>
                <button
                  onClick={() => toggleNoteInput(wt.id)}
                  className={styles.actionBtn}
                  style={{ color: "#0dcaf0" }}
                  title="Додати/Редагувати інструкцію"
                >
                  <FaRegCommentDots />
                </button>
                <button
                  onClick={() => runOnce(wt.id, () => handleDuplicateWorkType(wt))}
                  className={styles.actionBtn}
                  style={{ color: "#6c757d" }}
                  title="Дублювати роботу"
                >
                  <FaCopy />
                </button>
                <button
                  onClick={() => runOnce(wt.id, () => handleUpdateWorkType(wt.id))}
                  className={styles.actionBtn}
                  style={{ color: "var(--color-primary)" }}
                  title="Зберегти"
                >
                  <FaSave />
                </button>
                <button
                  onClick={() => runOnce(wt.id, () => handleDeleteWorkType(wt.id))}
                  className={styles.actionBtn}
                  style={{ color: "#dc3545" }}
                  title="Видалити"
                >
                  <FaTrash />
                </button>
              </div>
            </div>

            {import.meta.env.VITE_ENABLE_CREW_ASSIGNMENTS === "true" ? (
              <CrewEditor work={wt} people={people} suggestedWorkDate={suggestedWorkDate} onSaved={refreshAfterSave}
                serviceAction={serviceAction} />
            ) : serviceAction && (
              <div className={styles.serviceRow}>{serviceAction}</div>
            )}

            {/* РЕДАГУВАННЯ ДВОХ ТИПІВ НОТАТОК */}
            {visibleNoteIds[wt.id] ? (
              <div
                className={styles.noteEditBox}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                  marginTop: "10px",
                }}
              >
                <div>
                  <label
                    style={{
                      fontSize: "0.85rem",
                      fontWeight: "bold",
                      color: "#666",
                    }}
                  >
                    Опис роботи / Інструкція (З ШІ або загальна):
                  </label>
                  <textarea
                    name="notes"
                    value={
                      wt.notes !== undefined && wt.notes !== null
                        ? wt.notes
                        : wt.line_notes || ""
                    }
                    onChange={(e) => handleInputChange(e, wt.id)}
                    placeholder="Введіть опис роботи..."
                    className={styles.noteTextarea}
                  />
                  {user?.id && before && before !== rawNote && canRemember({
                    category: "labor", scanName: name, scanNotes: workerTaskInstructions(before), notes: rawNote,
                  }) && (
                    <label>
                      <input type="checkbox" checked={teach[wt.id]?.after === rawNote && teach[wt.id]?.name === name}
                        onChange={event => {
                          const edit = event.target.checked ? { before, after: rawNote, name } : null;
                          setTeach(prev => ({ ...prev, [wt.id]: edit }));
                        }} />
                      Запам’ятати для сканів на 90 днів у цьому браузері. Без приватних даних.
                    </label>
                  )}
                  {translatedNote && translatedNote !== rawNote && (
                    <details>
                      <summary>Варіант для працівника</summary>
                      <p style={{ whiteSpace: "pre-wrap" }}>{translatedNote}</p>
                      <button type="button" onClick={() => handleInputChange({ target: { name: "notes", value: translatedNote } }, wt.id)}>
                        Підставити в опис
                      </button>
                    </details>
                  )}
                </div>
                <div>
                  <label
                    style={{
                      fontSize: "0.85rem",
                      fontWeight: "bold",
                      color: "#b02a48",
                    }}
                  >
                    Нотатка для працівника (Особиста):
                  </label>
                  <textarea
                    name="admin_note"
                    value={wt.admin_note || ""}
                    onChange={(e) => handleInputChange(e, wt.id)}
                    placeholder="Наприклад: 'Подзвони як закінчиш', 'Ключ під килимком'..."
                    className={styles.noteTextarea}
                    style={{ borderColor: "#b02a48" }}
                  />
                </div>
              </div>
            ) : translatedNote || wt.admin_note ? (
              <div
                className={styles.lineNotesBox}
                onClick={() => toggleNoteInput(wt.id)}
                title="Натисніть щоб редагувати"
                style={{
                  flexDirection: "column",
                  alignItems: "flex-start",
                  gap: "4px",
                }}
              >
                {translatedNote && (
                  <div
                    style={{
                      display: "flex",
                      gap: "8px",
                      alignItems: "flex-start",
                    }}
                  >
                    <FaInfoCircle className={styles.infoIcon} />
                    <span className={styles.notesText}>
                      {translatedNote}
                    </span>
                  </div>
                )}
                {wt.admin_note && (
                  <div
                    style={{
                      display: "flex",
                      gap: "8px",
                      alignItems: "flex-start",
                      marginTop: wt.notes || wt.line_notes ? "4px" : "0",
                    }}
                  >
                    <FaInfoCircle
                      className={styles.infoIcon}
                      style={{ color: "#b02a48" }}
                    />
                    <span
                      className={styles.notesText}
                      style={{ color: "#b02a48", fontWeight: "600" }}
                    >
                      Менеджер: {wt.admin_note}
                    </span>
                  </div>
                )}
              </div>
            ) : null}
          </div>
          );
        })}
      </div>

      <div
        className={styles.workTypeBlock}
        style={{
          borderStyle: "dashed",
          borderColor: "#cfa85c",
          backgroundColor: "#fcfcfc",
        }}
      >
        <div className={styles.addWorkTypeForm}>
          <SearchableSelect
            options={workTypeTemplates}
            customName={newWorkType.custom_name}
            onCustomName={customNamesAvailable ? name => setNewWorkType(current =>
              ({ ...current, custom_name: name, work_type_template_id: "" })) : undefined}
            value={newWorkType.work_type_template_id}
            placeholder="Введіть назву роботи..."
            onChange={val => setNewWorkType(current =>
              ({ ...current, work_type_template_id: val, custom_name: null }))}
          />

          <select
            name="person_id"
            value={newWorkType.person_id}
            onChange={handleNewInputChange}
            className={styles.selectWorker}
          >
            <option value="">Assign Worker</option>
            {people.map((p) => {
              if (p.status === "active") {
                return (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                );
              }
              return null;
            })}
          </select>

          <input
            type="date"
            name="date"
            title="Дата виконання цієї роботи"
            aria-label="Дата виконання нової роботи"
            value={newWorkType.date || ""}
            onChange={handleNewInputChange}
            className={styles.inputDate}
          />

          <input
            type="number"
            name="payment_amount"
            placeholder="Amount"
            value={newWorkType.payment_amount}
            onChange={handleNewInputChange}
            className={styles.inputAmount}
          />

          <button onClick={() => runOnce("add", handleAddWorkType)} className={styles.addButton}>
            <FaPlus /> Add
          </button>
        </div>
      </div>
    </div>
  );
};

export default WorkTypesManager;
