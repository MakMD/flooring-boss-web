import { Link } from "react-router-dom";
import { useEffect, useState } from "react";
import { supabase } from "../supabaseClient";
import styles from "../Pages/FeedbackPage.module.css";

const titles = {
  error: "Помилка", review: "Звірити з оригіналом", scan: "Розпізнано", failed: "Скан не вдався",
  saved: "Проєкт збережено", save_failed: "Помилка збереження",
};
const labels = {
  HEADER_CONFLICT: "Не збігаються заголовки сторінок", TOTAL_NOT_CHECKABLE: "Недостатньо даних для звірки підсумку",
  TRANSLATION_UNIT_SF: "Звірити квадратні фути", TRANSLATION_UNIT_FT: "Звірити довжину у футах",
  HEADER_ADDRESS: "Адреса", HEADER_STORE: "Магазин", HEADER_BUILDER: "Білдер", HEADER_NUMBER: "Номер наряду",
  OFFLINE: "Браузер без мережі", NO_RESPONSE: "Немає відповіді сервера", PRELOAD: "Збій завантаження модуля",
  STYLESHEET: "Стилі", MODULEPRELOAD: "Модуль сторінки",
  API: "Запит", RESOURCE: "Ресурс", JS: "JavaScript", PROMISE: "Необроблена помилка", REACT: "Інтерфейс",
  PREPARE: "Не вдалося підготувати файл", SCAN_API: "Запит до сканера", NORMALIZE: "Обробка результату",
  CHECK_SOURCE: "Перевірити джерело", SAVE: "Збереження проєкту", TRANSLATION: "Непевний переклад",
  BUILDER: "Білдера не знайдено", STORE: "Магазин не знайдено", NOTES: "Нотатки без однозначної роботи",
  WORK_NAME: "Уточнити назву роботи", LABOR_TOTAL_MISMATCH: "Суми робіт не збігаються",
  LINE_MATH_MISMATCH: "Розбіжність у розрахунку рядка", UNKNOWN_CATEGORY: "Невідома категорія",
  MISSING_LABOR_TOTAL: "Немає підсумку робіт", UNCONFIRMED_PAGE_IDENTITY: "Не підтверджено номер наряду",
  MISSING_PAGES: "Бракує сторінок", MULTIPLE_ORDERS: "Різні наряди", UNKNOWN_UNIT: "Невідома одиниця",
  AMBIGUOUS_DATE: "Неоднозначна дата", MISSING_INSTALL_DATE: "Немає дати монтажу",
  VERIFICATION_DISAGREEMENT: "Повторна перевірка дала інший результат", MODEL_TIMEOUT: "ШІ не відповів вчасно",
  SEMANTIC_failed: "Збій аналізу документа", SEMANTIC_size_limit: "Ліміт розміру для аналізу",
  SEMANTIC_deadline: "Брак часу для аналізу", FORM_floor_show: "Floor Show", FORM_touchtone: "TouchTone",
  FORM_installation_costs: "Installation Costs", FORM_unknown: "Невідомий шаблон",
  VERIFY_disagreed: "Повторне розпізнавання не збігається", VERIFY_failed: "Повторна перевірка не вдалася",
  VERIFY_skipped_deadline: "Брак часу на перевірку", INCOMPLETE_LABOR_ROW: "Неповний рядок роботи",
  MISSING_TRANSLATION: "Немає перекладу", MISSING_ROW_EVIDENCE: "Бракує підтвердження рядка",
  UNKNOWN_TEMPLATE: "Невідомий формат наряду", INVALID_INSTRUCTION_LINK: "Немає відповідного рядка для інструкції",
  EDIT_renamed: "Зміна назви", EDIT_notes: "Правка інструкцій", EDIT_selection: "Зміна вибору робіт",
  EDIT_amount: "Редагування суми рядка", EDIT_planned_sqft: "Зміна площі", EDIT_date: "Зміна дати",
  EDIT_ai_translation: "Зміна перекладу", EDIT_work_order_number: "Зміна номера наряду",
  EDIT_total_amount: "Зміна підсумку", EDIT_address: "Зміна адреси", EDIT_builder_id: "Зміна білдера",
  EDIT_store_id: "Зміна магазину",
};
const units = {
  status: "HTTP", width: "Ширина екрана", line: "Рядок коду", column: "Колонка", pages: "Сторінок",
  page: "Сторінка", issueRow: "Рядок документа", editedRow: "Перший змінений рядок форми",
  ms: "Час, мс", hints: "Сторінок із текстом", attempts: "Запитів ШІ", labor: "Робіт",
  materials: "Матеріалів", unresolved: "Неясних нотаток", unknown: "Невідомих рядків",
  renamed: "Перейменовано", selection: "Змін вибору", amount: "Правок суми", notes: "Правок нотаток",
  selected: "Вибрано робіт",
};
const label = tag => Object.hasOwn(labels, tag) ? labels[tag] : tag;

export default function Diagnostics({ scans }) {
  const [attention, setAttention] = useState(false);
  const [history, setHistory] = useState([]);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    supabase.rpc("read_diagnostics", {
      scans, before_seq: history.at(-1) ?? null, attention,
    }).then(result => {
      if (!active) return;
      if (result.error) setError(result.error.code === "42501" ? "Немає доступу." : "Журнал недоступний.");
      else setData(result.data);
    });
    return () => { active = false; };
  }, [scans, attention, history, revision]);

  const totals = data?.counts ?? {};
  return <>
    <div className={styles.actions}>
      <button onClick={() => { setHistory([]); setRevision(n => n + 1); }}>Оновити</button>
      {scans && <button aria-pressed={attention} onClick={() => {
        setAttention(!attention);
        setHistory([]);
      }}>Тільки проблеми й правки</button>}
    </div>
    {error ? <p role="alert">{error}</p> : !data ? <p>Завантаження…</p> : <>
      <section className={styles.card}>
        <strong>Останні 30 днів</strong>
        {scans ? <>
          <p>Сканувань · {(totals.scan || 0) + (totals.review || 0) + (totals.failed || 0)}
            {" · "}Потребували звірки · {totals.review || 0} · Невдалі · {totals.failed || 0}</p>
          {data.frequent.length > 0 && <div>Найчастіші причини та правки
            <ol>{data.frequent.map(({label: tag, n}) => <li key={tag}>{label(tag)} · {n}</li>)}</ol>
          </div>}
          <small>Однаковий код позначає той самий скан. Ручна правка не завжди означає помилку ШІ.</small>
        </> : <p>Записів · {totals.error || 0}. Однакові помилки протягом 30 секунд об’єднуються.</p>}
      </section>
      {!data.items.length && <p>Записів немає.</p>}
      {data.items.slice(0, 30).map(item => <article key={item.seq} className={styles.card}>
        <strong>{titles[item.kind]} {item.scan_id && " · #" + item.scan_id.slice(0, 8)}</strong>
        <time dateTime={item.occurred_at}>{new Date(item.occurred_at).toLocaleString("uk-UA")} · /{item.route}</time>
        {item.tags.length > 0 && <p>{item.tags.map(label).join(" · ")}</p>}
        <small>{Object.entries(item.metrics).map(([key, n]) => key === "status" && n === 0 ? "Без HTTP-відповіді" : units[key] + " " + n).join(" · ")}</small>
        {item.project_id && <Link to={"/address/" + item.project_id}>Звірити зі збереженим проєктом →</Link>}
      </article>)}
      <div className={styles.actions}>
        {history.length > 0 && <button onClick={() => setHistory(history.slice(0, -1))}>Новіші</button>}
        {data.items.length > 30 && <button onClick={() => setHistory([...history, data.items[29].seq])}>Старіші</button>}
      </div>
    </>}
  </>;
}
