import ScanLearning from "../components/ScanLearning";
import Diagnostics from "../components/Diagnostics";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { FaArrowLeft, FaCamera, FaPaperPlane } from "react-icons/fa";
import { supabase } from "../supabaseClient";
import { useAuth } from "../contexts/AuthContext";
import styles from "./FeedbackPage.module.css";

async function preparePhoto(file) {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 15 * 1024 * 1024) {
    throw new Error("Виберіть JPG, PNG або WebP до 15 МБ.");
  }
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error("Не вдалося відкрити фото. Виберіть інше.");
  try {
    const canvas = document.createElement("canvas");
    for (const size of [1920, 1440, 1024, 768]) {
      const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const photo = canvas.toDataURL("image/jpeg", 0.85).split(",")[1];
      if (photo && photo.length <= 819200) return photo;
    }
    throw new Error("Виберіть менше фото.");
  } finally {
    bitmap.close();
  }
}

function Form() {
  const [message, setMessage] = useState("");
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const request = useRef(null);

  function edited() {
    request.current = null;
    setNotice("");
    setError("");
  }

  async function choosePhoto(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = "";
    edited();
    setBusy(true);
    try {
      setPhoto(await preparePhoto(file));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy || !message.trim()) return;
    setBusy(true);
    setError("");
    try {
      request.current ??= crypto.randomUUID();
      const { data, error } = await supabase.functions.invoke("admin-feedback", {
        body: { id: request.current, message: message.trim(), photo },
      });
      if (error?.context?.status === 429) {
        setError("Забагато звернень. Спробуйте через 10 хвилин.");
        return;
      }
      if (!data?.saved || error) throw new Error();
      setNotice(data.sms ? "Звернення надіслано." : "Звернення збережено. Відправлення SMS не підтверджено.");
      setMessage("");
      setPhoto(null);
      request.current = null;
    } catch {
      setError("Не вдалося підтвердити надсилання. Спробуйте ще раз.");
    } finally {
      setBusy(false);
    }
  }

  return <form onSubmit={submit} className={styles.card}>
    <label htmlFor="problem">Опишіть проблему</label>
    <textarea id="problem" placeholder="Що сталося і на якій сторінці?" rows={5} maxLength={2000}
      required disabled={busy} value={message} onChange={event => { edited(); setMessage(event.target.value); }} />
    {photo && <img src={"data:image/jpeg;base64," + photo} alt="Додане фото" />}
    <div className={styles.actions}>
      <label className={styles.upload}>
        <FaCamera /> {photo ? "Замінити фото" : "Додати фото (необов’язково)"}
        <input type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={choosePhoto} />
      </label>
      {photo && <button type="button" disabled={busy} onClick={() => { edited(); setPhoto(null); }}>Прибрати</button>}
    </div>
    <button className={styles.send} disabled={busy || !message.trim()}><FaPaperPlane /> Надіслати</button>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
  </form>;
}

function Entry({ item }) {
  const [photo, setPhoto] = useState(null);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function open() {
    if (photo) return setPhoto(null);
    setPending(true);
    setFailed(false);
    const { data, error } = await supabase.rpc("feedback_photo", { report_id: item.id });
    if (data && !error) setPhoto(data);
    else setFailed(true);
    setPending(false);
  }
  return <article className={styles.card}>
    <strong>{item.sender_email}</strong>
    <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString("uk-UA")}</time>
    <p>{item.message}</p>
    {item.has_photo && <button onClick={open} disabled={pending}>{photo ? "Сховати фото" : "Відкрити фото"}</button>}
    {failed && <p role="alert">Фото недоступне. Спробуйте ще раз.</p>}
    {photo && <img src={"data:image/jpeg;base64," + photo} alt="Фото до звернення" />}
  </article>;
}

function Inbox() {
  const [page, setPage] = useState(0);
  const [revision, refresh] = useState(0);
  const [items, setItems] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setItems(null);
    setError("");
    supabase.rpc("feedback_inbox", { page_number: page }).then(({ data, error }) => {
      if (!active) return;
      if (error) setError(error.code === "42501" ? "Ця сторінка приватна." : "Не вдалося завантажити звернення.");
      else setItems(data);
    });
    return () => { active = false; };
  }, [page, revision]);
  return <>
    <div className={styles.actions}>
      <button onClick={() => { setPage(0); refresh(n => n + 1); }}>Оновити</button>
      {page > 0 && <button onClick={() => setPage(page - 1)}>Новіші</button>}
      {items?.length > 20 && <button onClick={() => setPage(page + 1)}>Старіші</button>}
    </div>
    {error ? <p role="alert">{error}</p> : !items ? <p>Завантаження…</p> :
      items.length === 0 ? <p>Звернень поки немає.</p> :
        items.slice(0, 20).map(item => <Entry key={item.id} item={item} />)}
  </>;
}

function PrivatePage() {
  const [tab, setTab] = useState("inbox");
  return <>
    <nav className={styles.actions} aria-label="Приватний розділ">
      {Object.entries({ inbox: "Звернення", errors: "Помилки", scans: "AI-скани", learning: "Навчання" }).map(([key, title]) =>
        <button key={key} aria-pressed={key === tab} onClick={() => setTab(key)}>{title}</button>)}
    </nav>
    {tab === "inbox" ? <Inbox /> : tab === "learning" ? <ScanLearning /> : <Diagnostics key={tab} scans={tab === "scans"} />}
  </>;
}

export default function FeedbackPage({ inbox = false }) {
  const { user } = useAuth();
  return <div className={styles.page}>
    <Link to="/admin"><FaArrowLeft /> Адмінпанель</Link>
    <h1>{inbox ? "Вхідні звернення" : "Повідомити про проблему"}</h1>
    {inbox ? <PrivatePage key={user.id} /> : <Form key={user.id} />}
  </div>;
}
