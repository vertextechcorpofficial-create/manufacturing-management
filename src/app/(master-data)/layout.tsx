import * as React from "react";

import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { TimeZoneProvider } from "@/providers/TimeZoneProvider";

export default function DashboardLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    return (
        <TimeZoneProvider>
            <SidebarProvider>
                {/* Full-width layout without sidebar; SidebarProvider kept for NavUser compatibility */}
                <SidebarInset className="min-w-0 flex h-[100dvh] flex-col overflow-hidden bg-background p-0 m-0 rounded-none border-0 shadow-none">
                    {children}
                </SidebarInset>
            </SidebarProvider>
        </TimeZoneProvider>
    );
}
