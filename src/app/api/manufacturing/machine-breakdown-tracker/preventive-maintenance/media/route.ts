import { NextRequest, NextResponse } from "next/server";
import { DIRECTUS_TOKEN, DIRECTUS_URL } from "@/app/api/manufacturing/directus-api";
import {
    DIRECTUS_MEDIA_FOLDER_ID,
    MAX_MEDIA_UPLOAD_BYTES,
    MAX_MEDIA_UPLOAD_MB,
} from "@/modules/manufacturing-management/machine-breakdown-tracker/preventive-maintenance/types/breakdown.constants";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function authHeaders(): Record<string, string> {
    const h: Record<string, string> = {};
    if (DIRECTUS_TOKEN) {
        h["Authorization"] = `Bearer ${DIRECTUS_TOKEN}`;
    }
    return h;
}

export async function GET(req: NextRequest) {
    const fileId = req.nextUrl.searchParams.get("id")?.trim();
    if (!fileId) {
        return NextResponse.json({ error: "Missing file id." }, { status: 400 });
    }
    const base = DIRECTUS_URL.replace(/\/+$/, "");
    if (!base) {
        return NextResponse.json({ error: "Directus is not configured." }, { status: 503 });
    }

    try {
        const res = await fetch(`${base}/assets/${encodeURIComponent(fileId)}`, {
            headers: authHeaders(),
            cache: "no-store",
        });
        if (!res.ok) {
            return NextResponse.json({ error: "File not found." }, { status: res.status });
        }
        const contentType = res.headers.get("content-type") || "application/octet-stream";
        const body = await res.arrayBuffer();
        return new NextResponse(body, {
            status: 200,
            headers: {
                "Content-Type": contentType,
                "Cache-Control": "private, max-age=300",
            },
        });
    } catch (err) {
        console.error("[Machine Breakdown Media GET] Error:", err);
        return NextResponse.json({ error: "Failed to load file." }, { status: 502 });
    }
}

export async function POST(req: NextRequest) {
    const base = DIRECTUS_URL.replace(/\/+$/, "");
    if (!base) {
        return NextResponse.json({ error: "Directus is not configured." }, { status: 503 });
    }

    try {
        const formData = await req.formData();
        const file = formData.get("file");
        if (!file || !(file instanceof Blob)) {
            return NextResponse.json({ error: "No valid file uploaded." }, { status: 400 });
        }
        if (file.size > MAX_MEDIA_UPLOAD_BYTES) {
            return NextResponse.json(
                { error: `File exceeds the ${MAX_MEDIA_UPLOAD_MB} MB maximum upload limit.` },
                { status: 413 }
            );
        }

        const forward = new FormData();
        // Directus requires metadata fields (such as folder) before the file field in multipart/form-data
        forward.append("folder", DIRECTUS_MEDIA_FOLDER_ID);
        forward.append("file", file);

        const res = await fetch(`${base}/files`, {
            method: "POST",
            headers: authHeaders(),
            body: forward,
        });

        if (!res.ok) {
            const text = await res.text();
            return NextResponse.json(
                { error: `File upload failed (${res.status})`, details: text },
                { status: 502 }
            );
        }

        const json = (await res.json()) as { data?: { id?: string; filename_download?: string; type?: string } };
        const fileId = json?.data?.id;
        if (!fileId) {
            return NextResponse.json({ error: "Upload succeeded but returned no file ID." }, { status: 502 });
        }

        const mime = json.data?.type || file.type || "";
        return NextResponse.json(
            {
                data: {
                    directusFileId: fileId,
                    mediaType: mime.startsWith("video/") ? "video" : "image",
                    fileName:
                        json.data?.filename_download ||
                        ("name" in file && typeof file.name === "string" ? file.name : "Attachment"),
                },
            },
            { status: 201 }
        );
    } catch (err) {
        console.error("[Machine Breakdown Media POST] Error:", err);
        return NextResponse.json({ error: "Failed to upload file." }, { status: 500 });
    }
}
