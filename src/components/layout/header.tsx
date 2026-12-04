"use client"

import * as React from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { Menu, ChevronRight } from "lucide-react"
import { motion } from "framer-motion"
import Image from "next/image"

import { Button } from "@/components/ui/button"
import { Separator } from "@/components/ui/separator"
import {
    NavigationMenu,
    NavigationMenuItem,
    NavigationMenuLink,
    NavigationMenuList,
} from "@/components/ui/navigation-menu"
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet"
import { ModeToggle } from "@/components/theme/ModeToggle"
import { morphTopbarFromSnapshot } from "@/components/theme/ThemeTransitionOverlay"
import { cn } from "@/lib/utils"

const NAV = [
    { href: "/", label: "Home" },
    { href: "/about", label: "About Us" },
    { href: "/services", label: "Services" },
    { href: "/contact", label: "Contact" },
]

const MOBILE_NAV = [...NAV, { href: "/login", label: "Login" }]

const useIsomorphicLayoutEffect = typeof window !== "undefined" ? React.useLayoutEffect : React.useEffect

export function Header() {
    const pathname = usePathname()
    const [scrolled, setScrolled] = React.useState(false)
    const shellRef = React.useRef<HTMLDivElement>(null)

    React.useEffect(() => {
        const handleScroll = () => setScrolled(window.scrollY > 20)
        window.addEventListener("scroll", handleScroll)
        return () => window.removeEventListener("scroll", handleScroll)
    }, [])

    useIsomorphicLayoutEffect(() => {
        return morphTopbarFromSnapshot(shellRef.current, 32)
    }, [])

    return (
        <header className="fixed inset-x-0 top-0 z-50 pointer-events-none px-4 sm:px-8 pt-4">
            <div
                ref={shellRef}
                data-topbar-shell
                data-topbar-radius="32"
                className={cn(
                    "pointer-events-auto mx-auto w-full max-w-5xl rounded-[2rem] overflow-hidden transition-[padding,background-color,border-color,box-shadow] duration-500 border",
                    scrolled
                        ? "bg-[#FFFBF5]/90 dark:bg-[#0C110B]/80 backdrop-blur-3xl border-[#E58902]/20 dark:border-white/10 shadow-[0_8px_32px_-8px_rgba(55,83,42,0.14)] dark:shadow-[0_20px_40px_-20px_rgba(0,0,0,0.6)] py-2"
                        : "bg-white/45 dark:bg-[#0C110B]/35 backdrop-blur-md border-[#E58902]/15 dark:border-white/10 py-3.5"
                )}
            >
                <div className="mx-auto flex items-center gap-4 px-6 md:px-8">
                    <Link href="/" className="flex items-center gap-3 group shrink-0">
                        <div className="relative flex h-10 w-10 items-center justify-center rounded-full bg-white/90 dark:bg-[#141C12] border border-[#E58902]/25 dark:border-[#E58902]/35 shadow-xs transition-colors duration-300 group-hover:shadow-[0_0_16px_rgba(229,137,2,0.35)] group-hover:border-[#E58902]/60 overflow-hidden">
                            <Image src="/icon.png" alt="Mama Pina's" fill sizes="40px" className="object-contain p-1" />
                        </div>
                        <div className="leading-none flex flex-col justify-center">
                            <div className="text-sm font-black tracking-tighter italic uppercase transition-colors text-[#37532A] dark:text-white group-hover:text-[#E58902] dark:group-hover:text-[#FFA628]">
                                Mama <span className="text-[#E58902] dark:text-[#FFA628]">Pina&apos;s</span>
                            </div>
                            <span className="text-[8px] font-bold uppercase tracking-[0.22em] text-[#339B00] dark:text-[#65C438] mt-0.5">
                                Manufacturing
                            </span>
                        </div>
                    </Link>

                    <div className="flex-1" />

                    {/* Desktop nav */}
                    <motion.div
                        initial={{ opacity: 0, x: -10, filter: "blur(4px)" }}
                        animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
                        transition={{ duration: 0.45, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
                        className="hidden items-center gap-6 md:flex shrink-0"
                    >
                        <NavigationMenu>
                            <NavigationMenuList className="gap-2">
                                {NAV.map((item) => {
                                    const active = item.href === "/" ? pathname === "/" : pathname?.startsWith(item.href)

                                    return (
                                        <NavigationMenuItem key={item.label} className="relative">
                                            <NavigationMenuLink asChild>
                                                <Link
                                                    href={item.href}
                                                    className={cn(
                                                        "relative rounded-full px-4 py-2 text-[11px] font-black uppercase tracking-widest transition-all duration-500",
                                                        "hover:text-[#E58902] dark:hover:text-[#FFA628] hover:scale-105 active:scale-95",
                                                        active ? "text-[#C97600] dark:text-[#FFA628]" : "text-[#37532A]/75 dark:text-white/65"
                                                    )}
                                                >
                                                    {item.label}
                                                    {active && (
                                                        <motion.div
                                                            layoutId="nav-active"
                                                            className="absolute inset-0 bg-[#E58902]/12 border border-[#E58902]/20 rounded-full -z-10"
                                                            initial={{ opacity: 0 }}
                                                            animate={{ opacity: 1 }}
                                                            transition={{ duration: 0.5 }}
                                                        />
                                                    )}
                                                </Link>
                                            </NavigationMenuLink>
                                        </NavigationMenuItem>
                                    )
                                })}
                            </NavigationMenuList>
                        </NavigationMenu>

                        <div className="flex items-center gap-2">
                            <Button asChild className="rounded-full cursor-pointer font-black uppercase tracking-widest text-[10px] px-8 h-10 bg-[#E58902] hover:bg-[#C97600] text-white shadow-[0_8px_20px_-6px_rgba(229,137,2,0.5)] transition-all transform hover:scale-105 active:scale-95">
                                <Link href="/login">
                                    Login
                                    <ChevronRight className="ml-1 h-3 w-3 opacity-80" />
                                </Link>
                            </Button>
                            <Separator orientation="vertical" className="h-6 mx-2 bg-[#37532A]/15 dark:bg-white/10" />
                            <ModeToggle />
                        </div>
                    </motion.div>

                    {/* Mobile nav */}
                    <div className="md:hidden flex items-center gap-2">
                        <Sheet>
                            <SheetTrigger asChild>
                                <Button variant="outline" size="icon" className="rounded-2xl cursor-pointer h-10 w-10 border-[#37532A]/15 dark:border-white/10 bg-white/50 dark:bg-white/[0.02]">
                                    <Menu className="h-4 w-4" />
                                </Button>
                            </SheetTrigger>
                            <SheetContent side="right" className="w-[300px] rounded-l-[2rem] p-8 border-l-[#E58902]/20 dark:border-l-white/10 shadow-2xl bg-[#FFFBF5]/95 dark:bg-[#0C110B]/95 backdrop-blur-2xl">
                                <SheetHeader className="text-left mb-8">
                                    <SheetTitle className="flex items-center gap-3">
                                        <div className="relative h-10 w-10 rounded-full bg-white dark:bg-[#141C12] border border-[#E58902]/25 flex items-center justify-center overflow-hidden">
                                            <Image src="/icon.png" alt="Mama Pina's" fill sizes="40px" className="object-contain p-1" />
                                        </div>
                                        <div className="flex flex-col leading-none">
                                            <span className="font-black tracking-tighter italic uppercase text-lg text-[#37532A] dark:text-white">
                                                Mama <span className="text-[#E58902]">Pina&apos;s</span>
                                            </span>
                                            <span className="text-[9px] font-bold uppercase tracking-[0.22em] text-[#339B00] dark:text-[#65C438] mt-0.5">
                                                Manufacturing
                                            </span>
                                        </div>
                                    </SheetTitle>
                                </SheetHeader>

                                <div className="flex flex-col gap-3">
                                    {MOBILE_NAV.map((item, idx) => {
                                        const active = item.href === "/" ? pathname === "/" : pathname?.startsWith(item.href)

                                        return (
                                            <motion.div
                                                key={item.label}
                                                initial={{ opacity: 0, x: 20 }}
                                                animate={{ opacity: 1, x: 0 }}
                                                transition={{ delay: idx * 0.05 }}
                                            >
                                                <Button
                                                    asChild
                                                    variant={active ? "default" : "ghost"}
                                                    className={cn(
                                                        "w-full justify-between rounded-xl h-14 px-6 cursor-pointer font-black uppercase tracking-widest text-[11px]",
                                                        active ? "bg-[#E58902]/15 text-[#C97600] dark:text-[#FFA628] hover:bg-[#E58902]/25" : "text-[#37532A]/70 dark:text-white/55 hover:text-[#37532A] dark:hover:text-white"
                                                    )}
                                                >
                                                    <Link href={item.href}>
                                                        {item.label}
                                                        {active && <ChevronRight className="h-4 w-4 opacity-60" />}
                                                    </Link>
                                                </Button>
                                            </motion.div>
                                        )
                                    })}
                                </div>
                            </SheetContent>
                        </Sheet>
                        <ModeToggle />
                    </div>
                </div>
            </div>
        </header>
    )
}
