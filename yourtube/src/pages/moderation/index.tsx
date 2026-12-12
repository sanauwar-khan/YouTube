import { useCallback, useEffect, useState } from "react";
import { useUser } from "@/lib/AuthContext";
import axiosInstance from "@/lib/axiosinstance";

type Report = {
  _id: string;
  reason: string;
  details?: string;
  createdAt: string;
  commentId?: { _id: string; commentbody: string; usercommented?: string };
  reporterId?: { name?: string; email?: string };
};

export default function ModerationDashboard() {
  const { user } = useUser();
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    if (!user?.isAdmin) return;
    setLoading(true);
    setError("");
    try {
      const response = await axiosInstance.get("/api/features/moderation/reports");
      setReports(response.data);
    } catch (requestError: any) {
      setError(requestError?.response?.data?.message || "Unable to load moderation reports.");
    } finally {
      setLoading(false);
    }
  }, [user?.isAdmin]);

  useEffect(() => { load(); }, [load]);

  const moderate = async (report: Report, action: "approve" | "reject" | "remove" | "dismiss") => {
    if (!report.commentId?._id) return;
    try {
      await axiosInstance.post(`/api/features/moderation/comments/${report.commentId._id}`, {
        action,
        reportId: report._id,
      });
      await load();
    } catch (requestError: any) {
      setError(requestError?.response?.data?.message || "Unable to moderate this comment.");
    }
  };

  if (!user) return <main className="flex-1 p-6">Sign in to continue.</main>;
  if (!user.isAdmin) return <main className="flex-1 p-6">Administrator access is required.</main>;

  return (
    <main className="flex-1 p-4 sm:p-6 max-w-5xl mx-auto w-full">
      <div className="flex justify-between items-center gap-3">
        <div>
          <h1 className="text-2xl font-bold">Comment moderation</h1>
          <p className="text-sm text-gray-500 mt-1">Review user reports and record moderation actions.</p>
        </div>
        <button className="border rounded-lg px-3 py-2" onClick={load} disabled={loading}>Refresh</button>
      </div>
      {error && <p role="alert" className="text-red-600 mt-4">{error}</p>}
      {loading && <p className="mt-4">Loading reports...</p>}
      {!loading && !reports.length && <p className="text-gray-500 mt-8">No pending reports.</p>}
      <div className="space-y-4 mt-5">
        {reports.map((report) => (
          <article key={report._id} className="border rounded-xl p-4">
            <div className="flex flex-wrap justify-between gap-2 text-sm text-gray-500">
              <span>{report.reason} · reported by {report.reporterId?.name || report.reporterId?.email || "user"}</span>
              <time>{new Date(report.createdAt).toLocaleString()}</time>
            </div>
            <p className="font-medium mt-3">{report.commentId?.commentbody || "[Comment unavailable]"}</p>
            {report.details && <p className="text-sm mt-2">{report.details}</p>}
            <div className="flex flex-wrap gap-2 mt-4">
              <button className="rounded bg-green-700 text-white px-3 py-2" onClick={() => moderate(report, "approve")}>Approve comment</button>
              <button className="rounded bg-amber-700 text-white px-3 py-2" onClick={() => moderate(report, "reject")}>Reject comment</button>
              <button className="rounded bg-red-700 text-white px-3 py-2" onClick={() => moderate(report, "remove")}>Remove comment</button>
              <button className="border rounded px-3 py-2" onClick={() => moderate(report, "dismiss")}>Dismiss report</button>
            </div>
          </article>
        ))}
      </div>
    </main>
  );
}
