import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BookOpen,
  CircleHelp,
  Compass,
  FlaskConical,
  Gamepad2,
  HardDrive,
  LayoutDashboard,
  LogOut,
  Plus,
  Search,
  Server as ServerIcon,
  Settings,
  Users,
} from "@/components/icons";

import { CommandMenu } from "@/components/command-menu";
import { Logo, LogoMark } from "@/components/logo";
import { PixelAvatar } from "@/components/pixel-art";
import { Tip } from "@/components/tip";
import { WorldBackdrop } from "@/components/world-backdrop";
import { TourProvider, useTour } from "@/components/tour";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { LIVE, api } from "@/lib/api/client";
import type { User } from "@/lib/api/types";

const NAV = [
  { to: "/dashboard", label: "Dashboard", icon: LayoutDashboard, roles: ["admin", "operator", "user"] },
  { to: "/servers", label: "Servers", icon: ServerIcon, roles: ["admin", "operator", "user"] },
  { to: "/players", label: "Player Management", icon: Gamepad2, roles: ["admin", "operator", "user"] },
  { to: "/nodes", label: "Nodes", icon: HardDrive, roles: ["admin"] },
  { to: "/users", label: "Users", icon: Users, roles: ["admin"] },
  { to: "/activity", label: "Activity", icon: Activity, roles: ["admin", "operator"] },
  { to: "/guide", label: "Guide", icon: BookOpen, roles: ["admin", "operator", "user"] },
  { to: "/settings", label: "Settings", icon: Settings, roles: ["admin", "operator", "user"] },
] as const;

export function AppShell({ user, children }: { user: User; children: ReactNode }) {
  return (
    <TourProvider role={user.role}>
      <Shell user={user}>{children}</Shell>
    </TourProvider>
  );
}

function Shell({ user, children }: { user: User; children: ReactNode }) {
  const { pathname } = useLocation();
  const tour = useTour();
  const [searchOpen, setSearchOpen] = useState(false);
  const pages = NAV.filter((n) => (n.roles as readonly string[]).includes(user.role));
  const canCreate = user.role !== "user";
  const navigate = useNavigate();
  const qc = useQueryClient();

  const signOut = async () => {
    await api.post("/auth/logout").catch(() => undefined);
    qc.clear();
    await navigate({ to: "/login" });
  };

  return (
    <SidebarProvider className="isolate">
      <WorldBackdrop panel />
      <CloseMobileMenuOnNavigation />
      <Sidebar collapsible="icon" variant="floating">
        <SidebarHeader className="h-16 justify-center border-b border-sidebar-border/80 px-4 group-data-[collapsible=icon]:px-2">
          <Link to="/dashboard" className="flex items-center group-data-[collapsible=icon]:justify-center">
            <Logo className="group-data-[collapsible=icon]:hidden" />
            <LogoMark className="hidden size-8 group-data-[collapsible=icon]:block" />
          </Link>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup data-tour="nav" className="p-2.5 group-data-[collapsible=icon]:p-2">
            <SidebarGroupLabel className="px-3 text-[11px] uppercase tracking-wider text-sidebar-foreground/55">Manage</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu className="gap-1">
                {pages.map((item) => (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton
                      asChild
                      tooltip={item.label}
                      isActive={pathname.startsWith(item.to)}
                      className="group/nav relative h-10 px-3.5 transition-[background-color,color,box-shadow] duration-200 before:absolute before:top-1/2 before:left-1.5 before:h-0 before:w-0.5 before:-translate-y-1/2 before:rounded-full before:bg-primary before:transition-[height] before:duration-300 data-[active=true]:bg-primary/14 data-[active=true]:text-foreground data-[active=true]:shadow-[inset_0_0_0_1px_color-mix(in_oklab,var(--primary)_26%,transparent)] data-[active=true]:before:h-4 group-data-[collapsible=icon]:before:hidden"
                    >
                      <Link to={item.to}>
                        <item.icon className="transition-colors duration-200 group-data-[active=true]/nav:text-primary" />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter className="border-t border-sidebar-border/80 p-2.5 group-data-[collapsible=icon]:p-2">
          <SidebarMenu>
            <SidebarMenuItem>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <SidebarMenuButton
                    size="lg"
                    tooltip={user.username}
                    className="rounded-lg bg-surface/70 px-2.5 ring-1 ring-sidebar-border/70 hover:bg-sidebar-accent group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:bg-transparent group-data-[collapsible=icon]:ring-0 [&>svg]:size-8"
                  >
                    <PixelAvatar name={user.username} />
                    <span className="grid min-w-0 text-left leading-tight group-data-[collapsible=icon]:hidden">
                      <span className="truncate text-sm font-medium">{user.username}</span>
                      <span className="truncate text-xs text-muted-foreground capitalize">{user.role}</span>
                    </span>
                  </SidebarMenuButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="start" className="w-56">
                  <DropdownMenuLabel className="truncate font-normal text-muted-foreground">
                    {user.email}
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem asChild>
                    <Link to="/settings">
                      <Settings /> Account settings
                    </Link>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void signOut()}>
                    <LogOut /> Sign out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset className="min-w-0">
        <header className="pointer-events-none sticky top-0 z-20 md:static">
          <div className="mx-auto flex w-full max-w-[1400px] items-center gap-2 px-4 pt-3 *:pointer-events-auto sm:px-6 lg:px-8">
          <Tip label="Show or hide the menu" side="bottom">
            <SidebarTrigger className="float-chip size-9 text-muted-foreground" />
          </Tip>
          {!LIVE ? (
            <Tip label="Sample data. Install MinePanel on your VPS to manage real servers." side="bottom">
              <span tabIndex={0} className="float-chip flex h-9 items-center gap-1.5 border-warning/30 px-2.5 text-xs font-medium whitespace-nowrap text-warning">
                <FlaskConical className="size-3.5 shrink-0" />
                Demo<span className="max-[420px]:hidden"> · sample data</span>
              </span>
            </Tip>
          ) : null}
          <Tip label="Search servers and pages" side="bottom">
          <button
            type="button"
            data-tour="search"
            onClick={() => setSearchOpen(true)}
            aria-label="Search"
            className="float-chip ml-auto flex h-9 items-center gap-2 px-2.5 text-xs text-muted-foreground transition-colors duration-200 hover:border-input hover:text-foreground sm:w-56"
          >
            <Search className="size-4 shrink-0" />
            <span className="hidden flex-1 text-left sm:block">Search…</span>
            <kbd className="hidden rounded border bg-surface px-1.5 py-0.5 font-mono text-[10px] sm:block">Ctrl K</kbd>
          </button>
          </Tip>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Help" tip="Help and guided tour" data-tour="help" className="float-chip size-9 text-muted-foreground">
                <CircleHelp />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onSelect={() => tour.start()}>
                <Compass /> Take the tour
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <Link to="/guide">
                  <BookOpen /> Getting-started guide
                </Link>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {canCreate && !["/dashboard", "/servers", "/servers/new"].includes(pathname.replace(/\/$/, "")) ? (
            <Button asChild className="enter-pop h-9">
              <Link to="/servers/new">
                <Plus /> Create server
              </Link>
            </Button>
          ) : null}
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 pt-4 pb-8 sm:px-6 lg:px-8">
          <div data-testid="panel-content">
            {children}
          </div>
        </main>
        <CommandMenu open={searchOpen} onOpenChange={setSearchOpen} pages={pages.map((p) => ({ to: p.to, label: p.label, icon: p.icon }))} canCreate={canCreate} />
      </SidebarInset>
    </SidebarProvider>
  );
}

function CloseMobileMenuOnNavigation() {
  const { pathname } = useLocation();
  const { setOpenMobile } = useSidebar();
  useEffect(() => { setOpenMobile(false); }, [pathname, setOpenMobile]);
  return null;
}
