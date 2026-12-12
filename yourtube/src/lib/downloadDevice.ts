import axiosInstance from "@/lib/axiosinstance";

export type DownloadDeviceCredentials = { deviceId: string };

const storageKey = (userId: string) => `yourtube.download-device.${userId}`;

export function getStoredDownloadDevice(userId: string): DownloadDeviceCredentials | null {
  if (typeof window === "undefined") return null;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey(userId)) || "null");
    return typeof parsed?.deviceId === "string"
      ? { deviceId: parsed.deviceId }
      : null;
  } catch {
    return null;
  }
}

export function storeDownloadDevice(userId: string, credentials: DownloadDeviceCredentials) {
  window.localStorage.setItem(storageKey(userId), JSON.stringify(credentials));
}

export function forgetDownloadDevice(userId: string, deviceId: string) {
  const stored = getStoredDownloadDevice(userId);
  if (stored?.deviceId === deviceId) window.localStorage.removeItem(storageKey(userId));
}

export async function registerDownloadDevice(userId: string) {
  const response = await axiosInstance.post("/api/features/downloads/devices", {});
  const credentials = { deviceId: response.data.device.deviceId };
  storeDownloadDevice(userId, credentials);
  return { ...response.data, credentials };
}

export async function requestBrowserDownload(userId: string, videoId: string, filename: string) {
  let credentials = getStoredDownloadDevice(userId);
  if (!credentials) credentials = (await registerDownloadDevice(userId)).credentials;
  if (!credentials) throw new Error("Download device registration is required.");
  const activeCredentials = credentials;
  const response = await axiosInstance.post(
    "/api/features/downloads/request",
    { videoId },
    { headers: { "X-Download-Device-Id": activeCredentials.deviceId } },
  );
  const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5050";
  const url = new URL(response.data.mediaUrl, backendUrl).toString();
  const mediaResponse = await fetch(url, {
    credentials: "include",
    headers: { "X-Download-Device-Id": activeCredentials.deviceId },
  });
  if (!mediaResponse.ok) {
    let message = "The video could not be delivered.";
    try { message = (await mediaResponse.json())?.message || message; } catch { /* non-JSON stream error */ }
    throw new Error(message);
  }
  const blobUrl = URL.createObjectURL(await mediaResponse.blob());
  const anchor = document.createElement("a");
  anchor.href = blobUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);
  return response.data;
}
