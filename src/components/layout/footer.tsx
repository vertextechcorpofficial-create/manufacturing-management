import Link from "next/link"
import Image from "next/image"
import { Separator } from "@/components/ui/separator"
import { Button } from "@/components/ui/button"
import { Github, Twitter, Linkedin, Mail, Globe } from "lucide-react"

export function Footer() {
    return (
        <footer className="relative border-t border-[#E58902]/15 dark:border-white/10 bg-[#FFFBF5] dark:bg-[#0C110B] pt-24 pb-12 overflow-hidden">
            {/* Background Warm Glows */}
            <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[800px] h-[300px] bg-[#E58902]/10 blur-[150px] pointer-events-none" />
            <div className="absolute bottom-0 right-[15%] w-[420px] h-[220px] bg-[#339B00]/8 blur-[130px] pointer-events-none" />

            <div className="relative z-10 mx-auto max-w-7xl px-8">
                <div className="grid grid-cols-1 gap-16 md:grid-cols-4">
                    {/* Brand Section */}
                    <div className="md:col-span-2 space-y-8">
                        <div className="flex items-center gap-4">
                            <div className="relative h-14 w-14 rounded-full bg-white dark:bg-[#141C12] border-2 border-[#E58902]/30 ring-4 ring-[#339B00]/10 flex items-center justify-center overflow-hidden shadow-sm">
                                <Image src="/icon.png" alt="Mama Pina's Logo" fill sizes="56px" className="object-contain p-1.5" />
                            </div>
                            <div className="leading-none">
                                <div className="text-3xl font-black tracking-tighter italic uppercase text-[#37532A] dark:text-[#FFFBF5]">
                                    Mama <span className="text-[#E58902] dark:text-[#FFA628]">Pina&apos;s</span>
                                </div>
                                <span className="mt-1 block text-[10px] font-bold uppercase tracking-[0.28em] text-[#339B00] dark:text-[#65C438]">
                                    Manufacturing Management
                                </span>
                            </div>
                        </div>
                        <p className="max-w-md text-base font-medium text-[#37532A]/70 dark:text-white/50 leading-relaxed">
                            An integrated manufacturing and operations platform built for quality, batch traceability,
                            and seamless coordination from raw materials to finished goods delivery.
                        </p>
                        <div className="flex gap-3">
                            <Button size="icon" variant="outline" className="rounded-2xl h-12 w-12 border-[#E58902]/20 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] text-[#37532A]/70 dark:text-white/55 hover:text-[#E58902] dark:hover:text-[#FFA628] hover:border-[#E58902]/50 transition-all cursor-pointer">
                                <Github className="h-5 w-5" />
                            </Button>
                            <Button size="icon" variant="outline" className="rounded-2xl h-12 w-12 border-[#E58902]/20 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] text-[#37532A]/70 dark:text-white/55 hover:text-[#E58902] dark:hover:text-[#FFA628] hover:border-[#E58902]/50 transition-all cursor-pointer">
                                <Twitter className="h-5 w-5" />
                            </Button>
                            <Button size="icon" variant="outline" className="rounded-2xl h-12 w-12 border-[#E58902]/20 dark:border-white/10 bg-white/70 dark:bg-white/[0.03] text-[#37532A]/70 dark:text-white/55 hover:text-[#E58902] dark:hover:text-[#FFA628] hover:border-[#E58902]/50 transition-all cursor-pointer">
                                <Linkedin className="h-5 w-5" />
                            </Button>
                        </div>
                    </div>

                    {/* Links - Quick Access */}
                    <div className="space-y-8">
                        <h4 className="text-xs font-black tracking-widest uppercase text-[#E58902] dark:text-[#FFA628]">Platform</h4>
                        <ul className="flex flex-col gap-4">
                            <li><Link href="/" className="text-sm font-bold tracking-tight text-[#37532A]/75 dark:text-white/55 hover:text-[#E58902] dark:hover:text-[#FFA628] transition-colors">Home</Link></li>
                            <li><Link href="/about" className="text-sm font-bold tracking-tight text-[#37532A]/75 dark:text-white/55 hover:text-[#E58902] dark:hover:text-[#FFA628] transition-colors">About Us</Link></li>
                            <li><Link href="/services" className="text-sm font-bold tracking-tight text-[#37532A]/75 dark:text-white/55 hover:text-[#E58902] dark:hover:text-[#FFA628] transition-colors">Services</Link></li>
                            <li><Link href="/contact" className="text-sm font-bold tracking-tight text-[#37532A]/75 dark:text-white/55 hover:text-[#E58902] dark:hover:text-[#FFA628] transition-colors">Contact</Link></li>
                        </ul>
                    </div>

                    {/* Links - Legal/Contact */}
                    <div className="space-y-8">
                        <h4 className="text-xs font-black tracking-widest uppercase text-[#339B00] dark:text-[#65C438]">Support</h4>
                        <div className="flex flex-col gap-4">
                            <Link href="/contact" className="flex items-center gap-3 text-sm font-bold tracking-tight text-[#37532A]/75 dark:text-white/55 hover:text-[#E58902] dark:hover:text-[#FFA628] transition-colors group">
                                <Mail className="h-4 w-4 text-[#E58902]/70 group-hover:text-[#E58902] transition-colors" />
                                <span>Contact Operations</span>
                            </Link>
                            <Link href="/login" className="flex items-center gap-3 text-sm font-bold tracking-tight text-[#37532A]/75 dark:text-white/55 hover:text-[#E58902] dark:hover:text-[#FFA628] transition-colors group">
                                <Globe className="h-4 w-4 text-[#339B00]/80 group-hover:text-[#339B00] transition-colors" />
                                <span>Employee Portal</span>
                            </Link>
                        </div>
                    </div>
                </div>

                <Separator className="my-16 bg-[#E58902]/15 dark:bg-white/10" />

                <div className="flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
                    <div className="text-xs font-black tracking-widest text-[#37532A]/55 dark:text-white/35 uppercase">
                        © {new Date().getFullYear()} Mama Pina&apos;s Manufacturing. All rights reserved.
                    </div>
                    <div className="flex items-center gap-8 text-[10px] font-black tracking-widest uppercase text-[#37532A]/55 dark:text-white/35">
                        <Link href="#" className="hover:text-[#E58902] dark:hover:text-[#FFA628] transition-colors">Privacy Policy</Link>
                        <Link href="#" className="hover:text-[#E58902] dark:hover:text-[#FFA628] transition-colors">Terms of Service</Link>
                        <span className="hidden sm:inline-flex items-center gap-2 text-[#2B7A0B] dark:text-[#65C438] px-3 py-1 rounded-full bg-[#339B00]/10 border border-[#339B00]/20">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#339B00]" />
                            Mama Pina&apos;s Operations
                        </span>
                    </div>
                </div>
            </div>
        </footer>
    )
}
