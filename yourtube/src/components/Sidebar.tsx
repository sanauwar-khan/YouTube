import {
  Clock,
  Compass,
  Download,
  History,
  Home,
  PlaySquare,
  PlusCircle,
  ThumbsUp,
  User,
  Video,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/router";
import { useEffect, useState } from "react";
import { useUser } from "@/lib/AuthContext";
import Channeldialogue from "./channeldialogue";
import { Button } from "./ui/button";

type SidebarProps = {
  expanded: boolean;
  mobileOpen: boolean;
  onCloseMobile: () => void;
};

type SidebarItemProps = {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  expanded: boolean;
  onNavigate: () => void;
};

const SidebarItem = ({
  href,
  label,
  icon: Icon,
  active,
  expanded,
  onNavigate,
}: SidebarItemProps) => (
  <Button
    asChild
    variant="ghost"
    className={`h-10 w-full transition-colors ${
      expanded ? "justify-start px-3" : "justify-center px-0"
    } ${active ? "bg-accent font-medium text-accent-foreground" : ""}`}
  >
    <Link
      href={href}
      onClick={onNavigate}
      title={expanded ? undefined : label}
      aria-label={label}
      aria-current={active ? "page" : undefined}
    >
      <Icon className={`h-5 w-5 shrink-0 ${expanded ? "mr-3" : ""}`} />
      <span className={expanded ? "" : "sr-only"}>{label}</span>
    </Link>
  </Button>
);

const Sidebar = ({ expanded, mobileOpen, onCloseMobile }: SidebarProps) => {
  const { user, authInitialized } = useUser();
  const router = useRouter();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const showLabels = expanded || mobileOpen;
  const isActive = (href: string) =>
    href === "/"
      ? router.pathname === "/"
      : router.pathname === href || router.pathname.startsWith(`${href}/`);

  useEffect(() => {
    if (!mobileOpen) return;
    router.events.on("routeChangeStart", onCloseMobile);
    return () => router.events.off("routeChangeStart", onCloseMobile);
  }, [mobileOpen, onCloseMobile, router.events]);

  useEffect(() => {
    if (!mobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCloseMobile();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileOpen, onCloseMobile]);

  const containerClass = mobileOpen
    ? "fixed inset-0 z-40 md:static md:inset-auto md:z-auto md:block"
    : "hidden md:block";

  return (
    <div className={containerClass}>
      {mobileOpen && (
        <button
          type="button"
          aria-label="Close navigation menu"
          onClick={onCloseMobile}
          className="absolute inset-0 bg-black/50 md:hidden"
        />
      )}
      <aside
        id="main-sidebar"
        role={mobileOpen ? "dialog" : undefined}
        aria-label="Main navigation"
        aria-modal={mobileOpen || undefined}
        style={{ width: showLabels ? "16rem" : "4.5rem" }}
        className="relative z-10 h-full w-64 shrink-0 overflow-y-auto border-r bg-white p-2 pt-28 transition-[width] duration-200 ease-in-out md:sticky md:top-0 md:h-[calc(100vh-3.5rem)] md:min-h-0 md:pt-2"
      >
        <nav className="space-y-1">
          <SidebarItem
            href="/"
            label="Home"
            icon={Home}
            active={isActive("/")}
            expanded={showLabels}
            onNavigate={onCloseMobile}
          />
          <SidebarItem
            href="/explore"
            label="Explore"
            icon={Compass}
            active={isActive("/explore")}
            expanded={showLabels}
            onNavigate={onCloseMobile}
          />
          {!authInitialized && (
            <div
              role="status"
              aria-label="Checking sign-in status"
              className="h-10 animate-pulse rounded-md bg-muted/50"
            />
          )}

          {authInitialized && user && (
            <>
              <SidebarItem
                href="/subscriptions"
                label="Subscriptions"
                icon={PlaySquare}
                active={isActive("/subscriptions")}
                expanded={showLabels}
                onNavigate={onCloseMobile}
              />
              <div className="mt-2 space-y-1 border-t pt-2">
                <SidebarItem
                  href="/history"
                  label="History"
                  icon={History}
                  active={isActive("/history")}
                  expanded={showLabels}
                  onNavigate={onCloseMobile}
                />
                <SidebarItem
                  href="/liked"
                  label="Liked Videos"
                  icon={ThumbsUp}
                  active={isActive("/liked")}
                  expanded={showLabels}
                  onNavigate={onCloseMobile}
                />
                <SidebarItem
                  href="/watch-later"
                  label="Watch Later"
                  icon={Clock}
                  active={isActive("/watch-later")}
                  expanded={showLabels}
                  onNavigate={onCloseMobile}
                />
                <SidebarItem
                  href="/downloads"
                  label="Downloads"
                  icon={Download}
                  active={isActive("/downloads")}
                  expanded={showLabels}
                  onNavigate={onCloseMobile}
                />
                <SidebarItem
                  href="/meeting"
                  label="Video Call"
                  icon={Video}
                  active={isActive("/meeting")}
                  expanded={showLabels}
                  onNavigate={onCloseMobile}
                />
                {user.channelname ? (
                  <SidebarItem
                    href={`/channel/${user._id}`}
                    label="Your Channel"
                    icon={User}
                    active={isActive("/channel")}
                    expanded={showLabels}
                    onNavigate={onCloseMobile}
                  />
                ) : (
                  <Button
                    variant="ghost"
                    className={`h-10 w-full transition-colors ${
                      showLabels ? "justify-start px-3" : "justify-center px-0"
                    }`}
                    title={showLabels ? undefined : "Create Channel"}
                    aria-label="Create Channel"
                    onClick={() => {
                      onCloseMobile();
                      setIsDialogOpen(true);
                    }}
                  >
                    <PlusCircle
                      className={`h-5 w-5 shrink-0 ${showLabels ? "mr-3" : ""}`}
                    />
                    <span className={showLabels ? "" : "sr-only"}>
                      Create Channel
                    </span>
                  </Button>
                )}
              </div>
            </>
          )}
        </nav>
        <Channeldialogue
          isopen={isDialogOpen}
          onclose={() => setIsDialogOpen(false)}
          mode="create"
        />
      </aside>
    </div>
  );
};

export default Sidebar;
