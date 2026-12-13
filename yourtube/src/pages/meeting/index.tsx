import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import { Video, VideoOff, Mic, MicOff, PhoneOff, MonitorUp, MessageSquare, Users, Copy, Lock, Unlock, UserMinus, VolumeX, Hand, Repeat2 } from "lucide-react";
import { useUser } from "@/lib/AuthContext";
import axiosInstance from "@/lib/axiosinstance";
import { parseMeetingRoomInput } from "@/lib/meetingRoomInput.mjs";

declare global { interface Window { Peer: any } }
type Participant = { userId: string; peerId: string };
type DataConnection = { peer: string; metadata?: { grant?: string }; open: boolean; send: (value: unknown) => void; close: () => void; on: (event: string, handler: (value: any) => void) => void };
type PeerCall = { peer: string; metadata?: { grant?: string }; close: () => void; answer: (stream: MediaStream | null) => void; on: (event: string, handler: (stream: MediaStream) => void) => void; peerConnection?: RTCPeerConnection };
type BusyAction = "create" | "join" | null;

const meetingErrorMessage = (error: any) => {
  const status = error?.response?.status;
  if (status === 401) return "Your sign-in session expired. Sign in again before joining.";
  if (status === 400) return "Enter a valid Room ID.";
  if (status === 404) return "This room or invitation is invalid or has expired.";
  if (status === 409) {
    const message = error?.response?.data?.message || "";
    if (/full/i.test(message)) return "This meeting is full.";
    if (/already in use|identifier.*use|unavailable-id/i.test(message)) return "This room ID is already in use. Rejoin the existing room or use its invitation link.";
    return message || "Unable to join this meeting.";
  }
  if (status === 423) return "This meeting is locked by its host.";
  if (status === 429) {
    const retryAfter = Number(error?.response?.data?.retryAfter || error?.response?.headers?.["retry-after"]);
    return Number.isFinite(retryAfter) && retryAfter > 0
      ? `Meeting request limit reached. Please try again in ${retryAfter} seconds.`
      : "Meeting request limit reached. Please wait a few minutes and try again.";
  }
  if (error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError") {
    return "Allow camera and microphone access to join the meeting.";
  }
  if (error?.name === "NotFoundError" || error?.name === "DevicesNotFoundError") {
    return "A camera or microphone could not be found.";
  }
  if (error?.code === "ERR_NETWORK" || error?.message === "Network Error") {
    return "Could not reach the meeting service. Check your connection and try again.";
  }
  if (error?.type === "network" || error?.type === "server-error") {
    return "Could not connect to WebRTC signaling. Check your connection and try again.";
  }
  if (error?.type === "unavailable-id") {
    return "This room ID is already in use by an active connection. Leave that connection or join as another participant.";
  }
  return error?.response?.data?.message || error?.message || "Unable to join this meeting.";
};

const waitForPeerOpen = (instance: any, timeoutMs = 20_000) =>
  new Promise<string>((resolve, reject) => {
    if (instance.open && typeof instance.id === "string" && instance.id) {
      resolve(instance.id);
      return;
    }

    let timer: ReturnType<typeof setTimeout>;
    const cleanup = () => {
      clearTimeout(timer);
      instance.off?.("open", onOpen);
      instance.off?.("error", onError);
    };
    const onOpen = (peerId: string) => {
      cleanup();
      resolve(peerId);
    };
    const onError = (error: any) => {
      cleanup();
      reject(error instanceof Error ? error : new Error(error?.message || "WebRTC signaling failed."));
    };

    instance.once("open", onOpen);
    instance.once("error", onError);
    timer = setTimeout(() => {
      cleanup();
      reject(new Error("WebRTC signaling timed out. Check your network and try again."));
    }, timeoutMs);
  });

export default function Meeting() {
  const router = useRouter();
  const { user } = useUser();
  const [room, setRoom] = useState("");
  const [inviteToken, setInviteToken] = useState("");
  const [joined, setJoined] = useState(false);
  const [host, setHost] = useState(false);
  const [muted, setMuted] = useState(false);
  const [camera, setCamera] = useState(true);
  const [facingMode,setFacingMode]=useState<"user"|"environment">("user");
  const [raisedHand,setRaisedHand]=useState(false);
  const [raisedHands,setRaisedHands]=useState<string[]>([]);
  const [locked, setLocked] = useState(false);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [capacity, setCapacity] = useState(8);
  const [messages, setMessages] = useState<string[]>([]);
  const [chat, setChat] = useState("");
  const [error, setError] = useState("");
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [callState, setCallState] = useState("Not connected");
  const [seconds, setSeconds] = useState(0);
  const local = useRef<HTMLVideoElement>(null);
  const remoteWrap = useRef<HTMLDivElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const peer = useRef<any>(null);
  const calls = useRef(new Map<string, PeerCall>());
  const connections = useRef(new Map<string, DataConnection>());
  const hostMuted = useRef(new Set<string>());
  const mutedByHost = useRef(false);
  const joinedRoom = useRef("");
  const inviteRef = useRef("");
  const peerGrant = useRef("");
  const refreshing = useRef(false);
  const reconnecting = useRef(false);
  const reconnectFailureTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyActionRef = useRef(false);

  useEffect(() => {
    if (!router.isReady) return;
    if (typeof router.query.room === "string") setRoom(router.query.room);
    if (typeof router.query.invite === "string") {
      setInviteToken(router.query.invite);
      inviteRef.current = router.query.invite;
    }
  }, [router.isReady, router.query.room, router.query.invite]);

  const loadPeer = () => new Promise<void>((resolve, reject) => {
    if (window.Peer) return resolve();
    const script = document.createElement("script");
    script.src = "https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js";
    script.referrerPolicy = "no-referrer";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Could not load WebRTC signaling client"));
    document.body.appendChild(script);
  });

  const renderRemote = (peerId: string, remoteStream: MediaStream) => {
    let element = document.getElementById(`remote-${peerId}`) as HTMLVideoElement | null;
    if (!element) {
      element = document.createElement("video");
      element.id = `remote-${peerId}`;
      element.autoplay = true;
      element.playsInline = true;
      element.className = "w-full aspect-video bg-black rounded-xl";
      remoteWrap.current?.appendChild(element);
    }
    element.srcObject = remoteStream;
  };

  const connectPeer = useCallback((peerId: string, localStream: MediaStream) => {
    if (!peer.current || !localStream || peerId === peer.current.id || peer.current.id.localeCompare(peerId) > 0 || calls.current.has(peerId)) return;
    const call = peer.current.call(peerId, localStream, { metadata: { grant: peerGrant.current } }) as PeerCall;
    calls.current.set(peerId, call);
    call.on("stream", (remoteStream) => renderRemote(peerId, remoteStream));
    call.on("close", () => {
      calls.current.delete(peerId);
      document.getElementById(`remote-${peerId}`)?.remove();
    });
  }, []);

  const loadRoomState = useCallback(async () => {
    if (!joinedRoom.current) return;
    try {
      const { data } = await axiosInstance.get(`/api/meetings/${joinedRoom.current}`);
      setParticipants(data.participants || []);
      setCapacity(data.capacity || 8);
      setLocked(data.locked === true);
      if (data.peerGrant) peerGrant.current = data.peerGrant;
      for (const participant of data.participants || []) {
        if (participant.peerId !== peer.current?.id) connectPeer(participant.peerId, stream.current!);
      }
    } catch (requestError: any) {
      setError(requestError?.response?.status === 429 ? meetingErrorMessage(requestError) : requestError?.response?.data?.message || "Meeting connection was lost.");
      if([403,404].includes(requestError?.response?.status))void leaveRoom(false);
    }
  }, [connectPeer]);

  const authorizePeer = async (peerId: string, grant?: string) => {
    if (!joinedRoom.current || !grant) throw new Error("Missing meeting peer authorization");
    await axiosInstance.post(`/api/meetings/${joinedRoom.current}/authorize-peer`, { peerId, grant });
  };

  const setupPeer = async (peerId: string | undefined, iceServers: RTCIceServer[]) => {
    await loadPeer();
    const instance = new window.Peer(peerId, { config: { iceServers } });
    peer.current = instance;
    instance.on("error", (peerError: any) => {
      if (reconnecting.current) {
        reconnecting.current = false;
        if (reconnectFailureTimer.current) clearTimeout(reconnectFailureTimer.current);
        reconnectFailureTimer.current = null;
        setCallState("Connection lost");
        setError("Reconnection failed. Leave and rejoin the meeting.");
        return;
      }
      setError(meetingErrorMessage(peerError));
    });
    instance.on("disconnected", () => {
      setCallState("Reconnecting...");
      reconnecting.current = true;
      if (!refreshing.current) {
        refreshing.current = true;
        const timer = setTimeout(() => {
          try {
            instance.reconnect();
            reconnectFailureTimer.current = setTimeout(() => {
              if (!reconnecting.current) return;
              reconnecting.current = false;
              reconnectFailureTimer.current = null;
              setCallState("Connection lost");
              setError("Reconnection failed. Leave and rejoin the meeting.");
            }, 15_000);
          } catch {
            reconnecting.current = false;
            setCallState("Connection lost");
            setError("Reconnection failed. Leave and rejoin the meeting.");
          }
          refreshing.current = false;
        }, 1500);
        window.addEventListener("beforeunload", () => {
          clearTimeout(timer);
          if (reconnectFailureTimer.current) clearTimeout(reconnectFailureTimer.current);
        }, { once: true });
      }
    });
    instance.on("open", () => {
      reconnecting.current = false;
      if (reconnectFailureTimer.current) clearTimeout(reconnectFailureTimer.current);
      reconnectFailureTimer.current = null;
      setCallState("Connected");
      setError((current) => current === "Reconnection failed. Leave and rejoin the meeting." ? "" : current);
    });
    instance.on("call", async (call: PeerCall) => {
      try { await authorizePeer(call.peer, call.metadata?.grant); }
      catch (authorizationError: any) {
        if (authorizationError?.response?.status === 429) setError(meetingErrorMessage(authorizationError));
        call.close();
        return;
      }
      calls.current.set(call.peer, call);
      call.answer(stream.current);
      call.on("stream", (remoteStream) => renderRemote(call.peer, remoteStream));
      call.on("close", () => {
        calls.current.delete(call.peer);
        document.getElementById(`remote-${call.peer}`)?.remove();
      });
    });
    instance.on("connection", async (connection: DataConnection) => {
      try { await authorizePeer(connection.peer, connection.metadata?.grant); }
      catch (authorizationError: any) {
        if (authorizationError?.response?.status === 429) setError(meetingErrorMessage(authorizationError));
        connection.close();
        return;
      }
      connections.current.set(connection.peer, connection);
      connection.on("data", (data: any) => handleData(data, connection.peer));
      connection.on("close", () => connections.current.delete(connection.peer));
    });
    return instance;
  };

  const handleData = (data: any, peerId: string) => {
    if (data?.type === "chat" && typeof data.text === "string") {
      const message = { type: "chat", text: data.text, from: String(data.from || peerId) };
      setMessages((items) => [...items, `${message.from}: ${message.text}`]);
      if (peer.current?.id === joinedRoom.current) {
        connections.current.forEach((connection, recipient) => {
          if (recipient !== peerId && connection.open) connection.send(message);
        });
      }
    }
    if(data?.type==="hand"&&typeof data.raised==="boolean"){
      const sender=String(data.peerId||peerId);
      setRaisedHands((current)=>data.raised?[...new Set([...current,sender])]:current.filter(id=>id!==sender));
      if(peer.current?.id===joinedRoom.current){
        const event={type:"hand",raised:data.raised,peerId:sender};
        connections.current.forEach((connection,recipient)=>{if(recipient!==peerId&&connection.open)connection.send(event);});
      }
    }
    if (data?.type === "host-mute") {
      mutedByHost.current = true;
      stream.current?.getAudioTracks().forEach((track) => { track.enabled = false; });
      setMuted(true);
    }
    if (data?.type === "host-unmute") {
      mutedByHost.current = false;
      stream.current?.getAudioTracks().forEach((track) => { track.enabled = true; });
      setMuted(false);
    }
    if (data?.type === "removed") void leaveRoom(false);
  };

  const begin = async (create: boolean) => {
    if (!user?._id) {
      setError("Sign in before creating or joining a meeting.");
      return;
    }
    if (busyActionRef.current || joined) return;

    busyActionRef.current = true;
    setBusyAction(create ? "create" : "join");
    setError("");
    let cleanupRoomId = "";
    try {
      const roomId = room.trim().toLowerCase();
      const token = inviteToken.trim();
      const parsedInput = create ? null : parseMeetingRoomInput(room);
      if (!create && !parsedInput) {
        throw new Error("Enter a valid 32-character Room ID or complete meeting invitation URL.");
      }
      const requestedRoomId = parsedInput?.roomId || roomId;
      const requestedInviteToken = parsedInput?.inviteToken || token;

      let isReturningHost = false;
      if (!create) {
        try {
          const state = await axiosInstance.get(`/api/meetings/${requestedRoomId}`);
          isReturningHost = state.data.host === true;
        } catch (stateError: any) {
          if (stateError?.response?.status !== 403) throw stateError;
        }
      }

      const iceResponse = await axiosInstance.get("/api/meetings/ice");
      const media = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      stream.current = media;

      if (create) {
        const created = await axiosInstance.post("/api/meetings", {});
        const createdRoomId = created.data.roomId as string;
        const createdInviteToken = created.data.inviteToken as string;
        cleanupRoomId = createdRoomId;
        peerGrant.current = created.data.peerGrant;
        const instance = await setupPeer(createdRoomId, iceResponse.data.iceServers || []);
        await waitForPeerOpen(instance);
        joinedRoom.current = createdRoomId;
        inviteRef.current = createdInviteToken;
        setRoom(createdRoomId);
        setInviteToken(createdInviteToken);
        setHost(true);
        setJoined(true);
        setCapacity(created.data.capacity || 8);
        setParticipants([{ userId: user._id, peerId: createdRoomId }]);
        await router.replace({
          pathname: "/meeting",
          query: { room: createdRoomId, invite: createdInviteToken },
        }, undefined, { shallow: true });
      } else {
        const instance = await setupPeer(isReturningHost ? requestedRoomId : undefined, iceResponse.data.iceServers || []);
        const peerId = await waitForPeerOpen(instance);
        const admission = await axiosInstance.post(`/api/meetings/${requestedRoomId}/join`, {
          inviteToken: requestedInviteToken || undefined,
          peerId,
        });
        cleanupRoomId = requestedRoomId;
        joinedRoom.current = requestedRoomId;
        peerGrant.current = admission.data.peerGrant;
        const isHost = admission.data.host === true;
        setRoom(requestedRoomId);
        setInviteToken(requestedInviteToken);
        inviteRef.current = requestedInviteToken;
        setHost(isHost);
        setJoined(true);
        setCapacity(admission.data.capacity || 8);
        setParticipants(admission.data.participants || []);
        if (!isHost) {
          const connection = instance.connect(admission.data.hostPeerId, {
            metadata: { grant: peerGrant.current },
          }) as DataConnection;
          connections.current.set(connection.peer, connection);
          connection.on("data", (data: any) => handleData(data, connection.peer));
        }
        await router.replace({
          pathname: "/meeting",
          query: { room: requestedRoomId, ...(requestedInviteToken ? { invite: requestedInviteToken } : {}) },
        }, undefined, { shallow: true });
      }
      setSeconds(0);
    } catch (joinError: any) {
      reconnecting.current = false;
      refreshing.current = false;
      if (reconnectFailureTimer.current) clearTimeout(reconnectFailureTimer.current);
      reconnectFailureTimer.current = null;
      if (cleanupRoomId) {
        try {
          await axiosInstance.post(`/api/meetings/${cleanupRoomId}/leave`);
        } catch {
          // Local cleanup still prevents this client from retaining a failed join.
        }
      }
      connections.current.forEach((connection) => connection.close());
      calls.current.forEach((call) => call.close());
      connections.current.clear();
      calls.current.clear();
      peer.current?.destroy();
      peer.current = null;
      joinedRoom.current = "";
      peerGrant.current = "";
      setJoined(false);
      setHost(false);
      setParticipants([]);
      stream.current?.getTracks().forEach((track) => track.stop());
      stream.current = null;
      setError(meetingErrorMessage(joinError));
    } finally {
      busyActionRef.current = false;
      setBusyAction(null);
    }
  };

  const leaveRoom = async (notifyServer = true) => {
    const roomId = joinedRoom.current;
    reconnecting.current = false;
    refreshing.current = false;
    if (reconnectFailureTimer.current) clearTimeout(reconnectFailureTimer.current);
    reconnectFailureTimer.current = null;
    if (notifyServer && roomId) {
      try { await axiosInstance.post(`/api/meetings/${roomId}/leave`); } catch { /* local cleanup remains authoritative */ }
    }
    connections.current.forEach((connection) => connection.close());
    calls.current.forEach((call) => call.close());
    connections.current.clear();calls.current.clear();
    peer.current?.destroy();
    peer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;joinedRoom.current = "";peerGrant.current="";setJoined(false);setParticipants([]);setMessages([]);setHost(false);setCallState("Not connected");setRaisedHand(false);setRaisedHands([]);
    if (remoteWrap.current) remoteWrap.current.replaceChildren();
  };

  useEffect(() => {
    if (!joined) return;
    const poll = window.setInterval(() => { void loadRoomState(); }, 3000);
    const duration = window.setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => { window.clearInterval(poll);window.clearInterval(duration); };
  }, [joined, loadRoomState]);

  useEffect(() => {
    if (joined && local.current && stream.current) {
      local.current.srcObject = stream.current;
    }
  }, [joined]);

  const toggleLock = async () => {
    try {
      const response = await axiosInstance.patch(`/api/meetings/${room}/lock`, { locked: !locked });
      setLocked(response.data.locked);
    } catch (requestError: any) { setError(requestError?.response?.status === 429 ? meetingErrorMessage(requestError) : requestError?.response?.data?.message || "Unable to update meeting lock."); }
  };

  const removeParticipant = async (participant: Participant) => {
    try {
      await axiosInstance.delete(`/api/meetings/${room}/participants/${participant.userId}`);
      connections.current.get(participant.peerId)?.send({ type: "removed" });
      connections.current.get(participant.peerId)?.close();
      calls.current.get(participant.peerId)?.close();
      await loadRoomState();
    } catch (requestError: any) { setError(requestError?.response?.status === 429 ? meetingErrorMessage(requestError) : requestError?.response?.data?.message || "Unable to remove participant."); }
  };

  const muteParticipant = (participant: Participant) => {
    const isMuted = hostMuted.current.has(participant.peerId);
    connections.current.get(participant.peerId)?.send({ type: isMuted ? "host-unmute" : "host-mute" });
    if (isMuted) hostMuted.current.delete(participant.peerId);
    else hostMuted.current.add(participant.peerId);
  };

  const send = () => {
    const message = chat.trim();
    if (!message) return;
    const formatted = `You: ${message}`;
    setMessages((items) => [...items, formatted]);
    connections.current.forEach((connection) => { if (connection.open) connection.send({ type: "chat", text: message, from: user?.name || "Participant" }); });
    setChat("");
  };

  const shareScreen = async () => {
    try {
      const display = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const track = display.getVideoTracks()[0];
      calls.current.forEach((call) => {
        const sender = call.peerConnection?.getSenders().find((item) => item.track?.kind === "video");
        if (sender) void sender.replaceTrack(track);
      });
      track.onended = () => {
        const cameraTrack = stream.current?.getVideoTracks()[0];
        calls.current.forEach((call) => {
          const sender = call.peerConnection?.getSenders().find((item) => item.track?.kind === "video");
          if (sender && cameraTrack) void sender.replaceTrack(cameraTrack);
        });
      };
    } catch (shareError: any) {
      setError(shareError?.message || "Screen sharing was not permitted.");
    }
  };
  const switchCamera=async()=>{
    const activeStream=stream.current;
    if(!activeStream)return;
    const nextFacing=facingMode==="user"?"environment":"user";
    let newTrack:MediaStreamTrack|undefined;
    try{
      const cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:nextFacing}},audio:false});
      newTrack=cameraStream.getVideoTracks()[0];
      const oldTrack=activeStream.getVideoTracks()[0];
      if(!newTrack||!oldTrack)throw new Error("Camera track is unavailable");
      const replacements=Array.from(calls.current.values()).map(async(call)=>{
        const sender=call.peerConnection?.getSenders().find(item=>item.track?.kind==="video");
        if(sender)await sender.replaceTrack(newTrack!);
      });
      await Promise.all(replacements);
      newTrack.enabled=camera;
      activeStream.removeTrack(oldTrack);
      activeStream.addTrack(newTrack);
      oldTrack.stop();
      if(local.current)local.current.srcObject=activeStream;
      setFacingMode(nextFacing);
    }catch(switchError:any){
      newTrack?.stop();
      setError(switchError?.message||"Unable to switch camera.");
    }
  };
  const toggleRaiseHand=()=>{
    const next=!raisedHand;
    const localPeerId=String(peer.current?.id||user?._id||"");
    setRaisedHand(next);
    setRaisedHands(current=>next?[...new Set([...current,localPeerId])]:current.filter(id=>id!==localPeerId));
    const event={type:"hand",raised:next,peerId:localPeerId};
    connections.current.forEach(connection=>{if(connection.open)connection.send(event);});
  };

  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  const copyInvite = async () => {
    try {
      const inviteUrl = `${window.location.origin}/meeting?room=${room}&invite=${encodeURIComponent(inviteToken)}`;
      await navigator.clipboard.writeText(inviteUrl);
    } catch (copyError) {
      setError(copyError instanceof Error ? copyError.message : "Could not copy the meeting invitation.");
    }
  };

  return (
    <main className="flex-1 p-4 sm:p-6 max-w-6xl mx-auto w-full">
      <h1 className="text-2xl font-bold">YouTube Video Call</h1>
      <p className="text-sm text-gray-500 mt-1">Authenticated meeting admission, up to {capacity} participants. HTTPS is required for camera access outside localhost.</p>
      {!joined ? (
        <div className="border rounded-xl p-6 mt-6 max-w-lg">
          <label className="text-sm font-medium" htmlFor="room-id">Room ID</label>
          <input id="room-id" value={room} onChange={(event) => {
            const value = event.target.value;
            const parsedInput = parseMeetingRoomInput(value);
            setRoom(parsedInput?.roomId || value);
            if (parsedInput?.inviteToken) {
              setInviteToken(parsedInput.inviteToken);
              inviteRef.current = parsedInput.inviteToken;
            } else if ((parsedInput?.roomId || value.trim().toLowerCase()) !== String(router.query.room || "").trim().toLowerCase()) {
              setInviteToken("");
              inviteRef.current = "";
            }
          }} placeholder="Room ID from invitation" className="w-full border rounded-lg p-3 mt-2 bg-background"/>
          <div className="grid grid-cols-2 gap-2 mt-4">
            <button disabled={busyAction !== null} onClick={() => void begin(true)} className="bg-red-600 text-white rounded-lg py-3 disabled:opacity-50">{busyAction === "create" ? "Creating…" : "Create room"}</button>
            <button disabled={busyAction !== null} onClick={() => void begin(false)} className="border rounded-lg py-3 disabled:opacity-50">{busyAction === "join" ? "Joining…" : "Join room"}</button>
          </div>
          {error && <p role="alert" className="text-red-600 text-sm mt-3">{error}</p>}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-3 items-center mt-5 text-sm">
            <b>Room: {room}</b><span>{callState} · {elapsed}</span>
            {host && inviteToken && <button className="border rounded px-3 py-1" onClick={() => void copyInvite()}><Copy size={14} className="inline mr-1"/>Copy secure invite</button>}
            {host && <button className="border rounded px-3 py-1" onClick={toggleLock}>{locked?<Unlock size={14} className="inline mr-1"/>:<Lock size={14} className="inline mr-1"/>}{locked?"Unlock":"Lock"} meeting</button>}
            <span className="text-gray-500"><Users size={14} className="inline mr-1"/>{participants.length}/{capacity} participants</span>
          </div>
          <div className="grid md:grid-cols-2 gap-3 mt-4"><video ref={local} autoPlay muted playsInline className="w-full aspect-video bg-black rounded-xl"/><div ref={remoteWrap} className="grid sm:grid-cols-2 gap-3"/></div>
          <div className="flex flex-wrap justify-center gap-3 my-4">
            <button aria-label="Toggle microphone" disabled={mutedByHost.current} className="p-3 rounded-full bg-gray-100 disabled:opacity-40" onClick={() => {const next=!muted;stream.current?.getAudioTracks().forEach((track) => {track.enabled=!next;});setMuted(next);}}>{muted?<MicOff/>:<Mic/>}</button>
            <button aria-label="Toggle camera" className="p-3 rounded-full bg-gray-100" onClick={() => {const next=!camera;stream.current?.getVideoTracks().forEach((track) => {track.enabled=next;});setCamera(next);}}>{camera?<Video/>:<VideoOff/>}</button>
            <button aria-label="Switch camera" className="p-3 rounded-full bg-gray-100" onClick={()=>void switchCamera()}><Repeat2/></button>
            <button aria-label={raisedHand?"Lower hand":"Raise hand"} aria-pressed={raisedHand} className={`p-3 rounded-full ${raisedHand?"bg-amber-300":"bg-gray-100"}`} onClick={toggleRaiseHand}><Hand/></button>
            <button aria-label="Share screen" className="p-3 rounded-full bg-gray-100" onClick={shareScreen}><MonitorUp/></button>
            <button aria-label="Leave meeting" className="p-3 rounded-full bg-red-600 text-white" onClick={() => void leaveRoom()}><PhoneOff/></button>
          </div>
          {host && <section className="border rounded-xl p-4 mb-4"><h2 className="font-semibold"><Users size={16} className="inline mr-2"/>Participants</h2><ul className="divide-y mt-2">{participants.filter((participant) => participant.userId !== user?._id).map((participant) => <li key={participant.userId} className="flex justify-between items-center py-2 text-sm"><span>{participant.userId}{raisedHands.includes(participant.peerId)&&<Hand size={14} className="inline ml-2 text-amber-600"/>}</span><div className="flex gap-2"><button className="border rounded px-2 py-1" onClick={() => muteParticipant(participant)}><VolumeX size={14}/></button><button className="border rounded px-2 py-1 text-red-600" onClick={() => void removeParticipant(participant)}><UserMinus size={14}/></button></div></li>)}</ul></section>}
          <section className="border rounded-xl p-4"><h2 className="font-semibold"><MessageSquare size={16} className="inline mr-2"/>In-call chat</h2><div className="max-h-36 overflow-y-auto py-3 space-y-1 text-sm">{messages.map((message,index)=><p key={`${index}-${message}`}>{message}</p>)}</div><div className="flex gap-2"><input value={chat} onChange={(event)=>setChat(event.target.value)} onKeyDown={(event)=>event.key==="Enter"&&send()} className="border rounded-lg p-2 flex-1 bg-background" placeholder="Send a message"/><button onClick={send} className="bg-red-600 text-white px-4 rounded-lg">Send</button></div></section>
          {error && <p role="alert" className="text-red-600 text-sm mt-3">{error}</p>}
        </>
      )}
    </main>
  );
}
