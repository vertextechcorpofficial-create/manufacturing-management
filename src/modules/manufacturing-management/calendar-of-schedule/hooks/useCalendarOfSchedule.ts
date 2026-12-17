import { useCallback, useEffect, useState } from "react";
import type {
    CalendarFilterMode,
    CalendarSortMode,
    IncomingShipment,
    JobOrder,
    PlanningRunItem,
    UnscheduledSalesOrderItem
} from "../types";
import { fetchCalendarPlanningFeed, fetchShipments } from "../services/calendar-api";

export function useCalendarOfSchedule() {
    const [currentDate, setCurrentDate] = useState(new Date());
    const [jobOrders, setJobOrders] = useState<JobOrder[]>([]);
    const [shipments, setShipments] = useState<IncomingShipment[]>([]);
    const [planningRuns, setPlanningRuns] = useState<PlanningRunItem[]>([]);
    const [unscheduledSalesOrders, setUnscheduledSalesOrders] = useState<UnscheduledSalesOrderItem[]>([]);
    const [loadingShipments, setLoadingShipments] = useState(false);

    // Filter & sort controls
    const [filterMode, setFilterMode] = useState<CalendarFilterMode>("all");
    const [sortMode, setSortMode] = useState<CalendarSortMode>("default");

    // Selected entity detail pane
    const [selectedJO, setSelectedJO] = useState<JobOrder | null>(null);
    const [selectedShipment, setSelectedShipment] = useState<IncomingShipment | null>(null);
    const [selectedPlanningRun, setSelectedPlanningRun] = useState<PlanningRunItem | null>(null);
    const [selectedSO, setSelectedSO] = useState<UnscheduledSalesOrderItem | null>(null);

    const loadData = useCallback(async () => {
        setLoadingShipments(true);
        try {
            const [shipmentsRes, joRes, planningRes] = await Promise.allSettled([
                fetchShipments(),
                fetch("/api/manufacturing/planning-engineering").then((res) => {
                    if (!res.ok) throw new Error("Failed to load Job Orders");
                    return res.json();
                }),
                fetchCalendarPlanningFeed()
            ]);

            if (shipmentsRes.status === "fulfilled") {
                setShipments(Array.isArray(shipmentsRes.value) ? shipmentsRes.value : []);
            } else {
                console.error("Error fetching shipments:", shipmentsRes.reason);
            }

            if (joRes.status === "fulfilled") {
                setJobOrders(Array.isArray(joRes.value) ? joRes.value : []);
            } else {
                console.error("Error fetching job orders:", joRes.reason);
            }

            if (planningRes.status === "fulfilled") {
                setPlanningRuns(
                    Array.isArray(planningRes.value.planningRuns) ? planningRes.value.planningRuns : []
                );
                setUnscheduledSalesOrders(
                    Array.isArray(planningRes.value.unscheduledSalesOrders)
                        ? planningRes.value.unscheduledSalesOrders
                        : []
                );
            } else {
                console.error("Error fetching calendar planning feed:", planningRes.reason);
            }
        } catch (e) {
            console.error("Error loading calendar schedule data:", e);
        } finally {
            setLoadingShipments(false);
        }
    }, []);

    useEffect(() => {
        loadData();
    }, [loadData]);

    const nextMonth = () => {
        const year = currentDate.getFullYear();
        const month = currentDate.getMonth();
        setCurrentDate(new Date(year, month + 1, 1));
    };

    const prevMonth = () => {
        const year = currentDate.getFullYear();
        const month = currentDate.getMonth();
        setCurrentDate(new Date(year, month - 1, 1));
    };

    const clearSelection = () => {
        setSelectedJO(null);
        setSelectedShipment(null);
        setSelectedPlanningRun(null);
        setSelectedSO(null);
    };

    const handleSelectJO = (jo: JobOrder) => {
        clearSelection();
        setSelectedJO(jo);
    };

    const handleSelectShipment = (ship: IncomingShipment) => {
        clearSelection();
        setSelectedShipment(ship);
    };

    const handleSelectPlanningRun = (run: PlanningRunItem) => {
        clearSelection();
        setSelectedPlanningRun(run);
    };

    const handleSelectSO = (so: UnscheduledSalesOrderItem) => {
        clearSelection();
        setSelectedSO(so);
    };

    const handleResetDate = () => {
        setCurrentDate(new Date());
    };

    return {
        currentDate,
        jobOrders,
        shipments,
        planningRuns,
        unscheduledSalesOrders,
        loadingShipments,
        reload: loadData,
        filterMode,
        setFilterMode,
        sortMode,
        setSortMode,
        selectedJO,
        setSelectedJO,
        selectedShipment,
        setSelectedShipment,
        selectedPlanningRun,
        setSelectedPlanningRun,
        selectedSO,
        setSelectedSO,
        nextMonth,
        prevMonth,
        handleSelectJO,
        handleSelectShipment,
        handleSelectPlanningRun,
        handleSelectSO,
        handleResetDate
    };
}
