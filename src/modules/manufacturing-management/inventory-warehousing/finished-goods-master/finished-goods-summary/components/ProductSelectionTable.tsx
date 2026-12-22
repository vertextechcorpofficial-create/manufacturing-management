"use client";

import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
    Search,
    Package,
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    CornerDownRight,
    ChevronsUpDown,
    Check,
    Star,
    ArrowRight
} from "lucide-react";
import { Product, Brand, Category } from "../types";
import { Popover, PopoverTrigger, PopoverContent } from "./ui/local-popover";
import {
    Command,
    CommandInput,
    CommandList,
    CommandEmpty,
    CommandItem
} from "./ui/local-command";

export interface PrimaryVersionSummary {
    version_id: number;
    version_name: string;
    is_primary: boolean;
}

interface ProductSelectionTableProps {
    products: Product[];
    brands: Brand[];
    categories: Category[];
    primaryVersionsMap: Record<string, PrimaryVersionSummary>;
    loading: boolean;
    actionLabel: string;
    emptySubtitle?: string;
    onSelectProduct: (productId: string) => void;
}

const PAGE_SIZE = 10;

const STATUS_OPTIONS = [
    { value: "all", label: "All Statuses" },
    { value: "active", label: "Active" },
    { value: "inactive", label: "Inactive" }
] as const;

type StatusFilter = (typeof STATUS_OPTIONS)[number]["value"];

function formatCurrency(val: number | undefined | null): string {
    if (val === undefined || val === null || !Number.isFinite(Number(val))) return "-";
    return `₱${Number(val).toLocaleString("en-PH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const ProductSelectionTable: React.FC<ProductSelectionTableProps> = ({
    products,
    brands,
    categories,
    primaryVersionsMap,
    loading,
    actionLabel,
    emptySubtitle = "Try adjusting your filters to find a finished good.",
    onSelectProduct
}) => {
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
    const [categoryFilter, setCategoryFilter] = useState<string>("all");
    const [brandFilter, setBrandFilter] = useState<string>("all");
    const [statusOpen, setStatusOpen] = useState(false);
    const [categoryOpen, setCategoryOpen] = useState(false);
    const [brandOpen, setBrandOpen] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);
    const [collapsedFamilies, setCollapsedFamilies] = useState<Record<string, boolean>>({});

    const brandMap = useMemo(() => new Map(brands.map(b => [b.brand_id, b.brand_name])), [brands]);
    const categoryMap = useMemo(() => new Map(categories.map(c => [c.category_id, c.category_name])), [categories]);

    const filteredProducts = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return products.filter(p => {
            if (statusFilter === "active" && p.status !== "Active") return false;
            if (statusFilter === "inactive" && p.status !== "Inactive") return false;
            if (categoryFilter !== "all" && String(p.product_category ?? "") !== categoryFilter) return false;
            if (brandFilter !== "all" && String(p.product_brand ?? "") !== brandFilter) return false;
            if (!q) return true;
            return (
                p.title.toLowerCase().includes(q) ||
                p.sku.toLowerCase().includes(q) ||
                (p.barcode || "").toLowerCase().includes(q)
            );
        });
    }, [products, searchQuery, statusFilter, categoryFilter, brandFilter]);

    const productFamilies = useMemo(() => {
        const filteredIds = new Set(filteredProducts.map(p => p.id));
        const childrenByParent = new Map<string, Product[]>();
        const roots: Product[] = [];

        for (const p of filteredProducts) {
            const parentKey = p.parent_id ? String(p.parent_id) : null;
            if (parentKey && filteredIds.has(parentKey)) {
                const list = childrenByParent.get(parentKey) || [];
                list.push(p);
                childrenByParent.set(parentKey, list);
            } else {
                roots.push(p);
            }
        }

        return roots.map(root => ({
            parent: root,
            children: childrenByParent.get(root.id) || []
        }));
    }, [filteredProducts]);

    const totalPages = Math.max(1, Math.ceil(productFamilies.length / PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedFamilies = useMemo(() => {
        const start = (safePage - 1) * PAGE_SIZE;
        return productFamilies.slice(start, start + PAGE_SIZE);
    }, [productFamilies, safePage]);

    const toggleFamily = (parentId: string) => {
        setCollapsedFamilies(prev => ({ ...prev, [parentId]: !prev[parentId] }));
    };

    const selectedStatusLabel = STATUS_OPTIONS.find(o => o.value === statusFilter)?.label || "All Statuses";
    const selectedCategoryLabel = categoryFilter === "all"
        ? "All Categories"
        : (categoryMap.get(Number(categoryFilter)) || "Category");
    const selectedBrandLabel = brandFilter === "all"
        ? "All Brands"
        : (brandMap.get(Number(brandFilter)) || "Brand");

    return (
        <div className="rounded-xl border bg-card shadow-2xs overflow-hidden min-h-[320px]">
            <div className="p-3.5 border-b flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
                    <div className="relative flex-1 min-w-[220px] max-w-sm">
                        <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                            type="text"
                            value={searchQuery}
                            onChange={(e) => {
                                setSearchQuery(e.target.value);
                                setCurrentPage(1);
                            }}
                            placeholder="Search SKU, product name, or barcode..."
                            className="w-full h-9 rounded-lg border bg-background pl-9 pr-3 text-xs focus:outline-none focus:ring-2 focus:ring-primary/30"
                        />
                    </div>

                    {/* Status Combobox */}
                    <Popover open={statusOpen} onOpenChange={setStatusOpen}>
                        <PopoverTrigger asChild>
                            <button
                                type="button"
                                className="inline-flex items-center justify-between gap-2 h-9 rounded-lg border bg-background px-3 text-xs font-medium hover:bg-muted/50 min-w-[130px] cursor-pointer"
                            >
                                <span>{selectedStatusLabel}</span>
                                <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground" />
                            </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-44 p-0" align="start">
                            <Command>
                                <CommandInput placeholder="Filter status..." />
                                <CommandList>
                                    <CommandEmpty>No status found.</CommandEmpty>
                                    {STATUS_OPTIONS.map((opt) => (
                                        <CommandItem
                                            key={opt.value}
                                            value={opt.label}
                                            onSelect={() => {
                                                setStatusFilter(opt.value);
                                                setCurrentPage(1);
                                                setStatusOpen(false);
                                            }}
                                            className="flex items-center justify-between text-xs cursor-pointer"
                                        >
                                            <span>{opt.label}</span>
                                            {statusFilter === opt.value && <Check className="h-3.5 w-3.5 text-primary" />}
                                        </CommandItem>
                                    ))}
                                </CommandList>
                            </Command>
                        </PopoverContent>
                    </Popover>

                    {/* Category Combobox */}
                    <Popover open={categoryOpen} onOpenChange={setCategoryOpen}>
                        <PopoverTrigger asChild>
                            <button
                                type="button"
                                className="inline-flex items-center justify-between gap-2 h-9 rounded-lg border bg-background px-3 text-xs font-medium hover:bg-muted/50 min-w-[150px] max-w-[200px] cursor-pointer"
                            >
                                <span className="truncate">{selectedCategoryLabel}</span>
                                <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-56 p-0" align="start">
                            <Command>
                                <CommandInput placeholder="Filter category..." />
                                <CommandList className="max-h-60 overflow-y-auto">
                                    <CommandEmpty>No category found.</CommandEmpty>
                                    <CommandItem
                                        value="All Categories"
                                        onSelect={() => {
                                            setCategoryFilter("all");
                                            setCurrentPage(1);
                                            setCategoryOpen(false);
                                        }}
                                        className="flex items-center justify-between text-xs cursor-pointer"
                                    >
                                        <span>All Categories</span>
                                        {categoryFilter === "all" && <Check className="h-3.5 w-3.5 text-primary" />}
                                    </CommandItem>
                                    {categories.map((cat) => (
                                        <CommandItem
                                            key={cat.category_id}
                                            value={cat.category_name}
                                            onSelect={() => {
                                                setCategoryFilter(String(cat.category_id));
                                                setCurrentPage(1);
                                                setCategoryOpen(false);
                                            }}
                                            className="flex items-center justify-between text-xs cursor-pointer"
                                        >
                                            <span className="truncate">{cat.category_name}</span>
                                            {categoryFilter === String(cat.category_id) && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                                        </CommandItem>
                                    ))}
                                </CommandList>
                            </Command>
                        </PopoverContent>
                    </Popover>

                    {/* Brand Combobox */}
                    <Popover open={brandOpen} onOpenChange={setBrandOpen}>
                        <PopoverTrigger asChild>
                            <button
                                type="button"
                                className="inline-flex items-center justify-between gap-2 h-9 rounded-lg border bg-background px-3 text-xs font-medium hover:bg-muted/50 min-w-[140px] max-w-[190px] cursor-pointer"
                            >
                                <span className="truncate">{selectedBrandLabel}</span>
                                <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                            </button>
                        </PopoverTrigger>
                        <PopoverContent className="w-52 p-0" align="start">
                            <Command>
                                <CommandInput placeholder="Filter brand..." />
                                <CommandList className="max-h-60 overflow-y-auto">
                                    <CommandEmpty>No brand found.</CommandEmpty>
                                    <CommandItem
                                        value="All Brands"
                                        onSelect={() => {
                                            setBrandFilter("all");
                                            setCurrentPage(1);
                                            setBrandOpen(false);
                                        }}
                                        className="flex items-center justify-between text-xs cursor-pointer"
                                    >
                                        <span>All Brands</span>
                                        {brandFilter === "all" && <Check className="h-3.5 w-3.5 text-primary" />}
                                    </CommandItem>
                                    {brands.map((brand) => (
                                        <CommandItem
                                            key={brand.brand_id}
                                            value={brand.brand_name}
                                            onSelect={() => {
                                                setBrandFilter(String(brand.brand_id));
                                                setCurrentPage(1);
                                                setBrandOpen(false);
                                            }}
                                            className="flex items-center justify-between text-xs cursor-pointer"
                                        >
                                            <span className="truncate">{brand.brand_name}</span>
                                            {brandFilter === String(brand.brand_id) && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                                        </CommandItem>
                                    ))}
                                </CommandList>
                            </Command>
                        </PopoverContent>
                    </Popover>
                </div>

                <div className="text-xs text-muted-foreground tabular-nums">
                    {productFamilies.length} famil{productFamilies.length === 1 ? "y" : "ies"} • {filteredProducts.length} finished good{filteredProducts.length === 1 ? "" : "s"}
                </div>
            </div>

            {loading ? (
                <div className="p-4 space-y-2.5">
                    {Array.from({ length: 6 }).map((_, i) => (
                        <div key={i} className="h-12 rounded-lg bg-muted/50 animate-pulse" />
                    ))}
                </div>
            ) : paginatedFamilies.length === 0 ? (
                <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="p-12 text-center space-y-2"
                >
                    <Package className="h-8 w-8 mx-auto text-muted-foreground opacity-40" />
                    <h2 className="text-sm font-semibold">No finished goods found</h2>
                    <p className="text-xs text-muted-foreground">
                        {emptySubtitle}
                    </p>
                </motion.div>
            ) : (
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                        <thead>
                            <tr className="border-b bg-muted/30 text-muted-foreground font-semibold">
                                <th className="px-4 py-3">SKU</th>
                                <th className="px-4 py-3">Product Name / Family</th>
                                <th className="px-4 py-3">Brand / Category</th>
                                <th className="px-4 py-3">Base UOM</th>
                                <th className="px-4 py-3 text-right">Target Price</th>
                                <th className="px-4 py-3">Status</th>
                                <th className="px-4 py-3">Primary Version</th>
                                <th className="px-4 py-3 text-right whitespace-nowrap">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {paginatedFamilies.map(({ parent, children }, fIdx) => {
                                const isCollapsed = Boolean(collapsedFamilies[parent.id]);
                                const parentBrand = parent.product_brand ? brandMap.get(parent.product_brand) : null;
                                const parentCat = parent.product_category ? categoryMap.get(parent.product_category) : null;

                                return (
                                    <React.Fragment key={parent.id}>
                                        <motion.tr
                                            initial={{ opacity: 0, y: -5 }}
                                            animate={{ opacity: 1, y: 0 }}
                                            transition={{ delay: Math.min(fIdx * 0.025, 0.2) }}
                                            onClick={() => onSelectProduct(parent.id)}
                                            className="hover:bg-muted/30 transition cursor-pointer"
                                        >
                                            <td className="px-4 py-3 font-semibold font-mono whitespace-nowrap">
                                                <div className="flex items-center gap-1.5">
                                                    {children.length > 0 ? (
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                toggleFamily(parent.id);
                                                            }}
                                                            className="inline-flex h-5 w-5 items-center justify-center rounded border bg-background hover:bg-muted text-muted-foreground cursor-pointer shrink-0"
                                                            title={isCollapsed ? "Expand variants" : "Collapse variants"}
                                                        >
                                                            {isCollapsed ? (
                                                                <ChevronRight className="h-3.5 w-3.5" />
                                                            ) : (
                                                                <ChevronDown className="h-3.5 w-3.5" />
                                                            )}
                                                        </button>
                                                    ) : (
                                                        <span className="w-5 shrink-0" />
                                                    )}
                                                    <span>{parent.sku}</span>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <span className="font-semibold text-foreground">{parent.title}</span>
                                                    {children.length > 0 && (
                                                        <span className="rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 text-[10px] font-semibold text-primary">
                                                            {children.length} variant{children.length === 1 ? "" : "s"}
                                                        </span>
                                                    )}
                                                </div>
                                                {parent.barcode && (
                                                    <div className="text-[11px] text-muted-foreground">Barcode: {parent.barcode}</div>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-muted-foreground">
                                                <div>{parentBrand || "-"}</div>
                                                <div className="text-[11px] opacity-80">{parentCat || "-"}</div>
                                            </td>
                                            <td className="px-4 py-3 whitespace-nowrap">
                                                <span className="rounded border bg-background px-2 py-0.5 font-medium">
                                                    {parent.baseUom || "-"}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-right font-semibold tabular-nums whitespace-nowrap">
                                                {formatCurrency(parent.targetSellingPrice)}
                                            </td>
                                            <td className="px-4 py-3">
                                                <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                                    parent.status === "Active"
                                                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                        : "border-border bg-muted text-muted-foreground"
                                                }`}>
                                                    {parent.status}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 whitespace-nowrap">
                                                {primaryVersionsMap[parent.id] ? (
                                                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                                        <Star className="h-3 w-3 fill-emerald-500 shrink-0" />
                                                        {primaryVersionsMap[parent.id].version_name}
                                                    </span>
                                                ) : (
                                                    <span className="text-muted-foreground">-</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 text-right whitespace-nowrap">
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onSelectProduct(parent.id);
                                                    }}
                                                    className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border bg-background px-2.5 py-1 text-xs font-semibold hover:bg-muted transition cursor-pointer"
                                                >
                                                    {actionLabel} <ArrowRight className="h-3 w-3 shrink-0" />
                                                </button>
                                            </td>
                                        </motion.tr>

                                        {!isCollapsed && children.map((child) => {
                                            const childBrand = child.product_brand ? brandMap.get(child.product_brand) : null;
                                            const childCat = child.product_category ? categoryMap.get(child.product_category) : null;
                                            return (
                                                <tr
                                                    key={child.id}
                                                    onClick={() => onSelectProduct(child.id)}
                                                    className="bg-muted/20 hover:bg-muted/40 transition cursor-pointer"
                                                >
                                                    <td className="px-4 py-2.5 font-mono whitespace-nowrap">
                                                        <div className="flex items-center gap-1.5 pl-6 text-muted-foreground">
                                                            <CornerDownRight className="h-3.5 w-3.5 shrink-0 opacity-60" />
                                                            <span className="font-medium text-foreground">{child.sku}</span>
                                                        </div>
                                                    </td>
                                                    <td className="px-4 py-2.5">
                                                        <div className="flex flex-wrap items-center gap-1.5">
                                                            <span className="font-medium text-foreground">{child.title}</span>
                                                            <span className="rounded border bg-background px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                                                                Variant
                                                            </span>
                                                        </div>
                                                        {child.barcode && (
                                                            <div className="text-[11px] text-muted-foreground">Barcode: {child.barcode}</div>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-2.5 text-muted-foreground">
                                                        <div>{childBrand || "-"}</div>
                                                        <div className="text-[11px] opacity-80">{childCat || "-"}</div>
                                                    </td>
                                                    <td className="px-4 py-2.5 whitespace-nowrap">
                                                        <span className="rounded border bg-background px-2 py-0.5 font-medium">
                                                            {child.baseUom || "-"}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-2.5 text-right font-medium tabular-nums whitespace-nowrap">
                                                        {formatCurrency(child.targetSellingPrice)}
                                                    </td>
                                                    <td className="px-4 py-2.5">
                                                        <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                                                            child.status === "Active"
                                                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                                : "border-border bg-muted text-muted-foreground"
                                                        }`}>
                                                            {child.status}
                                                        </span>
                                                    </td>
                                                    <td className="px-4 py-2.5 whitespace-nowrap">
                                                        {primaryVersionsMap[child.id] ? (
                                                            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                                                                <Star className="h-3 w-3 fill-emerald-500 shrink-0" />
                                                                {primaryVersionsMap[child.id].version_name}
                                                            </span>
                                                        ) : (
                                                            <span className="text-muted-foreground">-</span>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                onSelectProduct(child.id);
                                                            }}
                                                            className="inline-flex items-center gap-1 whitespace-nowrap shrink-0 rounded-md border bg-background px-2.5 py-1 text-xs font-semibold hover:bg-muted transition cursor-pointer"
                                                        >
                                                            {actionLabel} <ArrowRight className="h-3 w-3 shrink-0" />
                                                        </button>
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </React.Fragment>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}

            {/* Pagination */}
            {totalPages > 1 && (
                <div className="flex items-center justify-between px-4 py-3 border-t text-xs">
                    <span className="text-muted-foreground tabular-nums">
                        Page {safePage} of {totalPages}
                    </span>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            disabled={safePage <= 1}
                            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                            className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 font-medium disabled:opacity-40 cursor-pointer"
                        >
                            <ChevronLeft className="h-3.5 w-3.5" /> Prev
                        </button>
                        <button
                            type="button"
                            disabled={safePage >= totalPages}
                            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                            className="inline-flex items-center gap-1 rounded-md border bg-background px-2.5 py-1 font-medium disabled:opacity-40 cursor-pointer"
                        >
                            Next <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                    </div>
                </div>
            )}
        </div>
    );
};
