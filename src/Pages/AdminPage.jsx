import { Link } from "react-router-dom";
import { useAuth } from "../contexts/AuthContext";
import { supabase } from "../supabaseClient";
import feedback from "./FeedbackPage.module.css";
import { useEffect, useState } from "react";
import AdminListManager from "../components/AdminListManager/AdminListManager";
import CompanyRulesEditor from "../components/CompanyRulesEditor";
import styles from "./AdminPage.module.css";
import {
  FaStore,
  FaHardHat,
  FaPaintRoller,
  FaClipboardList,
  FaBox,
  FaBookOpen,
  FaTimes,
} from "react-icons/fa";
import { MdKeyboardArrowDown } from "react-icons/md";

const SECTIONS = [
  { id: "company-rules", title: "Company Rules", icon: FaBookOpen },
  {
    id: "builders",
    title: "Builders",
    icon: FaHardHat,
    tableName: "builders",
    itemName: "builder",
  },
  {
    id: "stores",
    title: "Stores",
    icon: FaStore,
    tableName: "stores",
    itemName: "store",
  },
  {
    id: "materials",
    title: "Materials",
    icon: FaPaintRoller,
    tableName: "materials",
    itemName: "material",
  },
  {
    id: "workTypes",
    title: "Work Types",
    icon: FaClipboardList,
    tableName: "work_type_templates",
    itemName: "work type",
  },
  {
    id: "products",
    title: "Products",
    icon: FaBox,
    tableName: "products",
    itemName: "product",
  },
];

function AdminSection({ id, title, icon: Icon, expanded, opened, onToggle, children }) {
  const panelId = `admin-section-${id}`;
  const triggerId = `${panelId}-trigger`;
  const closePanel = () => {
    onToggle(id);
    document.getElementById(triggerId)?.focus();
  };

  return (
    <>
      <h2 className={styles.sectionTitle}>
        <button id={triggerId} type="button" className={styles.cardHeader} aria-expanded={expanded}
          aria-controls={panelId} onClick={() => onToggle(id)}>
          <span className={styles.cardIcon}><Icon aria-hidden="true" /></span>
          <span>{title}</span>
          <MdKeyboardArrowDown className={styles.chevron} aria-hidden="true" />
        </button>
      </h2>
      <section id={panelId} className={styles.sectionPanel} hidden={!expanded}
        aria-labelledby={`${panelId}-title`}>
        <header className={styles.panelHeader}>
          <h3 id={`${panelId}-title`}>{title}</h3>
          <button type="button" className={styles.closePanel} onClick={closePanel} aria-label={`Close ${title}`}>
            <FaTimes aria-hidden="true" />
          </button>
        </header>
        <div className={styles.cardContent}>{opened && children}</div>
      </section>
    </>
  );
}

const AdminPage = () => {
  const { user } = useAuth();
  const [recipient, setRecipient] = useState(null);
  useEffect(() => {
    let active = true;
    supabase.rpc("is_feedback_recipient").then(({ data }) => {
      if (active && data === true) setRecipient(user.id);
    });
    return () => { active = false; };
  }, [user.id]);
  const [selection, setSelection] = useState({ id: null, opened: new Set() });
  const toggleSection = (id) => setSelection(previous => ({
    id: previous.id === id ? null : id,
    opened: previous.opened.has(id) ? previous.opened : new Set(previous.opened).add(id),
  }));

  return (
    <div className={styles.pageContainer}>
      <div className={styles.layout}>
        <header className={styles.header}>
          <h1 className={styles.pageTitle}>Admin Panel</h1>
          <div className={feedback.actions}>
            <Link to="/admin/report">Повідомити про проблему</Link>
            {recipient === user.id && <Link to="/admin/feedback">Вхідні звернення</Link>}
          </div>
        </header>

        <div className={styles.managersList} role="group" aria-label="Admin sections"
          data-open={Boolean(selection.id)} style={{ "--admin-short-rows": SECTIONS.length - 1 }}>
          {SECTIONS.map(({ id, title, icon, tableName, itemName }) => (
            <AdminSection key={id} id={id} title={title} icon={icon} onToggle={toggleSection}
              expanded={selection.id === id} opened={selection.opened.has(id)}>
              {tableName ? <AdminListManager tableName={tableName} itemName={itemName} /> : <CompanyRulesEditor />}
            </AdminSection>
          ))}
        </div>
      </div>
    </div>
  );
};

export default AdminPage;
