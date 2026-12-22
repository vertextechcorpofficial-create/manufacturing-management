"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import {
    Search,
    Plus,
    Package,
    Save,
    Loader2,
    ChevronLeft,
    ChevronRight,
    ChevronDown,
    CornerDownRight,
    AlertCircle,
    RotateCcw,
    Pencil,
    ArrowLeft,
    ChevronsUpDown,
    Check,
    Star
} from "lucide-react";
import { toast } from "sonner";
import {
    Product,
    Brand,
    Category,
    Unit,
    ProductClass,
    ProductSegment,
    ProductSection
} from "./types";
import { ProductDetailsTab } from "./components/ProductDetailsTab";
import { RegisterProductModal } from "./components/RegisterProductModal";
import { Popover, PopoverTrigger, PopoverContent } from "./components/ui/local-popover";
import {
    Command,
    CommandInput,
    CommandList,
    CommandEmpty,
    CommandItem
} from "./components/ui/local-command";
import {
    fetchFinishedGoodsProducts,
    fetchPrimaryVersionsMap,
    fetchBrands,
    fetchCategories,
    fetchUnits,
    fetchClasses,
    fetchSegments,
    fetchSections,
    createBrand,
    createCategory,
    createClass,
    createSegment,
    createSection,
    registerProduct,
    updateProduct,
    INITIAL_REGISTER_FORM,
    type PrimaryVersionSummary,
    type RegisterFormState,
    type RegisterFormField,
    type RegisterFormErrors
} from "./services/registration-api";
import {
    getProductEditValidationErrors,
    getProductRegistrationValidationErrors
} from "./product-validation";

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

export default function FinishedGoodsRegistrationModule() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const requestedProductId = searchParams.get("productId");

    const [products, setProducts] = useState<Product[]>([]);
    const [primaryVersionsMap, setPrimaryVersionsMap] = useState<Record<string, PrimaryVersionSummary>>({});
    const [brands, setBrands] = useState<Brand[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [units, setUnits] = useState<Unit[]>([]);
    const [classes, setClasses] = useState<ProductClass[]>([]);
    const [segments, setSegments] = useState<ProductSegment[]>([]);
    const [sections, setSections] = useState<ProductSection[]>([]);

    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    // Table filters & pagination
    const [searchQuery, setSearchQuery] = useState("");
    const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
    const [categoryFilter, setCategoryFilter] = useState<string>("all");
    const [brandFilter, setBrandFilter] = useState<string>("all");
    const [statusOpen, setStatusOpen] = useState(false);
    const [categoryOpen, setCategoryOpen] = useState(false);
    const [brandOpen, setBrandOpen] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);
    const [collapsedFamilies, setCollapsedFamilies] = useState<Record<string, boolean>>({});

    // Product Details page states
    const [editingProductId, setEditingProductId] = useState<string | null>(null);
    const [editedDetails, setEditedDetails] = useState<Partial<Product>>({});
    const [editFieldErrors, setEditFieldErrors] = useState<Record<string, string>>({});
    const [isEditingDetails, setIsEditingDetails] = useState(false);
    const closingDetailRef = React.useRef(false);

    // Register Modal states
    const [isRegisterModalOpen, setIsRegisterModalOpen] = useState(false);
    const [registrationType, setRegistrationType] = useState<"parent" | "child">("parent");
    const [registerForm, setRegisterForm] = useState<RegisterFormState>(INITIAL_REGISTER_FORM);
    const [registerFormErrors, setRegisterFormErrors] = useState<RegisterFormErrors>({});

    const loadAllData = useCallback(async () => {
        setLoading(true);
        setLoadError(null);
        try {
            const [prodList, primaryMap, brandList, catList, unitList, classList, segList, secList] = await Promise.all([
                fetchFinishedGoodsProducts(),
                fetchPrimaryVersionsMap(),
                fetchBrands(),
                fetchCategories(),
                fetchUnits(),
                fetchClasses(),
                fetchSegments(),
                fetchSections()
            ]);
            setProducts(prodList);
            setPrimaryVersionsMap(primaryMap);
            setBrands(brandList);
            setCategories(catList);
            setUnits(unitList);
            setClasses(classList);
            setSegments(segList);
            setSections(secList);
        } catch (err) {
            const msg = err instanceof Error ? err.message : "Failed to load finished goods catalog.";
            setLoadError(msg);
            toast.error(msg);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        loadAllData();
    }, [loadAllData]);

    const openProductDetails = useCallback((prod: Product) => {
        closingDetailRef.current = false;
        setEditingProductId(prod.id);
        setEditedDetails({ ...prod });
        setEditFieldErrors({});
        setIsEditingDetails(false);
        if (requestedProductId !== prod.id) {
            router.replace(`/mm/inventory-warehousing/finished-goods-master/finished-goods-registration?productId=${encodeURIComponent(prod.id)}`);
        }
    }, [requestedProductId, router]);

    const closeProductDetails = useCallback(() => {
        closingDetailRef.current = true;
        setEditingProductId(null);
        setEditedDetails({});
        setEditFieldErrors({});
        setIsEditingDetails(false);
        if (requestedProductId) {
            router.replace("/mm/inventory-warehousing/finished-goods-master/finished-goods-registration");
        }
    }, [requestedProductId, router]);

    // Auto-open product details page when navigated directly with ?productId=
    useEffect(() => {
        if (!requestedProductId) {
            closingDetailRef.current = false;
            return;
        }
        if (closingDetailRef.current || products.length === 0) return;
        const found = products.find(p => p.id === requestedProductId || p.sku === requestedProductId);
        if (found && editingProductId !== found.id) {
            queueMicrotask(() => {
                setEditingProductId(found.id);
                setEditedDetails({ ...found });
                setEditFieldErrors({});
                setIsEditingDetails(false);
            });
        }
    }, [requestedProductId, products, editingProductId]);

    const selectedProduct = useMemo(
        () => (editingProductId ? products.find(p => p.id === editingProductId) || null : null),
        [products, editingProductId]
    );

    const cancelEditMode = useCallback(() => {
        if (!selectedProduct) return;
        setEditedDetails({ ...selectedProduct });
        setEditFieldErrors({});
        setIsEditingDetails(false);
    }, [selectedProduct]);

    const brandMap = useMemo(() => new Map(brands.map(b => [b.brand_id, b.brand_name])), [brands]);
    const categoryMap = useMemo(() => new Map(categories.map(c => [c.category_id, c.category_name])), [categories]);

    const hasChanges = useMemo(() => {
        if (!selectedProduct) return false;
        const norm = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
        const normNum = (v: unknown, fb = 0) => {
            const n = Number(v);
            return Number.isFinite(n) ? n : fb;
        };
        if (editedDetails.title !== undefined && norm(editedDetails.title) !== norm(selectedProduct.title)) return true;
        if (editedDetails.sku !== undefined && norm(editedDetails.sku) !== norm(selectedProduct.sku)) return true;
        if (editedDetails.description !== undefined && norm(editedDetails.description) !== norm(selectedProduct.description)) return true;
        if (editedDetails.barcode !== undefined && norm(editedDetails.barcode) !== norm(selectedProduct.barcode)) return true;
        if (editedDetails.baseUom !== undefined && norm(editedDetails.baseUom) !== norm(selectedProduct.baseUom)) return true;
        if (editedDetails.product_brand !== undefined && norm(editedDetails.product_brand) !== norm(selectedProduct.product_brand)) return true;
        if (editedDetails.product_category !== undefined && norm(editedDetails.product_category) !== norm(selectedProduct.product_category)) return true;
        if (editedDetails.product_class !== undefined && norm(editedDetails.product_class) !== norm(selectedProduct.product_class)) return true;
        if (editedDetails.product_segment !== undefined && norm(editedDetails.product_segment) !== norm(selectedProduct.product_segment)) return true;
        if (editedDetails.product_section !== undefined && norm(editedDetails.product_section) !== norm(selectedProduct.product_section)) return true;
        if (editedDetails.product_shelf_life !== undefined && normNum(editedDetails.product_shelf_life) !== normNum(selectedProduct.product_shelf_life)) return true;
        if (editedDetails.unit_of_measurement_count !== undefined && normNum(editedDetails.unit_of_measurement_count) !== normNum(selectedProduct.unit_of_measurement_count)) return true;
        if (editedDetails.maintaining_quantity !== undefined && normNum(editedDetails.maintaining_quantity) !== normNum(selectedProduct.maintaining_quantity)) return true;
        if (editedDetails.targetSellingPrice !== undefined && normNum(editedDetails.targetSellingPrice) !== normNum(selectedProduct.targetSellingPrice)) return true;
        if (editedDetails.densityFactor !== undefined && normNum(editedDetails.densityFactor, 1) !== normNum(selectedProduct.densityFactor, 1)) return true;
        if (editedDetails.product_image !== undefined && norm(editedDetails.product_image) !== norm(selectedProduct.product_image)) return true;
        if (editedDetails.parent_id !== undefined && norm(editedDetails.parent_id) !== norm(selectedProduct.parent_id)) return true;
        if (editedDetails.status !== undefined && norm(editedDetails.status).toLowerCase() !== norm(selectedProduct.status).toLowerCase()) return true;
        if (editedDetails.has_bom !== undefined) {
            const currentHasBom = selectedProduct.has_bom !== undefined
                ? Boolean(selectedProduct.has_bom)
                : selectedProduct.has_versions !== false;
            if (Boolean(editedDetails.has_bom) !== currentHasBom) return true;
        }
        return false;
    }, [editedDetails, selectedProduct]);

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

    const handleDetailChange = (field: keyof Product, value: unknown) => {
        setEditedDetails(prev => ({ ...prev, [field]: value }));
        const errorKeys: Partial<Record<keyof Product, string>> = {
            title: "title",
            sku: "sku",
            product_brand: "productBrand",
            product_category: "productCategory",
            baseUom: "unit_of_measurement",
            unit_of_measurement_count: "unitOfMeasurementCount",
            densityFactor: "densityFactor",
            product_shelf_life: "productShelfLife",
            maintaining_quantity: "maintainingQuantity"
        };
        const key = errorKeys[field];
        if (key) {
            setEditFieldErrors(prev => {
                const next = { ...prev };
                delete next[key];
                return next;
            });
        }
    };

    const handleSaveProductDetails = async () => {
        if (!selectedProduct) return;

        const matchedUnit = units.find(u =>
            u.unit_shortcut === editedDetails.baseUom || u.unit_name === editedDetails.baseUom
        );
        const unitId = matchedUnit ? matchedUnit.unit_id : null;

        const resolvedHasBom = editedDetails.has_bom !== undefined
            ? Boolean(editedDetails.has_bom)
            : (selectedProduct.has_bom !== undefined
                ? Boolean(selectedProduct.has_bom)
                : selectedProduct.has_versions !== false);

        const validationErrors = getProductEditValidationErrors({
            title: editedDetails.title ?? selectedProduct.title,
            sku: editedDetails.sku ?? selectedProduct.sku,
            productBrand: editedDetails.product_brand,
            productCategory: editedDetails.product_category,
            unit_of_measurement: unitId,
            unitOfMeasurementCount: editedDetails.unit_of_measurement_count,
            densityFactor: editedDetails.densityFactor,
            expected_yield_percentage: 100,
            productShelfLife: editedDetails.product_shelf_life,
            maintainingQuantity: editedDetails.maintaining_quantity,
            has_bom: resolvedHasBom
        });

        if (Object.keys(validationErrors).length > 0) {
            setEditFieldErrors(validationErrors);
            toast.error("Please complete all required product fields before saving.");
            return;
        }

        setSaving(true);
        try {
            const resolvedStatus = editedDetails.status ?? selectedProduct.status;
            await updateProduct(Number(selectedProduct.id), {
                product_name: (editedDetails.title ?? selectedProduct.title).trim(),
                product_code: (editedDetails.sku ?? selectedProduct.sku).trim(),
                short_description: editedDetails.description ?? "",
                barcode: editedDetails.barcode ?? "",
                unit_of_measurement: unitId,
                unit_of_measurement_count: editedDetails.unit_of_measurement_count !== undefined ? Number(editedDetails.unit_of_measurement_count) : undefined,
                price_per_unit: Number(editedDetails.targetSellingPrice ?? 0),
                density_factor: editedDetails.densityFactor !== undefined && editedDetails.densityFactor !== null
                    ? Number(editedDetails.densityFactor)
                    : null,
                product_brand: editedDetails.product_brand ?? null,
                product_category: editedDetails.product_category ?? null,
                product_class: editedDetails.product_class ?? null,
                product_segment: editedDetails.product_segment ?? null,
                product_section: editedDetails.product_section ?? null,
                product_shelf_life: editedDetails.product_shelf_life !== undefined ? Number(editedDetails.product_shelf_life) : null,
                maintaining_quantity: editedDetails.maintaining_quantity !== undefined && editedDetails.maintaining_quantity !== null
                    ? Number(editedDetails.maintaining_quantity)
                    : null,
                product_image: editedDetails.product_image ?? null,
                parent_id: editedDetails.parent_id ?? null,
                has_bom: resolvedHasBom ? 1 : 0,
                status: resolvedStatus,
                isActive: resolvedStatus === "Active" ? 1 : 0
            });
            toast.success("Product details saved successfully.");
            const refreshed = await fetchFinishedGoodsProducts();
            setProducts(refreshed);
            const updated = refreshed.find(p => p.id === selectedProduct.id);
            setEditedDetails(updated ? { ...updated } : { ...selectedProduct, ...editedDetails });
            setEditFieldErrors({});
            setIsEditingDetails(false);
        } catch (err) {
            const typed = err as Error & { fields?: Record<string, string> };
            if (typed.fields) setEditFieldErrors(typed.fields);
            toast.error(typed.message || "Failed to save product details.");
        } finally {
            setSaving(false);
        }
    };

    const handleRegisterProduct = async (e: React.FormEvent, regType: "parent" | "child") => {
        e.preventDefault();
        const matchedUnit = units.find(u => u.unit_shortcut === registerForm.baseUom || u.unit_name === registerForm.baseUom);
        const unitId = matchedUnit ? matchedUnit.unit_id : null;

        const hasBom = registerForm.hasBom !== false;
        const registrationPayload = {
            productDetails: {
                product_name: registerForm.title.trim(),
                product_code: registerForm.sku.trim(),
                short_description: registerForm.description || "",
                barcode: registerForm.barcode || "",
                unit_of_measurement: unitId,
                unit_of_measurement_count: Number(registerForm.uomCount || 0),
                price_per_unit: Number(registerForm.targetSellingPrice || 0),
                cost_per_unit: Number(registerForm.costPerUnit || 0),
                density_factor: registerForm.densityFactor ? Number(registerForm.densityFactor) : null,
                product_brand: registerForm.brandId ? Number(registerForm.brandId) : null,
                product_category: registerForm.categoryId ? Number(registerForm.categoryId) : null,
                product_class: registerForm.classId ? Number(registerForm.classId) : null,
                product_segment: registerForm.segmentId ? Number(registerForm.segmentId) : null,
                product_section: registerForm.sectionId ? Number(registerForm.sectionId) : null,
                product_shelf_life: registerForm.shelfLife ? Number(registerForm.shelfLife) : null,
                maintaining_quantity: registerForm.maintainingQuantity !== "" ? Number(registerForm.maintainingQuantity) : null,
                product_image: registerForm.productImage || null,
                parent_id: regType === "child" && registerForm.parentId ? Number(registerForm.parentId) : null,
                product_type: 388
            },
            expectedYield: hasBom ? (registerForm.expectedYield || "100") : undefined,
            versionName: hasBom ? (registerForm.versionName || "v1.0") : undefined,
            hasBom,
            has_bom: hasBom,
            registrationType: regType
        };

        const errors = getProductRegistrationValidationErrors(registrationPayload);

        if (Object.keys(errors).length > 0) {
            const mappedErrors: RegisterFormErrors = {};
            if (errors.title) mappedErrors.title = errors.title;
            if (errors.sku) mappedErrors.sku = errors.sku;
            if (errors.productBrand) mappedErrors.brandId = errors.productBrand;
            if (errors.productCategory) mappedErrors.categoryId = errors.productCategory;
            if (errors.unit_of_measurement) mappedErrors.baseUom = errors.unit_of_measurement;
            if (errors.unitOfMeasurementCount) mappedErrors.uomCount = errors.unitOfMeasurementCount;
            if (errors.densityFactor) mappedErrors.densityFactor = errors.densityFactor;
            if (errors.productShelfLife) mappedErrors.shelfLife = errors.productShelfLife;
            if (errors.maintainingQuantity) mappedErrors.maintainingQuantity = errors.maintainingQuantity;
            if (errors.expectedYield) mappedErrors.expectedYield = errors.expectedYield;
            if (regType === "child" && !registerForm.parentId) mappedErrors.parentId = "Parent product is required.";
            setRegisterFormErrors(mappedErrors);
            toast.error("Please fill in all required registration fields.");
            return;
        }

        setSaving(true);
        try {
            await registerProduct(registrationPayload);
            toast.success(`Registered "${registerForm.title.trim()}" successfully.`);
            setIsRegisterModalOpen(false);
            setRegisterForm(INITIAL_REGISTER_FORM);
            setRegisterFormErrors({});

            const refreshed = await fetchFinishedGoodsProducts();
            setProducts(refreshed);
        } catch (err) {
            const typed = err as Error & { fields?: Record<string, string> };
            if (typed.fields) setRegisterFormErrors(typed.fields as RegisterFormErrors);
            toast.error(typed.message || "Failed to register product.");
        } finally {
            setSaving(false);
        }
    };

    const handleCreateBrand = async (name: string) => {
        try {
            const created = await createBrand(name);
            setBrands(prev => [...prev, created]);
            toast.success(`Brand "${name}" added.`);
            return created.brand_id;
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to add brand.");
            return undefined;
        }
    };

    const handleCreateCategory = async (name: string) => {
        try {
            const created = await createCategory(name);
            setCategories(prev => [...prev, created]);
            toast.success(`Category "${name}" added.`);
            return created.category_id;
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to add category.");
            return undefined;
        }
    };

    const handleCreateClass = async (name: string) => {
        try {
            const created = await createClass(name);
            setClasses(prev => [...prev, created]);
            toast.success(`Class "${name}" added.`);
            return created.class_id;
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to add class.");
            return undefined;
        }
    };

    const handleCreateSegment = async (name: string) => {
        try {
            const created = await createSegment(name);
            setSegments(prev => [...prev, created]);
            toast.success(`Segment "${name}" added.`);
            return created.segment_id;
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to add segment.");
            return undefined;
        }
    };

    const handleCreateSection = async (name: string) => {
        try {
            const created = await createSection(name);
            setSections(prev => [...prev, created]);
            toast.success(`Section "${name}" added.`);
            return created.section_id;
        } catch (err) {
            toast.error(err instanceof Error ? err.message : "Failed to add section.");
            return undefined;
        }
    };

    const brandOptions = useMemo(() => brands.map(b => ({ value: String(b.brand_id), label: b.brand_name })), [brands]);
    const categoryOptions = useMemo(() => categories.map(c => ({ value: String(c.category_id), label: c.category_name })), [categories]);
    const classOptions = useMemo(() => classes.map(c => ({ value: String(c.class_id), label: c.class_name })), [classes]);
    const segmentOptions = useMemo(() => segments.map(s => ({ value: String(s.segment_id), label: s.segment_name })), [segments]);
    const sectionOptions = useMemo(() => sections.map(s => ({ value: String(s.section_id), label: s.section_name })), [sections]);
    const uomOptions = useMemo(() => units.map(u => ({ value: u.unit_shortcut || u.unit_name, label: `${u.unit_name} (${u.unit_shortcut})` })), [units]);
    const parentOptions = useMemo(
        () => products.filter(p => !p.parent_id).map(p => ({ value: p.id, label: `${p.identityKey || p.title} (${p.sku})` })),
        [products]
    );

    const clearRegisterFormError = (field: RegisterFormField) => {
        setRegisterFormErrors(prev => {
            const next = { ...prev };
            delete next[field];
            return next;
        });
    };

    const selectedStatusLabel = STATUS_OPTIONS.find(o => o.value === statusFilter)?.label || "All Statuses";
    const selectedCategoryLabel = categoryFilter === "all"
        ? "All Categories"
        : (categoryMap.get(Number(categoryFilter)) || "Category");
    const selectedBrandLabel = brandFilter === "all"
        ? "All Brands"
        : (brandMap.get(Number(brandFilter)) || "Brand");

    return (
        <div className="space-y-4">
            <AnimatePresence mode="wait">
                {selectedProduct ? (
                    <motion.div
                        key={`detail-${selectedProduct.id}`}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.15 }}
                        className="space-y-4"
                    >
                        {/* Full-Page Product Details Header */}
                        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
                            <div className="min-w-0 space-y-1.5">
                                <button
                                    type="button"
                                    disabled={saving}
                                    onClick={closeProductDetails}
                                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground transition cursor-pointer disabled:opacity-50"
                                >
                                    <ArrowLeft className="h-3.5 w-3.5" />
                                    Back to Finished Goods Registration
                                </button>
                                <div className="flex flex-wrap items-center gap-2">
                                    <h1 className="text-lg font-bold tracking-tight truncate">
                                        {selectedProduct.sku} — {selectedProduct.title}
                                    </h1>
                                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                        isEditingDetails
                                            ? "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300"
                                            : "border-primary/25 bg-primary/10 text-primary"
                                    }`}>
                                        {isEditingDetails ? "Editing" : "View Mode"}
                                    </span>
                                </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                                {!isEditingDetails ? (
                                    <button
                                        type="button"
                                        onClick={() => setIsEditingDetails(true)}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 transition cursor-pointer"
                                    >
                                        <Pencil className="h-3.5 w-3.5" />
                                        Edit Product
                                    </button>
                                ) : (
                                    <>
                                        {hasChanges && (
                                            <span className="text-xs font-medium text-amber-600 dark:text-amber-400 mr-1">
                                                Unsaved changes
                                            </span>
                                        )}
                                        <button
                                            type="button"
                                            disabled={saving}
                                            onClick={cancelEditMode}
                                            className="rounded-lg border bg-background px-3.5 py-2 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                                        >
                                            Cancel
                                        </button>
                                        <button
                                            type="button"
                                            disabled={saving || !hasChanges}
                                            onClick={handleSaveProductDetails}
                                            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                                        >
                                            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                                            Save Changes
                                        </button>
                                    </>
                                )}
                            </div>
                        </div>

                        {/* Full-Page Product Details Content */}
                        <div className="rounded-xl border bg-card p-5 shadow-2xs">
                            <ProductDetailsTab
                                editedDetails={editedDetails}
                                editFieldErrors={editFieldErrors}
                                handleDetailChange={handleDetailChange}
                                customOverhead={0}
                                handleCustomOverheadChange={() => {}}
                                selectedProduct={selectedProduct}
                                units={units}
                                brands={brands}
                                categories={categories}
                                classes={classes}
                                segments={segments}
                                sections={sections}
                                handleCreateBrand={handleCreateBrand}
                                handleCreateCategory={handleCreateCategory}
                                handleCreateClass={handleCreateClass}
                                handleCreateSegment={handleCreateSegment}
                                handleCreateSection={handleCreateSection}
                                products={products}
                                derivedCostPerUnit={selectedProduct.cost_per_unit}
                                readOnly={!isEditingDetails}
                                onSelectProduct={openProductDetails}
                            />
                        </div>

                        {/* Bottom Edit Action Bar */}
                        {isEditingDetails && (
                            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card px-5 py-3.5 shadow-2xs">
                                <div>
                                    {hasChanges && (
                                        <span className="text-xs font-medium text-amber-600 dark:text-amber-400">
                                            Unsaved changes
                                        </span>
                                    )}
                                </div>
                                <div className="flex items-center gap-2">
                                    <button
                                        type="button"
                                        disabled={saving}
                                        onClick={cancelEditMode}
                                        className="rounded-lg border bg-background px-3.5 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-50 transition cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="button"
                                        disabled={saving || !hasChanges}
                                        onClick={handleSaveProductDetails}
                                        className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 disabled:opacity-50 transition cursor-pointer"
                                    >
                                        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                                        Save Changes
                                    </button>
                                </div>
                            </div>
                        )}
                    </motion.div>
                ) : (
                    <motion.div
                        key="list-view"
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.15 }}
                        className="space-y-4"
                    >
            {/* Page Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 shadow-2xs">
                <div className="space-y-0.5">
                    <h1 className="text-lg font-bold tracking-tight flex items-center gap-2">
                        <Package className="h-5 w-5 text-primary" />
                        Finished Goods Registration
                    </h1>
                    <p className="text-xs text-muted-foreground">
                        Select a product row to view its details, then choose Edit Product to make changes.
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => {
                        setRegisterForm(INITIAL_REGISTER_FORM);
                        setRegisterFormErrors({});
                        setIsRegisterModalOpen(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-2xs hover:opacity-90 transition cursor-pointer"
                >
                    <Plus className="h-4 w-4" />
                    Register Finished Good
                </button>
            </div>

            {loadError && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive">
                    <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{loadError}</span>
                    </div>
                    <button
                        type="button"
                        onClick={loadAllData}
                        className="inline-flex items-center gap-1 rounded-md border border-destructive/40 px-2.5 py-1 font-semibold hover:bg-destructive/15 cursor-pointer"
                    >
                        <RotateCcw className="h-3.5 w-3.5" /> Retry
                    </button>
                </div>
            )}

            {/* Full-Width Filter & Data Table Card */}
            <div className="rounded-xl border bg-card shadow-2xs overflow-hidden">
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
                            Try adjusting your filters or register a new finished good.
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
                                                onClick={() => openProductDetails(parent)}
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
                                                        <button
                                                            type="button"
                                                            className="cursor-pointer rounded text-left font-semibold text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-primary"
                                                        >
                                                            {parent.title}
                                                        </button>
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
                                                        <Link
                                                            onClick={(e) => e.stopPropagation()}
                                                            href={`/mm/inventory-warehousing/finished-goods-master/finished-goods-summary?productId=${encodeURIComponent(parent.id)}&versionId=${primaryVersionsMap[parent.id].version_id}`}
                                                            className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition"
                                                            title="Open Primary Version in Summary"
                                                        >
                                                            <Star className="h-3 w-3 fill-emerald-500 shrink-0" />
                                                            {primaryVersionsMap[parent.id].version_name}
                                                        </Link>
                                                    ) : (
                                                        <span className="text-muted-foreground">-</span>
                                                    )}
                                                </td>
                                            </motion.tr>

                                            {!isCollapsed && children.map((child) => {
                                                const childBrand = child.product_brand ? brandMap.get(child.product_brand) : null;
                                                const childCat = child.product_category ? categoryMap.get(child.product_category) : null;
                                                return (
                                                    <tr
                                                        key={child.id}
                                                        onClick={() => openProductDetails(child)}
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
                                                                <button
                                                                    type="button"
                                                                    className="cursor-pointer rounded text-left font-medium text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-primary"
                                                                >
                                                                    {child.title}
                                                                </button>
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
                                                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums whitespace-nowrap">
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
                                                                <Link
                                                                    onClick={(e) => e.stopPropagation()}
                                                                    href={`/mm/inventory-warehousing/finished-goods-master/finished-goods-summary?productId=${encodeURIComponent(child.id)}&versionId=${primaryVersionsMap[child.id].version_id}`}
                                                                    className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 transition"
                                                                    title="Open Primary Version in Summary"
                                                                >
                                                                    <Star className="h-3 w-3 fill-emerald-500 shrink-0" />
                                                                    {primaryVersionsMap[child.id].version_name}
                                                                </Link>
                                                            ) : (
                                                                <span className="text-muted-foreground">-</span>
                                                            )}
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
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Register New Finished Good Modal */}
            <RegisterProductModal
                isOpen={isRegisterModalOpen}
                onClose={() => setIsRegisterModalOpen(false)}
                registrationType={registrationType}
                setRegistrationType={setRegistrationType}
                registerForm={registerForm}
                setRegisterForm={setRegisterForm}
                registerFormErrors={registerFormErrors}
                clearRegisterFormError={clearRegisterFormError}
                clearAllRegisterFormErrors={() => setRegisterFormErrors({})}
                handleRegisterProduct={handleRegisterProduct}
                savingBOM={saving}
                products={products}
                suppliers={[]}
                brandOptions={brandOptions}
                categoryOptions={categoryOptions}
                parentOptions={parentOptions}
                uomOptions={uomOptions}
                segmentOptions={segmentOptions}
                classOptions={classOptions}
                sectionOptions={sectionOptions}
                handleCreateBrand={handleCreateBrand}
                handleCreateCategory={handleCreateCategory}
                handleCreateSegment={handleCreateSegment}
                handleCreateClass={handleCreateClass}
                handleCreateSection={handleCreateSection}
            />
        </div>
    );
}
