import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import font from "pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf?inline";

export function saveInvoicePdf({ title, subtitle, columns, rows, totals }, filename) {
  const doc = new jsPDF({ format: "letter", compress: true });
  doc.addFileToVFS("LiberationSans.ttf", font.split(",")[1]);
  doc.addFont("LiberationSans.ttf", "LiberationSans", "normal");
  doc.setFont("LiberationSans", "normal");
  const width = doc.internal.pageSize.getWidth() - 28;
  doc.setFontSize(15);
  const lines = doc.splitTextToSize(title, width);
  doc.text(lines, 14, 19);
  let y = 19 + lines.length * 7;
  doc.setFontSize(10);
  if (subtitle) {
    doc.text(subtitle, 14, y);
    y += 7;
  }
  autoTable(doc, {
    startY: y,
    head: [columns],
    body: rows,
    styles: { font: "LiberationSans", fontSize: 9, cellPadding: 2 },
    headStyles: { fontStyle: "normal", fillColor: [43, 43, 43] },
    columnStyles: { [columns.length - 1]: { halign: "right", cellWidth: 30 } },
    rowPageBreak: "avoid",
  });
  y = doc.lastAutoTable.finalY + 10;
  if (y + totals.length * 6 > doc.internal.pageSize.getHeight() - 12) {
    doc.addPage();
    y = 18;
  }
  for (const [label, amount] of totals) {
    doc.text(label, width - 21, y, { align: "right" });
    doc.text(`${amount < 0 ? "-" : ""}$${Math.abs(amount).toFixed(2)}`, width + 14, y, { align: "right" });
    y += 6;
  }
  doc.save(filename.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 150) + ".pdf");
}
