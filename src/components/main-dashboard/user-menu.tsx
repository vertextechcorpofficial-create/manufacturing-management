"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import {
    LogOut,
    User,
    Settings,
    Moon,
    Key,
    Activity,
    ChevronDown,
} from "lucide-react";
import { useThemeTransition, captureActiveTopbarRect } from "@/components/theme/ThemeTransitionOverlay";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Avatar,
    AvatarFallback,
    AvatarImage,
} from "@/components/ui/avatar";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

interface UserMenuProps {
    fullName: string;
    email: string;
}

export function UserMenu({ fullName, email }: UserMenuProps) {
    const router = useRouter();
    const { theme } = useTheme();
    const { triggerTransition } = useThemeTransition();

    const initials = fullName
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase();

    const handleLogout = async () => {
        try {
            sessionStorage.setItem("skip_preloader_once", "1");
        } catch {
            // Ignore storage errors if disabled
        }
        captureActiveTopbarRect();
        try {
            await fetch("/api/auth/logout", { method: "POST" });
            router.push("/login");
        } catch (error) {
            console.error("Logout failed:", error);
            document.cookie = "vos_mm_access_token=; path=/; expires=Thu, 01 Jan 1970 00:00:01 GMT;";
            router.push("/login");
        }
    };

    const isDark = theme === "dark";

    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
                <button className={cn(
                    "flex items-center gap-3 rounded-2xl border transition-all duration-300",
                    "bg-white/75 dark:bg-[#141C12]/80",
                    "border-[#E58902]/20 dark:border-white/10",
                    "pl-2.5 pr-4 py-1.5 hover:bg-[#E58902]/10 dark:hover:bg-white/10 hover:border-[#E58902]/40",
                    "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#E58902]/60 shadow-xs"
                )}>
                    <div className="relative">
                        <Avatar className="h-8 w-8 rounded-full border border-[#E58902]/25 dark:border-white/15 shadow-xs">
                            <AvatarImage src="" alt={fullName} />
                            <AvatarFallback className="bg-[#E58902]/15 dark:bg-[#E58902]/20 text-[#37532A] dark:text-[#FFA628] text-[10px] font-black">
                                {initials}
                            </AvatarFallback>
                        </Avatar>
                        {/* Online Status Indicator */}
                        <div className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-[#FFFBF5] dark:bg-[#0C110B] flex items-center justify-center">
                            <div className="h-2 w-2 rounded-full bg-[#339B00] shadow-[0_0_8px_rgba(51,155,0,0.55)] animate-pulse" />
                        </div>
                    </div>
                    
                    <div className="hidden flex-col items-start leading-none sm:flex">
                        <span className="text-[11px] font-black tracking-tight uppercase italic text-[#37532A] dark:text-[#FFFBF5]">{fullName}</span>
                        <span className="text-[9px] font-bold text-[#37532A]/60 dark:text-white/50 mt-0.5 uppercase tracking-wider">{email.split('@')[0]}</span>
                    </div>

                    <ChevronDown className="h-3 w-3 text-[#37532A]/50 dark:text-white/45" />
                </button>
            </DropdownMenuTrigger>
            
            <DropdownMenuContent 
                className={cn(
                    "w-60 rounded-2xl border p-1 shadow-2xl backdrop-blur-3xl transition-all",
                    "bg-[#FFFBF5]/95 dark:bg-[#0C110B]/95",
                    "border-[#E58902]/20 dark:border-white/10"
                )} 
                align="end" 
                forceMount
            >
                {/* Account Context Header */}
                <div className="px-2 py-2.5 mb-0.5">
                    <div className="flex items-center gap-2.5">
                        <div className="flex items-center justify-center h-9 w-9 shrink-0 rounded-full bg-[#E58902]/15 dark:bg-[#E58902]/20 border border-[#E58902]/25 text-[#37532A] dark:text-[#FFA628] text-sm font-black italic">
                            {initials}
                        </div>
                        <div className="flex flex-col min-w-0">
                            <span className="text-[11px] font-black uppercase tracking-tight truncate leading-tight text-[#37532A] dark:text-white">{fullName}</span>
                            <span className="text-[9px] font-bold text-[#37532A]/60 dark:text-white/50 truncate leading-tight">{email}</span>
                            <div className="mt-1 inline-flex items-center gap-1 self-start rounded-full bg-[#339B00]/12 px-1.5 py-0.5 text-[7px] font-black text-[#2A7D00] dark:text-[#65C438] ring-1 ring-[#339B00]/25 uppercase tracking-widest">
                                <div className="h-0.5 w-0.5 rounded-full bg-[#339B00]" />
                                Signed In
                            </div>
                        </div>
                    </div>
                </div>

                <div className="h-px bg-[#E58902]/15 dark:bg-white/10 mx-1.5 mb-1" />

                <DropdownMenuGroup>
                    {/* Dark Mode Switch */}
                    <DropdownMenuItem 
                        className="group flex items-center justify-between rounded-xl px-2.5 py-2 cursor-pointer transition-all hover:bg-[#E58902]/10 dark:hover:bg-white/5 focus:bg-[#E58902]/10 dark:focus:bg-white/5"
                        onSelect={(e) => {
                            e.preventDefault();
                            triggerTransition(isDark ? "light" : "dark");
                        }}
                    >
                        <div className="flex items-center gap-2.5">
                            <div className="p-1 rounded-lg bg-[#E58902]/10 dark:bg-white/5 border border-[#E58902]/20 dark:border-white/10 group-hover:border-[#E58902]/40 transition-colors">
                                <Moon className="h-3 w-3 text-[#C97600] dark:text-[#FFA628]" />
                            </div>
                            <span className="text-[10px] font-bold uppercase tracking-wide text-[#37532A] dark:text-white">Dark Mode</span>
                        </div>
                        <Switch 
                            checked={isDark} 
                            onCheckedChange={(checked) => triggerTransition(checked ? "dark" : "light")}
                            className="scale-[0.6] data-[state=checked]:bg-[#E58902]"
                        />
                    </DropdownMenuItem>
                    
                    {[
                        { icon: User, label: "My Profile", sub: "Account" },
                        { icon: Key, label: "Security", sub: "Password" },
                        { icon: Activity, label: "Activity Log", sub: "History" },
                        { icon: Settings, label: "Preferences", sub: "Settings" },
                    ].map((item, i) => (
                        <DropdownMenuItem 
                            key={i}
                            className="group flex items-center gap-2.5 rounded-xl px-2.5 py-1.5 cursor-pointer transition-all hover:bg-[#E58902]/10 dark:hover:bg-white/5 mt-0.5 focus:bg-[#E58902]/10 dark:focus:bg-white/5"
                        >
                            <div className="p-1 rounded-lg bg-[#37532A]/5 dark:bg-white/5 border border-[#37532A]/10 dark:border-white/10 group-hover:border-[#E58902]/35 transition-colors">
                                <item.icon className="h-3 w-3 text-[#37532A]/70 dark:text-white/60 group-hover:text-[#E58902]" />
                            </div>
                            <div className="flex flex-col leading-none">
                                <span className="text-[10px] font-bold uppercase tracking-wide text-[#37532A] dark:text-white">{item.label}</span>
                                <span className="text-[8px] font-bold text-[#37532A]/50 dark:text-white/40 mt-0.5 uppercase tracking-[0.05em]">{item.sub}</span>
                            </div>
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuGroup>

                <div className="h-px bg-[#E58902]/15 dark:bg-white/10 mx-1.5 my-1" />

                <DropdownMenuItem 
                    onClick={handleLogout}
                    className="group flex items-center gap-2.5 rounded-xl px-2.5 py-2 cursor-pointer text-rose-600 dark:text-rose-400 transition-all hover:bg-rose-500/10 focus:bg-rose-500/10"
                >
                    <div className="p-1 rounded-lg bg-rose-500/10 border border-rose-500/20 group-hover:border-rose-500/40 transition-colors">
                        <LogOut className="h-3 w-3" />
                    </div>
                    <span className="text-[10px] font-black uppercase tracking-widest">Sign Out</span>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
