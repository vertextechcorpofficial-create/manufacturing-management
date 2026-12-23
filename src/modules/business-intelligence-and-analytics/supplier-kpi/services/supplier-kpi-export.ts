import ExcelJS from "exceljs";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { formatDisplayDate } from "@/modules/business-intelligence-and-analytics/supplier-kpi/utils/kpi-calculations";
import type {
    KpiSummaryMetrics,
    NormalizedPoLine,
    NormalizedQuarantineDisposition,
    NormalizedReceipt,
    NormalizedSupplierMemo,
    SupplierKpiDataException,
    SupplierKpiRow
} from "@/modules/business-intelligence-and-analytics/supplier-kpi/types";

function downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

function escapeCsvCell(val: unknown): string {
    const str = val === null || val === undefined ? "" : String(val);
    return `"${str.replaceAll('"', '""')}"`;
}

function formatTodayMmDdYyyy(): string {
    const now = new Date();
    const mm = String(now.getMonth() + 1).padStart(2, "0");
    const dd = String(now.getDate()).padStart(2, "0");
    const yyyy = now.getFullYear();
    return `${mm}-${dd}-${yyyy}`;
}

function getLastTableY(doc: jsPDF, fallback: number): number {
    return (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable?.finalY ?? fallback;
}

function addPageFooters(doc: jsPDF, leftLabel: string): void {
    const pageCount = doc.getNumberOfPages();
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    for (let i = 1; i <= pageCount; i += 1) {
        doc.setPage(i);
        doc.setDrawColor(226, 232, 240);
        doc.line(36, pageHeight - 32, pageWidth - 36, pageHeight - 32);
        doc.setFontSize(8);
        doc.setFont("helvetica", "normal");
        doc.setTextColor(120, 130, 145);
        doc.text(leftLabel, 36, pageHeight - 19);
        doc.text(`Page ${i} of ${pageCount}`, pageWidth - 36, pageHeight - 19, { align: "right" });
    }
}

export function exportSupplierKpiCsv(rows: SupplierKpiRow[], periodLabel: string): void {
    const headers = [
        "Supplier",
        "Origin",
        "Origin Verified",
        "Scope",
        "Supplier Type",
        "Primary Item Category",
        "Avg Lead Time (Days)",
        "Lead Time Target (Days)",
        "Fulfillment (%)",
        "On-Time Delivery (%)",
        "Quality (%)",
        "Tendency",
        "KPI Score",
        "Status",
        "Eligible POs",
        "Open POs",
        "Overdue POs",
        "Receipts",
        "Ordered Qty",
        "Accepted Qty",
        "Rejected Qty",
        "Total PO Value (PHP)",
        "Last Receipt Date"
    ];

    const lines = [
        headers.map(escapeCsvCell).join(","),
        ...rows.map((r) =>
            [
                r.supplierName,
                r.origin,
                r.isOriginVerified ? "Verified" : "Unverified",
                r.isForeign ? "Imported" : "Domestic",
                r.supplierType,
                r.primaryItemCategory,
                r.avgLeadTimeDays !== null ? r.avgLeadTimeDays.toFixed(1) : "No Data",
                r.leadTimeTargetDays,
                r.fulfillmentPct !== null ? r.fulfillmentPct.toFixed(1) : "No Data",
                r.otdPct !== null ? r.otdPct.toFixed(1) : "No Data",
                r.qualityPct !== null ? r.qualityPct.toFixed(1) : "No Data",
                r.tendency,
                r.kpiScore !== null ? r.kpiScore.toFixed(1) : "Unrated",
                r.status,
                r.eligiblePoCount,
                r.openPoCount,
                r.overduePoCount,
                r.receiptCount,
                r.orderedQty,
                r.acceptedQty,
                r.rejectedQty,
                r.totalPoValue.toFixed(2),
                formatDisplayDate(r.lastReceiptDate, "-")
            ]
                .map(escapeCsvCell)
                .join(",")
        )
    ];

    const safePeriod = periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    downloadBlob(blob, `supplier-kpi-${safePeriod}.csv`);
}

export async function exportSupplierKpiExcel(
    rows: SupplierKpiRow[],
    periodLabel: string,
    dataCutoffAt: string
): Promise<void> {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "MEN2 Manufacturing System - BIA";
    workbook.created = new Date();

    const sheet = workbook.addWorksheet("Supplier KPI Registry");

    sheet.addRow(["MEN2 Manufacturing System - Supplier KPI Dashboard"]);
    sheet.addRow([
        `Reporting Period: ${periodLabel} | Data Cutoff: ${formatDisplayDate(dataCutoffAt, "-")} PHT (UTC+8) | Exported: ${formatTodayMmDdYyyy()} PHT (UTC+8)`
    ]);
    sheet.addRow([]);

    const headerRow = sheet.addRow([
        "Supplier",
        "Origin",
        "Scope",
        "Supplier Type",
        "Item Category",
        "Avg Lead Time (d)",
        "Fulfillment (%)",
        "OTD (%)",
        "Quality (%)",
        "Tendency",
        "KPI Score",
        "Status",
        "Eligible POs",
        "Overdue POs",
        "Last Receipt Date",
        "Total PO Value (PHP)"
    ]);

    headerRow.font = { bold: true };
    headerRow.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE2E8F0" }
    };

    for (const r of rows) {
        sheet.addRow([
            r.supplierName,
            r.origin,
            r.isForeign ? "Imported" : "Domestic",
            r.supplierType,
            r.primaryItemCategory,
            r.avgLeadTimeDays !== null ? Number(r.avgLeadTimeDays.toFixed(1)) : "No Data",
            r.fulfillmentPct !== null ? Number(r.fulfillmentPct.toFixed(1)) : "No Data",
            r.otdPct !== null ? Number(r.otdPct.toFixed(1)) : "No Data",
            r.qualityPct !== null ? Number(r.qualityPct.toFixed(1)) : "No Data",
            r.tendency,
            r.kpiScore !== null ? Number(r.kpiScore.toFixed(1)) : "Unrated",
            r.status,
            r.eligiblePoCount,
            r.overduePoCount,
            formatDisplayDate(r.lastReceiptDate, "-"),
            Number(r.totalPoValue.toFixed(2))
        ]);
    }

    sheet.columns.forEach((col) => {
        col.width = 18;
    });
    if (sheet.getColumn(1)) sheet.getColumn(1).width = 32;

    const buffer = await workbook.xlsx.writeBuffer();
    const safePeriod = periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    downloadBlob(
        new Blob([buffer], {
            type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        }),
        `supplier-kpi-${safePeriod}.xlsx`
    );
}

export function exportSupplierScorecardPdf(params: {
    supplier: SupplierKpiRow;
    periodLabel: string;
    dataCutoffAt: string;
    poLines: NormalizedPoLine[];
    receipts: NormalizedReceipt[];
    quarantines: NormalizedQuarantineDisposition[];
    memos: NormalizedSupplierMemo[];
    exceptions: SupplierKpiDataException[];
}): void {
    const { supplier, periodLabel, dataCutoffAt, poLines, receipts, quarantines, memos, exceptions } = params;
    const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 36;
    const contentWidth = pageWidth - margin * 2;
    const cutoffFormatted = formatDisplayDate(dataCutoffAt, "-");
    const generatedFormatted = formatTodayMmDdYyyy();

    // 1. Header Banner
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 68, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(16);
    doc.text("Supplier KPI Scorecard", margin, 30);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(203, 213, 225);
    doc.text("MEN2 Manufacturing System - Business Intelligence & Analytics", margin, 48);

    doc.setFontSize(8.5);
    doc.text(`Period: ${periodLabel}`, pageWidth - margin, 26, { align: "right" });
    doc.text(`Data Cutoff: ${cutoffFormatted} PHT (UTC+8)`, pageWidth - margin, 39, { align: "right" });
    doc.text(`Generated: ${generatedFormatted} PHT (UTC+8)`, pageWidth - margin, 52, { align: "right" });

    // 2. Supplier Profile Card
    const profileTop = 84;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(margin, profileTop, contentWidth, 64, 4, 4, "FD");

    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(13);
    doc.text(supplier.supplierName, margin + 12, profileTop + 21);

    // Status pill
    const pillColor: [number, number, number] =
        supplier.status === "Preferred"
            ? [16, 185, 129]
            : supplier.status === "At Risk"
            ? [220, 38, 38]
            : supplier.status === "Watchlist"
            ? [217, 119, 6]
            : [100, 116, 139];
    const pillText = supplier.status.toUpperCase();
    doc.setFillColor(pillColor[0], pillColor[1], pillColor[2]);
    doc.roundedRect(pageWidth - margin - 88, profileTop + 10, 76, 18, 9, 9, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.text(pillText, pageWidth - margin - 50, profileTop + 22, { align: "center" });

    doc.setTextColor(71, 85, 105);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8.5);
    doc.text(
        `Origin: ${supplier.origin} (${supplier.isForeign ? "Imported" : "Domestic"})   |   Type: ${supplier.supplierType}   |   Tendency: ${supplier.tendency}`,
        margin + 12,
        profileTop + 38
    );
    doc.text(
        `Eligible POs: ${supplier.eligiblePoCount}   |   Receipts: ${supplier.receiptCount}   |   Total PO Value: PHP ${supplier.totalPoValue.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
        margin + 12,
        profileTop + 52
    );

    // 3. KPI Performance Summary Table
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.text("KPI Performance Summary", margin, profileTop + 86);

    autoTable(doc, {
        startY: profileTop + 94,
        margin: { left: margin, right: margin },
        head: [["KPI Metric", "Actual", "Policy Target", "Details & Variance"]],
        body: [
            [
                "Weighted KPI Score",
                supplier.kpiScore !== null ? `${supplier.kpiScore.toFixed(1)} / 100` : "Unrated",
                ">= 90.0 (Preferred)",
                `Classification: ${supplier.status} | Tendency: ${supplier.tendency}`
            ],
            [
                "Average Lead Time",
                supplier.avgLeadTimeDays !== null ? `${supplier.avgLeadTimeDays.toFixed(1)} days` : "No Data",
                `<= ${supplier.leadTimeTargetDays} days`,
                supplier.isForeign ? "Imported lead-time target" : "Domestic lead-time target"
            ],
            [
                "Fulfillment Percentage",
                supplier.fulfillmentPct !== null ? `${supplier.fulfillmentPct.toFixed(1)}%` : "No Data",
                ">= 98.0%",
                `${supplier.acceptedQty.toLocaleString()} accepted / ${supplier.orderedQty.toLocaleString()} ordered`
            ],
            [
                "On-Time Delivery (OTD)",
                supplier.otdPct !== null ? `${supplier.otdPct.toFixed(1)}%` : "No Data",
                ">= 95.0%",
                `${supplier.overduePoCount} overdue open PO(s)`
            ],
            [
                "Quality Acceptance",
                supplier.qualityPct !== null ? `${supplier.qualityPct.toFixed(1)}%` : "No Data",
                ">= 98.0%",
                `${supplier.rejectedQty.toLocaleString()} rejected, ${supplier.quarantinedQty.toLocaleString()} quarantined`
            ]
        ],
        theme: "grid",
        headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 8.5, fontStyle: "bold" },
        styles: { fontSize: 8.5, cellPadding: 5, textColor: [30, 41, 59] },
        columnStyles: {
            0: { cellWidth: 125, fontStyle: "bold" },
            1: { cellWidth: 85 },
            2: { cellWidth: 115 },
            3: { cellWidth: "auto" }
        }
    });

    // 4. Supporting Purchase Orders
    let nextY = getLastTableY(doc, 300) + 22;
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.text(`Supporting Purchase Orders (${poLines.length} line${poLines.length === 1 ? "" : "s"})`, margin, nextY);

    autoTable(doc, {
        startY: nextY + 8,
        margin: { left: margin, right: margin },
        head: [["PO No", "Product", "Ordered Qty", "Approved", "Required Date", "Status"]],
        body:
            poLines.length > 0
                ? poLines.slice(0, 12).map((l) => [
                      l.poNo,
                      l.productName,
                      `${l.orderedQuantity.toLocaleString()} ${l.uomLabel}`,
                      formatDisplayDate(l.dateApproved, "Missing"),
                      formatDisplayDate(l.requiredDeliveryDate, "Missing"),
                      l.inventoryStatusLabel
                  ])
                : [["-", "No purchase order lines in selected period", "-", "-", "-", "-"]],
        theme: "striped",
        headStyles: { fillColor: [51, 65, 85], textColor: 255, fontSize: 8 },
        styles: { fontSize: 8, cellPadding: 4 }
    });

    // 5. Recent Warehouse Receipts
    nextY = getLastTableY(doc, 430) + 22;
    if (nextY > 700) {
        doc.addPage();
        nextY = 48;
    }
    doc.setTextColor(15, 23, 42);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.5);
    doc.text(`Recent Warehouse Receipts (${receipts.length} receipt${receipts.length === 1 ? "" : "s"})`, margin, nextY);

    autoTable(doc, {
        startY: nextY + 8,
        margin: { left: margin, right: margin },
        head: [["Receipt No", "PO No", "Product", "Date", "Accepted / Recv", "QA Status"]],
        body:
            receipts.length > 0
                ? receipts.slice(0, 12).map((r) => [
                      r.receiptNo || r.receiptTicketNo || `#${r.receiptId}`,
                      r.poNo,
                      r.productName,
                      formatDisplayDate(r.receiptDate, "Missing"),
                      `${r.acceptedQuantity.toLocaleString()} / ${r.receivedQuantity.toLocaleString()}`,
                      r.qaStatus || "Accepted"
                  ])
                : [["-", "-", "No warehouse receipts in selected period", "-", "-", "-"]],
        theme: "striped",
        headStyles: { fillColor: [51, 65, 85], textColor: 255, fontSize: 8 },
        styles: { fontSize: 8, cellPadding: 4 }
    });

    // 6. Governance & Exceptions Summary Strip
    nextY = getLastTableY(doc, 580) + 18;
    if (nextY > 760) {
        doc.addPage();
        nextY = 48;
    }
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(margin, nextY, contentWidth, 28, 4, 4, "FD");
    doc.setTextColor(51, 65, 85);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(8.5);
    doc.text(
        `Summary:   ${quarantines.length} Quarantine Disposition(s)   |   ${memos.length} Supplier Memo(s)   |   ${exceptions.length} Data Exception(s)`,
        margin + 12,
        nextY + 17
    );

    addPageFooters(doc, `MEN2 Manufacturing System - Supplier KPI Scorecard (${supplier.supplierName})`);

    const safeName = supplier.supplierName.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    doc.save(`supplier-scorecard-${safeName}.pdf`);
}

export function exportSupplierKpiRegistryPdf(params: {
    rows: SupplierKpiRow[];
    summary: KpiSummaryMetrics;
    periodLabel: string;
    dataCutoffAt: string;
}): void {
    const { rows, summary, periodLabel, dataCutoffAt } = params;
    const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
    const pageWidth = doc.internal.pageSize.getWidth();
    const margin = 36;

    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 58, "F");

    doc.setTextColor(255, 255, 255);
    doc.setFontSize(15);
    doc.setFont("helvetica", "bold");
    doc.text("Supplier KPI Dashboard - Performance Registry", margin, 26);

    doc.setFontSize(8.5);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(203, 213, 225);
    doc.text(
        `MEN2 Manufacturing System (BIA)  |  Period: ${periodLabel}  |  Data Cutoff: ${formatDisplayDate(dataCutoffAt, "-")} PHT (UTC+8)  |  Generated: ${formatTodayMmDdYyyy()} PHT (UTC+8)  |  Active Suppliers: ${rows.length}`,
        margin,
        44
    );

    doc.setTextColor(30, 41, 59);
    doc.setFontSize(9);
    doc.setFont("helvetica", "bold");
    doc.text(
        `Avg Lead Time: ${summary.avgLeadTimeDays !== null ? `${summary.avgLeadTimeDays.toFixed(1)}d` : "No Data"}   |   Fulfillment: ${
            summary.avgFulfillmentPct !== null ? `${summary.avgFulfillmentPct.toFixed(1)}%` : "No Data"
        }   |   On-Time Delivery: ${
            summary.avgOtdPct !== null ? `${summary.avgOtdPct.toFixed(1)}%` : "No Data"
        }   |   Improving: ${summary.improvingCount}   |   Declining: ${summary.decliningCount}   |   At Risk: ${summary.atRiskCount}`,
        margin,
        76
    );

    autoTable(doc, {
        startY: 88,
        margin: { left: margin, right: margin },
        head: [
            [
                "Supplier",
                "Origin",
                "Scope",
                "Category",
                "Avg. Lead Time",
                "Fulfillment",
                "OTD %",
                "Tendency",
                "KPI Score",
                "Status"
            ]
        ],
        body: rows.map((r) => [
            r.supplierName,
            r.origin,
            r.isForeign ? "Imported" : "Domestic",
            r.primaryItemCategory,
            r.avgLeadTimeDays !== null ? `${r.avgLeadTimeDays.toFixed(1)} d` : "No Data",
            r.fulfillmentPct !== null ? `${r.fulfillmentPct.toFixed(1)}%` : "No Data",
            r.otdPct !== null ? `${r.otdPct.toFixed(1)}%` : "No Data",
            r.tendency,
            r.kpiScore !== null ? r.kpiScore.toFixed(1) : "-",
            r.status
        ]),
        theme: "striped",
        headStyles: { fillColor: [30, 41, 59], textColor: 255, fontSize: 8.5 },
        styles: { fontSize: 8, cellPadding: 4 }
    });

    addPageFooters(doc, `MEN2 Manufacturing System - Supplier KPI Registry (${periodLabel})`);

    const safePeriod = periodLabel.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    doc.save(`supplier-kpi-registry-${safePeriod}.pdf`);
}
