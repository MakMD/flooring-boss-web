import { useEffect, useId, useRef, useState } from "react";
import toast from "react-hot-toast";
import { supabase } from "../../supabaseClient";
import styles from "./WorkTypesManager.module.css";

async function notifyServiceWorker(serviceId) {
  const unconfirmed = "Не вдалося підтвердити результат SMS.";
  try {
    const { data, error } = await supabase.functions.invoke("send-whatsapp-notification", {
      body: { serviceId },
    });

    if (error) return toast.error(unconfirmed);
    if (data?.status === "accepted") return toast.success("Twilio прийняв SMS до відправлення.");

    const messages = {
      past: "SMS пропущено, бо дата сервісу вже минула.",
      missing_phone: "SMS не відправлено. У працівника немає номера телефону.",
      unavailable: "SMS не відправлено. Перевірте сервіс і виконавця.",
      already_attempted: "Для цього сервісу вже була спроба відправлення SMS.",
      rejected: "Twilio відхилив SMS.",
    };
    toast.error(messages[data?.status] || unconfirmed);
  } catch {
    toast.error(unconfirmed);
  }
}

export default function CreateServiceDialog({ workId, workName, address, people, available, onClose, onCreated }) {
  const titleId = useId();
  const dialog = useRef(null);
  const requestId = useRef(null);
  const submitting = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    dialog.current.showModal();
  }, []);

  async function submit(event) {
    event.preventDefault();
    if (!available || submitting.current) return;
    const fields = new FormData(event.currentTarget);
    submitting.current = true;
    setPending(true);
    setError("");
    let serviceId;
    try {
      requestId.current ??= crypto.randomUUID();
      const result = await supabase.rpc("create_service_from_work", {
        p_source_work_id: workId,
        p_person_id: fields.get("worker"),
        p_service_date: fields.get("date"),
        p_service_time: fields.get("time"),
        p_notes: fields.get("notes"),
        p_request_id: requestId.current,
      });
      if (result.error || !result.data) {
        setError(result.error?.code === "PGRST202"
          ? "Створення сервісу ще недоступне. Оновіть сторінку після встановлення міграції."
          : result.error?.message || "Не вдалося підтвердити створення. Повторіть з тими самими даними.");
        return;
      }
      serviceId = result.data;
      if (fields.has("sendSms")) await notifyServiceWorker(serviceId);
    } catch {
      setError("Не вдалося підтвердити створення. Повторіть з тими самими даними.");
      return;
    } finally {
      submitting.current = false;
      setPending(false);
    }
    onCreated(serviceId);
  }

  const activePeople = people.filter(person => person.status === "active");

  return (
    <dialog ref={dialog} className={styles.serviceDialog} aria-labelledby={titleId}
      onCancel={event => { event.preventDefault(); if (!submitting.current) onClose(); }}>
      <h3 id={titleId}>Створити сервіс</h3>
      <p className={styles.serviceSource}><strong>{workName}</strong><br />{address}</p>
      <form onSubmit={submit}>
        {!available && <p role="status" className={styles.serviceAvailability}>
          Форму можна переглянути. Збереження стане доступним після оновлення бази даних.
        </p>}
        <fieldset disabled={pending || !available}>
          <label>Працівник
            <select name="worker" required defaultValue="">
              <option value="" disabled>{activePeople.length ? "Виберіть працівника" : "Немає активних працівників"}</option>
              {activePeople.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
            </select>
          </label>
          <div className={styles.serviceDateTime}>
            <label>Дата<input name="date" type="date" required /></label>
            <label>Час<input name="time" type="time" required /></label>
          </div>
          <label>Інструкція для працівника<textarea name="notes" maxLength={2000} rows={3} /></label>
          <label className={styles.serviceSmsOption}>
            <input type="checkbox" name="sendSms" defaultChecked /> Повідомити працівника SMS
          </label>
        </fieldset>
        {error && <p role="alert" className={styles.serviceError}>{error}</p>}
        <div className={styles.serviceActions}>
          <button type="button" onClick={onClose} disabled={pending}>Скасувати</button>
          <button type="submit" className={styles.addButton} disabled={pending || !available || !activePeople.length}>
            {pending ? "Зберігаємо…" : "Створити сервіс"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
