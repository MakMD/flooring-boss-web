import { useState, useEffect } from "react";
import { createPortal, flushSync } from "react-dom";
import toast from "react-hot-toast";
import styles from "./InvoicePrint.module.css";

export function useInvoicePrint() {
  const [sheet, setSheet] = useState(null);

  useEffect(() => {
    const clear = () => setSheet(null);
    window.addEventListener("afterprint", clear);
    return () => window.removeEventListener("afterprint", clear);
  }, []);

  async function printInvoice(data, downloadName) {
    if (!data.rows.length) {
      toast.error("There are no invoice rows to print.");
      return;
    }
    if (downloadName) {
      const id = toast.loading("Preparing PDF...");
      try {
        const { saveInvoicePdf } = await import("../utils/saveInvoicePdf");
        saveInvoicePdf(data, downloadName);
        toast.dismiss(id);
      } catch {
        toast.error("Could not download the PDF. Try again or use Print.", { id });
      }
      return;
    }
    // The browser may capture the page before React commits a batched update.
    flushSync(() => setSheet(data));
    try {
      window.print();
    } catch {
      setSheet(null);
      toast.error("Printing is unavailable. Open this page in your browser.");
    }
  }

  const printSheet = sheet && createPortal(
    <section className={styles.sheet}>
      {sheet.header}
      <h1>{sheet.title}</h1>
      {sheet.subtitle && <p>{sheet.subtitle}</p>}
      <table>
        <thead><tr>{sheet.columns.map(column => <th key={column}>{column}</th>)}</tr></thead>
        <tbody>
          {sheet.rows.map((cells, i) => (
            <tr key={i}>{cells.map((cell, j) => <td key={j}>{cell}</td>)}</tr>
          ))}
        </tbody>
      </table>
      <div className={styles.totals}>
        {sheet.totals.map(([label, amount]) => (
          <div key={label}><span>{label}</span><span>{amount < 0 ? "-" : ""}${Math.abs(amount).toFixed(2)}</span></div>
        ))}
      </div>
    </section>, document.body,
  );
  return { printInvoice, printSheet };
}
