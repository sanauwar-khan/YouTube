import { useCallback, useEffect, useState } from "react";
import { Monitor, ShieldCheck } from "lucide-react";
import { useUser } from "@/lib/AuthContext";
import axiosInstance from "@/lib/axiosinstance";

type LoginEvent = {
  _id: string;
  browser?: string;
  deviceType?: string;
  os?: string;
  deviceModel?: string;
  ip?: string;
  city?: string;
  state?: string;
  country?: string;
  createdAt: string;
  status: string;
  verified: boolean;
};

type SessionInfo = { _id: string; createdAt: string; expiresAt: string; current: boolean };

export default function Security() {
  const { user } = useUser();
  const [logs, setLogs] = useState<LoginEvent[]>([]);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!user?._id) return;
    setError("");
    try {
      const [loginResponse, sessionResponse] = await Promise.all([
        axiosInstance.get(`/api/features/security/${user._id}`),
        axiosInstance.get("/api/features/sessions"),
      ]);
      setLogs(loginResponse.data);
      setSessions(sessionResponse.data);
    } catch (requestError: any) {
      setError(requestError?.response?.data?.message || "Unable to load account security details.");
    }
  }, [user?._id]);

  useEffect(() => { void load(); }, [load]);

  const revokeOthers = async () => {
    if (!window.confirm("Sign out all other active sessions? This session will remain signed in.")) return;
    setBusy(true);
    try {
      await axiosInstance.post("/api/features/sessions/revoke-others");
      await load();
    } catch (requestError: any) {
      setError(requestError?.response?.data?.message || "Unable to revoke other sessions.");
    } finally { setBusy(false); }
  };

  return <main className="flex-1 p-4 sm:p-6 max-w-5xl mx-auto w-full">
    <div className="flex items-center gap-3"><ShieldCheck className="text-green-600"/><div><h1 className="text-2xl font-bold">Account security</h1><p className="text-sm text-gray-500">Review sign-in history and active sessions.</p></div></div>
    {!user && <p className="mt-6 text-sm text-gray-500">Sign in to view account security.</p>}
    {error && <p role="alert" className="mt-4 text-sm text-red-600">{error}</p>}
    {user && <>
      <section className="mt-6">
        <div className="flex justify-between items-center gap-3"><h2 className="font-semibold">Active sessions</h2><button disabled={busy||sessions.length<2} onClick={()=>void revokeOthers()} className="border rounded-lg px-3 py-2 text-sm disabled:opacity-50">{busy?"Revoking...":"Sign out other sessions"}</button></div>
        <div className="mt-3 border rounded-xl divide-y">{sessions.length?sessions.map(session=><div key={session._id} className="p-4 flex justify-between gap-3 text-sm"><span>{session.current?"This session":"Signed-in session"}{session.current&&<b className="ml-2 text-green-700">Current</b>}</span><span className="text-gray-500">Started {new Date(session.createdAt).toLocaleString()} · Expires {new Date(session.expiresAt).toLocaleString()}</span></div>):<p className="p-4 text-sm text-gray-500">No active sessions.</p>}</div>
      </section>
      <section className="mt-8">
        <h2 className="font-semibold">Recent sign-ins</h2>
        <div className="mt-3 border rounded-xl divide-y">{logs.length?logs.map(event=><div key={event._id} className="p-4 flex gap-3 items-start"><Monitor className="mt-1 text-gray-500"/><div className="flex-1"><b className="text-sm">{event.browser||"Browser"} · {event.deviceType||"Device"}</b><p className="text-xs text-gray-500">{event.os||"Operating system unavailable"} · {event.deviceModel||event.deviceType||"Device"} · {event.ip||"IP unavailable"} · {event.city||"Location unavailable"} {event.state||""} {event.country||""}</p><p className="text-xs text-gray-500">{new Date(event.createdAt).toLocaleString()} · {event.status}</p></div><span className="text-xs text-green-700">{event.verified?"Verified":"Recorded"}</span></div>):<p className="p-10 text-center text-sm text-gray-500">No login history has been recorded yet.</p>}</div>
      </section>
    </>}
    <p className="text-xs text-gray-500 mt-4">Location is approximate and depends on trusted hosting headers. New-device email verification requires a configured sender.</p>
  </main>;
}
