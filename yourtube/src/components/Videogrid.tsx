import React, { useEffect, useState } from "react";
import Videocard from "./videocard";
import axiosInstance from "@/lib/axiosinstance";
import { useUser } from "@/lib/AuthContext";

const Videogrid = () => {
  const {user}=useUser();
  const [videos, setvideo] = useState<any>(null);
  const [loading, setloading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  useEffect(() => {
    let active = true;
    setloading(true);
    setError("");
    const fetchvideo = async () => {
      try {
        const res = await axiosInstance.get("/video/getall",{params:{excludeNotInterested:true}});
        if (active) setvideo(Array.isArray(res.data) ? res.data : []);
      } catch (error) {
        console.log(error);
        if (active) setError("Unable to load videos. Please try again.");
      } finally {
        if (active) setloading(false);
      }
    };
    fetchvideo();
    return () => { active = false; };
  }, [user?._id, reloadKey]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
      {loading ? (
        <>Loading..</>
      ) : error ? (
        <div role="alert" className="col-span-full py-12 text-center text-gray-600">
          <p>{error}</p>
          <button className="mt-2 underline" onClick={() => setReloadKey((value) => value + 1)}>Try again</button>
        </div>
      ) : Array.isArray(videos) && videos.length === 0 ? (
        <p className="col-span-full py-12 text-center text-gray-500">No videos are available yet.</p>
      ) : (
        (Array.isArray(videos) ? videos : []).map((video: any) => (
  <Videocard key={video._id} video={video} />
))
  )
      }
    </div>
  );
};

export default Videogrid;
