import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { Button } from "@/components/ui/button";

export function MdBackButton({
    href = "/md",
    label = "Modules",
}: {
    href?: string;
    label?: string;
}) {
    return (
        <Button
            variant="ghost"
            size="sm"
            asChild
            className="-ml-1 h-8 gap-1.5 px-2 text-muted-foreground hover:text-foreground shrink-0"
        >
            <Link href={href} aria-label="Back to Master Data modules">
                <ArrowLeft className="size-4" />
                <span className="hidden sm:inline">{label}</span>
            </Link>
        </Button>
    );
}
