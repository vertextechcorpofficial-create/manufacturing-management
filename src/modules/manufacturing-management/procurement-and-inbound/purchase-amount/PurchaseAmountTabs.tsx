"use client";

import React from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import PurchaseAmountPostingModule from "./PurchaseAmountPostingModule";
import LandedExpenseTypesModule from "../landed-expense-types/LandedExpenseTypesModule";

export default function PurchaseAmountTabs() {
    return (
        <Tabs defaultValue="purchase-amount" className="min-h-0 flex-1">
            <TabsList className="w-fit">
                <TabsTrigger value="purchase-amount">Purchase Amount</TabsTrigger>
                <TabsTrigger value="landed-expense-types">Landed Expense Types</TabsTrigger>
            </TabsList>
            <TabsContent value="purchase-amount" className="mt-0">
                <PurchaseAmountPostingModule pageMode="landing" />
            </TabsContent>
            <TabsContent value="landed-expense-types" className="mt-0">
                <LandedExpenseTypesModule />
            </TabsContent>
        </Tabs>
    );
}
