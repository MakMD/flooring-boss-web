import { useState, useEffect, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../supabaseClient";
import PeopleList from "../PeopleList/PeopleList";
import SkeletonLoader from "../SkeletonLoader/SkeletonLoader";
import EmptyState from "../EmptyState/EmptyState";
import { FaPlus, FaUsersSlash, FaEdit, FaCheck, FaTimes, FaSearch } from "react-icons/fa";
import styles from "./PeopleSection.module.css";
import commonStyles from "../../styles/common.module.css";
import toast from "react-hot-toast";

const PeopleSection = () => {
  const [people, setPeople] = useState([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const [isEditing, setIsEditing] = useState(false);
  const [isAdding, setIsAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [search, setSearch] = useState("");
  const [addLoading, setAddLoading] = useState(false);
  const navigate = useNavigate();

  const fetchPeople = useCallback(async () => {
    setIsLoading(true);
    setLoadFailed(false);
    try {
      const { data, error } = await supabase
        .from("people")
        .select("*")
        .order("name", { ascending: true });

      if (error) throw error;

      if (!Array.isArray(data)) throw new Error("Unexpected people list");
      const safeData = data.filter(person => person?.id != null);
      const peopleWithStatus = safeData.map((person) => ({
        ...person,
        name: String(person.name ?? ""),
        phone: String(person.phone ?? ""),
        status: person.status || "active",
      }));
      setPeople(peopleWithStatus);
    } catch (error) {
      console.error("Помилка завантаження працівників:", error.message);
      setLoadFailed(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPeople();
  }, [fetchPeople]);

  const handleCreatePerson = async () => {
    if (newName.trim() === "") return;
    setAddLoading(true);
    const newPersonData = { name: newName.trim(), status: "active" };
    const { error } = await supabase.from("people").insert([newPersonData]);

    if (error) {
      toast.error("Error creating person.");
    } else {
      setNewName("");
      setIsAdding(false);
      fetchPeople();
    }
    setAddLoading(false);
  };

  const handleToggleStatus = async (personId, currentStatus) => {
    const newStatus = currentStatus === "active" ? "inactive" : "active";
    const { error } = await supabase
      .from("people")
      .update({ status: newStatus })
      .eq("id", personId);

    if (error) toast.error("Error updating status.");
    else fetchPeople();
  };

  const handleUpdatePersonName = async (personId, newName) => {
    const { error } = await supabase
      .from("people")
      .update({ name: newName })
      .eq("id", personId);

    if (error) toast.error("Error updating name.");
    else fetchPeople();
  };

  const handleUpdatePersonPhone = async (personId, newPhone) => {
    const { error } = await supabase
      .from("people")
      .update({ phone: newPhone.trim() })
      .eq("id", personId);

    if (error) {
      toast.error("Error updating phone number.");
    } else {
      toast.success("Phone number updated!");
      fetchPeople();
    }
  };

  const activePeople = useMemo(() => people.filter(person => person.status === "active"), [people]);
  const visiblePeople = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    if (!query) return activePeople;
    const phoneQuery = /^[+()\d.\s-]+$/.test(query) ? query.replace(/\D/g, "") : "";
    return activePeople.filter(person =>
      person.name?.toLocaleLowerCase().includes(query) ||
      (phoneQuery && person.phone?.replace(/\D/g, "").includes(phoneQuery))
    );
  }, [activePeople, search]);

  return (
    <div className={styles.pageContainer}>
      <div className={styles.mobileLayout}>
        <div className={styles.header}>
          <h1 className={styles.pageTitle}>People</h1>
          <div className={styles.controls}>
            <button
              onClick={() => setIsAdding(!isAdding)}
              className={commonStyles.buttonPrimary}
            >
              {isAdding ? <FaTimes /> : <FaPlus />} {isAdding ? "Close" : "New"}
            </button>
            <button
              onClick={() => navigate("/inactive-workers")}
              className={commonStyles.buttonSecondary}
            >
              <FaUsersSlash /> Inactive
            </button>
            <button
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

        {isAdding && (
          <div className={styles.createPersonForm}>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Enter person name..."
              className={styles.inputField}
              disabled={addLoading}
            />
            <button
              onClick={handleCreatePerson}
              className={commonStyles.buttonPrimary}
              disabled={addLoading}
            >
              {addLoading ? "Creating..." : "Create"}
            </button>
          </div>
        )}

        <div className={styles.content}>
          {isLoading ? (
            <div style={{ padding: "20px" }}>
              <SkeletonLoader count={6} />
            </div>
          ) : loadFailed ? (
            <div role="alert">
              <p>Не вдалося завантажити список працівників.</p>
              <button type="button" className={commonStyles.buttonSecondary} onClick={fetchPeople}>
                Спробувати ще раз
              </button>
            </div>
          ) : activePeople.length > 0 ? (
            <>
              <div className={styles.listToolbar}>
                <h2>Active workers <span aria-label={`${activePeople.length} active workers`}>{activePeople.length}</span></h2>
                <label className={styles.searchField}>
                  <FaSearch aria-hidden="true" />
                  <input type="search" value={search} onChange={event => setSearch(event.target.value)}
                    aria-label="Search by name or phone" placeholder="Search by name or phone" />
                </label>
              </div>
              {visiblePeople.length ? (
                <PeopleList
                  people={visiblePeople}
                  isEditing={isEditing}
                  onToggleStatus={handleToggleStatus}
                  onUpdatePersonName={handleUpdatePersonName}
                  onUpdatePersonPhone={handleUpdatePersonPhone}
                />
              ) : (
                <EmptyState message="No workers match your search.">
                  <button type="button" className={commonStyles.buttonSecondary} onClick={() => setSearch("")}>Clear search</button>
                </EmptyState>
              )}
            </>
          ) : (
            <EmptyState message="No active workers found. Add one to get started!">
              <button
                onClick={() => setIsAdding(true)}
                className={commonStyles.buttonSuccess}
              >
                <FaPlus /> Add First Worker
              </button>
            </EmptyState>
          )}
        </div>
      </div>
    </div>
  );
};

export default PeopleSection;
