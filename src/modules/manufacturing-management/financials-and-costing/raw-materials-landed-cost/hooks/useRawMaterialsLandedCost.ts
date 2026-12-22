"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import type { WorkspaceTab } from "../components/ItemWorkspaceModal";
import {
    fetchExportItems,
    fetchFilters,
    fetchItemList,
} from "../services/api";
import { downloadItemsExcel } from "../utils/excel";
import type {
    FilterOptionsPayload,
    FilterState,
    ItemLandedCostRow,
    ItemSortBy,
    KpiMetrics,
} from "../types";

const INITIAL_FILTERS: FilterState = {
    q: "",
    productTypeId: null,
    supplierId: null,
    onlyWithQuotes: false,
    underThreeSuppliers: false,
    sortBy: "quoted_first",
    page: 1,
    pageSize: 20,
};

type PendingDiscardAction =
    | { type: "close" }
    | { type: "tab"; tab: WorkspaceTab }
    | { type: "open"; item: ItemLandedCostRow; tab: WorkspaceTab }
    | { type: "run"; execute: () => void };

export function useRawMaterialsLandedCost() {
    const [filters, setFilters] = useState<FilterState>(INITIAL_FILTERS);
    const [searchInput, setSearchInput] = useState("");
    const [filterOptions, setFilterOptions] = useState<FilterOptionsPayload | null>(null);
    const [filtersError, setFiltersError] = useState<string | null>(null);
    const [isLoadingFilters, setIsLoadingFilters] = useState(true);

    const [items, setItems] = useState<ItemLandedCostRow[]>([]);
    const [totalItems, setTotalItems] = useState(0);
    const [kpis, setKpis] = useState<KpiMetrics | null>(null);
    const [timeZone, setTimeZone] = useState<string>("");
    const [listError, setListError] = useState<string | null>(null);
    const [isLoadingList, setIsLoadingList] = useState(true);
    const [isExporting, setIsExporting] = useState(false);

    const [activeItem, setActiveItem] = useState<ItemLandedCostRow | null>(null);
    const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>("quotes");
    const [dirtyProductId, setDirtyProductId] = useState<number | null>(null);
    const [pendingDiscardAction, setPendingDiscardAction] =
        useState<PendingDiscardAction | null>(null);

    const latestListReqRef = useRef(0);
    const initializedSearchRef = useRef(false);

    const loadFilters = useCallback(async () => {
        setIsLoadingFilters(true);
        setFiltersError(null);
        try {
            const data = await fetchFilters();
            setFilterOptions(data);
            setTimeZone(data.timeZone);
        } catch (error) {
            const message =
                error instanceof Error ? error.message : "Failed to load filter options.";
            setFiltersError(message);
            toast.error(message);
        } finally {
            setIsLoadingFilters(false);
        }
    }, []);

    const loadList = useCallback(async (nextFilters: FilterState) => {
        const reqId = ++latestListReqRef.current;
        setIsLoadingList(true);
        setListError(null);
        try {
            const data = await fetchItemList(nextFilters);
            if (reqId !== latestListReqRef.current) return;
            setItems(data.items);
            setTotalItems(data.totalItems);
            setKpis(data.kpis);
            setTimeZone(data.timeZone);
            setActiveItem((prevActive) => {
                if (!prevActive) return null;
                const fresh = data.items.find((row) => row.productId === prevActive.productId);
                if (!fresh) {
                    setDirtyProductId((prevDirty) =>
                        prevDirty === prevActive.productId ? null : prevDirty
                    );
                    return null;
                }
                return fresh;
            });
        } catch (error) {
            if (reqId !== latestListReqRef.current) return;
            const message =
                error instanceof Error
                    ? error.message
                    : "Failed to load raw materials landed cost data.";
            setListError(message);
            setItems([]);
            setTotalItems(0);
            toast.error(message);
        } finally {
            if (reqId === latestListReqRef.current) {
                setIsLoadingList(false);
            }
        }
    }, []);

    useEffect(() => {
        void loadFilters();
    }, [loadFilters]);

    useEffect(() => {
        void loadList(filters);
    }, [filters, loadList]);

    // Warn before closing/reloading tab when an item has unsaved quote edits
    useEffect(() => {
        if (dirtyProductId === null) return;
        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", handleBeforeUnload);
        return () => window.removeEventListener("beforeunload", handleBeforeUnload);
    }, [dirtyProductId]);

    // Debounce search input -> filters.q
    useEffect(() => {
        if (!initializedSearchRef.current) {
            initializedSearchRef.current = true;
            return;
        }
        const timer = window.setTimeout(() => {
            setFilters((prev) =>
                prev.q === searchInput ? prev : { ...prev, q: searchInput, page: 1 }
            );
        }, 280);
        return () => window.clearTimeout(timer);
    }, [searchInput]);

    const runWithUnsavedGuard = useCallback(
        (action: () => void) => {
            if (dirtyProductId !== null) {
                setPendingDiscardAction({ type: "run", execute: action });
                return;
            }
            action();
        },
        [dirtyProductId]
    );

    const setProductTypeFilter = useCallback(
        (productTypeId: number | null) => {
            runWithUnsavedGuard(() => {
                setFilters((prev) => ({ ...prev, productTypeId, page: 1 }));
            });
        },
        [runWithUnsavedGuard]
    );

    const setSupplierFilter = useCallback(
        (supplierId: number | null) => {
            runWithUnsavedGuard(() => {
                setFilters((prev) => ({ ...prev, supplierId, page: 1 }));
            });
        },
        [runWithUnsavedGuard]
    );

    const setOnlyWithQuotes = useCallback(
        (onlyWithQuotes: boolean) => {
            runWithUnsavedGuard(() => {
                setFilters((prev) => ({ ...prev, onlyWithQuotes, page: 1 }));
            });
        },
        [runWithUnsavedGuard]
    );

    const setSortBy = useCallback(
        (sortBy: ItemSortBy) => {
            runWithUnsavedGuard(() => {
                setFilters((prev) => ({ ...prev, sortBy, page: 1 }));
            });
        },
        [runWithUnsavedGuard]
    );

    const toggleUnderThreeSuppliers = useCallback(() => {
        runWithUnsavedGuard(() => {
            setFilters((prev) => ({
                ...prev,
                underThreeSuppliers: !prev.underThreeSuppliers,
                page: 1,
            }));
        });
    }, [runWithUnsavedGuard]);

    const clearUnderThreeSuppliers = useCallback(() => {
        if (!filters.underThreeSuppliers) return;
        runWithUnsavedGuard(() => {
            setFilters((prev) =>
                prev.underThreeSuppliers ? { ...prev, underThreeSuppliers: false, page: 1 } : prev
            );
        });
    }, [filters.underThreeSuppliers, runWithUnsavedGuard]);

    const setPage = useCallback(
        (page: number) => {
            runWithUnsavedGuard(() => {
                setFilters((prev) => ({ ...prev, page }));
            });
        },
        [runWithUnsavedGuard]
    );

    const setPageSize = useCallback(
        (pageSize: number) => {
            runWithUnsavedGuard(() => {
                setFilters((prev) => ({ ...prev, pageSize, page: 1 }));
            });
        },
        [runWithUnsavedGuard]
    );

    const resetFilters = useCallback(() => {
        runWithUnsavedGuard(() => {
            setSearchInput("");
            setFilters((prev) => ({
                ...INITIAL_FILTERS,
                pageSize: prev.pageSize,
            }));
        });
    }, [runWithUnsavedGuard]);

    const refreshAll = useCallback(async () => {
        if (dirtyProductId !== null) {
            setPendingDiscardAction({
                type: "run",
                execute: () => {
                    void Promise.all([loadFilters(), loadList(filters)]);
                },
            });
            return;
        }
        await Promise.all([loadFilters(), loadList(filters)]);
    }, [dirtyProductId, filters, loadFilters, loadList]);

    const handleExportExcel = useCallback(async () => {
        if (!timeZone) {
            toast.error("Timezone setting is unavailable. Please refresh before exporting.");
            return;
        }
        setIsExporting(true);
        try {
            const payload = await fetchExportItems(filters);
            if (payload.items.length === 0) {
                toast.error("No items match the current filters to export.");
                return;
            }
            await downloadItemsExcel(payload.items, payload.timeZone);
            toast.success(`Exported ${payload.items.length} item(s) to Excel.`);
        } catch (error) {
            const message = error instanceof Error ? error.message : "Failed to export Excel.";
            toast.error(message);
        } finally {
            setIsExporting(false);
        }
    }, [filters, timeZone]);

    const openItemWithTab = useCallback(
        (item: ItemLandedCostRow, tab: WorkspaceTab) => {
            if (
                activeItem &&
                activeItem.productId === item.productId &&
                workspaceTab === tab
            ) {
                return;
            }
            if (
                activeItem &&
                dirtyProductId === activeItem.productId &&
                (activeItem.productId !== item.productId || workspaceTab !== tab)
            ) {
                setPendingDiscardAction({ type: "open", item, tab });
                return;
            }
            setActiveItem(item);
            setWorkspaceTab(tab);
        },
        [activeItem, dirtyProductId, workspaceTab]
    );

    const openItemQuotes = useCallback(
        (item: ItemLandedCostRow) => {
            openItemWithTab(item, "quotes");
        },
        [openItemWithTab]
    );

    const openItemHistory = useCallback(
        (item: ItemLandedCostRow) => {
            openItemWithTab(item, "history");
        },
        [openItemWithTab]
    );

    const requestCloseWorkspace = useCallback(() => {
        if (activeItem && dirtyProductId === activeItem.productId) {
            setPendingDiscardAction({ type: "close" });
            return;
        }
        setActiveItem(null);
    }, [activeItem, dirtyProductId]);

    const requestWorkspaceTabChange = useCallback(
        (nextTab: WorkspaceTab) => {
            if (nextTab === workspaceTab) return;
            if (activeItem && dirtyProductId === activeItem.productId && workspaceTab === "quotes") {
                setPendingDiscardAction({ type: "tab", tab: nextTab });
                return;
            }
            setWorkspaceTab(nextTab);
        },
        [activeItem, dirtyProductId, workspaceTab]
    );

    const confirmDiscardAndSwitch = useCallback(() => {
        const action = pendingDiscardAction;
        setPendingDiscardAction(null);
        setDirtyProductId(null);
        if (!action) return;
        if (action.type === "close") {
            setActiveItem(null);
        } else if (action.type === "tab") {
            setWorkspaceTab(action.tab);
        } else if (action.type === "open") {
            setActiveItem(action.item);
            setWorkspaceTab(action.tab);
        } else {
            setActiveItem(null);
            action.execute();
        }
    }, [pendingDiscardAction]);

    const cancelDiscardAndSwitch = useCallback(() => {
        setPendingDiscardAction(null);
    }, []);

    const handleItemDirtyChange = useCallback((productId: number, isDirty: boolean) => {
        setDirtyProductId((prev) => {
            if (isDirty) return productId;
            return prev === productId ? null : prev;
        });
    }, []);

    const handleItemSaved = useCallback(
        (updatedItem: ItemLandedCostRow, updatedKpis: KpiMetrics, updatedTimeZone: string) => {
            setItems((prev) =>
                prev.map((row) => (row.productId === updatedItem.productId ? updatedItem : row))
            );
            setActiveItem((prev) =>
                prev && prev.productId === updatedItem.productId ? updatedItem : prev
            );
            setKpis(updatedKpis);
            setTimeZone(updatedTimeZone);
        },
        []
    );

    const hasActiveFilters =
        filters.q.trim().length > 0 ||
        filters.productTypeId !== null ||
        filters.supplierId !== null ||
        filters.onlyWithQuotes ||
        filters.underThreeSuppliers ||
        filters.sortBy !== "quoted_first";

    return {
        filters,
        searchInput,
        setSearchInput,
        filterOptions,
        filtersError,
        isLoadingFilters,
        items,
        totalItems,
        kpis,
        timeZone,
        listError,
        isLoadingList,
        isExporting,
        hasActiveFilters,
        activeItem,
        workspaceTab,
        dirtyProductId,
        pendingDiscardAction,
        setProductTypeFilter,
        setSupplierFilter,
        setOnlyWithQuotes,
        setSortBy,
        toggleUnderThreeSuppliers,
        clearUnderThreeSuppliers,
        setPage,
        setPageSize,
        resetFilters,
        refreshAll,
        handleExportExcel,
        openItemQuotes,
        openItemHistory,
        requestCloseWorkspace,
        requestWorkspaceTabChange,
        confirmDiscardAndSwitch,
        cancelDiscardAndSwitch,
        handleItemDirtyChange,
        handleItemSaved,
    };
}
