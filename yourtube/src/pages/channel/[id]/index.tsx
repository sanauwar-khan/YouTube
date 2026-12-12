import ChannelHeader from "@/components/ChannelHeader";
import Channeltabs from "@/components/Channeltabs";
import ChannelVideos from "@/components/ChannelVideos";
import VideoUploader from "@/components/VideoUploader";
import { useUser } from "@/lib/AuthContext";
import { notFound } from "next/navigation";
import { useRouter } from "next/router";
import React,{useEffect,useState} from "react";
import axiosInstance from "@/lib/axiosinstance";

const index = () => {
  const router = useRouter();
  const { id } = router.query;
  const { user } = useUser();
  const [videos,setVideos]=useState<any[]>([]);
  const canDeleteVideos=Boolean(user&&(String(user._id)===String(id)||user.isAdmin===true));
  const deleteVideo=async(videoId:string)=>{
    const response=await axiosInstance.delete(`/video/${videoId}`);
    setVideos(current=>current.filter((video:any)=>String(video._id)!==String(videoId)));
    return response.data;
  };
  useEffect(()=>{
    const load=async()=>{
      try{
        const res=await axiosInstance.get("/video/getall",{params:{userId:user?._id}});
        const all=Array.isArray(res.data)?res.data:[];
        setVideos(all.filter((video:any)=>String(video.uploader||"")===String(id)||String(video.videochanel||"")===String(user?.channelname||"")));
      }catch{
        setVideos([]);
      }
    };
    if(router.isReady)load();
  },[router.isReady,id,user?._id,user?.channelname]);
  // const user: any = {
  //   id: "1",
  //   name: "John Doe",
  //   email: "john@example.com",
  //   image: "https://github.com/shadcn.png?height=32&width=32",
  // };
  try {
    let channel = user;
   
    return (
      <div className="flex-1 min-h-screen bg-white">
        <div className="max-w-full mx-auto">
          <ChannelHeader channel={channel} user={user} />
          <Channeltabs />
          <div className="px-4 pb-8">
            <VideoUploader channelId={id} channelName={channel?.channelname} />
          </div>
          <div className="px-4 pb-8">
            <ChannelVideos videos={videos} canDelete={canDeleteVideos} onDeleteVideo={deleteVideo} />
          </div>
        </div>
      </div>
    );
  } catch (error) {
    console.error("Error fetching channel data:", error);
   
  }
};

export default index;
