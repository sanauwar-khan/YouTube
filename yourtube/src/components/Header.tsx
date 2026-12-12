import { Menu, Mic, Search, User, Moon, Sun } from "lucide-react";
import React, { useEffect, useRef, useState } from "react";
import { Button } from "./ui/button";
import Link from "next/link";
import { Input } from "./ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import Channeldialogue from "./channeldialogue";
import { useRouter } from "next/router";
import { useUser } from "@/lib/AuthContext";
import AuthDialog from "./AuthDialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";

type SpeechRecognitionResultLike = {
  isFinal: boolean;
  0?: { transcript?: string };
};

type SpeechRecognitionEventLike = {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
};

type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type SpeechRecognitionConstructor = new () => SpeechRecognitionLike;

type VoiceSession = {
  recognition: SpeechRecognitionLike | null;
  language: string;
  cancelled: boolean;
  error: boolean;
  searchSubmitted: boolean;
  finalTranscript: string;
  interimTranscript: string;
};

const automaticTheme = () => {
  const hour = Number(new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(new Date()));
  return hour >= 5 && hour < 12 ? "light" : "dark";
};

type HeaderProps = {
  onMenuClick: () => void;
  menuExpanded: boolean;
};

const Header = ({ onMenuClick, menuExpanded }: HeaderProps) => {
  const { user, login, logout, authInitialized } = useUser();
  // const user: any = {
  //   id: "1",
  //   name: "John Doe",
  //   email: "john@example.com",
  //   image: "https://github.com/shadcn.png?height=32&width=32",
  // };
  const [searchQuery, setSearchQuery] = useState("");
  const [voiceSearchOpen, setVoiceSearchOpen] = useState(false);
  const [voiceLanguage, setVoiceLanguage] = useState("en-IN");
  const voiceLanguageRef = useRef("en-IN");
  const [voiceStatus, setVoiceStatus] = useState<"idle" | "requesting" | "listening">("idle");
  const [voiceTranscript, setVoiceTranscript] = useState("");
  const [voiceError, setVoiceError] = useState("");
  const voiceSessionRef = useRef<VoiceSession | null>(null);
  const voiceStartInProgressRef = useRef(false);
  const permissionStreamRef = useRef<MediaStream | null>(null);
  const [isdialogeopen, setisdialogeopen] = useState(false);
  const [isSignInOpen, setIsSignInOpen] = useState(false);
  const [theme,setTheme]=useState("light");
  useEffect(() => {
    const openSignIn = () => setIsSignInOpen(true);
    window.addEventListener("yourtube:open-sign-in", openSignIn);
    return () => window.removeEventListener("yourtube:open-sign-in", openSignIn);
  }, []);
  React.useEffect(()=>{const saved=localStorage.getItem("yourtube-theme");const automatic=automaticTheme();const initial=user?(user.themeMode==="automatic"?(user.theme||automatic):(user.theme||saved||automatic)):(saved||automatic);setTheme(initial);document.documentElement.classList.toggle("dark",initial==="dark");},[user?.theme,user?.themeMode]);
  const toggleTheme=async()=>{const previous=theme,next=theme==="dark"?"light":"dark";setTheme(next);localStorage.setItem("yourtube-theme",next);document.documentElement.classList.toggle("dark",next==="dark");if(!user?._id)return;try{const {default:api}=await import("@/lib/axiosinstance");await api.patch(`/user/update/${user._id}`,{theme:next});login({...user,theme:next,themeMode:"manual"},user.isAdmin);}catch(error){setTheme(previous);localStorage.setItem("yourtube-theme",previous);document.documentElement.classList.toggle("dark",previous==="dark");console.error("Could not save theme preference:",error);window.alert("Your theme changed for this session but could not be saved to your account.");}};
  const handleLogout=async()=>{try{await logout();}catch(error){console.error("Could not revoke server session:",error);window.alert("Sign-out could not be completed because the server session could not be revoked. Please try again.");}};
  const router = useRouter();
  const submitSearch = (query: string) => {
    const normalizedQuery = query.trim();
    if (!normalizedQuery) return false;
    setSearchQuery(normalizedQuery);
    void router.push(`/search?q=${encodeURIComponent(normalizedQuery)}`);
    return true;
  };
  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    submitSearch(searchQuery);
  };
  const handleKeypress = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleSearch(e as any);
    }
  };
  const stopPermissionStream = () => {
    permissionStreamRef.current?.getTracks().forEach((track) => track.stop());
    permissionStreamRef.current = null;
  };
  const cancelVoiceSearch = () => {
    const session = voiceSessionRef.current;
    if (session) {
      session.cancelled = true;
      try {
        session.recognition?.abort();
      } catch {
        // Recognition may already have ended.
      }
    }
    voiceSessionRef.current = null;
    stopPermissionStream();
    voiceStartInProgressRef.current = false;
    setVoiceStatus("idle");
    setVoiceSearchOpen(false);
  };
  const finishVoiceSearch = () => {
    const session = voiceSessionRef.current;
    const query = (session?.finalTranscript || session?.interimTranscript || voiceTranscript).trim();
    if (!query) return;

    if (session) {
      session.cancelled = true;
      session.searchSubmitted = true;
      try {
        session.recognition?.stop();
      } catch {
        // Recognition may already have ended.
      }
    }
    voiceSessionRef.current = null;
    stopPermissionStream();
    voiceStartInProgressRef.current = false;
    setVoiceSearchOpen(false);
    setVoiceStatus("idle");
    setVoiceError("");
    setSearchQuery(query);
    submitSearch(query);
  };
  const startVoiceSearch = async (language = voiceLanguageRef.current, initialTranscript = "") => {
    if (voiceStartInProgressRef.current || voiceSessionRef.current?.recognition) return;

    voiceStartInProgressRef.current = true;
    const session: VoiceSession = {
      recognition: null,
      language,
      cancelled: false,
      error: false,
      searchSubmitted: false,
      finalTranscript: initialTranscript,
      interimTranscript: "",
    };
    voiceSessionRef.current = session;
    setVoiceSearchOpen(true);
    setVoiceStatus("requesting");
    setVoiceTranscript(initialTranscript);
    setVoiceError("");

    const speechWindow = window as typeof window & {
      SpeechRecognition?: SpeechRecognitionConstructor;
      webkitSpeechRecognition?: SpeechRecognitionConstructor;
    };
    const Recognition = speechWindow.SpeechRecognition || speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      session.error = true;
      setVoiceError("Voice search is not supported in this browser. Try Chrome or Edge.");
      setVoiceStatus("idle");
      voiceStartInProgressRef.current = false;
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      session.error = true;
      setVoiceError("Microphone access is unavailable. Check your browser and device settings.");
      setVoiceStatus("idle");
      voiceStartInProgressRef.current = false;
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      permissionStreamRef.current = stream;
      stopPermissionStream();
      if (session.cancelled || voiceSessionRef.current !== session) return;

      const recognition = new Recognition();
      session.recognition = recognition;
      recognition.lang = session.language;
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      recognition.onstart = () => {
        if (voiceSessionRef.current !== session || session.cancelled) return;
        setVoiceStatus("listening");
      };
      recognition.onresult = (event) => {
        if (voiceSessionRef.current !== session || session.cancelled) return;
        let interim = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          const transcript = result[0]?.transcript?.trim() || "";
          if (!transcript) continue;
          if (result.isFinal) {
            session.finalTranscript = `${session.finalTranscript} ${transcript}`.trim();
          } else {
            interim = `${interim} ${transcript}`.trim();
          }
        }
        session.interimTranscript = interim;
        const displayText = `${session.finalTranscript} ${interim}`.trim();
        setVoiceTranscript(displayText);
        setSearchQuery(displayText);
      };
      recognition.onerror = (event) => {
        if (voiceSessionRef.current !== session || session.cancelled) return;
        session.error = true;
        const messages: Record<string, string> = {
          "not-allowed": "Microphone permission was denied. Allow microphone access and try again.",
          "service-not-allowed": "Microphone permission was denied. Allow microphone access and try again.",
          "audio-capture": "No microphone was found. Connect a microphone and try again.",
          network: "Voice recognition could not connect. Check your internet connection and try again.",
          "no-speech": "No speech was detected. Try speaking closer to your microphone.",
          "language-not-supported": "Speech recognition does not support this language in your browser.",
        };
        setVoiceError(messages[event.error] || "Voice search could not start. Check your microphone and try again.");
        setVoiceStatus("idle");
      };
      recognition.onend = () => {
        if (voiceSessionRef.current !== session) return;
        session.recognition = null;
        voiceStartInProgressRef.current = false;
        stopPermissionStream();
        setVoiceStatus("idle");
        if (session.cancelled) {
          voiceSessionRef.current = null;
          return;
        }
        const query = session.finalTranscript.trim();
        if (query && !session.searchSubmitted) {
          session.searchSubmitted = true;
          voiceSessionRef.current = null;
          setVoiceSearchOpen(false);
          setVoiceError("");
          setSearchQuery(query);
          submitSearch(query);
          return;
        }
        if (!session.error) {
          setVoiceError("No final speech was detected. Try again or select Done to search the words heard.");
        }
      };
      recognition.start();
    } catch (error) {
      if (voiceSessionRef.current !== session || session.cancelled) return;
      session.error = true;
      const errorName = (error as { name?: string })?.name;
      if (errorName === "NotAllowedError" || errorName === "PermissionDeniedError") {
        setVoiceError("Microphone permission was denied. Allow microphone access and try again.");
      } else if (errorName === "NotFoundError" || errorName === "DevicesNotFoundError" || errorName === "NotReadableError") {
        setVoiceError("No microphone is available. Connect a microphone and try again.");
      } else {
        setVoiceError("Voice search could not start. Check your microphone and try again.");
      }
      stopPermissionStream();
      setVoiceStatus("idle");
      session.recognition = null;
      voiceStartInProgressRef.current = false;
    }
  };
  const handleVoiceLanguageChange = (language: string) => {
    voiceLanguageRef.current = language;
    setVoiceLanguage(language);
    const session = voiceSessionRef.current;
    if (!session) return;
    session.language = language;

    const recognition = session.recognition;
    if (!recognition || session.cancelled) return;

    const restartTranscript = session.finalTranscript.trim();
    const previousOnEnd = recognition.onend;
    session.cancelled = true;
    voiceSessionRef.current = null;
    setVoiceStatus("requesting");
    setVoiceError("");
    recognition.onend = () => {
      previousOnEnd?.();
      voiceStartInProgressRef.current = false;
      setVoiceTranscript(restartTranscript);
      void startVoiceSearch(language, restartTranscript);
    };
    try {
      recognition.abort();
    } catch {
      voiceStartInProgressRef.current = false;
      void startVoiceSearch(language, restartTranscript);
    }
  };
  useEffect(() => () => {
    const session = voiceSessionRef.current;
    if (session) {
      session.cancelled = true;
      try {
        session.recognition?.abort();
      } catch {
        // Component is unmounting; recognition may already have ended.
      }
    }
    stopPermissionStream();
  }, []);
  return (
    <header className="relative z-50 flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b bg-white px-2 py-2 sm:px-4 md:flex-nowrap">
      <div className="flex shrink-0 items-center gap-2 sm:gap-4">
        <Button
          variant="ghost"
          size="icon"
          className="rounded-full"
          onClick={onMenuClick}
          aria-label="Toggle navigation menu"
          aria-expanded={menuExpanded}
          aria-controls="main-sidebar"
          title="Toggle navigation menu"
        >
          <Menu className="w-6 h-6" />
        </Button>
        <Link href="/" className="flex items-center gap-1">
          <div className="bg-red-600 p-1 rounded">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="white">
              <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z" />
            </svg>
          </div>
          <span className="text-lg font-semibold tracking-tight sm:text-xl">YouTube</span>
        </Link>
      </div>
      <form
        onSubmit={handleSearch}
        className="order-3 flex w-full min-w-0 items-center gap-2 md:order-none md:mx-4 md:w-auto md:flex-1 md:max-w-2xl"
      >
        <div className="flex min-w-0 flex-1">
          <Input
            type="search"
            placeholder="Search"
            value={searchQuery}
            onKeyPress={handleKeypress}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="rounded-l-full border-r-0 focus-visible:ring-0"
          />
          <Button
            type="submit"
            aria-label="Search"
            className="rounded-r-full px-6 bg-gray-50 hover:bg-gray-100 text-gray-600 border border-l-0"
          >
            <Search className="w-5 h-5" />
          </Button>
        </div>
        <Button type="button" variant="ghost" size="icon" className="shrink-0 rounded-full" aria-label="Voice search" title="Search with your voice" onClick={() => void startVoiceSearch()}>
          <Mic className="w-5 h-5" />
        </Button>
      </form>
      <Dialog open={voiceSearchOpen} onOpenChange={(open) => { if (!open) cancelVoiceSearch(); }}>
        <DialogContent showCloseButton={false} className="w-[calc(100%-2rem)] max-w-md gap-5 border-border bg-background p-5 text-foreground sm:p-7">
          <DialogHeader className="text-left">
            <DialogTitle>Voice search</DialogTitle>
            <DialogDescription>Speak to search videos on YourTube.</DialogDescription>
          </DialogHeader>
          <div className="flex min-h-48 flex-col items-center justify-center gap-4 rounded-xl bg-muted/60 px-4 py-6 text-center">
            <div className={`flex h-20 w-20 items-center justify-center rounded-full bg-red-600 text-white ${voiceStatus === "listening" ? "animate-pulse" : ""}`}>
              <Mic className="h-9 w-9" aria-hidden="true" />
            </div>
            <p role="status" aria-live="polite" className="font-medium">
              {voiceStatus === "requesting" ? "Requesting microphone access..." : voiceStatus === "listening" ? "Listening..." : voiceError ? "Voice search stopped" : "Ready to listen"}
            </p>
            <p className="min-h-6 max-w-full break-words text-sm text-muted-foreground">
              {voiceTranscript || (voiceStatus === "listening" ? "Speak now" : "Your recognized words will appear here.")}
            </p>
            {voiceError && <p role="alert" className="text-sm text-destructive">{voiceError}</p>}
          </div>
          <label className="flex items-center justify-between gap-3 text-sm">
            <span>Recognition language</span>
            <select
              aria-label="Recognition language"
              value={voiceLanguage}
              onChange={(event) => handleVoiceLanguageChange(event.target.value)}
              className="max-w-40 rounded-md border border-input bg-background px-3 py-2"
            >
              <option value="en-IN">English (India)</option>
              <option value="hi-IN">Hindi (India)</option>
            </select>
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={cancelVoiceSearch}>Cancel</Button>
            <Button type="button" onClick={finishVoiceSearch} disabled={!voiceTranscript.trim() || voiceStatus === "requesting"}>Done</Button>
          </div>
        </DialogContent>
      </Dialog>
      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Toggle theme">{theme==="dark"?<Sun className="w-5 h-5"/>:<Moon className="w-5 h-5"/>}</Button>
        {!authInitialized ? (
          <div
            role="status"
            aria-label="Checking sign-in status"
            className="h-9 w-20 animate-pulse rounded-md bg-muted/50"
          />
        ) : user ? (
          <>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="ghost"
                  className="relative h-8 w-8 rounded-full"
                  aria-label="Open profile menu"
                >
                  <Avatar className="h-8 w-8">
                    <AvatarImage src={user.image} />
                    <AvatarFallback>{user.name?.[0] || "U"}</AvatarFallback>
                  </Avatar>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-56" align="end" forceMount>
                {user?.channelname ? (
                  <DropdownMenuItem asChild>
                    <Link href={`/channel/${user?._id}`}>Your channel</Link>
                  </DropdownMenuItem>
                ) : (
                  <div className="px-2 py-1.5">
                    <Button
                      variant="secondary"
                      size="sm"
                      className="w-full"
                      onClick={() => setisdialogeopen(true)}
                    >
                      Create Channel
                    </Button>
                  </div>
                )}
                <DropdownMenuItem asChild>
                  <Link href="/history">History</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/liked">Liked videos</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild>
                  <Link href="/watch-later">Watch later</Link>
                </DropdownMenuItem>
                <DropdownMenuItem asChild><Link href="/subscriptions">Membership plans</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link href="/downloads">Downloads</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link href="/security">Account security</Link></DropdownMenuItem>
                {user?.isAdmin&&<DropdownMenuItem asChild><Link href="/moderation">Comment moderation</Link></DropdownMenuItem>}
                <DropdownMenuItem asChild><Link href="/meeting">Start video call</Link></DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => void handleLogout()}>Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : (
          <>
            <Button
              className="flex items-center gap-2"
              aria-label="Sign in"
              onClick={() => setIsSignInOpen(true)}
            >
              <User className="w-4 h-4" />
              <span className="hidden sm:inline">Sign in</span>
            </Button>
          </>
        )}{" "}
      </div>
      <Channeldialogue
        isopen={isdialogeopen}
        onclose={() => setisdialogeopen(false)}
        mode="create"
      />
      <AuthDialog open={isSignInOpen} onOpenChange={setIsSignInOpen} />
    </header>
  );
};

export default Header;
