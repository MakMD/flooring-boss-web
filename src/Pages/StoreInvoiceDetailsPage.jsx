// src/Pages/StoreInvoiceDetailsPage.jsx
import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { supabase } from "../supabaseClient";
import { invoicePreviewCurrent } from "../utils/billingReview.js";
import toast from "react-hot-toast";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  FaArrowLeft,
  FaSearch,
  FaFileInvoiceDollar,
  FaPrint,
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

  const [store, setStore] = useState(null);
  const [invoicesHistory, setInvoicesHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [previewAddresses, setPreviewAddresses] = useState([]);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [isGenerating, setIsGenerating] = useState(false);

  const fetchPageData = useCallback(async () => {
    setLoading(true);
    const [storeRes, invoicesRes] = await Promise.all([
      supabase.from("stores").select("*").eq("id", storeId).single(),
      supabase
        .from("store_invoices")
        .select("*")
        .eq("store_id", storeId)
        .order("created_at", { ascending: false }),
    ]);

    if (!mounted.current) return;
    if (storeRes.error) {
      toast.error("Store not found");
      navigate("/store-invoices");
      return;
    }

    setStore(storeRes.data);
    setInvoicesHistory(invoicesRes.data || []);
    setLoading(false);
  }, [storeId, navigate]);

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

  const handlePrint = async (invoice) => {
    const toastId = toast.loading("Generating PDF...");
    const { data: addrs, error, count } = await supabase
      .from("addresses")
      .select("date, address, work_order_number, total_amount", { count: "exact" })
      .eq("store_invoice_id", invoice.id)
      .order("date", { ascending: true });

    if (error || !addrs?.length || count !== addrs.length) {
      toast.error("Invoice links missing or incomplete. Review the invoice before printing.", { id: toastId });
      return;
    }

    const linkedTotal = addrs.reduce((sum, row) => sum + Number(row.total_amount ?? 0), 0);
    if (linkedTotal.toFixed(2) !== Number(invoice.total_amount ?? 0).toFixed(2) &&
        !window.confirm("The current project amounts differ from the saved invoice total. Print for review anyway?")) {
      toast.dismiss(toastId);
      return;
    }

    const doc = new jsPDF();

    doc.setFontSize(16);
    doc.setFont("helvetica", "bold");
    doc.text(`INVOICE — ${store.name}`, 14, 20);
    doc.setFontSize(11);
    doc.setFont("helvetica", "normal");
    doc.text(`Period: ${invoice.start_date} to ${invoice.end_date}`, 14, 28);
    doc.text(`Status: ${invoice.status || "Pending"}`, 14, 34);

    const tableColumn = ["DATE", "WO NUMBER", "ADDRESS", "AMOUNT"];
    const tableRows = (addrs || []).map((addr) => [
      addr.date || "-",
      addr.work_order_number || "-",
      addr.address || "-",
      `$${parseFloat(addr.total_amount || 0).toFixed(2)}`,
    ]);

    autoTable(doc, {
      startY: 45,
      head: [tableColumn],
      body: tableRows,
      theme: "plain",
      headStyles: {
        fontStyle: "bold",
        textColor: [0, 0, 0],
        lineWidth: { bottom: 0.5 },
        lineColor: [0, 0, 0],
      },
      bodyStyles: {
        textColor: [0, 0, 0],
        lineWidth: { bottom: 0.1 },
        lineColor: [220, 220, 220],
      },
    });

    let finalY = doc.lastAutoTable.finalY + 15;
    if (finalY > doc.internal.pageSize.getHeight() - 12) {
      doc.addPage();
      finalY = 20;
    }
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.text("TOTAL:", 130, finalY);
    doc.text(
      `$${parseFloat(invoice.total_amount || 0).toFixed(2)}`,
      160,
      finalY,
    );

    // Пряме завантаження файлу замість відкриття у новій вкладці
    const safeStoreName = store.name.replace(/[^a-zA-Z0-9]/g, "_");
    doc.save(
      `Invoice_${safeStoreName}_${invoice.start_date}_to_${invoice.end_date}.pdf`,
    );

    toast.success("PDF Downloaded!", { id: toastId });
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
      .eq("id", invoiceId);

    if (error) {
      toast.error("Failed to delete invoice.");
      console.error(error);
    } else {
      toast.success("Invoice deleted.");
      fetchPageData();
    }
  };

  if (loading || !store)
    return <div className={styles.loadingScreen}>Loading...</div>;

  return (
    <div className={styles.pageContainer} lang="en">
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
                          aria-label={`Print ${inv.name}`} title="Print invoice" onClick={() => handlePrint(inv)}
                        >
                          <FaPrint aria-hidden="true" />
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
