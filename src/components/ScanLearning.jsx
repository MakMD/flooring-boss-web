import { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import styles from "../Pages/FeedbackPage.module.css";

const filters = { pending: "Пропозиції", active: "Увімкнені", disabled: "Вимкнені" };

export default function ScanLearning() {
  const [state, setState] = useState("pending");
  const [page, setPage] = useState(0);
  const [items, setItems] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let live = true;
    async function load() {
      try {
        const { data, error } = await supabase.rpc("scan_name_inbox", { filter_state: state, page_number: page });
        if (!live) return;
        if (error) throw error;
        if (!data.length && page) setPage(page - 1);
        else setItems(data);
      } catch {
        if (live) setItems(false);
      }
    }
    load();
    return () => { live = false; };
  }, [state, page, revision]);

  function change(filter, number) {
    setItems(null);
    setNotice("");
    setState(filter);
    setPage(number);
    setRevision(n => n + 1);
  }

  async function review(item, approve) {
    setBusy(true);
    try {
      const { error } = await supabase.rpc("review_scan_name", {
        example_id: item.id, approve, expected_change: item.changed_at,
      });
      if (error) throw error;
      setNotice(approve ? "Назву підтверджено для наступних сканів." : "Ця пропозиція не застосовуватиметься.");
    } catch {
      setNotice("Не вдалося підтвердити зміну. Перевірте оновлений список.");
    } finally {
      setItems(null);
      setRevision(n => n + 1);
      setBusy(false);
    }
  }

  return <>
    <p>Виправте назву роботи під час сканування й позначте «Запропонувати цю назву». Після збереження проєкту пропозиція з’явиться тут.</p>
    <div className={styles.actions}>
      {Object.entries(filters).map(([key, label]) =>
        <button key={key} disabled={busy} aria-pressed={key === state} onClick={() => change(key, 0)}>{label}</button>)}
    </div>
    <div role="status">{notice}</div>
    {items === false ? <p>Не вдалося завантажити правила. <button onClick={() => change(state, page)}>Повторити</button></p>
      : !items ? <p>Завантаження…</p> : !items.length ? <p>Поки немає записів.</p> :
        items.slice(0, 20).map(item => <article key={item.id} className={styles.card}>
          <small>{item.source_title}</small>
          <strong>{item.replacement}</strong>
          {state !== "active" && item.current_title && <p>Замінить чинну назву «{item.current_title}»</p>}
          <div className={styles.actions}>
            {state !== "active" && <button disabled={busy} onClick={() => review(item, true)}>
              {item.current_title ? "Замінити назву" : state === "pending" ? "Підтвердити" : "Увімкнути"}
            </button>}
            {state !== "disabled" && <button disabled={busy} onClick={() => review(item, false)}>
              {state === "active" ? "Вимкнути" : "Відхилити"}
            </button>}
          </div>
        </article>)}
    <div className={styles.actions}>
      {page > 0 && <button disabled={busy} onClick={() => change(state, page - 1)}>Новіші</button>}
      {items?.length > 20 && <button disabled={busy} onClick={() => change(state, page + 1)}>Старіші</button>}
    </div>
  </>;
}
