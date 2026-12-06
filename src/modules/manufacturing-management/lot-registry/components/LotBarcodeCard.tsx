"use client";

import React from "react";
import JsBarcode from "jsbarcode";
import { Lot, BarcodePrintSettings } from "../types";
import { getLotBarcodeValue, isBarcodeEncodable } from "../lib/barcode";

interface LotBarcodeCardProps {
    lot: Lot;
    settings: BarcodePrintSettings;
    /** Fixed card size in mm (custom label mode). */
    sizeMm?: { width: number; height: number };
}

export default function LotBarcodeCard({ lot, settings, sizeMm }: LotBarcodeCardProps) {
    const svgRef = React.useRef<SVGSVGElement>(null);
    const value = getLotBarcodeValue(lot.lotName);
    const encodable = isBarcodeEncodable(value);

    React.useEffect(() => {
        if (!encodable || !svgRef.current) return;
        try {
            JsBarcode(svgRef.current, value, {
                format: "CODE128",
                displayValue: false,
                margin: 0,
                height: 60,
                width: 2
            });
            svgRef.current.setAttribute("width", "100%");
            svgRef.current.setAttribute("height", sizeMm ? "55%" : "60");
            svgRef.current.setAttribute("preserveAspectRatio", "none");
        } catch {
            // card shows the "cannot make barcode" note below
        }
    }, [value, encodable, sizeMm]);

    const unit = lot.uomShortcut || lot.uomName || "";

    return (
        <div
            style={{
                border: settings.showBorder ? "1px solid #d4d4d8" : "none",
                borderRadius: 4,
                padding: "3mm",
                background: "#fff",
                color: "#000",
                boxSizing: "border-box",
                breakInside: "avoid",
                pageBreakInside: "avoid",
                display: "flex",
                flexDirection: "column",
                justifyContent: "center",
                gap: 4,
                textAlign: "center",
                overflow: "hidden",
                ...(sizeMm ? { width: `${sizeMm.width}mm`, height: `${sizeMm.height}mm` } : { height: "100%" })
            }}
        >
            {encodable ? (
                <svg ref={svgRef} />
            ) : (
                <div style={{ fontSize: 11, color: "#b91c1c", fontWeight: 600 }}>
                    - Cannot make barcode
                </div>
            )}
            {settings.showBarcodeNumber && (
                <div style={{ fontFamily: "monospace", fontSize: 12, fontWeight: 700, wordBreak: "break-all" }}>
                    {encodable ? value : "-"}
                </div>
            )}
            {settings.showLotName && (
                <div style={{ fontSize: 11, fontWeight: 600 }}>{lot.lotName || "-"}</div>
            )}
            {settings.showBranch && (
                <div style={{ fontSize: 10, color: "#52525b" }}>{lot.branchName || "-"}</div>
            )}
            {settings.showCapacity && (
                <div style={{ fontSize: 10, color: "#52525b" }}>
                    Capacity: {lot.maxBatchCapacity.toLocaleString()} {unit}
                </div>
            )}
        </div>
    );
}
