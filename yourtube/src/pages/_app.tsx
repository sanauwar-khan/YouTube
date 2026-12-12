import Header from "@/components/Header";
import Sidebar from "@/components/Sidebar";
import { Toaster } from "@/components/ui/sonner";
import "@/styles/globals.css";
import type { AppProps } from "next/app";
import Head from "next/head";
import { useCallback, useState } from "react";
import { UserProvider } from "../lib/AuthContext";

export default function App({ Component, pageProps }: AppProps) {
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const closeMobileSidebar = useCallback(() => setMobileSidebarOpen(false), []);

  const toggleSidebar = useCallback(() => {
    if (window.matchMedia("(min-width: 768px)").matches) {
      setSidebarExpanded((expanded) => !expanded);
      return;
    }

    setMobileSidebarOpen((open) => !open);
  }, []);

  return (
    <UserProvider>
      <div className="min-h-screen w-full min-w-0 bg-background text-foreground">
        <Head>
          <title>YouTube</title>
        </Head>
        <Header
          onMenuClick={toggleSidebar}
          menuExpanded={sidebarExpanded || mobileSidebarOpen}
        />
        <Toaster />
        <div className="flex min-h-[calc(100vh-3.5rem)] w-full min-w-0">
          <Sidebar
            expanded={sidebarExpanded}
            mobileOpen={mobileSidebarOpen}
            onCloseMobile={closeMobileSidebar}
          />
          <div className="min-w-0 flex-1">
            <Component {...pageProps} />
          </div>
        </div>
      </div>
    </UserProvider>
  );
}
