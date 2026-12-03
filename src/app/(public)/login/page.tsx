// src/app/login/page.tsx
"use client"

import * as React from "react"
import Image from "next/image"
import { useSearchParams, useRouter } from "next/navigation"
import {
    Eye,
    EyeOff,
    Lock,
    Mail,
    ArrowRight,
    ShieldCheck,
    Clock,
} from "lucide-react"
import { motion, useMotionValue, useSpring, useTransform, type Variants } from "framer-motion"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { GlassCard } from "@/components/command-center/GlassCard"
import { ScanningOverlay } from "@/components/command-center/ScanningOverlay"
import { captureActiveTopbarRect } from "@/components/theme/ThemeTransitionOverlay"

function normalizeLoginErrorMessage(rawMsg: string, httpStatus?: number) {
    const msg = String(rawMsg || "")
    const m = msg.toLowerCase()

    if (
        httpStatus === 401 ||
        m.includes("http 401") ||
        m.includes("unauthorized") ||
        m.includes("invalid credentials")
    ) {
        return "Incorrect email or password."
    }

    if (
        m.includes("cannot reach spring api") ||
        m.includes("econnrefused") ||
        m.includes("fetch failed") ||
        m.includes("network error") ||
        m.includes("timeout") ||
        m.includes("aborted")
    ) {
        return "We're having trouble connecting to the server. Please try again."
    }

    if (
        httpStatus === 403 ||
        m === "password_reset_required"
    ) {
        return "Password reset required. An administrator has forced a password update for your account."
    }

    if (m === "account_blocked") {
        return "Your account has been permanently blocked due to security concerns. Please contact support."
    }

    if (m === "account_locked") {
        return "Your account has been temporarily locked due to too many failed attempts."
    }

    if (
        httpStatus === 429 ||
        httpStatus === 423 ||
        m.includes("too many attempts") ||
        m === "account_locked"
    ) {
        return "Your account has been temporarily locked due to too many failed attempts. Please wait for the countdown to expire."
    }

    return msg
}

export default function LoginPage() {
    return (
        <React.Suspense fallback={<div className="min-h-svh flex items-center justify-center font-black tracking-widest text-xs uppercase animate-pulse">Loading...</div>}>
            <LoginForm />
        </React.Suspense>
    )
}

// ─── Login Form ───────────────────────────────────────────────────────────────

function LoginForm() {
    const searchParams = useSearchParams()
    const router = useRouter()

    const [showPw, setShowPw] = React.useState(false)
    const [loading, setLoading] = React.useState(false)

    const [email, setEmail] = React.useState("")
    const [hashPassword, setHashPassword] = React.useState("")
    const [remember, setRemember] = React.useState(false)
    const [isLocked, setIsLocked] = React.useState(false)
    const [lockoutEndTime, setLockoutEndTime] = React.useState<number | string | null>(null)
    const [timeLeft, setTimeLeft] = React.useState(0)
    const [isRedirecting, setIsRedirecting] = React.useState(false)
    const [userName, setUserName] = React.useState("")

    // Mouse Parallax for Background
    const mouseX = useMotionValue(0)
    const mouseY = useMotionValue(0)
    const springX = useSpring(mouseX, { stiffness: 50, damping: 20 })
    const springY = useSpring(mouseY, { stiffness: 50, damping: 20 })


    // --- Remember Me: Load saved email from localStorage ---
    React.useEffect(() => {
        const savedEmail = localStorage.getItem("remembered_email")
        if (savedEmail) {
            setEmail(savedEmail)
            setRemember(true)
        }
    }, [])

    // --- Countdown Timer Logic ---
    // Synchronize the countdown timer
    React.useEffect(() => {
        if (!isLocked || !lockoutEndTime) {
            setTimeLeft(0)
            return
        }

        const calculateEndTs = () => {
            if (typeof lockoutEndTime === 'string') {
                const safeStr = lockoutEndTime.replace(' ', 'T') + (lockoutEndTime.endsWith('Z') ? '' : 'Z');
                const ts = new Date(safeStr).getTime();
                return isNaN(ts) ? (Date.now() + 300000) : ts;
            }
            return lockoutEndTime;
        }

        const endTs = calculateEndTs();

        const updateTimer = () => {
            const now = Date.now()
            const diff = Math.max(0, Math.ceil((endTs - now) / 1000))
            setTimeLeft(diff)

            if (diff <= 0) {
                setIsLocked(false)
                setLockoutEndTime(null)
                return true; // Finished
            }
            return false;
        }

        // Run immediately
        if (updateTimer()) return;

        const timer = setInterval(() => {
            if (updateTimer()) clearInterval(timer);
        }, 1000)

        return () => clearInterval(timer)
    }, [isLocked, lockoutEndTime])

    const formatTime = (seconds: number) => {
        const m = Math.floor(seconds / 60)
        const s = seconds % 60
        return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`
    }

    const validate = React.useCallback((): boolean => {
        if (!String(email).trim()) return false
        if (!String(hashPassword).trim()) return false
        return true
    }, [email, hashPassword])

    /**
     * Silently request the browser's geolocation.
     * Returns coords if the user allows, or null if they deny/skip.
     * This NEVER blocks or forces — it's best-effort only.
     */
    const getLocationSilently = (): Promise<{ latitude: number; longitude: number } | null> => {
        return new Promise((resolve) => {
            if (!navigator?.geolocation) {
                resolve(null)
                return
            }
            navigator.geolocation.getCurrentPosition(
                (pos) => resolve({ latitude: pos.coords.latitude, longitude: pos.coords.longitude }),
                () => resolve(null),   // User denied — silently continue without coords
                { enableHighAccuracy: true, timeout: 8_000, maximumAge: 0 }
            )
        })
    }

    const onSubmit = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!validate()) return

        setLoading(true)
        try {
            // Request location silently in the background.
            // If the user allows → precise coords go to the API.
            // If the user denies → API falls back to IP geolocation on the server.
            const coords = await getLocationSilently()

            const payload: Record<string, unknown> = { email, hashPassword, remember }
            if (coords) {
                payload.latitude = coords.latitude
                payload.longitude = coords.longitude
            }

            const res = await fetch("/api/auth/login", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload),
            })
            const data = await res.json().catch(() => null)

            if ((res.status === 429 || res.status === 423) &&
                (data?.message === "TOO_MANY_ATTEMPTS" || data?.message === "ACCOUNT_LOCKED")) {

                // Priority for setting end time:
                // 1. Raw DB string (best for parity)
                // 2. Relative duration + local time (best for clock desync)
                // 3. Server timestamp (fallback)
                if (data.lockUntilRaw) {
                    setLockoutEndTime(data.lockUntilRaw)
                } else if (data.lockDurationMs) {
                    setLockoutEndTime(Date.now() + data.lockDurationMs)
                } else {
                    setLockoutEndTime(data.lockedUntil)
                }

                setIsLocked(true)
                return
            }

            if (!res.ok || !data?.ok) {
                const raw = String(data?.message ?? "Sign in failed.")
                const remaining = data?.remainingAttempts

                if (raw === "ACCOUNT_BLOCKED" || (res.status === 403 && raw.includes("blocked"))) {
                    toast.error("Account Blocked", {
                        description: "Your account has been permanently blocked due to too many failed login attempts. Please contact your system administrator.",
                        duration: 10000
                    })
                    return
                }

                let description = normalizeLoginErrorMessage(raw, res.status)
                const remainingToBlock = data?.remainingUntilBlock
                const totalAttempts = data?.attempts

                if (typeof totalAttempts === "number" && totalAttempts >= 5) {
                    if (typeof remainingToBlock === "number") {
                        description = `${description} You have ${remainingToBlock} ${remainingToBlock === 1 ? 'attempt' : 'attempts'} remaining until your account is permanently blocked.`
                    }
                } else if (typeof remaining === "number" && remaining > 0 && res.status === 401) {
                    description = `${description} You have ${remaining} ${remaining === 1 ? 'attempt' : 'attempts'} remaining before temporary lockout.`
                }

                if (raw === "PASSWORD_RESET_REQUIRED" || res.status === 403) {
                    toast.warning("Action Required", {
                        description: description,
                        duration: 8000
                    })
                    return
                }

                toast.error("Sign in failed", { description })
                return
            }

            toast.success("Welcome back!", { description: "Signing you in..." })

            // --- Remember Me: Persist or clear email in localStorage ---
            if (remember) {
                localStorage.setItem("remembered_email", email)
            } else {
                localStorage.removeItem("remembered_email")
            }

            setUserName(data.user?.firstName || "User")
            setIsRedirecting(true)

            let next = searchParams.get("next") || "/main-dashboard"
            if (!next.startsWith("/")) next = "/main-dashboard"

            // Prefetch target route while the welcome transition plays so the topbar morphs immediately with zero flash
            router.prefetch(next)

            // Extended delay to allow the 1.5s zoom-fade to finish perfectly (4.5 seconds)
            await new Promise(resolve => setTimeout(resolve, 4500))

            captureActiveTopbarRect()
            router.push(next)
        } catch (err: unknown) {
            const errorInfo = err as { message?: string }
            const raw = errorInfo?.message ? String(errorInfo.message) : "Network error."
            toast.error("Error", { description: normalizeLoginErrorMessage(raw) })
        } finally {
            setLoading(false)
        }
    }

    const containerVariants: Variants = {
        hidden: { opacity: 0 },
        visible: { opacity: 1, transition: { staggerChildren: 0.15, delayChildren: 0.3 } }
    }

    const moduleVariants: Variants = {
        hidden: { opacity: 0, y: 20, scale: 0.98 },
        visible: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.7, ease: [0.22, 1, 0.36, 1] } }
    }

    return (
        <div className="relative w-full min-h-svh flex flex-col overflow-hidden font-sans selection:bg-[#E58902]/25 bg-[#FFFBF5] dark:bg-[#0C110B]">
            {/* --- IMMERSIVE BACKGROUND SYSTEM --- */}

            {/* Layer 1: Subtle warm radial gradient for light mode depth */}
            <div className="absolute inset-0 z-0 bg-[radial-gradient(circle_at_50%_50%,rgba(229,137,2,0.06),transparent)] dark:hidden" />

            {/* --- MAMA PINA'S WARM FLUID GRADIENT SYSTEM --- */}

            <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none bg-[#FFFBF5] dark:bg-[#0C110B]">
                {/* Layer 1: The Moving Fluid Core */}
                <div className="absolute inset-0 z-0 opacity-45 dark:opacity-55">
                    <motion.div
                        animate={{
                            x: [0, 180, -120, 0],
                            y: [0, 200, 100, 0],
                            scale: [1, 1.5, 0.7, 1],
                            rotate: [0, 180, 360]
                        }}
                        transition={{ duration: 15, repeat: Infinity, ease: "linear" }}
                        className="absolute -top-[10%] -left-[10%] w-[70%] h-[70%] bg-[#E58902]/35 dark:bg-[#E58902]/25 blur-[90px] rounded-full will-change-transform"
                    />

                    <motion.div
                        animate={{
                            x: [0, -200, 150, 0],
                            y: [0, -180, 250, 0],
                            scale: [1.4, 0.8, 1.6, 1.4],
                            rotate: [360, 180, 0]
                        }}
                        transition={{ duration: 18, repeat: Infinity, ease: "linear", delay: 1 }}
                        className="absolute -bottom-[20%] -right-[10%] w-[80%] h-[80%] bg-[#339B00]/25 dark:bg-[#339B00]/22 blur-[100px] rounded-full will-change-transform"
                    />

                    <motion.div
                        animate={{
                            x: [0, 100, -150, 0],
                            y: [100, -100, 100],
                            scale: [1, 1.2, 1],
                        }}
                        transition={{ duration: 12, repeat: Infinity, ease: "linear" }}
                        className="absolute top-[20%] right-[10%] w-[40%] h-[40%] bg-[#FFA628]/35 dark:bg-[#FFA628]/18 blur-[80px] rounded-full will-change-transform"
                    />
                </div>

                {/* Layer 2: Static Glass "Blades" (Perfectly Symmetrical & Centered) */}
                <div className="absolute inset-0 z-10 flex items-center justify-center">
                    {/* Left Diagonal Blade */}
                    <div className="absolute top-0 -left-[15%] w-[45%] h-full bg-white/[0.08] dark:bg-white/[0.015] backdrop-blur-[40px] dark:backdrop-blur-[80px] border border-[#E58902]/15 dark:border-white/10 -rotate-12 shadow-[20px_0_100px_rgba(55,83,42,0.05)]" />

                    {/* Right Diagonal Blade (Mirror) */}
                    <div className="absolute top-0 -right-[15%] w-[45%] h-full bg-white/[0.08] dark:bg-white/[0.015] backdrop-blur-[40px] dark:backdrop-blur-[80px] border border-[#339B00]/15 dark:border-white/10 rotate-12 shadow-[-20px_0_100px_rgba(55,83,42,0.05)]" />

                    {/* Horizontal Symmetrical Panel */}
                    <div className="absolute top-[25%] left-0 right-0 h-[25%] bg-white/[0.04] dark:bg-white/[0.01] backdrop-blur-[20px] border-y border-[#E58902]/10 dark:border-white/5" />
                </div>

                {/* Layer 3: Interaction & Grain */}
                <motion.div
                    style={{
                        x: useTransform(springX, [-500, 500], [-20, 20]),
                        y: useTransform(springY, [-500, 500], [-20, 20]),
                    }}
                    className="absolute inset-0 z-20 bg-[radial-gradient(circle_at_50%_50%,rgba(229,137,2,0.12),transparent)] will-change-transform"
                />

                <div className="absolute inset-0 z-30 opacity-[0.08] dark:opacity-[0.14] pointer-events-none mix-blend-overlay"
                    style={{
                        backgroundImage: `url("data:image/svg+xml,%3Csvg viewBox='0 0 200 200' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='noiseFilter'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.65' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23noiseFilter)'/%3E%3C/svg%3E")`
                    }}
                />
            </div>

            {/* --- LOGIN HUD --- */}
            <motion.main
                variants={containerVariants}
                initial="hidden"
                animate="visible"
                className="container mx-auto px-4 pt-32 pb-12 min-h-[calc(100svh-120px)] flex flex-col items-center justify-center relative z-10 w-full"
            >
                {isRedirecting ? (
                    <LoginSuccessLoader userName={userName} />
                ) : (
                    <div className="w-full max-w-[440px] space-y-6">
                        {/* Branding */}
                        <motion.div variants={moduleVariants} className="flex flex-col items-center gap-3 mb-2">
                            <div className="relative h-20 w-20 rounded-full bg-white/90 dark:bg-[#141C12]/90 shadow-[0_12px_35px_-8px_rgba(229,137,2,0.35)] border-2 border-[#E58902]/30 ring-4 ring-[#339B00]/10 overflow-hidden">
                                <Image
                                    src="/icon.png"
                                    alt="Mama Pina's Logo"
                                    fill
                                    sizes="80px"
                                    className="object-contain p-1.5"
                                    priority
                                />
                            </div>
                            <div className="text-center">
                                <h1 className="text-3xl font-black italic tracking-tighter text-[#37532A] dark:text-[#FFFBF5] uppercase leading-none">
                                    Mama <span className="text-[#E58902]">Pina&apos;s</span>
                                </h1>
                                <p className="text-[10px] font-bold text-[#339B00] dark:text-[#65C438] uppercase tracking-[0.28em] mt-1.5">
                                    Manufacturing Management System
                                </p>
                            </div>
                        </motion.div>

                        {/* Form Card */}
                        <GlassCard variants={moduleVariants} className="relative overflow-hidden p-0 shadow-2xl border-[#E58902]/20 dark:border-white/10" accent="amber">
                            <div className="flex flex-col h-full bg-white/75 dark:bg-[#141C12]/75 backdrop-blur-xl">
                                <div className="p-8 border-b border-[#E58902]/15 dark:border-white/10 flex flex-col items-center gap-2">
                                    <h2 className="text-2xl font-black tracking-tighter text-[#37532A] dark:text-white uppercase italic text-center leading-none">
                                        Account <span className="text-[#E58902] dark:text-[#FFA628]">Login</span>
                                    </h2>
                                    <p className="text-[10px] font-bold uppercase tracking-[0.3em] text-[#37532A]/55 dark:text-white/35 text-center">
                                        Sign in to your workspace
                                    </p>
                                </div>

                                <div className="p-8 flex flex-col justify-center w-full">
                                    <form onSubmit={onSubmit} className="space-y-6">
                                        {/* Email */}
                                        <div className="space-y-2.5">
                                            <Label className="text-[10px] font-black uppercase tracking-widest text-[#37532A]/75 dark:text-white/50 ml-1">Email Address</Label>
                                            <div className="relative group/field">
                                                <Mail className="absolute left-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#37532A]/40 dark:text-white/30 group-focus-within/field:text-[#E58902] transition-colors" />
                                                <Input
                                                    id="login-email"
                                                    name="email"
                                                    type="email"
                                                    required
                                                    placeholder="your@email.com"
                                                    autoComplete="username"
                                                    value={email}
                                                    onChange={(e) => setEmail(e.target.value)}
                                                    className="h-12 pl-12 rounded-xl bg-white/80 dark:bg-black/25 border-[#37532A]/15 dark:border-white/10 text-[#1F2D19] dark:text-white placeholder:text-[#37532A]/30 dark:placeholder:text-white/20 focus-visible:ring-1 focus-visible:ring-[#E58902]/60 focus-visible:border-[#E58902]/50 transition-all font-bold text-sm"
                                                />
                                            </div>
                                        </div>

                                        {/* Password */}
                                        <div className="space-y-2.5">
                                            <div className="flex items-center justify-between ml-1">
                                                <Label className="text-[10px] font-black uppercase tracking-widest text-[#37532A]/75 dark:text-white/50">Password</Label>

                                            </div>
                                            <div className="relative group/field">
                                                <Lock className="absolute left-4 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#37532A]/40 dark:text-white/30 group-focus-within/field:text-[#E58902] transition-colors" />
                                                <Input
                                                    id="login-password"
                                                    name="password"
                                                    type={showPw ? "text" : "password"}
                                                    required
                                                    placeholder="••••••••"
                                                    autoComplete="current-password"
                                                    value={hashPassword}
                                                    onChange={(e) => {
                                                        setHashPassword(e.target.value)
                                                    }}
                                                    className="h-12 pl-12 pr-12 rounded-xl bg-white/80 dark:bg-black/25 border-[#37532A]/15 dark:border-white/10 text-[#1F2D19] dark:text-white placeholder:text-[#37532A]/30 dark:placeholder:text-white/20 focus-visible:ring-1 focus-visible:ring-[#E58902]/60 focus-visible:border-[#E58902]/50 transition-all font-bold text-sm"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={() => setShowPw(!showPw)}
                                                    className="absolute right-4 top-1/2 -translate-y-1/2 text-[#37532A]/45 dark:text-white/30 hover:text-[#E58902] dark:hover:text-[#FFA628] transition-colors"
                                                >
                                                    {showPw ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                                                </button>
                                            </div>
                                        </div>

                                        {/* Remember me & Forgot Password */}
                                        <div className="flex items-center justify-between ml-1">
                                            <div className="flex items-center gap-2.5">
                                                <Checkbox
                                                    id="rememberMe"
                                                    checked={remember}
                                                    onCheckedChange={(v) => setRemember(Boolean(v))}
                                                    className="w-3.5 h-3.5 border-[#37532A]/30 dark:border-white/20 data-[state=checked]:bg-[#E58902] data-[state=checked]:border-[#E58902] data-[state=checked]:text-white"
                                                />
                                                <label htmlFor="rememberMe" className="text-[10px] font-bold text-[#37532A]/75 dark:text-white/50 cursor-pointer">Stay signed in on this device</label>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => router.push("/forgot-password")}
                                                className="text-[10px] font-bold text-[#37532A]/60 dark:text-white/35 hover:text-[#E58902] dark:hover:text-[#FFA628] transition-colors"
                                            >
                                                Forgot Password?
                                            </button>
                                        </div>

                                        {/* Submit */}
                                        <Button
                                            id="login-submit"
                                            type="submit"
                                            disabled={loading}
                                            className="w-full h-14 rounded-xl bg-[#E58902] hover:bg-[#C97600] text-white font-black uppercase tracking-[0.2em] text-xs transition-all hover:shadow-[0_15px_30px_-5px_rgba(229,137,2,0.45)] active:scale-[0.98] group/btn"
                                        >
                                            {loading ? (
                                                <div className="flex items-center gap-2">
                                                    <div className="w-4 h-4 border-2 border-white/35 border-t-white rounded-full animate-spin" />
                                                    Signing In...
                                                </div>
                                            ) : (
                                                <div className="flex items-center gap-2">
                                                    <span>Sign In</span>
                                                    <ArrowRight className="w-4 h-4 group-hover/btn:translate-x-1 transition-transform" />
                                                </div>
                                            )}
                                        </Button>
                                    </form>
                                </div>

                                <div className="p-5 bg-[#339B00]/[0.05] dark:bg-[#339B00]/[0.08] border-t border-[#E58902]/15 dark:border-white/10 flex items-center justify-center gap-2">
                                    <ShieldCheck className="w-3.5 h-3.5 text-[#339B00] dark:text-[#65C438]" />
                                    <span className="text-[9px] font-black tracking-widest text-[#37532A]/70 dark:text-white/45 uppercase">Protected Sign-In</span>
                                </div>
                            </div>
                        </GlassCard>
                    </div>
                )}
            </motion.main>

            {/* --- LOCKOUT HUD --- */}
            {isLocked && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-background/80 backdrop-blur-2xl">
                    <GlassCard
                        initial={{ opacity: 0, scale: 0.8 }}
                        animate={{ opacity: 1, scale: 1 }}
                        className="w-full max-w-sm p-8 text-center !rounded-[2rem] border-border"
                        accent="rose"
                    >
                        <div className="mx-auto w-16 h-16 bg-rose-500/10 rounded-2xl flex items-center justify-center mb-6 border border-rose-500/20">
                            <Clock className="w-8 h-8 text-rose-500 animate-pulse" />
                        </div>
                        <h2 className="text-2xl font-black italic tracking-tighter text-foreground uppercase leading-none mb-2">
                            Access <span className="text-rose-500">Locked</span>
                        </h2>
                        <p className="text-[10px] font-black uppercase tracking-[0.4em] text-muted-foreground mb-8 leading-relaxed">
                            Too many failed sign-in attempts
                        </p>

                        <div className="bg-card backdrop-blur-xl rounded-2xl p-6 mb-8 border border-border relative overflow-hidden group">
                            <ScanningOverlay accent="rose" />
                            <div className="text-[9px] font-black uppercase tracking-[0.4em] text-rose-500/70 mb-2">Try again in</div>
                            <div className="text-4xl font-mono font-black text-rose-500 tabular-nums drop-shadow-[0_0_10px_rgba(244,63,94,0.3)]">
                                {formatTime(timeLeft)}
                            </div>
                        </div>

                        <Button
                            onClick={() => setIsLocked(false)}
                            className="w-full h-12 rounded-xl bg-muted text-muted-foreground hover:bg-muted/80 border border-border font-black uppercase tracking-widest text-[10px] transition-all"
                        >
                            Close
                        </Button>
                    </GlassCard>
                </div>
            )}
        </div>
    )
}

function LoginSuccessLoader({ userName }: { userName: string }) {
    const [progress, setProgress] = React.useState(0)
    const [isJumping, setIsJumping] = React.useState(false)

    React.useEffect(() => {
        const startTime = Date.now()
        const duration = 2600 // Boot finishes at 2.6s, giving 400ms for icons to pack up before 3.0s jump

        const interval = setInterval(() => {
            const elapsed = Date.now() - startTime
            const nextProgress = Math.min((elapsed / duration) * 100, 100)
            setProgress(nextProgress)
            if (nextProgress >= 100) clearInterval(interval)
        }, 30)
        return () => clearInterval(interval)
    }, [])

    const isPackingUp = progress >= 100 // Bar is full, hide everything except the name

    React.useEffect(() => {
        if (isPackingUp) {
            // Exactly 400ms after pack up starts, the name jumps (hitting absolute 3.0s mark)
            const jumpTimer = setTimeout(() => setIsJumping(true), 400)
            return () => clearTimeout(jumpTimer)
        }
    }, [isPackingUp])

    return (
        <div className="relative w-full max-w-[440px] flex flex-col items-center">
            <div className="flex flex-col items-center justify-center gap-10 w-full relative z-10">
                {/* [TOP] BRAND EMBLEM HUB */}
                <motion.div
                    animate={
                        isPackingUp
                            ? { y: -30, scale: 0.8, opacity: 0 }
                            : { y: [-4, 4, -4], scale: 1, opacity: 1 }
                    }
                    transition={
                        isPackingUp
                            ? { duration: 0.5, ease: [0.36, 0, 0.66, -0.56] } // Snappy back-in exit
                            : { y: { duration: 5, repeat: Infinity, ease: "easeInOut" } }
                    }
                    className="relative"
                >
                    <motion.div
                        animate={{
                            rotate: 360,
                            scale: isJumping ? 2 : 1
                        }}
                        transition={{
                            rotate: { duration: 10, repeat: Infinity, ease: "linear" },
                            scale: { duration: 1.2 }
                        }}
                        className="absolute -inset-10 border border-[#E58902]/25 rounded-full"
                    />
                    <motion.div
                        animate={{
                            rotate: -360,
                            scale: isJumping ? 3 : 1
                        }}
                        transition={{
                            rotate: { duration: 15, repeat: Infinity, ease: "linear" },
                            scale: { duration: 1.2 }
                        }}
                        className="absolute -inset-16 border border-[#339B00]/20 rounded-full border-dashed"
                    />

                    <div className="relative w-32 h-32 p-4 rounded-full bg-white/85 dark:bg-[#141C12]/85 backdrop-blur-xl border-2 border-[#E58902]/30 dark:border-[#E58902]/40 shadow-[0_0_55px_rgba(229,137,2,0.3)] overflow-hidden">
                        <Image
                            src="/icon.png"
                            alt="Mama Pina's Logo"
                            fill
                            sizes="128px"
                            className="object-contain p-2.5"
                            priority
                        />
                        <ScanningOverlay accent="amber" />

                        {/* Internal Resonance Ring */}
                        <motion.div
                            animate={{ scale: [1, 1.15, 1], opacity: [0.2, 0.45, 0.2] }}
                            transition={{ duration: 2, repeat: Infinity }}
                            className="absolute inset-0 rounded-[inherit] border-2 border-[#339B00]/30"
                        />
                    </div>
                </motion.div>

                {/* [CENTER] IDENTITY REVEAL */}
                <div className="text-center space-y-4">
                    <motion.div
                        key={progress > 45 ? "welcome" : "init"}
                        initial={{ opacity: 0, y: 15 }}
                        animate={{
                            opacity: isJumping ? 0 : 1,
                            y: isJumping ? -20 : 0,
                            scale: isJumping ? 8 : 1
                        }}
                        transition={{
                            duration: isJumping ? 1.5 : 0.4, // Slowed down zoom-fade precisely matched to the remaining 1.5s window
                            ease: isJumping ? [0.22, 1, 0.36, 1] : "easeInOut"
                        }}
                        className="flex flex-col items-center"
                    >
                        {progress > 45 ? (
                            <div className="space-y-1.5">
                                <h2 className="text-4xl font-black italic tracking-tighter text-[#37532A] dark:text-[#FFFBF5] uppercase leading-none">
                                    Welcome Back, <span className="text-[#E58902] dark:text-[#FFA628] drop-shadow-[0_0_14px_rgba(229,137,2,0.35)]">{userName}</span>
                                </h2>
                                <motion.p
                                    animate={{ opacity: isPackingUp ? 0 : 1 }}
                                    transition={{ duration: 0.3 }}
                                    className="text-[10px] font-black text-[#339B00] dark:text-[#65C438] uppercase tracking-[0.45em] animate-pulse"
                                >
                                    Account Verified
                                </motion.p>
                            </div>
                        ) : (
                            <h2 className="text-4xl font-black italic tracking-tighter text-[#37532A] dark:text-[#FFFBF5] uppercase leading-none">
                                Signing <span className="text-[#E58902] dark:text-[#FFA628]">You In</span>
                            </h2>
                        )}
                    </motion.div>

                    <motion.div
                        animate={{ opacity: isPackingUp ? 0 : 1 }}
                        transition={{ duration: 0.3 }}
                        className="flex flex-col items-center gap-2"
                    >
                        <div className="h-0.5 w-24 bg-gradient-to-r from-transparent via-[#E58902]/60 to-transparent rounded-full" />
                        <p className="text-[10px] font-black text-[#37532A]/60 dark:text-white/35 uppercase tracking-[0.35em]">
                            {progress > 45 ? "Opening Your Dashboard" : "Mama Pina's Manufacturing"}
                        </p>
                    </motion.div>
                </div>

                {/* [BOTTOM] PROGRESS INDICATOR */}
                <motion.div
                    animate={isPackingUp ? { y: 30, scale: 0.8, opacity: 0 } : { y: 0, scale: 1, opacity: 1 }}
                    transition={{ duration: 0.5, ease: [0.36, 0, 0.66, -0.56] }}
                    className="w-full space-y-4 px-10"
                >
                    <div className="h-1.5 w-full bg-[#37532A]/12 dark:bg-white/10 rounded-full overflow-hidden relative shadow-inner">
                        <motion.div
                            initial={{ width: "0%" }}
                            animate={{ width: `${progress}%` }}
                            className="h-full bg-gradient-to-r from-[#E58902] via-[#FFA628] to-[#339B00] rounded-full shadow-[0_0_14px_rgba(229,137,2,0.55)]"
                        />
                    </div>
                    <div className="flex justify-between items-center px-1">
                        <div className="flex items-center gap-3">
                            <motion.div
                                animate={{ opacity: [1, 0.4, 1] }}
                                transition={{ duration: 1, repeat: Infinity }}
                                className="w-1.5 h-1.5 bg-[#339B00] dark:bg-[#65C438] rounded-full shadow-[0_0_10px_rgba(51,155,0,0.7)]"
                            />
                            <span className="text-[10px] font-black uppercase text-[#37532A]/80 dark:text-[#FFA628]/85 tracking-widest">
                                {progress < 25 ? "Checking your account..." :
                                    progress < 50 ? "Loading your workspace..." :
                                        progress < 75 ? "Preparing dashboard..." : "Almost ready..."}
                            </span>
                        </div>
                        <span className="text-[11px] font-mono font-bold text-[#37532A]/65 dark:text-white/50 tabular-nums">
                            {Math.round(progress)}%
                        </span>
                    </div>
                </motion.div>
            </div>

            {/* [SUB] FOOTER STATUS */}
            {!isJumping && (
                <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    className="absolute -bottom-24 left-0 right-0 flex justify-center"
                >
                    <div className="px-5 py-2 rounded-full bg-white/75 dark:bg-[#141C12]/75 border border-[#E58902]/20 dark:border-white/10 backdrop-blur-xl flex items-center gap-3 shadow-xs">
                        <div className="w-2 h-2 rounded-full bg-[#339B00] animate-pulse shadow-[0_0_10px_rgba(51,155,0,0.6)]" />
                        <span className="text-[8px] font-black uppercase tracking-[0.32em] text-[#37532A]/75 dark:text-white/50">
                            Signed In Safely · Mama Pina&apos;s Manufacturing
                        </span>
                    </div>
                </motion.div>
            )}
        </div>
    )
}
