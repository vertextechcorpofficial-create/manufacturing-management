"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "@/components/ui/command";
import { Sparkles, Command } from "lucide-react";

interface CommandPaletteProps {
    subsystems: {
        id: string;
        title: string;
        href?: string;
        status: "active" | "comingSoon";
    }[];
}

export function CommandPalette({ subsystems }: CommandPaletteProps) {
    const [open, setOpen] = React.useState(false);
    const router = useRouter();

    React.useEffect(() => {
        const down = (e: KeyboardEvent) => {
            if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                setOpen((open) => !open);
            }
        };
        document.addEventListener("keydown", down);
        return () => document.removeEventListener("keydown", down);
    }, []);

    const onSelect = (href?: string) => {
        if (!href) return;
        setOpen(false);
        router.push(href);
    };

    return (
        <>
            <button
                onClick={() => setOpen(true)}
                className="group flex items-center gap-2 rounded-2xl border border-[#E58902]/20 dark:border-white/10 bg-white/80 dark:bg-[#141C12]/80 px-3.5 py-1.5 text-xs font-bold tracking-tight text-[#37532A]/80 dark:text-white/75 transition-all hover:border-[#E58902]/50 hover:text-[#37532A] dark:hover:text-white hover:shadow-[0_6px_18px_-6px_rgba(229,137,2,0.28)] active:scale-95 shadow-xs"
            >
                <Command className="h-3 w-3 text-[#E58902]" />
                <span>Search Modules</span>
                <kbd className="pointer-events-none ml-2 hidden h-5 select-none items-center gap-1 rounded-lg border border-[#E58902]/20 bg-[#E58902]/10 px-1.5 font-mono text-[9px] font-black text-[#C97600] dark:text-[#FFA628] opacity-100 sm:flex">
                    <span className="text-xs">⌘</span>K
                </kbd>
            </button>

            <CommandDialog open={open} onOpenChange={setOpen}>
                <CommandInput placeholder="Type a module name..." />
                <CommandList className="max-h-[300px]">
                    <CommandEmpty>No modules found.</CommandEmpty>
                    <CommandGroup heading="Available Modules">
                        {subsystems
                            .filter((s) => s.status === "active" && s.href)
                            .map((sub) => (
                                <CommandItem
                                    key={sub.id}
                                    onSelect={() => onSelect(sub.href)}
                                    className="cursor-pointer gap-3 py-3"
                                >
                                    <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E58902]/25 bg-[#E58902]/10 text-[#E58902] dark:text-[#FFA628]">
                                        <Sparkles className="h-4 w-4" />
                                    </div>
                                    <span className="font-bold tracking-tight">{sub.title}</span>
                                </CommandItem>
                            ))}
                    </CommandGroup>
                </CommandList>
            </CommandDialog>
        </>
    );
}
