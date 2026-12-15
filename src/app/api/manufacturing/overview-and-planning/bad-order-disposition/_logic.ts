import type {
    BadOrderSourceType,
    DispositionQueueStatus,
    ProductRouteOption,
    ReworkRouteSnapshot,
} from "./_types";

export const QTY_EPSILON = 0.0001;

export function makeSourceKey(sourceType: BadOrderSourceType, sourceDetailId: number): string {
    return `${sourceType}:${sourceDetailId}`;
}

export function roundQty(value: number): number {
    return Math.round(value * 1_000_000) / 1_000_000;
}

export function computeDispositionProgress(
    originalQuantity: number,
    disposedQuantity: number
): {
    originalQuantity: number;
    disposedQuantity: number;
    remainingQuantity: number;
    dispositionStatus: DispositionQueueStatus;
} {
    const orig = Math.max(0, roundQty(originalQuantity));
    const disp = Math.max(0, roundQty(disposedQuantity));
    const remaining = Math.max(0, roundQty(orig - disp));

    let dispositionStatus: DispositionQueueStatus = "Pending";
    if (remaining <= QTY_EPSILON && orig > 0) {
        dispositionStatus = "Completed";
    } else if (disp > QTY_EPSILON) {
        dispositionStatus = "Partial";
    }

    return {
        originalQuantity: orig,
        disposedQuantity: disp,
        remainingQuantity: remaining <= QTY_EPSILON ? 0 : remaining,
        dispositionStatus,
    };
}

export function validateDispositionQuantity(
    requestedQuantity: number,
    remainingQuantity: number
): { ok: true } | { ok: false; error: string } {
    if (!Number.isFinite(requestedQuantity) || requestedQuantity <= 0) {
        return { ok: false, error: "Disposition quantity must be greater than 0." };
    }
    if (remainingQuantity <= QTY_EPSILON) {
        return { ok: false, error: "This bad order item has already been fully disposed." };
    }
    if (requestedQuantity > remainingQuantity + QTY_EPSILON) {
        return {
            ok: false,
            error: `Requested quantity (${requestedQuantity}) exceeds remaining quantity (${remainingQuantity}).`,
        };
    }
    return { ok: true };
}

export function validateAndResolveReworkRoutes(
    requestedRouteIds: number[],
    productRoutes: ProductRouteOption[]
): { ok: true; resolved: ReworkRouteSnapshot[]; versionId: number | null } | { ok: false; error: string } {
    const uniqueIds = [...new Set(requestedRouteIds.filter((id) => Number.isSafeInteger(id) && id > 0))];
    if (uniqueIds.length === 0) {
        return { ok: false, error: "Select at least one route for Rework." };
    }

    const routeMap = new Map(productRoutes.map((r) => [r.routeId, r]));
    const resolved: ReworkRouteSnapshot[] = [];

    for (const id of uniqueIds) {
        const match = routeMap.get(id);
        if (!match) {
            return {
                ok: false,
                error: `Route #${id} is not aligned to this product's active manufacturing versions.`,
            };
        }
        resolved.push({
            route_id: match.routeId,
            work_center_id: match.workCenterId,
            work_center_name: match.workCenterName,
            production_line_id: match.productionLineId,
            production_line_name: match.productionLineName,
            sequence_order: match.sequenceOrder,
        });
    }

    resolved.sort((a, b) => a.sequence_order - b.sequence_order || a.route_id - b.route_id);
    const firstRoute = routeMap.get(resolved[0].route_id);

    return {
        ok: true,
        resolved,
        versionId: firstRoute?.versionId ?? null,
    };
}

export function generateDispositionNo(
    action: "REWORK" | "REJECT" | "APPROVE",
    ymdCompact?: string
): string {
    const prefix = action === "REWORK" ? "RWK" : action === "REJECT" ? "REJ" : "APR";
    const ymd =
        ymdCompact ??
        (() => {
            const now = new Date();
            return [
                now.getFullYear(),
                String(now.getMonth() + 1).padStart(2, "0"),
                String(now.getDate()).padStart(2, "0"),
            ].join("");
        })();
    const rand = Math.floor(1000 + Math.random() * 9000);
    return `BOD-${prefix}-${ymd}-${rand}`;
}
