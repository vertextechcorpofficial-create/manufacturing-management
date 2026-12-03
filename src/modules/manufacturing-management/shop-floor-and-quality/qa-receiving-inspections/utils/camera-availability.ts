export type CameraUnavailableReason =
    | "insecure-context"
    | "unsupported"
    | "no-device"
    | "permission-denied";

export interface CameraAvailability {
    available: boolean;
    reason: CameraUnavailableReason | null;
    message: string | null;
}

export const CAMERA_CHECKING_MESSAGE = "Checking camera availability...";
export const CAMERA_GENERIC_FAILURE_MESSAGE = "Unable to access the camera — Take Photo opens your photo files instead.";

const CAMERA_UNAVAILABLE_MESSAGES: Record<CameraUnavailableReason, string> = {
    "insecure-context": "Camera needs HTTPS or localhost — Take Photo opens your photo files instead.",
    "unsupported": "This browser does not support camera capture — Take Photo opens your photo files instead.",
    "no-device": "No camera detected — Take Photo opens your photo files instead.",
    "permission-denied": "Camera permission is blocked for this site — Take Photo opens your photo files instead."
};

function unavailable(reason: CameraUnavailableReason, message?: string): CameraAvailability {
    return {
        available: false,
        reason,
        message: message || CAMERA_UNAVAILABLE_MESSAGES[reason]
    };
}

function errorName(error: unknown): string {
    return error && typeof error === "object" && "name" in error
        ? String((error as { name?: unknown }).name ?? "")
        : "";
}

export async function detectCameraAvailability(environment?: {
    isSecureContext?: boolean;
    mediaDevices?: MediaDevices;
    permissions?: Permissions;
}): Promise<CameraAvailability> {
    const isSecureContext = environment?.isSecureContext
        ?? (typeof window !== "undefined" ? window.isSecureContext : false);
    if (!isSecureContext) return unavailable("insecure-context");

    const mediaDevices = environment?.mediaDevices
        ?? (typeof navigator !== "undefined" ? navigator.mediaDevices : undefined);
    if (!mediaDevices?.getUserMedia) return unavailable("unsupported");

    const permissions = environment?.permissions
        ?? (typeof navigator !== "undefined" ? navigator.permissions : undefined);
    if (permissions?.query) {
        try {
            const status = await permissions.query({ name: "camera" as PermissionName });
            if (status.state === "denied") return unavailable("permission-denied");
        } catch {
            // The Permissions API does not support the "camera" name in this browser.
        }
    }

    if (mediaDevices.enumerateDevices) {
        try {
            const devices = await mediaDevices.enumerateDevices();
            if (!devices.some(device => device.kind === "videoinput")) return unavailable("no-device");
        } catch {
            // If enumeration fails, let the capture attempt decide.
        }
    }

    return { available: true, reason: null, message: null };
}

export function cameraCaptureErrorMessage(error: unknown): string {
    const name = errorName(error);

    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        return CAMERA_UNAVAILABLE_MESSAGES["no-device"];
    }

    if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
        return "No compatible camera detected — Take Photo opens your photo files instead.";
    }

    if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
        return CAMERA_UNAVAILABLE_MESSAGES["permission-denied"];
    }

    if (name === "NotReadableError" || name === "TrackStartError") {
        return "The camera is unavailable or already in use. Close other apps using it and try again.";
    }

    return "Unable to access the camera.";
}

export function terminalCameraAvailability(error: unknown): CameraAvailability | null {
    const name = errorName(error);

    if (name === "NotFoundError" || name === "DevicesNotFoundError") {
        return unavailable("no-device");
    }

    if (name === "OverconstrainedError" || name === "ConstraintNotSatisfiedError") {
        return unavailable("no-device", "No compatible camera detected — Take Photo opens your photo files instead.");
    }

    if (name === "NotAllowedError" || name === "PermissionDeniedError" || name === "SecurityError") {
        return unavailable("permission-denied");
    }

    return null;
}
