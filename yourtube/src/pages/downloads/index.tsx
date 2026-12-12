import { useEffect, useState } from "react";
import { useUser } from "@/lib/AuthContext";
import axiosInstance from "@/lib/axiosinstance";
import { Download, Clock, Smartphone, Trash2 } from "lucide-react";
import { forgetDownloadDevice, getStoredDownloadDevice, registerDownloadDevice, requestBrowserDownload } from "@/lib/downloadDevice";

type DownloadHistory = {
  _id: string;
  downloadedAt: string;
  plan: string;
  status: string;
  size?: number;
  device?: { name: string } | null;
  videoId?: {
    _id?: string;
    mediaUrl?: string;
    videotitle?: string;
    filename?: string;
    thumbnailUrl?: string | null;
  };
};

type RegisteredDevice = { deviceId: string; name: string; type: string; browser: string; operatingSystem: string; registeredAt: string; lastUsedAt: string };

type DownloadData = {
  downloads: DownloadHistory[];
  remaining: number;
  limit: number;
  plan: string;
  devices: RegisteredDevice[];
  deviceLimit: number;
};

const emptyData: DownloadData = { downloads: [], remaining: 0, limit: 1, plan: "Free", devices: [], deviceLimit: 1 };

function DownloadThumbnail({ thumbnailUrl, mediaUrl, title, backendUrl }: { thumbnailUrl?: string | null; mediaUrl?: string; title: string; backendUrl: string }) {
  const [failedSource, setFailedSource] = useState("");
  const imageSource = thumbnailUrl?.startsWith("http") ? thumbnailUrl : thumbnailUrl ? new URL(thumbnailUrl, backendUrl).toString() : "";
  if (imageSource && failedSource !== "image") return <img src={imageSource} alt="" className="w-full h-full object-cover" onError={() => setFailedSource("image")} />;
  if (mediaUrl && failedSource !== "video") return <video src={new URL(mediaUrl, backendUrl).toString()} muted preload="metadata" playsInline className="w-full h-full object-cover" aria-label={`${title} preview`} onError={() => setFailedSource("video")} />;
  return <div className="h-full grid place-items-center text-xs text-gray-500"><Download size={20} aria-hidden="true" /><span>Thumbnail unavailable</span></div>;
}

export default function Downloads() {
  const { user } = useUser();
  const [data, setData] = useState<DownloadData>(emptyData);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [deviceBusy, setDeviceBusy] = useState(false);
  const [retrying, setRetrying] = useState("");
  const [currentDeviceId, setCurrentDeviceId] = useState("");

  useEffect(() => {
    if (!user?._id) {
      setData(emptyData);
      setCurrentDeviceId("");
      setLoading(false);
      return;
    }

    let active = true;
    setCurrentDeviceId(getStoredDownloadDevice(String(user._id))?.deviceId || "");
    setLoading(true);
    setError("");
    axiosInstance.get(`/api/features/downloads/${user._id}`)
      .then((response) => {
        if (active) setData(response.data);
      })
      .catch((requestError: any) => {
        if (active) {
          setError(requestError?.response?.data?.message || "Unable to load download history.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [user?._id, reloadKey]);

  const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5050";

  return (
    <main className="flex-1 p-4 sm:p-6 max-w-5xl mx-auto w-full">
      <h1 className="text-2xl font-bold">Downloads</h1>
      <p className="text-sm text-gray-500 mt-1">Your download history and daily allowance.</p>
      {!user ? <p className="mt-6">Please sign in to view downloads.</p> : (
        <>
          <div className="grid grid-cols-3 gap-3 my-6">
            {([["Plan", data.plan], ["Daily limit", data.limit], ["Remaining today", data.remaining]] as const).map(([label, value]) => (
              <div key={label} className="border rounded-xl p-4">
                <p className="text-xs text-gray-500">{label}</p>
                <b className="text-xl">{value}</b>
              </div>
            ))}
          </div>
          <section className="border rounded-xl p-4 mb-6" aria-labelledby="download-devices-heading">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div>
                <h2 id="download-devices-heading" className="font-semibold">Registered download devices</h2>
                <p className="text-xs text-gray-500 mt-1">{data.devices.length} of {data.deviceLimit} devices used on your {data.plan} plan.</p>
              </div>
              <button type="button" className="border rounded-lg px-3 py-2 text-sm disabled:opacity-50" disabled={deviceBusy || data.devices.length >= data.deviceLimit || data.devices.some((device) => device.deviceId === currentDeviceId)} onClick={async () => {
                setDeviceBusy(true);
                try { const registered = await registerDownloadDevice(String(user._id)); setCurrentDeviceId(registered.credentials.deviceId); setError(""); setReloadKey((value) => value + 1); }
                catch (deviceError: any) { setError(deviceError?.response?.data?.message || "Unable to register this device."); }
                finally { setDeviceBusy(false); }
              }}>{deviceBusy ? "Registering…" : "Register this device"}</button>
            </div>
            {data.devices.length > 0 && <ul className="mt-3 divide-y">
              {data.devices.map((device) => <li key={device.deviceId} className="py-3 flex items-center gap-3">
                <Smartphone size={18} className="shrink-0 text-gray-500" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium truncate">{device.name}</p>
                  <p className="text-xs text-gray-500">{device.browser} · {device.operatingSystem} · Last used {new Date(device.lastUsedAt).toLocaleString()}</p>
                </div>
                <button type="button" aria-label={`Remove ${device.name}`} className="p-2 text-gray-500 hover:text-red-600" onClick={async () => {
                  try {
                    await axiosInstance.delete(`/api/features/downloads/devices/${encodeURIComponent(device.deviceId)}`);
                    forgetDownloadDevice(String(user._id), device.deviceId);
                    if (currentDeviceId === device.deviceId) setCurrentDeviceId("");
                    setError("");
                    setReloadKey((value) => value + 1);
                  } catch (deviceError: any) { setError(deviceError?.response?.data?.message || "Unable to remove this device."); }
                }}><Trash2 size={16} /></button>
              </li>)}
            </ul>}
          </section>
          {loading && <p role="status">Loading download history...</p>}
          {error && (
            <div role="alert" className="my-4 text-red-600">
              <p>{error}</p>
              <button className="underline mt-2" onClick={() => setReloadKey((value) => value + 1)}>Try again</button>
            </div>
          )}
          {!loading && !error && data.downloads.length > 0 && data.downloads.map((download) => (
            <div key={download._id} className="flex gap-4 border-b py-4">
              <div className="w-32 aspect-video bg-gray-100 dark:bg-gray-800 rounded-lg overflow-hidden shrink-0">
                <DownloadThumbnail key={download.videoId?.thumbnailUrl || download.videoId?.mediaUrl || download._id} thumbnailUrl={download.videoId?.thumbnailUrl} mediaUrl={download.videoId?.mediaUrl} title={download.videoId?.videotitle || "Video"} backendUrl={backendUrl} />
              </div>
              <div className="flex-1 min-w-0">
                <b>{download.videoId?.videotitle || "Video"}</b>
                <p className="text-xs text-gray-500 mt-1">
                  <Clock size={12} className="inline mr-1" />
                  {new Date(download.downloadedAt).toLocaleString()} · {download.plan} · {download.status.replace("_", " ")}
                </p>
                <p className="text-xs text-gray-500">
                  {download.size ? `${(download.size / 1024 / 1024).toFixed(1)} MB` : "File size unavailable"}
                </p>
                <p className="text-xs text-gray-500">Device: {download.device?.name || "Previously registered device"}</p>
                {["failed", "interrupted"].includes(download.status) && download.videoId?._id && <button type="button" className="text-sm underline mt-2 disabled:opacity-50" disabled={retrying === download._id} onClick={async () => {
                  setRetrying(download._id);
                  try {
                    const result = await requestBrowserDownload(String(user._id), download.videoId!._id!, download.videoId?.filename || `${download.videoId?.videotitle || "video"}.mp4`);
                    setData((current) => ({ ...current, remaining: result.remaining }));
                    setError("");
                    setReloadKey((value) => value + 1);
                  } catch (retryError: any) { setError(retryError?.response?.data?.message || retryError?.message || "Download could not be retried."); }
                  finally { setRetrying(""); }
                }}>{retrying === download._id ? "Preparing…" : "Retry download"}</button>}
              </div>
            </div>
          ))}
          {!loading && !error && !data.downloads.length && (
            <div className="text-center py-16 text-gray-500">
              <Download className="mx-auto mb-3" />
              <p>No downloads yet.</p>
            </div>
          )}
        </>
      )}
    </main>
  );
}
