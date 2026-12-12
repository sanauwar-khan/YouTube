import { Check, FileVideo, Upload, X } from "lucide-react";
import React, { ChangeEvent, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Progress } from "./ui/progress";
import axiosInstance from "@/lib/axiosinstance";

const VideoUploader = ({ channelId, channelName }: any) => {
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoTitle, setVideoTitle] = useState("");
  const [isPremium, setIsPremium] = useState(false);
  const [uploadComplete, setUploadComplete] = useState(false);
  const [uploadedVideoId,setUploadedVideoId]=useState("");
  const [subtitleFile,setSubtitleFile]=useState<File|null>(null);
  const [subtitleLanguage,setSubtitleLanguage]=useState("en");
  const [subtitleLabel,setSubtitleLabel]=useState("English");
  const [subtitleBusy,setSubtitleBusy]=useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const uploadController=useRef<AbortController|null>(null);
  const handlefilechange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length > 0) {
      const file = files[0];
      if (!file.type.startsWith("video/")) {
        toast.error("Please upload a valid video file.");
        return;
      }
      if (file.size > 100 * 1024 * 1024) {
        toast.error("File size exceeds 100MB limit.");
        return;
      }
      setVideoFile(file);
      setUploadedVideoId("");
      const filename = file.name;
      if (!videoTitle) {
        setVideoTitle(filename);
      }
    }
  };
  const resetForm = () => {
    setVideoFile(null);
    setVideoTitle("");
    setIsPremium(false);
    setIsUploading(false);
    setUploadProgress(0);
    setUploadComplete(false);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };
  const cancelUpload = () => {
    if (uploadController.current) {
      uploadController.current.abort();
      uploadController.current=null;
      return;
    }
    setVideoFile(null);
    setVideoTitle("");
    setUploadProgress(0);
    if(fileInputRef.current)fileInputRef.current.value="";
  };
  const handleUpload = async () => {
    if (!videoFile || !videoTitle.trim()) {
      toast.error("Please provide file and title");
      return;
    }
    const formdata = new FormData();
    formdata.append("file", videoFile);
    formdata.append("videotitle", videoTitle);
    formdata.append("videochanel", channelName);
    formdata.append("uploader", channelId);
    formdata.append("isPremium", String(isPremium));
    const controller=new AbortController();
    uploadController.current=controller;
    try {
      setIsUploading(true);
      setUploadProgress(0);
      const res = await axiosInstance.post("/video/upload", formdata, {
         headers: {
    "Content-Type": "multipart/form-data",
  },
        signal:controller.signal,
        onUploadProgress: (progresEvent: any) => {
          const progress = Math.round(
            (progresEvent.loaded * 100) / (progresEvent.total||progresEvent.loaded||1)
          );
          setUploadProgress(progress);
        },
      });
      setUploadedVideoId(res.data.videoId);
      toast.success("Upload successfully");
      resetForm();
    } catch (error) {
      if((error as any)?.code==="ERR_CANCELED")toast.info("Video upload cancelled");
      else {console.error("Error uploading video:", error);toast.error((error as any)?.response?.data?.message||"There was an error uploading your video. Please try again.");}
    } finally {
      if(uploadController.current===controller)uploadController.current=null;
      setIsUploading(false);
    }
  };
  const uploadSubtitle=async()=>{
    if(!uploadedVideoId||!subtitleFile)return;
    const form=new FormData();form.append("file",subtitleFile);form.append("language",subtitleLanguage);form.append("label",subtitleLabel);
    setSubtitleBusy(true);
    try{await axiosInstance.post(`/video/${uploadedVideoId}/captions`,form);toast.success("Subtitle track added");setSubtitleFile(null);}
    catch(error:any){toast.error(error?.response?.data?.message||"Subtitle upload failed");}
    finally{setSubtitleBusy(false);}
  };
  return (
    <div className="bg-gray-50 rounded-lg p-6">
      <h2 className="text-xl font-semibold mb-4">Upload a video</h2>

      <div className="space-y-4">
        {uploadedVideoId&&<div className="border rounded-lg bg-white p-4 space-y-3"><h3 className="font-medium">Add WebVTT subtitles</h3><input type="file" accept=".vtt,text/vtt" onChange={event=>setSubtitleFile(event.target.files?.[0]||null)}/><div className="flex gap-2"><Input value={subtitleLabel} onChange={event=>setSubtitleLabel(event.target.value)} aria-label="Subtitle label"/><Input value={subtitleLanguage} onChange={event=>setSubtitleLanguage(event.target.value)} aria-label="Subtitle language code"/></div><Button onClick={uploadSubtitle} disabled={!subtitleFile||subtitleBusy}>{subtitleBusy?"Uploading...":"Add subtitles"}</Button></div>}
        {!videoFile ? (
          <div
            className="border-2 border-dashed border-gray-300 rounded-lg p-8 text-center cursor-pointer hover:bg-gray-100 transition-colors"
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload className="w-12 h-12 mx-auto text-gray-400 mb-2" />
            <p className="text-lg font-medium">
              Drag and drop video files to upload
            </p>
            <p className="text-sm text-gray-500 mt-1">
              or click to select files
            </p>
            <p className="text-xs text-gray-400 mt-4">
              MP4, WebM, MOV or AVI • Up to 100MB
            </p>
            <input
              type="file"
              ref={fileInputRef}
              className="hidden"
              accept="video/*"
              onChange={handlefilechange}
            />
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-3 bg-white rounded-lg border">
              <div className="bg-blue-100 p-2 rounded-md">
                <FileVideo className="w-6 h-6 text-blue-600" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-medium truncate">{videoFile.name}</p>
                <p className="text-sm text-gray-500">
                  {(videoFile.size / (1024 * 1024)).toFixed(2)} MB
                </p>
              </div>
              {!isUploading && (
                <Button variant="ghost" size="icon" onClick={cancelUpload}>
                  <X className="w-5 h-5" />
                </Button>
              )}
              {uploadComplete && (
                <div className="bg-green-100 p-1 rounded-full">
                  <Check className="w-5 h-5 text-green-600" />
                </div>
              )}
            </div>

            <div className="space-y-3">
              <div>
                <Label htmlFor="title">Title (required)</Label>
                <Input
                  id="title"
                  value={videoTitle}
                  onChange={(e) => setVideoTitle(e.target.value)}
                  placeholder="Add a title that describes your video"
                  disabled={isUploading || uploadComplete}
                  className="mt-1"
                />
                <label className="mt-3 flex items-center gap-2 text-sm text-gray-600">
                  <input type="checkbox" checked={isPremium} onChange={e=>setIsPremium(e.target.checked)} disabled={isUploading || uploadComplete} />
                  Premium video (paid members only)
                </label>
              </div>
            </div>

            {isUploading && (
              <div className="space-y-2">
                <div className="flex justify-between text-sm">
                  <span>Uploading...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <Progress value={uploadProgress} className="h-2" />
              </div>
            )}

            <div className="flex justify-end gap-3">
              {!uploadComplete && (
                <>
                  <Button onClick={cancelUpload} disabled={uploadComplete}>
                    Cancel
                  </Button>
                  <Button
                    onClick={handleUpload}
                    disabled={
                      isUploading || !videoTitle.trim() || uploadComplete
                    }
                  >
                    {isUploading ? "Uploading..." : "Upload"}
                  </Button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default VideoUploader;
