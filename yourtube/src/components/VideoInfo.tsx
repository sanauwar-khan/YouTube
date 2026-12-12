import React, { useEffect, useRef, useState } from "react";
import { Avatar, AvatarFallback } from "./ui/avatar";
import { Button } from "./ui/button";
import Link from "next/link";
import {
  Check,
  Copy,
  Clock,
  Download,
  Flag,
  Loader2,
  ListPlus,
  MoreHorizontal,
  Share,
  ThumbsDown,
  ThumbsUp,
  Ban,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { useUser } from "@/lib/AuthContext";
import axiosInstance from "@/lib/axiosinstance";
import { toast } from "sonner";
import { requestBrowserDownload } from "@/lib/downloadDevice";
import { Input } from "./ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Textarea } from "./ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";

const reportReasons = [
  "spam",
  "misleading",
  "harmful or dangerous content",
  "hate or abusive content",
  "sexual content",
  "copyright",
  "other",
];

const VideoInfo = ({ video }: any) => {
  const [likes, setlikes] = useState(Math.max(0, Number(video.Like) || 0));
  const [dislikes, setDislikes] = useState(
    Math.max(0, Number(video.Dislike) || 0)
  );
  const [reaction, setReaction] = useState<"like" | "dislike" | null>(
    video.userReaction === "like" || video.userReaction === "dislike"
      ? video.userReaction
      : null
  );
  const [reactionBusy, setReactionBusy] = useState(false);
  const reactionInFlight = useRef(false);
  const [showFullDescription, setShowFullDescription] = useState(false);
  const { user } = useUser();
  const [isWatchLater, setIsWatchLater] = useState(false);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [shareUrl, setShareUrl] = useState("");
  const [nativeShareAvailable, setNativeShareAvailable] = useState(false);
  const [copied, setCopied] = useState(false);
  const [shareError, setShareError] = useState("");
  const [watchLaterBusy, setWatchLaterBusy] = useState(false);
  const [isPlaylistOpen, setIsPlaylistOpen] = useState(false);
  const [playlists, setPlaylists] = useState<any[]>([]);
  const [playlistsLoading, setPlaylistsLoading] = useState(false);
  const [playlistBusy, setPlaylistBusy] = useState("");
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [playlistName, setPlaylistName] = useState("");
  const [isReportOpen, setIsReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState(reportReasons[0]);
  const [reportDetails, setReportDetails] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);

  useEffect(() => {
    let active = true;
    setIsWatchLater(false);
    if (!user?._id || !video?._id) return;

    axiosInstance
      .get(`/watch/${user._id}`)
      .then((response) => {
        if (!active || !Array.isArray(response.data)) return;
        setIsWatchLater(
          response.data.some(
            (entry: any) => String(entry.videoid?._id || entry.videoid) === String(video._id)
          )
        );
      })
      .catch((error) => {
        console.error("Could not load Watch Later status:", error);
      });

    return () => {
      active = false;
    };
  }, [user?._id, video?._id]);

  useEffect(() => {
    if (!video?._id) {
      setShareUrl("");
      return;
    }

    setShareUrl(`${window.location.origin}/watch/${encodeURIComponent(video._id)}`);
    setCopied(false);
    setShareError("");
  }, [video?._id]);

  useEffect(() => {
    setNativeShareAvailable(
      typeof navigator !== "undefined" && typeof navigator.share === "function"
    );
  }, []);

  // const user: any = {
  //   id: "1",
  //   name: "John Doe",
  //   email: "john@example.com",
  //   image: "https://github.com/shadcn.png?height=32&width=32",
  // };
  useEffect(() => {
    if (!video?._id || reactionInFlight.current) return;
    setlikes(Math.max(0, Number(video.Like) || 0));
    setDislikes(Math.max(0, Number(video.Dislike) || 0));
    setReaction(
      video.userReaction === "like" || video.userReaction === "dislike"
        ? video.userReaction
        : null
    );
  }, [video?._id, video?.Like, video?.Dislike, video?.userReaction]);

  useEffect(() => {
    const handleviews = async () => {
      if (user) {
        try {
          return await axiosInstance.post(`/history/${video._id}`, {
            userId: user?._id,
          });
        } catch (error) {
          return console.log(error);
        }
      } else {
        return await axiosInstance.post(`/history/views/${video?._id}`);
      }
    };
    handleviews();
  }, [user]);
  const requestReaction = async (requestedReaction: "like" | "dislike") => {
    if (!user) {
      window.dispatchEvent(new Event("yourtube:open-sign-in"));
      return;
    }
    if (reactionInFlight.current) return;

    reactionInFlight.current = true;
    setReactionBusy(true);
    const previousReaction = reaction;
    const previousLikes = likes;
    const previousDislikes = dislikes;
    const nextReaction =
      previousReaction === requestedReaction ? null : requestedReaction;
    setReaction(nextReaction);
    setlikes(
      Math.max(
        0,
        previousLikes +
          Number(nextReaction === "like") -
          Number(previousReaction === "like")
      )
    );
    setDislikes(
      Math.max(
        0,
        previousDislikes +
          Number(nextReaction === "dislike") -
          Number(previousReaction === "dislike")
      )
    );

    try {
      const response = await axiosInstance.post(`/like/${video._id}`, {
        reaction: requestedReaction,
      });
      const payload = response.data?.data ?? response.data ?? {};
      const countPayload = payload.counts ?? payload;
      const confirmedReaction = Object.prototype.hasOwnProperty.call(payload, "reaction")
        ? payload.reaction
        : payload.userReaction ?? null;
      const likeCount = Object.prototype.hasOwnProperty.call(countPayload, "likeCount")
        ? countPayload.likeCount
        : countPayload.Like ?? countPayload.likes;
      const dislikeCount = Object.prototype.hasOwnProperty.call(countPayload, "dislikeCount")
        ? countPayload.dislikeCount
        : countPayload.Dislike ?? countPayload.dislikes;
      if (
        ![null, "like", "dislike"].includes(confirmedReaction) ||
        typeof likeCount !== "number" ||
        !Number.isFinite(likeCount) ||
        typeof dislikeCount !== "number" ||
        !Number.isFinite(dislikeCount) ||
        likeCount < 0 ||
        dislikeCount < 0
      ) {
        throw new Error("Reaction response was invalid.");
      }
      setReaction(confirmedReaction);
      setlikes(likeCount);
      setDislikes(dislikeCount);
    } catch (error) {
      console.error("Could not update video reaction:", error);
      setReaction(previousReaction);
      setlikes(previousLikes);
      setDislikes(previousDislikes);
      toast.error("Could not update your reaction. Please try again.");
    } finally {
      reactionInFlight.current = false;
      setReactionBusy(false);
    }
  };
  const handleLike = () => void requestReaction("like");
  const handleDislike = () => void requestReaction("dislike");
  const handleWatchLater = async () => {
    if (!user) {
      toast.error("Please sign in to save videos.");
      return;
    }
    if (watchLaterBusy) return;
    setWatchLaterBusy(true);
    try {
      const res = await axiosInstance.post(`/watch/${video._id}`, {
        userId: user?._id,
      });
      const saved = Boolean(res.data.watchlater);
      setIsWatchLater(saved);
      toast.success(saved ? "Saved to Watch Later." : "Removed from Watch Later.");
    } catch (error) {
      console.error("Could not update Watch Later:", error);
      toast.error("Could not update Watch Later. Please try again.");
    } finally {
      setWatchLaterBusy(false);
    }
  };
  const openPlaylistDialog = async () => {
    setIsPlaylistOpen(true);
    if (!user) {
      setPlaylists([]);
      setPlaylistsLoading(false);
      return;
    }
    setPlaylistsLoading(true);
    try {
      const response = await axiosInstance.get("/api/features/playlists");
      setPlaylists(Array.isArray(response.data) ? response.data : []);
    } catch (error) {
      console.error("Could not load playlists:", error);
      toast.error("Could not load your playlists. Please try again.");
    } finally {
      setPlaylistsLoading(false);
    }
  };
  const addToPlaylist = async (playlistId: string) => {
    setPlaylistBusy(playlistId);
    try {
      const response = await axiosInstance.post(
        `/api/features/playlists/${playlistId}/videos`,
        { videoId: video._id }
      );
      toast.success(
        response.data.added ? "Video added to playlist." : "Video is already in this playlist."
      );
      setIsPlaylistOpen(false);
    } catch (error: any) {
      console.error("Could not add video to playlist:", error);
      toast.error(error?.response?.data?.message || "Could not add video to playlist.");
    } finally {
      setPlaylistBusy("");
    }
  };
  const createPlaylist = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = playlistName.trim();
    if (!name || name.length > 100) {
      toast.error("Playlist name must be between 1 and 100 characters.");
      return;
    }
    setCreatingPlaylist(true);
    try {
      await axiosInstance.post("/api/features/playlists", {
        name,
        videoId: video._id,
      });
      toast.success("Playlist created and video added.");
      setPlaylistName("");
      setIsPlaylistOpen(false);
    } catch (error: any) {
      console.error("Could not create playlist:", error);
      toast.error(error?.response?.data?.message || "Could not create playlist.");
    } finally {
      setCreatingPlaylist(false);
    }
  };
  const handleNotInterested = async () => {
    if (!user) {
      toast.error("Please sign in to save video preferences.");
      return;
    }
    try {
      await axiosInstance.post(`/api/features/videos/${video._id}/not-interested`);
      toast.success("We’ll show you fewer videos like this in your home feed.");
    } catch (error: any) {
      console.error("Could not save video preference:", error);
      toast.error(error?.response?.data?.message || "Could not update your preferences.");
    }
  };
  const submitVideoReport = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) {
      toast.error("Please sign in to report a video.");
      return;
    }
    setReportBusy(true);
    try {
      await axiosInstance.post(`/api/features/videos/${video._id}/report`, {
        reason: reportReason,
        details: reportDetails.trim(),
      });
      setIsReportOpen(false);
      setReportDetails("");
      toast.success("Your report has been submitted.");
    } catch (error: any) {
      console.error("Could not submit video report:", error);
      toast.error(error?.response?.data?.message || "Could not submit your report.");
    } finally {
      setReportBusy(false);
    }
  };
  const openShareDialog = () => {
    setCopied(false);
    setShareError("");
    setIsShareOpen(true);
  };
  const handleDownload = async () => {
    if (!user) { toast.error("Please sign in to download videos."); return; }
    if (downloadBusy) return;
    setDownloadBusy(true);
    try {
      const result = await requestBrowserDownload(String(user._id), String(video._id), video.filename || `${video.videotitle}.mp4`);
      toast.success(`Download started. ${result.remaining} remaining today.`);
    } catch (error: any) { toast.error(error?.response?.data?.message || error?.message || "Download could not be authorized."); }
    finally { setDownloadBusy(false); }
  };
  const copyShareLink = async () => {
    if (!shareUrl) return;
    setShareError("");
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard API is unavailable.");
      }
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const field = document.createElement("textarea");
      field.value = shareUrl;
      field.setAttribute("readonly", "");
      field.style.position = "fixed";
      field.style.opacity = "0";
      document.body.appendChild(field);
      let copySucceeded = false;
      try {
        field.select();
        copySucceeded = document.execCommand("copy");
      } catch (error) {
        console.error("Could not copy the video link:", error);
      } finally {
        field.remove();
      }

      if (!copySucceeded) {
        const message = "Could not copy the link. Select and copy it manually.";
        setShareError(message);
        toast.error(message);
        return;
      }
    }

    setCopied(true);
    toast.success("Link copied!");
  };
  const shareWithDevice = async () => {
    if (!shareUrl || typeof navigator.share !== "function") return;
    try {
      await navigator.share({
        title: video.videotitle || "YouTube video",
        text: video.videotitle || "Check out this video",
        url: shareUrl,
      });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      console.error("Could not open the device share menu:", error);
      toast.error("The device share menu could not be opened.");
    }
  };
  const shareTitle = video?.videotitle || "Check out this video";
  const encodedShareUrl = encodeURIComponent(shareUrl);
  const encodedShareTitle = encodeURIComponent(shareTitle);
  return (
    <div className="min-w-0 space-y-4">
      <h1 className="text-xl font-semibold">{video.videotitle}</h1>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-4">
          <Avatar className="w-10 h-10">
            <AvatarFallback>{video.videochanel[0]}</AvatarFallback>
          </Avatar>
          <div>
            <h3 className="font-medium">{video.videochanel}</h3>
          </div>
          <Link href="/subscriptions"><Button className="ml-4">Membership</Button></Link>
        </div>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <div className="flex items-center bg-gray-100 rounded-full">
            <Button
              variant="ghost"
              size="sm"
              className={`rounded-l-full ${reaction === "like" ? "bg-green-100 text-green-700 hover:bg-green-100 dark:bg-green-950 dark:text-green-300 dark:hover:bg-green-950" : ""}`}
              onClick={handleLike}
              disabled={reactionBusy}
              aria-pressed={reaction === "like"}
              aria-label={reaction === "like" ? "Unlike video" : "Like video"}
            >
              <ThumbsUp
                className={`mr-2 h-5 w-5 ${
                  reaction === "like" ? "fill-current text-green-700 dark:text-green-300" : ""
                }`}
              />
              {likes.toLocaleString()}
            </Button>
            <div className="w-px h-6 bg-gray-300" />
            <Button
              variant="ghost"
              size="sm"
              className={`rounded-r-full ${reaction === "dislike" ? "bg-blue-100 text-blue-700 hover:bg-blue-100 dark:bg-blue-950 dark:text-blue-300 dark:hover:bg-blue-950" : ""}`}
              onClick={handleDislike}
              disabled={reactionBusy}
              aria-pressed={reaction === "dislike"}
              aria-label={reaction === "dislike" ? "Remove Dislike" : "Dislike video"}
            >
              <ThumbsDown
                className={`mr-2 h-5 w-5 ${
                  reaction === "dislike" ? "fill-current text-blue-700 dark:text-blue-300" : ""
                }`}
              />
              {dislikes.toLocaleString()}
            </Button>
          </div>
          <Button
            variant="ghost"
            size="sm"
            className={`bg-gray-100 rounded-full ${
              isWatchLater ? "text-primary" : ""
            }`}
            onClick={handleWatchLater}
          >
            <Clock className="w-5 h-5 mr-2" />
            {isWatchLater ? "Saved" : "Watch Later"}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="bg-gray-100 rounded-full"
            onClick={openShareDialog}
          >
            <Share className="w-5 h-5 mr-2" />
            Share
          </Button>
          <Button variant="ghost" size="sm" className="bg-gray-100 rounded-full" onClick={handleDownload} disabled={downloadBusy}><Download className="w-5 h-5 mr-2" />{downloadBusy ? "Preparing…" : "Download"}</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="bg-gray-100 rounded-full"
                aria-label="More video options"
              >
                <MoreHorizontal className="w-5 h-5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem disabled={watchLaterBusy} onSelect={() => void handleWatchLater()}>
                {watchLaterBusy ? <Loader2 className="animate-spin" /> : <Clock />}
                {isWatchLater ? "Remove from Watch Later" : "Save to Watch Later"}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void openPlaylistDialog()}>
                <ListPlus />
                Add to Playlist
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={openShareDialog}>
                <Share />
                Share
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void copyShareLink()}>
                <Copy />
                Copy Video Link
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => setIsReportOpen(true)}>
                <Flag />
                Report
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void handleNotInterested()}>
                <Ban />
                Not Interested
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="bg-gray-100 rounded-lg p-4">
        <div className="flex gap-4 text-sm font-medium mb-2">
          <span>{video.views.toLocaleString()} views</span>
          <span>{formatDistanceToNow(new Date(video.createdAt))} ago</span>
        </div>
        <div className={`text-sm ${showFullDescription ? "" : "line-clamp-3"}`}>
          <p>
            {video.description || "No description added."}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          className="mt-2 p-0 h-auto font-medium"
          onClick={() => setShowFullDescription(!showFullDescription)}
        >
          {showFullDescription ? "Show less" : "Show more"}
        </Button>
      </div>
      <Dialog open={isShareOpen} onOpenChange={setIsShareOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader className="pr-6">
            <DialogTitle>Share</DialogTitle>
            <DialogDescription>
              Share this video with friends
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              aria-label="Video share link"
              readOnly
              value={shareUrl}
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button className="shrink-0" onClick={() => void copyShareLink()}>
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? "Copied" : "Copy link"}
            </Button>
          </div>
          {copied && (
            <p role="status" className="text-sm text-green-600">
              Link copied!
            </p>
          )}
          {shareError && (
            <p role="alert" className="text-sm text-destructive">
              {shareError}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <a
              className="rounded-full border px-4 py-2 text-sm transition-colors hover:bg-accent"
              href={`https://wa.me/?text=${encodeURIComponent(`${shareTitle} ${shareUrl}`)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              WhatsApp
            </a>
            <a
              className="rounded-full border px-4 py-2 text-sm transition-colors hover:bg-accent"
              href={`https://www.facebook.com/sharer/sharer.php?u=${encodedShareUrl}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Facebook
            </a>
            <a
              className="rounded-full border px-4 py-2 text-sm transition-colors hover:bg-accent"
              href={`https://twitter.com/intent/tweet?url=${encodedShareUrl}&text=${encodedShareTitle}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              X
            </a>
            {nativeShareAvailable && (
              <Button variant="outline" onClick={() => void shareWithDevice()}>
                More sharing options
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={isPlaylistOpen} onOpenChange={setIsPlaylistOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Save to playlist</DialogTitle>
            <DialogDescription>Choose a playlist or create a new one.</DialogDescription>
          </DialogHeader>
          {!user ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              Sign in to create or save videos to playlists.
            </p>
          ) : (
            <>
              <div className="max-h-60 space-y-2 overflow-y-auto">
                {playlistsLoading ? (
              <p className="py-4 text-center text-sm text-muted-foreground">Loading playlists…</p>
                ) : playlists.length ? (
                  playlists.map((playlist) => (
                    <Button
                      key={playlist._id}
                      variant="ghost"
                      className="w-full justify-between"
                      disabled={Boolean(playlistBusy)}
                      onClick={() => void addToPlaylist(playlist._id)}
                    >
                      <span className="truncate">{playlist.name}</span>
                      {playlistBusy === playlist._id ? (
                        <Loader2 className="animate-spin" />
                      ) : (
                        <ListPlus />
                      )}
                    </Button>
                  ))
                ) : (
                  <p className="py-3 text-center text-sm text-muted-foreground">
                    You don’t have any playlists yet.
                  </p>
                )}
              </div>
              <form onSubmit={(event) => void createPlaylist(event)} className="flex gap-2">
                <Input
                  aria-label="New playlist name"
                  placeholder="New playlist name"
                  maxLength={100}
                  value={playlistName}
                  onChange={(event) => setPlaylistName(event.target.value)}
                />
                <Button type="submit" disabled={creatingPlaylist || !playlistName.trim()}>
                  {creatingPlaylist ? <Loader2 className="animate-spin" /> : "Create"}
                </Button>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>
      <Dialog open={isReportOpen} onOpenChange={setIsReportOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Report video</DialogTitle>
            <DialogDescription>
              Select the reason that best describes the issue.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(event) => void submitVideoReport(event)} className="space-y-4">
            <label className="block space-y-2 text-sm font-medium">
              Reason
              <select
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                value={reportReason}
                onChange={(event) => setReportReason(event.target.value)}
              >
                {reportReasons.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason.charAt(0).toUpperCase() + reason.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-2 text-sm font-medium">
              Additional details (optional)
              <Textarea
                maxLength={1000}
                value={reportDetails}
                onChange={(event) => setReportDetails(event.target.value)}
                placeholder="Add helpful context"
              />
            </label>
            <Button type="submit" disabled={reportBusy} className="w-full">
              {reportBusy && <Loader2 className="animate-spin" />}
              Submit report
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default VideoInfo;
