"use client"

import { ActivityIcon, ChevronsUpDownIcon, ContactRoundIcon, FileCheckIcon, FileSignatureIcon, LogOutIcon, PanelsTopLeftIcon, SettingsIcon, UsersIcon, WorkflowIcon } from "lucide-react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import { useEffect } from "react"
import { forgetAll, keepFor } from "@/components/unsaved"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarMenu, SidebarMenuBadge,
  SidebarMenuButton, SidebarMenuItem, useSidebar,
} from "@/components/ui/sidebar"
import { can } from "@/lib/permissions"
import type { Me } from "@/lib/types"
import { watchTheme } from "./theme"
import { ThemeSwitch } from "./theme-switch"

/** The shadcn dashboard-01 sidebar, with this app's pages. */
export function AppSidebar({ me, waiting }: { me: Me; waiting: number }) {
  const path = usePathname()
  const { setOpenMobile, isMobile } = useSidebar()
  useEffect(() => setOpenMobile(false), [path, setOpenMobile])
  useEffect(() => keepFor(me.id), [me.id])
  useEffect(watchTheme, [])

  const items = [
    { title: "Dashboard", href: "/dashboard", icon: PanelsTopLeftIcon, active: path === "/dashboard" },
    { title: "Proposals", href: "/proposals", icon: FileSignatureIcon, active: path.startsWith("/proposals"), badge: waiting },
    { title: "Clients", href: "/clients", icon: ContactRoundIcon, active: path === "/clients" },
    ...(can(me, "see_team") ? [{ title: "Team", href: "/team", icon: UsersIcon, active: path === "/team" }] : []),
    ...(can(me, "set_approval_flow") ? [{ title: "Approval flow", href: "/approval-flow", icon: WorkflowIcon, active: path === "/approval-flow" }] : []),
    { title: "Activity", href: "/activity", icon: ActivityIcon, active: path === "/activity" },
  ] as { title: string; href: string; icon: typeof ActivityIcon; active: boolean; badge?: number }[]

  const initials = me.full_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()

  return (
    <Sidebar collapsible="icon" variant="inset">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            {/* The name of the app, not a page in the menu: it links home, but does not light up like the pages do. */}
            <SidebarMenuButton asChild tooltip="Koya Proposals" className="hover:bg-transparent hover:text-sidebar-foreground active:bg-transparent active:text-sidebar-foreground">
              <Link href="/dashboard"><FileCheckIcon /><span className="text-base font-semibold">Koya Proposals</span></Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              {items.map((item) => (
                <SidebarMenuItem key={item.href}>
                  <SidebarMenuButton asChild isActive={item.active} tooltip={item.badge ? `${item.title}: ${item.badge} waiting for you` : item.title}>
                    <Link href={item.href} aria-current={item.active ? "page" : undefined}><item.icon /><span>{item.title}</span></Link>
                  </SidebarMenuButton>
                  {item.badge ? <SidebarMenuBadge aria-label={`${item.badge} waiting for you`}>{item.badge}</SidebarMenuBadge> : null}
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <form id="sign-out" action="/sign-out" method="post" hidden />
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" aria-label="Account menu">
                  <Avatar className="size-8 rounded-lg"><AvatarFallback className="rounded-lg">{initials}</AvatarFallback></Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">{me.full_name}</span>
                    <span className="text-muted-foreground truncate text-xs">{me.role}</span>
                  </div>
                  <ChevronsUpDownIcon className="ml-auto size-4" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="min-w-56" side={isMobile ? "bottom" : "right"} align="end">
                <DropdownMenuLabel className="font-normal">
                  <div className="truncate text-sm font-medium">{me.full_name}</div>
                  <div className="text-muted-foreground truncate text-xs">{me.email}</div>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <ThemeSwitch />
                <DropdownMenuSeparator />
                <DropdownMenuItem asChild><Link href="/settings"><SettingsIcon />My settings</Link></DropdownMenuItem>
                <DropdownMenuItem onSelect={() => { forgetAll(); (document.getElementById("sign-out") as HTMLFormElement).submit() }}><LogOutIcon />Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
