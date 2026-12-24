// src/Pages/StoreInvoiceDetailsPage.jsx
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { supabase } from "../supabaseClient";
import { invoicePreviewCurrent } from "../utils/billingReview.js";
import toast from "react-hot-toast";
import { useInvoicePrint } from "../components/InvoicePrint";
import {
  FaArrowLeft,
  FaSearch,
  FaFileInvoiceDollar,
  FaPrint,
  FaDownload,
  FaTrash,
  FaCheck,
} from "react-icons/fa";
import commonStyles from "../styles/common.module.css";
import styles from "./StoreInvoiceDetailsPage.module.css";

async function invoiceCandidates(storeId, startDate, endDate) {
  const { data, error, count } = await supabase.from("addresses")
    .select("id, address, date, total_amount, work_order_number, status", { count: "exact" })
    .eq("store_id", storeId)
    .eq("is_deleted", false)
    .is("store_invoice_id", null)
    .gte("date", startDate)
    .lte("date", endDate)
    .order("date").order("id");
  if (error || !data || count == null) throw new Error("Could not verify projects. Refresh the preview.");
  if (data.length !== count) throw new Error("Incomplete preview. Select a shorter date range.");
  return data;
}

const StoreInvoiceDetailsPage = () => {
  const { storeId } = useParams();
  return <StoreInvoices key={storeId} storeId={storeId} />;
};

const StoreInvoices = ({ storeId }) => {
  const generating = useRef(false);
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const navigate = useNavigate();
  const { printInvoice, printSheet } = useInvoicePrint();

  const [store, setStore] = useState(null);
  const [invoicesHistory, setInvoicesHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [previewAddresses, setPreviewAddresses] = useState([]);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const loadSequence = useRef(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const fetchPageData = useCallback(async () => {
    const sequence = ++loadSequence.current;
    setLoadFailed(false);
    setLoading(true);
    try {
      const [storeRes, invoicesRes] = await Promise.all([
        supabase.from("stores").select("*").eq("id", storeId).single(),
        supabase.from("store_invoices").select("*")
          .eq("store_id", storeId)
          .order("created_at", { ascending: false }),
      ]);
      if (!mounted.current || sequence !== loadSequence.current) return;
      if (storeRes.error || !storeRes.data || invoicesRes.error || !Array.isArray(invoicesRes.data)) {
        setLoadFailed(true);
        return;
      }
      setStore(storeRes.data);
      setInvoicesHistory(invoicesRes.data);
    } catch {
      if (mounted.current && sequence === loadSequence.current) setLoadFailed(true);
    } finally {
      if (mounted.current && sequence === loadSequence.current) setLoading(false);
    }
  }, [storeId]);

  useEffect(() => {
    fetchPageData();
  }, [fetchPageData]);

  const handlePreview = async () => {
    if (!startDate || !endDate) {
      toast.error("Please select both Start and End dates.");
      return;
    }

    if (new Date(startDate) > new Date(endDate)) {
      toast.error("Start date cannot be after End date.");
      return;
    }

    if (isPreviewing || generating.current) return;
    setIsPreviewing(true);
    setPreviewAddresses([]);
    try {
      const data = await invoiceCandidates(storeId, startDate, endDate);
      if (!mounted.current) return;
      setPreviewAddresses(data);
      if (!data.length) toast("No un-invoiced projects found in this range.", { icon: "ℹ️" });
    } catch (error) {
      toast.error(error.message);
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleRemoveFromPreview = (idToRemove) => {
    setPreviewAddresses((prev) => prev.filter((a) => a.id !== idToRemove));
  };

  const totalsPreview = useMemo(() => {
    return previewAddresses.reduce(
      (sum, addr) => sum + (parseFloat(addr.total_amount) || 0),
      0,
    );
  }, [previewAddresses]);

  const handleGenerateInvoice = async () => {
    if (previewAddresses.length === 0) {
      toast.error("No addresses to invoice.");
      return;
    }

    if (generating.current || isPreviewing) return;
    generating.current = true;
    setIsGenerating(true);
    let submitted = false;
    try {
      const fresh = await invoiceCandidates(storeId, startDate, endDate);
      if (!mounted.current) return;
      if (!invoicePreviewCurrent(previewAddresses, fresh)) {
        setPreviewAddresses([]);
        toast.error("Projects changed. Preview the invoice again before saving.");
        return;
      }
      submitted = true;
      const name = `${startDate} to ${endDate}`;
      const { data: newInvoice, error: invError } = await supabase
        .from("store_invoices")
        .insert({
          store_id: storeId,
          name,
          start_date: startDate,
          end_date: endDate,
          total_amount: totalsPreview,
        })
        .select()
        .single();

      if (invError) throw invError;

      const addressIds = previewAddresses.map((a) => a.id);
      const { data: linked, error: updateError } = await supabase
        .from("addresses")
        .update({ store_invoice_id: newInvoice.id })
        .eq("store_id", storeId)
        .eq("is_deleted", false)
        .is("store_invoice_id", null)
        .in("id", addressIds)
        .select("id");

      if (updateError || linked?.length !== addressIds.length) throw new Error("Unconfirmed links");

      toast.success("Invoice generated successfully!");
      setPreviewAddresses([]);
      setStartDate("");
      setEndDate("");
      if (mounted.current) fetchPageData();
    } catch (err) {
      if (submitted) {
        setPreviewAddresses([]);
        toast.error("Invoice or project links unconfirmed. Check invoice history and totals before retrying.", { duration: 9000 });
        if (mounted.current) fetchPageData();
      } else {
        toast.error(err.message);
      }
    } finally {
      generating.current = false;
      setIsGenerating(false);
    }
  };

  const handleInvoice = async (invoice, download = false) => {
    const toastId = toast.loading("Preparing invoice...");
    try {
      const { data: addrs, error, count } = await supabase
        .from("addresses")
        .select("date, address, work_order_number, total_amount", { count: "exact" })
        .eq("store_invoice_id", invoice.id)
        .order("date", { ascending: true });

      if (!mounted.current) { toast.dismiss(toastId); return; }
      if (error || !addrs?.length || count !== addrs.length) {
        toast.error("Invoice links missing or incomplete. Review the invoice before exporting.", { id: toastId });
        return;
      }

      const linkedTotal = addrs.reduce((sum, row) => sum + Number(row.total_amount ?? 0), 0);
      if (linkedTotal.toFixed(2) !== Number(invoice.total_amount ?? 0).toFixed(2) &&
          !window.confirm("The current project amounts differ from the saved invoice total. Continue for review anyway?")) {
        toast.dismiss(toastId);
        return;
      }

      toast.dismiss(toastId);
      printInvoice({
        title: `INVOICE — ${store.name}`,
        subtitle: `Period: ${invoice.start_date} to ${invoice.end_date} · Status: ${invoice.status || "Pending"}`,
        columns: ["DATE", "WO NUMBER", "ADDRESS", "AMOUNT"],
        rows: addrs.map(addr => [
          addr.date || "-", addr.work_order_number || "-", addr.address || "-",
          `$${parseFloat(addr.total_amount || 0).toFixed(2)}`,
        ]),
        totals: [["TOTAL:", Number(invoice.total_amount ?? 0)]],
      }, download ? `Invoice_${store.name}_${invoice.start_date}_to_${invoice.end_date}` : null);
    } catch {
      toast.error("Could not prepare the invoice.", { id: toastId });
    }
  };

  const handleDeleteInvoice = async (invoiceId) => {
    if (
      !window.confirm(
        "Are you sure? This will return all associated projects to un-invoiced status.",
      )
    )
      return;

    const { error } = await supabase
      .from("store_invoices")
      .delete()
      .eq("store_id", storeId)
      .eq("id", invoiceId)
      .select("id")
      .single();

    if (error) {
      toast.error("Deletion unconfirmed. Check invoice history before retrying.");
      console.error(error);
    } else {
      toast.success("Invoice deleted.");
      fetchPageData();
    }
  };

  if (loadFailed) {
    return (
      <section className={styles.pageContainer} role="alert">
        <p>Could not load the store and invoice history.</p>
        <button type="button" onClick={fetchPageData}>Retry</button>
        <button type="button" onClick={() => navigate("/store-invoices")}>Back to stores</button>
      </section>
    );
  }

  if (loading || !store)
    return <div className={styles.loadingScreen}>Loading...</div>;

  return (
    <div className={styles.pageContainer} lang="en">
      {printSheet}
      <div className={styles.mainLayout}>
        <header className={styles.header}>
          <h1 className={styles.pageTitle}>{store.name} Invoices</h1>
          <Link to="/store-invoices" className={styles.backLink}>
            <FaArrowLeft aria-hidden="true" /> Store Invoices
          </Link>
        </header>

        <div className={styles.gridContainer}>
          {/* ЛІВА ЧАСТИНА: ГЕНЕРАТОР */}
          <div className={styles.column}>
            <div className={styles.card}>
              <h2 className={styles.cardTitle}>Generate New Invoice</h2>
              <div className={styles.datePickerRow}>
                <div className={styles.inputGroup}>
                  <label htmlFor="store-invoice-start-date">Start Date</label>
                  <input
                    type="date"
                    id="store-invoice-start-date"
                    value={startDate}
                    disabled={isGenerating || isPreviewing}
                    onChange={(e) => { setPreviewAddresses([]); setStartDate(e.target.value); }}
                    className={styles.inputField}
                  />
                </div>
                <div className={styles.inputGroup}>
                  <label htmlFor="store-invoice-end-date">End Date</label>
                  <input
                    type="date"
                    id="store-invoice-end-date"
                    value={endDate}
                    disabled={isGenerating || isPreviewing}
                    onChange={(e) => { setPreviewAddresses([]); setEndDate(e.target.value); }}
                    className={styles.inputField}
                  />
                </div>
              </div>
              <button
                className={`${commonStyles.buttonPrimary} ${styles.cardAction}`}
                onClick={handlePreview}
                disabled={isPreviewing || isGenerating}
              >
                <FaSearch /> {isPreviewing ? "Searching..." : "Preview Invoice"}
              </button>
            </div>

            {previewAddresses.length > 0 && (
              <div className={styles.card}>
                <h2 className={styles.cardTitle}>
                  Preview ({previewAddresses.length} {previewAddresses.length === 1 ? "item" : "items"})
                </h2>
                <div className={styles.previewList}>
                  {previewAddresses.map((addr) => (
                    <div key={addr.id} className={styles.previewItem}>
                      <div className={styles.previewInfo}>
                        <strong className={styles.previewAddress}>{addr.address}</strong>
                        <span className={styles.previewDate}>
                          {addr.date || "No date"}{addr.work_order_number && ` · WO ${addr.work_order_number}`}
                        </span>
                      </div>
                      <strong className={styles.previewAmount}>${parseFloat(addr.total_amount || 0).toFixed(2)}</strong>
                      <button type="button" className={`${styles.rowButton} ${styles.dangerAction}`}
                        disabled={isGenerating}
                        onClick={() => handleRemoveFromPreview(addr.id)}
                        aria-label={`Remove ${addr.address} from invoice`} title="Remove from this invoice">
                        <FaTrash aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className={styles.previewTotalRow}>
                  <span>Total Amount:</span>
                  <span className={styles.previewTotalValue}>
                    ${totalsPreview.toFixed(2)}
                  </span>
                </div>
                <button
                  className={`${commonStyles.buttonPrimary} ${styles.cardAction}`}
                  onClick={handleGenerateInvoice}
                  disabled={isGenerating}
                >
                  <FaCheck />{" "}
                  {isGenerating ? "Generating..." : "Generate & Save Invoice"}
                </button>
              </div>
            )}
          </div>

          {/* ПРАВА ЧАСТИНА: ІСТОРІЯ */}
          <div className={styles.column}>
            <div className={styles.card}>
              <h2 className={styles.cardTitle}>Invoice History</h2>
              {invoicesHistory.length > 0 ? (
                <div className={styles.historyList}>
                  {invoicesHistory.map((inv) => (
                    <div key={inv.id} className={styles.historyItem}>
                      <div className={styles.historyInfo}>
                        <span className={styles.historyName}><FaFileInvoiceDollar aria-hidden="true" /> {inv.name}</span>
                        <span className={styles.historyAmount}>
                          ${parseFloat(inv.total_amount || 0).toFixed(2)}
                        </span>
                      </div>
                      <div className={styles.historyActions}>
                        <button
                          type="button" className={styles.rowButton}
                          aria-label={`Print ${inv.name}`} title="Print invoice" onClick={() => handleInvoice(inv)}
                        >
                          <FaPrint aria-hidden="true" />
                        </button>
                        <button
                          type="button" className={styles.rowButton}
                          aria-label={`Download PDF ${inv.name}`} title="Download PDF" onClick={() => handleInvoice(inv, true)}
                        >
                          <FaDownload aria-hidden="true" />
                        </button>
                        <button
                          type="button" className={`${styles.rowButton} ${styles.dangerAction}`}
                          aria-label={`Delete ${inv.name}`} title="Delete invoice" onClick={() => handleDeleteInvoice(inv.id)}
                        >
                          <FaTrash aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className={styles.emptyText}>No invoices generated yet.</p>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default StoreInvoiceDetailsPage;
