import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import { Textarea } from "./ui/textarea";
import { Button } from "./ui/button";
import { formatDistanceToNow } from "date-fns";
import { useUser } from "@/lib/AuthContext";
import axiosInstance from "@/lib/axiosinstance";
import { ThumbsUp, ThumbsDown, Languages, Flag, Reply } from "lucide-react";
import { getMentionQuery, insertMention, normalizeMentionHandle } from "@/lib/commentMentionUtils.mjs";

type Mention = { userId: string; username: string };
type Comment = {
  _id: string; videoid: string; userid: any; commentbody: string; usercommented: string;
  commentedon: string; createdAt?: string; updatedAt?: string; location?: string;
  edited?: boolean; version?: number; likes?: string[]; dislikes?: string[];
  parentId?: string | null; moderationStatus?: string; deleted?: boolean; mentions?: Mention[]; originalLanguage?: string;
};
type CommentEdit = { body: string; editedAt: string };
type MentionSuggestion = { userId: string; username: string };

declare global {
  interface Window {
    turnstile?: {
      render: (element: HTMLElement, options: { sitekey: string; callback: (token: string) => void; "error-callback": () => void; "expired-callback": () => void }) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

const languages = [
  ["en", "English"], ["hi", "हिन्दी"], ["es", "Español"], ["fr", "Français"],
  ["de", "Deutsch"], ["pt", "Português"], ["ja", "日本語"], ["ar", "العربية"],
];

export default function Comments({ videoId }: { videoId: string | string[] | undefined }) {
  const videoKey = Array.isArray(videoId) ? videoId[0] || "" : videoId || "";
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [sort, setSort] = useState("newest");
  const [translated, setTranslated] = useState<Record<string, { text: string; source: string }>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [busy, setBusy] = useState(false);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [history, setHistory] = useState<CommentEdit[]>([]);
  const [suggestions, setSuggestions] = useState<MentionSuggestion[]>([]);
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [mentionIndex, setMentionIndex] = useState(0);
  const [captchaSiteKey, setCaptchaSiteKey] = useState("");
  const [captchaToken, setCaptchaToken] = useState("");
  const [captchaError, setCaptchaError] = useState("");
  const [message, setMessage] = useState("");
  const [translationUnavailable, setTranslationUnavailable] = useState(false);
  const [languageBusy, setLanguageBusy] = useState(false);
  const textAreaRef = useRef<HTMLTextAreaElement>(null);
  const mentionRequest = useRef<AbortController | null>(null);
  const captchaElement = useRef<HTMLDivElement>(null);
  const captchaWidgetId = useRef<string | null>(null);
  const { user, login } = useUser();

  const load = async () => {
    setLoading(true);
    try {
      const response = await axiosInstance.get(`/comment/${videoKey}`, { params: { sort } });
      const rows: Comment[] = Array.isArray(response.data) ? response.data : [];
      setComments(rows);
      const translatable = rows.filter((comment) => !comment.deleted && comment.moderationStatus !== "removed");
      if (user && !translationUnavailable && translatable.length) {
        void (async () => {
          try {
            for (let offset = 0; offset < translatable.length; offset += 20) {
              const translationResponse = await axiosInstance.post("/api/features/comments/translations", { commentIds: translatable.slice(offset, offset + 20).map((comment) => comment._id) });
              const values = translationResponse.data?.translations || [];
              if (values.some((item: any) => item.error)) setMessage("Some comments could not be translated. Their original text is still available.");
              setComments((previous) => previous.map((comment) => {
                const item = values.find((entry: any) => entry.commentId === comment._id);
                return item?.sourceLanguage ? { ...comment, originalLanguage: item.sourceLanguage } : comment;
              }));
              setTranslated((previous) => {
                const next = { ...previous };
                for (const item of values) if (item.translated && item.text) next[item.commentId] = { text: item.text, source: item.sourceLanguage || "" };
                return next;
              });
            }
          } catch (error: any) {
            if (error?.response?.status === 503) setTranslationUnavailable(true);
            setMessage(error?.response?.data?.message || "Some comments could not be translated.");
          }
        })();
      }
    } catch {
      setMessage("Comments could not be loaded. Please try again.");
    } finally { setLoading(false); }
  };

  useEffect(() => { if (videoKey) void load(); }, [videoKey, sort, user?._id, user?.preferredLanguage, translationUnavailable]);

  useEffect(() => {
    if (mentionQuery === null || mentionQuery.length < 1) {
      setSuggestions([]);
      return;
    }
    mentionRequest.current?.abort();
    const controller = new AbortController();
    mentionRequest.current = controller;
    const timer = window.setTimeout(async () => {
      try {
        const response = await axiosInstance.get("/api/features/comments/mentions", {
          params: { q: mentionQuery }, signal: controller.signal,
        });
        setSuggestions(Array.isArray(response.data) ? response.data : []);
        setMentionIndex(0);
      } catch (error: any) {
        if (error?.code !== "ERR_CANCELED") setSuggestions([]);
      }
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [mentionQuery]);

  useEffect(() => {
    if (!captchaSiteKey || !captchaElement.current) return;
    let cancelled = false;
    const render = () => {
      if (cancelled || !window.turnstile || !captchaElement.current || captchaWidgetId.current) return;
      captchaWidgetId.current = window.turnstile.render(captchaElement.current, {
        sitekey: captchaSiteKey,
        callback: (token) => { setCaptchaToken(token); setCaptchaError(""); },
        "error-callback": () => setCaptchaError("Verification could not load. Please retry."),
        "expired-callback": () => { setCaptchaToken(""); setCaptchaError("Verification expired. Please complete it again."); },
      });
    };
    const existing = document.getElementById("yourtube-turnstile-script") as HTMLScriptElement | null;
    if (window.turnstile) render();
    else if (existing) existing.addEventListener("load", render, { once: true });
    else {
      const script = document.createElement("script");
      script.id = "yourtube-turnstile-script";
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      script.defer = true;
      script.onload = render;
      script.onerror = () => setCaptchaError("Verification could not load. Please try again later.");
      document.head.appendChild(script);
    }
    return () => {
      cancelled = true;
      if (captchaWidgetId.current && window.turnstile) window.turnstile.remove(captchaWidgetId.current);
      captchaWidgetId.current = null;
    };
  }, [captchaSiteKey]);

  const roots = useMemo(() => comments.filter((comment) => !comment.parentId || !comments.some((parent) => parent._id === comment.parentId)), [comments]);
  const replies = (id: string) => comments.filter((comment) => String(comment.parentId) === id);

  const mentionAtCaret = (value: string, caret: number) => {
    setMentionQuery(getMentionQuery(value, caret));
  };

  const selectMention = (suggestion: MentionSuggestion) => {
    const area = textAreaRef.current;
    if (!area) return;
    const caret = area.selectionStart;
    const insertion = insertMention(text, caret, suggestion.username);
    setText(insertion.value);
    setMentionQuery(null);
    setSuggestions([]);
    requestAnimationFrame(() => {
      area.focus();
      area.setSelectionRange(insertion.caret, insertion.caret);
    });
  };

  const submit = async () => {
    if (!user || !text.trim() || busy) return;
    setBusy(true);
    setMessage("");
    try {
      await axiosInstance.post("/api/features/comments", {
        videoid: videoKey, commentbody: text, parentId: replyTo, captchaToken: captchaToken || undefined,
      });
      setText(""); setReplyTo(null); setCaptchaToken(""); setCaptchaSiteKey(""); setCaptchaError("");
      await load();
    } catch (error: any) {
      const response = error?.response;
      if (response?.status === 428 && response.data?.captchaRequired) {
        const challenge = await axiosInstance.get(`/api/features/comments/captcha/${user._id}`).catch(() => null);
        const siteKey = response.data.siteKey || challenge?.data?.siteKey;
        if (siteKey) {
          setCaptchaToken("");
          if (captchaWidgetId.current && window.turnstile) window.turnstile.reset(captchaWidgetId.current);
          else setCaptchaSiteKey(siteKey);
        }
        else setMessage("Extra verification is required, but CAPTCHA is not configured. Please try later.");
      } else {
        setMessage(response?.data?.message || "Could not post comment. Please try again.");
      }
    } finally { setBusy(false); }
  };

  const react = async (comment: Comment, type: "like" | "dislike") => {
    if (!user) return;
    setMessage("");
    try {
      await axiosInstance.post(`/api/features/comments/${comment._id}/reaction`, { type });
      await load();
    } catch (error: any) { setMessage(error?.response?.data?.message || "Could not update reaction."); }
  };

  const report = async (comment: Comment) => {
    if (!user) return;
    const reason = window.prompt("Report reason: spam, harassment, offensive content, misinformation, other");
    if (!reason) return;
    try {
      await axiosInstance.post("/api/features/comments/report", { commentId: comment._id, reason: reason.toLowerCase() });
      setMessage("Report submitted for moderator review.");
    } catch (error: any) { setMessage(error?.response?.data?.message || "Could not report this comment."); }
  };

  const translate = async (comment: Comment) => {
    if (translated[comment._id]) {
      setTranslated((previous) => { const next = { ...previous }; delete next[comment._id]; return next; });
      return;
    }
    try {
      const response = await axiosInstance.get(`/api/features/comments/${comment._id}/translation`);
      if (response.data?.translated) setTranslated((previous) => ({ ...previous, [comment._id]: { text: response.data.text, source: response.data.sourceLanguage || "" } }));
      else {
        setComments((previous) => previous.map((item) => item._id === comment._id ? { ...item, originalLanguage: response.data.sourceLanguage || item.originalLanguage } : item));
        setMessage("This comment is already in your preferred language.");
      }
    } catch (error: any) { setMessage(error?.response?.data?.message || "Translation is unavailable right now."); }
  };

  const changeLanguage = async (preferredLanguage: string) => {
    if (!user?._id || languageBusy) return;
    setLanguageBusy(true);
    try {
      const response = await axiosInstance.patch(`/user/update/${user._id}`, { preferredLanguage });
      login({ ...user, ...response.data }, user.isAdmin);
      setTranslated({});
      setTranslationUnavailable(false);
      setMessage("Preferred language saved.");
    } catch (error: any) { setMessage(error?.response?.data?.message || "Could not save preferred language."); }
    finally { setLanguageBusy(false); }
  };

  const edit = async (comment: Comment) => {
    try {
      await axiosInstance.post(`/comment/editcomment/${comment._id}`, {
        commentbody: editText, userId: user?._id, expectedVersion: comment.version ?? 0,
      });
      setEditing(null); await load();
    } catch (error: any) { setMessage(error?.response?.status === 409 ? "This comment changed elsewhere. Reload the latest comment before editing." : error?.response?.data?.message || "Could not edit comment."); }
  };

  const remove = async (comment: Comment) => {
    if (!window.confirm("Delete this comment?")) return;
    try { await axiosInstance.delete(`/comment/deletecomment/${comment._id}`, { data: { userId: user?._id } }); await load(); }
    catch (error: any) { setMessage(error?.response?.data?.message || "Could not delete comment."); }
  };

  const showHistory = async (comment: Comment) => {
    if (historyFor === comment._id) { setHistoryFor(null); return; }
    try { const response = await axiosInstance.get(`/comment/history/${comment._id}`); setHistory(response.data || []); setHistoryFor(comment._id); }
    catch (error: any) { setMessage(error?.response?.data?.message || "Could not load comment history."); }
  };

  const renderBody = (comment: Comment) => {
    const body = translated[comment._id]?.text || comment.commentbody;
    const mentionMap = new Map((comment.mentions || []).map((mention) => [mention.username.toLocaleLowerCase(), mention]));
    const parts: React.ReactNode[] = [];
    const pattern = /@([\p{L}\p{M}\p{N}_-]{1,40})/gu;
    let lastIndex = 0; let match: RegExpExecArray | null;
    while ((match = pattern.exec(body))) {
      const mention = mentionMap.get(match[1].toLocaleLowerCase());
      if (!mention) continue;
      if (match.index > lastIndex) parts.push(body.slice(lastIndex, match.index));
      parts.push(<Link key={`${mention.userId}-${match.index}`} className="text-blue-600 hover:underline" href={`/channel/${mention.userId}`}>@{mention.username}</Link>);
      lastIndex = pattern.lastIndex;
    }
    if (!parts.length) return body;
    if (lastIndex < body.length) parts.push(body.slice(lastIndex));
    return parts;
  };

  const render = (comment: Comment): React.ReactNode => <div key={comment._id} className="flex gap-3 py-3">
    <Avatar className="w-10 h-10 shrink-0"><AvatarImage src={comment.userid?.image || ""} /><AvatarFallback>{(comment.usercommented || comment.userid?.name || "U")[0]}</AvatarFallback></Avatar>
    <div className="min-w-0 flex-1">
      <div className="flex flex-wrap items-center gap-2 text-sm"><b>{comment.userid?.name || comment.usercommented || "User"}</b><span className="text-xs text-gray-500">{comment.location || "Location not shared"}</span><span className="text-xs text-gray-500">{formatDistanceToNow(new Date(comment.createdAt || comment.commentedon || Date.now()))} ago</span>{comment.edited && <span className="text-xs text-gray-500">(edited)</span>}</div>
      {editing === comment._id ? <div className="mt-2 space-y-2"><Textarea value={editText} onChange={(event) => setEditText(event.target.value)} /><Button size="sm" onClick={() => void edit(comment)}>Save</Button><Button size="sm" variant="ghost" onClick={() => setEditing(null)}>Cancel</Button></div> : <p className="text-sm mt-1 whitespace-pre-wrap break-words">{renderBody(comment)}</p>}
      {historyFor === comment._id && <ol className="mt-2 rounded bg-gray-50 p-3 text-xs space-y-2">{history.length ? history.map((entry, index) => <li key={`${entry.editedAt}-${index}`}><time>{new Date(entry.editedAt).toLocaleString()}</time><p className="whitespace-pre-wrap">{entry.body}</p></li>) : <li>No previous edits.</li>}</ol>}
      <div className="flex flex-wrap items-center gap-3 mt-2 text-xs text-gray-500">
        {comment.deleted || comment.moderationStatus === "removed" ? <span className="flex gap-1 items-center"><ThumbsUp size={14} />{comment.likes?.length || 0}</span> : <button className="flex gap-1 items-center" onClick={() => void react(comment, "like")}><ThumbsUp size={14} />{comment.likes?.length || 0}</button>}
        {comment.deleted || comment.moderationStatus === "removed" ? <span className="flex gap-1 items-center"><ThumbsDown size={14} />{comment.dislikes?.length || 0}</span> : <button className="flex gap-1 items-center" onClick={() => void react(comment, "dislike")}><ThumbsDown size={14} />{comment.dislikes?.length || 0}</button>}
        {!comment.deleted && comment.moderationStatus !== "removed" && <button onClick={() => { setReplyTo(comment._id); setText(`@${comment.userid?.username || normalizeMentionHandle(comment.userid?.channelname || comment.userid?.name || comment.usercommented)} `); }}><Reply size={14} className="inline mr-1" />Reply</button>}
        {user && !comment.deleted && comment.moderationStatus !== "removed" && (translated[comment._id] || comment.originalLanguage !== user.preferredLanguage) && <button onClick={() => void translate(comment)}><Languages size={14} className="inline mr-1" />{translated[comment._id] ? "Show Original" : "Translate"}</button>}
        {!comment.deleted && comment.moderationStatus !== "removed" && <button onClick={() => void report(comment)}><Flag size={14} className="inline mr-1" />Report</button>}
        {(String(comment.userid?._id || comment.userid) === String(user?._id) || user?.isAdmin) && <button onClick={() => void showHistory(comment)}>{historyFor === comment._id ? "Hide history" : "History"}</button>}
        {String(comment.userid?._id || comment.userid) === String(user?._id) && !comment.deleted && comment.moderationStatus !== "removed" && <><button onClick={() => { setEditing(comment._id); setEditText(comment.commentbody); }}>Edit</button><button onClick={() => void remove(comment)}>Delete</button></>}
      </div>
      {replies(comment._id).map(render)}
    </div>
  </div>;

  return <section className="space-y-4">
    <div className="flex flex-wrap justify-between items-center gap-3"><h2 className="text-xl font-semibold">{comments.length} Comments</h2><select value={sort} onChange={(event) => setSort(event.target.value)} className="border rounded-md px-3 py-2 text-sm bg-background"><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="liked">Most liked</option><option value="relevant">Most relevant</option></select></div>
    {user ? <div className="flex gap-3"><Avatar><AvatarImage src={user.image || ""} /><AvatarFallback>{user.name?.[0] || "U"}</AvatarFallback></Avatar><div className="flex-1">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"><label htmlFor="comment-language">Translate comments to</label><select id="comment-language" value={user.preferredLanguage || "en"} disabled={languageBusy} onChange={(event) => void changeLanguage(event.target.value)} className="rounded border bg-background px-2 py-1">{languages.map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></div>
      {replyTo && <p className="mb-1 text-xs text-gray-500">Replying to a comment <button className="underline" onClick={() => setReplyTo(null)}>Cancel reply</button></p>}
      <div className="relative"><Textarea ref={textAreaRef} value={text} onChange={(event) => { const value = event.target.value; setText(value); mentionAtCaret(value, event.target.selectionStart); }} onKeyDown={(event) => {
        if (!suggestions.length) return;
        if (event.key === "ArrowDown") { event.preventDefault(); setMentionIndex((index) => (index + 1) % suggestions.length); }
        else if (event.key === "ArrowUp") { event.preventDefault(); setMentionIndex((index) => (index - 1 + suggestions.length) % suggestions.length); }
        else if (event.key === "Enter" || event.key === "Tab") { event.preventDefault(); selectMention(suggestions[mentionIndex]); }
        else if (event.key === "Escape") { setSuggestions([]); setMentionQuery(null); }
      }} placeholder={replyTo ? "Write a reply..." : "Add a comment..."} maxLength={1000} />
        {mentionQuery !== null && suggestions.length > 0 && <div role="listbox" aria-label="Username suggestions" className="absolute left-0 right-0 top-full z-20 max-h-48 overflow-auto rounded-md border bg-background shadow-lg">{suggestions.map((suggestion, index) => <button key={suggestion.userId} role="option" aria-selected={index === mentionIndex} className={`block w-full px-3 py-2 text-left text-sm hover:bg-muted ${index === mentionIndex ? "bg-muted" : ""}`} onMouseDown={(event) => event.preventDefault()} onClick={() => selectMention(suggestion)}>@{suggestion.username}</button>)}</div>}
      </div>
      {captchaSiteKey && <div className="mt-3"><div ref={captchaElement} /><button className="mt-1 text-xs underline" onClick={() => { setCaptchaSiteKey(""); setCaptchaToken(""); setCaptchaError(""); }}>Cancel verification</button></div>}
      {captchaError && <p role="alert" className="mt-2 text-sm text-red-600">{captchaError}</p>}
      <div className="flex justify-end gap-2 mt-2"><Button variant="ghost" onClick={() => { setText(""); setReplyTo(null); setCaptchaSiteKey(""); setCaptchaToken(""); }}>Cancel</Button><Button disabled={!text.trim() || busy || (Boolean(captchaSiteKey) && !captchaToken)} onClick={() => void submit()}>{busy ? "Posting..." : replyTo ? "Reply" : "Comment"}</Button></div>
    </div></div> : <p className="text-sm text-gray-500">Sign in to join the conversation.</p>}
    {message && <p role="status" className="text-sm text-muted-foreground">{message}</p>}
    {loading ? <p className="text-sm text-gray-500">Loading comments...</p> : roots.length ? roots.map(render) : <p className="text-sm text-gray-500 italic">No comments yet. Be the first to comment!</p>}
  </section>;
}
