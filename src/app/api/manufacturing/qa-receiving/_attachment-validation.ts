export const QA_ATTACHMENT_MAX_FILE_SIZE = 20 * 1024 * 1024; // 20 MB
export const QA_ATTACHMENT_MAX_FILES = 20;

const EXTENSION_MIME_TYPES: Record<string, string> = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xls": "application/vnd.ms-excel",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
};

const ALLOWED_MIME_TYPES = new Set([
    ...Object.values(EXTENSION_MIME_TYPES),
    // Some browsers report the legacy alias for JPEG files.
    "image/jpg"
]);

export const QA_ATTACHMENT_ALLOWED_LABEL = "PNG, JPG, JPEG, WEBP images and PDF, DOC, DOCX, XLS, XLSX documents";

export const QA_ATTACHMENT_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp";

export const QA_ATTACHMENT_ACCEPT = [
    ...Object.keys(EXTENSION_MIME_TYPES),
    ...ALLOWED_MIME_TYPES
].join(",");

export interface QaAttachmentValidationSuccess {
    ok: true;
    canonicalMimeType: string;
    extension: string;
}

export interface QaAttachmentValidationFailure {
    ok: false;
    status: 400 | 413;
    code: "FILE_EMPTY" | "FILE_TOO_LARGE" | "FILE_TYPE_INVALID";
    message: string;
}

export type QaAttachmentValidation = QaAttachmentValidationSuccess | QaAttachmentValidationFailure;

function invalidTypeMessage(fileName: string): string {
    const name = fileName.trim() || "unnamed file";
    return `Unsupported file type: "${name}". Allowed: ${QA_ATTACHMENT_ALLOWED_LABEL}.`;
}

function fileExtension(fileName: string): string {
    const dotIndex = fileName.lastIndexOf(".");
    return dotIndex >= 0 ? fileName.slice(dotIndex).toLowerCase() : "";
}

/**
 * Server and client share this rule so a file that the picker accepts cannot
 * be rejected later, and a file the UI rejects cannot be uploaded directly.
 */
export function validateQaAttachmentFile(file: File): QaAttachmentValidation {
    const fileName = file.name.trim() || "unnamed file";

    if (file.size <= 0) {
        return {
            ok: false,
            status: 400,
            code: "FILE_EMPTY",
            message: `File "${fileName}" is empty (0 bytes).`
        };
    }

    if (file.size > QA_ATTACHMENT_MAX_FILE_SIZE) {
        return {
            ok: false,
            status: 413,
            code: "FILE_TOO_LARGE",
            message: `File "${fileName}" exceeds the 20 MB limit (${(file.size / (1024 * 1024)).toFixed(1)} MB uploaded).`
        };
    }

    const extension = fileExtension(file.name || "");
    const canonicalMimeType = EXTENSION_MIME_TYPES[extension];
    if (!canonicalMimeType) {
        return {
            ok: false,
            status: 400,
            code: "FILE_TYPE_INVALID",
            message: invalidTypeMessage(fileName)
        };
    }

    const browserMimeType = (file.type || "").split(";", 1)[0].trim().toLowerCase();
    const mimeTypeMatches = !browserMimeType
        || browserMimeType === "application/octet-stream"
        || browserMimeType === canonicalMimeType
        || (canonicalMimeType === "image/jpeg" && browserMimeType === "image/jpg");

    if (!mimeTypeMatches) {
        return {
            ok: false,
            status: 400,
            code: "FILE_TYPE_INVALID",
            message: invalidTypeMessage(fileName)
        };
    }

    return { ok: true, canonicalMimeType, extension };
}
