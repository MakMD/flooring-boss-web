import { withWorkTypeArchive } from "../../utils/workTypeArchive.js";
import { useState, useEffect, useCallback } from "react";
import { supabase } from "../../supabaseClient";
import toast from "react-hot-toast";
import styles from "./AdminListManager.module.css";
import commonStyles from "../../styles/common.module.css";
import { FaPlus, FaTrash } from "react-icons/fa";

const AdminListManager = ({ tableName, itemName }) => {
  const isWorkTypes = tableName === "work_type_templates";
  const [archiveSupported, setArchiveSupported] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [items, setItems] = useState([]);
  const [newItemName, setNewItemName] = useState("");
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    const query = (supported) => supabase.from(tableName)
      .select(supported ? "id, name, is_archived" : "id, name")
      .order("name", { ascending: true });
    const { data, error, archiveSupported: supported } = isWorkTypes
      ? await withWorkTypeArchive(supabase, query)
      : await query(false);
    setArchiveSupported(Boolean(supported) && !error);
    if (!supported) setShowArchived(false);

    if (error) {
      toast.error(`Failed to fetch ${itemName}s.`);
      console.error(error);
    } else {
      setItems(data ?? []);
    }
    setLoading(false);
  }, [tableName, itemName, isWorkTypes]);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const handleAddItem = async (event) => {
    event.preventDefault();
    if (adding) return;
    if (newItemName.trim() === "") {
      toast.error("Name cannot be empty.");
      return;
    }
    setAdding(true);
    try {
      const { error } = await supabase
        .from(tableName)
        .insert({ name: newItemName.trim() });

      if (error) {
        toast.error(`Failed to add ${itemName}: ${error.message}`);
      } else {
        toast.success(
          `${itemName.charAt(0).toUpperCase() + itemName.slice(1)} added!`,
        );
        setNewItemName("");
        fetchItems();
      }
    } finally {
      setAdding(false);
    }
  };

  const handleDeleteItem = async (id) => {
    if (!window.confirm(`Are you sure you want to delete this ${itemName}?`))
      return;

    const { error } = await supabase.from(tableName).delete().eq("id", id);

    if (error) {
      toast.error(`Failed to delete ${itemName}: ${error.message}`);
    } else {
      toast.success(
        `${itemName.charAt(0).toUpperCase() + itemName.slice(1)} deleted.`,
      );
      fetchItems();
    }
  };

  const changeArchiveStatus = async (item) => {
    const archived = !item.is_archived;
    if (archived && !window.confirm("Archive this work type? Existing jobs will keep it.")) return;

    const { data, error } = await supabase.from("work_type_templates")
      .update({ is_archived: archived }).eq("id", item.id)
      .select("id, is_archived").maybeSingle();
    if (error || !data) {
      toast.error(archived ? "Failed to archive this work type." : "Failed to restore this work type.");
      return;
    }

    setItems(current => current.map(row => row.id === data.id ? { ...row, ...data } : row));
    toast.success(archived ? "Work type archived." : "Work type restored.");
  };

  const visibleItems = isWorkTypes
    ? items.filter(item => Boolean(item.is_archived) === showArchived)
    : items;

  return (
    <div className={styles.container}>
      {isWorkTypes && !archiveSupported && !loading && <p>Archiving is unavailable until the database is updated.</p>}
      {isWorkTypes && archiveSupported && <button type="button" className={commonStyles.buttonSecondary}
        aria-pressed={showArchived} onClick={() => setShowArchived(value => !value)}>
        {showArchived ? "Show active work types" : "Show archived work types"}
      </button>}
      {(!isWorkTypes || !showArchived) && <form className={styles.addForm} onSubmit={handleAddItem}>
        <input
          type="text"
          value={newItemName}
          onChange={(e) => setNewItemName(e.target.value)}
          aria-label={`Name for new ${itemName}`}
          placeholder={`Add new ${itemName}…`}
          className={styles.inputField}
        />
        <button type="submit" className={styles.addButton} disabled={adding}>
          <FaPlus aria-hidden="true" /> Add
        </button>
      </form>}

      {loading ? (
        <p className={styles.loadingText} role="status">Loading…</p>
      ) : (
        <ul className={styles.list}>
          {visibleItems.map((item) => (
            <li key={item.id} className={styles.listItem}>
              <span className={styles.itemName}>{item.name}</span>
              <button
                type="button"
                disabled={isWorkTypes && !archiveSupported}
                onClick={() => isWorkTypes ? changeArchiveStatus(item) : handleDeleteItem(item.id)}
                className={`${styles.itemAction} ${!isWorkTypes ? styles.deleteAction : ""}`}
                aria-label={`${isWorkTypes ? (showArchived ? "Restore" : "Archive") : "Delete"} ${item.name}`}
              >
                {isWorkTypes ? (showArchived ? "Restore" : "Archive") : <FaTrash aria-hidden="true" />}
              </button>
            </li>
          ))}
          {visibleItems.length === 0 && (
            <li className={styles.emptyState}>No items found.</li>
          )}
        </ul>
      )}
    </div>
  );
};

export default AdminListManager;
