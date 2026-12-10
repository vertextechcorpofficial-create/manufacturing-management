export const dynamic = "force-dynamic";

import { handleGET } from "../planning-engineering/handlers/get";
import { handlePOST } from "../planning-engineering/handlers/post";
import { handlePATCH } from "../planning-engineering/handlers/patch";
import { handleDELETE } from "../planning-engineering/handlers/delete";

export async function GET(request: Request) {
    return handleGET(request);
}

export async function POST(request: Request) {
    return handlePOST(request);
}

export async function PATCH(request: Request) {
    return handlePATCH(request);
}

export async function DELETE(request: Request) {
    return handleDELETE(request);
}
