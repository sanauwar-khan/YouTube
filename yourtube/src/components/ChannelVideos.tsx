import { useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import VideoCard from "./videocard";
export default function ChannelVideos({ videos, canDelete = false, onDeleteVideo }: any) {
  const [videoToDelete, setVideoToDelete] = useState<any>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const deleteVideo = async () => {
    if (!videoToDelete || isDeleting || !onDeleteVideo) return;
    setIsDeleting(true);
    try {
      const result = await onDeleteVideo(videoToDelete._id);
      if (result?.cleanupWarning) toast.warning("Video deleted, but its media file could not be removed.");
      else toast.success("Video deleted successfully.");
      setVideoToDelete(null);
    } catch (error: any) {
      toast.error(error?.response?.data?.message || "Could not delete this video. Please try again.");
    } finally {
      setIsDeleting(false);
    }
  };

  if (videos.length === 0) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-600">No videos uploaded yet.</p>
      </div>
    );
  }

  return (
    <div>
      <h2 className="text-xl font-semibold mb-4">Videos</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {videos.map((video: any) => (
          <div key={video._id} className="relative">
            <VideoCard video={video} />
            {canDelete && (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                className="absolute right-2 top-2 z-10 shadow"
                aria-label={`Delete ${video.videotitle}`}
                onClick={() => setVideoToDelete(video)}
              >
                <Trash2 aria-hidden="true" />
                Delete
              </Button>
            )}
          </div>
        ))}
      </div>

      <Dialog
        open={Boolean(videoToDelete)}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setVideoToDelete(null);
        }}
      >
        <DialogContent showCloseButton={!isDeleting}>
          <DialogHeader>
            <DialogTitle>Delete video?</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete this video? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={isDeleting} onClick={() => setVideoToDelete(null)}>
              Cancel
            </Button>
            <Button type="button" variant="destructive" disabled={isDeleting} onClick={() => void deleteVideo()}>
              {isDeleting ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
