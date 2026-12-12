"use clinet";
import { useState } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { Avatar, AvatarFallback } from "./ui/avatar";

export default function VideoCard({ video }: any) {
 const backendUrl = process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:5050";
 const [duration, setDuration] = useState<number | null>(null);
 const videoUrl = video?.mediaUrl ? new URL(video.mediaUrl, backendUrl).toString() : undefined;
 const durationLabel = duration !== null && Number.isFinite(duration)
  ? `${Math.floor(duration / 60)}:${String(Math.floor(duration % 60)).padStart(2, "0")}`
  : null;
  return (
    <Link href={`/watch/${video?._id}`} className="group">
      <div className="space-y-3">
        <div className="relative aspect-video rounded-lg overflow-hidden bg-gray-100">
          <video
            src={videoUrl}
            preload="metadata"
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
            className="object-cover group-hover:scale-105 transition-transform duration-200"
          />
          {durationLabel && <div className="absolute bottom-2 right-2 bg-black/80 text-white text-xs px-1 rounded">{durationLabel}</div>}
        </div>
        <div className="flex gap-3">
          <Avatar className="w-9 h-9 flex-shrink-0">
            <AvatarFallback>{video?.videochanel[0]}</AvatarFallback>
          </Avatar>
          <div className="flex-1 min-w-0">
            <h3 className="font-medium text-sm line-clamp-2 group-hover:text-blue-600">
              {video?.videotitle}
            </h3>
            <p className="text-sm text-gray-600 mt-1">{video?.videochanel}</p>
            <p className="text-sm text-gray-600">
              {video?.views.toLocaleString()} views •{" "}
              {formatDistanceToNow(new Date(video?.createdAt))} ago
            </p>
          </div>
        </div>
      </div>
    </Link>
  );
}
