import { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import { FaUser, FaPhone, FaSyncAlt, FaEye } from "react-icons/fa";
import { MdOutlineChevronRight } from "react-icons/md";
import styles from "./PeopleList.module.css";

const PeopleList = ({
  people,
  isEditing,
  onToggleStatus,
  onUpdatePersonName,
  onUpdatePersonPhone,
}) => {
  const [editedNames, setEditedNames] = useState({});
  const [editedPhones, setEditedPhones] = useState({});

  useEffect(() => {
    const namesMap = {};
    const phonesMap = {};
    people.forEach((person) => {
      namesMap[person.id] = person.name;
      phonesMap[person.id] = person.phone || "";
    });
    setEditedNames(namesMap);
    setEditedPhones(phonesMap);
  }, [people]);

  const handleNameChange = useCallback((id, value) => {
    setEditedNames((prev) => ({ ...prev, [id]: value }));
  }, []);

  const handlePhoneChange = useCallback((id, value) => {
    setEditedPhones((prev) => ({ ...prev, [id]: value }));
  }, []);

  const handleNameSave = useCallback(
    (id) => {
      const originalPerson = people.find((p) => p.id === id);
      if (
        originalPerson &&
        originalPerson.name !== editedNames[id].trim() &&
        editedNames[id].trim() !== ""
      ) {
        onUpdatePersonName(id, editedNames[id].trim());
      } else {
        setEditedNames((prev) => ({ ...prev, [id]: originalPerson.name }));
      }
    },
    [people, editedNames, onUpdatePersonName],
  );

  const handlePhoneSave = useCallback(
    (id) => {
      const originalPerson = people.find((p) => p.id === id);
      if (originalPerson && originalPerson.phone !== editedPhones[id].trim()) {
        onUpdatePersonPhone(id, editedPhones[id].trim());
      }
    },
    [people, editedPhones, onUpdatePersonPhone],
  );

  return (
    <div className={styles.peopleListContainer}>
      <div className={styles.cardsList}>
        {people.length > 0 ? (
          people.map((person) => (
            <div
              key={person.id}
              className={`${styles.card} ${isEditing ? styles.editing : ""}`}
            >
              {isEditing ? (
                <div className={styles.editForm}>
                  <input
                    type="text"
                    value={editedNames[person.id] || ""}
                    className={styles.editInput}
                    onChange={(e) =>
                      handleNameChange(person.id, e.target.value)
                    }
                    onBlur={() => handleNameSave(person.id)}
                    aria-label="Name"
                    placeholder="Name"
                  />
                  <input
                    type="tel"
                    value={editedPhones[person.id] || ""}
                    className={styles.editInput}
                    onChange={(e) =>
                      handlePhoneChange(person.id, e.target.value)
                    }
                    onBlur={() => handlePhoneSave(person.id)}
                    aria-label="Phone number"
                    placeholder="Phone number"
                  />
                  <button
                    className={styles.toggleStatusButton}
                    type="button"
                    onClick={() => onToggleStatus(person.id, person.status)}
                  >
                    <FaSyncAlt />{" "}
                    {person.status === "active"
                      ? "Set Inactive"
                      : "Set Active"}
                  </button>
                </div>
              ) : (
                <>
                  <Link to={`/person/${person.id}`} className={styles.profileLink}>
                    <span className={styles.iconGold}><FaUser aria-hidden="true" /></span>
                    <span className={styles.personDetails}>
                      <strong className={styles.cardTitle}>{person.name}</strong>
                      {person.phone && (
                        <span className={styles.cardSubtitle}>
                          <FaPhone aria-hidden="true" />
                          {person.phone}
                        </span>
                      )}
                    </span>
                    <MdOutlineChevronRight className={styles.chevronIcon} aria-hidden="true" />
                  </Link>
                  <div className={styles.headerBadges}>
                    <span className={`${styles.statusBadge} ${person.status === "active" ? styles.active : styles.inactive}`}>
                      {person.status}
                    </span>
                    <Link
                      to={`/worker-view/${person.id}`}
                      className={styles.viewAsButton}
                      aria-label={`Кабінет: ${person.name}`}
                    >
                      <FaEye aria-hidden="true" /> Кабінет
                    </Link>
                  </div>
                </>
              )}
            </div>
          ))
        ) : (
          <div className={styles.noItemsMessage}>
            No people available in this list
          </div>
        )}
      </div>
    </div>
  );
};

export default PeopleList;
