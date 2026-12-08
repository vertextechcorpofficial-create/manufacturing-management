import { redirect } from "next/navigation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export default function QATemplateRootPage() {
    redirect("/mm/shop-floor-and-quality/qa-template/qa-template-list");
}
