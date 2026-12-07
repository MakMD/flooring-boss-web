import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { supabase } from "../supabaseClient";
import { FaStore } from "react-icons/fa";
import { MdOutlineChevronRight } from "react-icons/md";
import SkeletonLoader from "../components/SkeletonLoader/SkeletonLoader";
import EmptyState from "../components/EmptyState/EmptyState";
import styles from "./StoreInvoicesListPage.module.css";
import toast from "react-hot-toast";

const StoreInvoicesListPage = () => {
  const [stores, setStores] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchStores = async () => {
      setLoading(true);
      const { data, error } = await supabase
        .from("stores")
        .select("id, name")
        .order("name", { ascending: true });

      if (error) {
        toast.error("Failed to load stores.");
        console.error(error);
      } else {
        setStores(data || []);
      }
      setLoading(false);
    };

    fetchStores();
  }, []);

  return (
    <div className={styles.pageContainer}>
      <div className={styles.mobileLayout}>
        <header className={styles.header}>
          <h1 className={styles.pageTitle}>Store Invoices</h1>
        </header>

        <div className={styles.content}>
          {loading ? (
            <div style={{ padding: "20px" }}>
              <SkeletonLoader count={4} />
            </div>
          ) : stores.length > 0 ? (
            <div className={styles.cardsList}>
              {stores.map((store) => (
                <Link key={store.id} className={styles.card} to={`/store-invoices/${store.id}`}>
                  <span className={styles.iconGold}><FaStore aria-hidden="true" /></span>
                  <strong className={styles.cardTitle}>{store.name}</strong>
                  <MdOutlineChevronRight className={styles.chevronIcon} aria-hidden="true" />
                </Link>
              ))}
            </div>
          ) : (
            <EmptyState message="No stores available." />
          )}
        </div>
      </div>
    </div>
  );
};

export default StoreInvoicesListPage;
