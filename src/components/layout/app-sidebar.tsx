"use client"

import { ActivityIcon, ChevronsUpDownIcon, FileCheckIcon, FileTextIcon, LogOutIcon, PlusIcon, SettingsIcon } from "lucide-react"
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
import type { Profile } from "@/lib/types"

/** The shadcn dashboard-01 sidebar, with this app's pages. */
export function AppSidebar({ me, waiting }: { me: Profile; waiting: number }) {
  const path = usePathname()
  const { setOpenMobile, isMobile } = useSidebar()
  useEffect(() => setOpenMobile(false), [path, setOpenMobile])
  useEffect(() => keepFor(me.id), [me.id])

  const items = [
    { title: "Proposals", href: "/proposals", icon: FileTextIcon, active: path.startsWith("/proposals") && path !== "/proposals/new", badge: waiting },
    { title: "Activity", href: "/activity", icon: ActivityIcon, active: path === "/activity" },
    ...(me.role === "approver" ? [{ title: "Settings", href: "/settings", icon: SettingsIcon, active: path === "/settings" }] : []),
  ] as { title: string; href: string; icon: typeof FileTextIcon; active: boolean; badge?: number }[]

  const initials = me.full_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()
  const role = me.role === "approver" ? "Approver" : "Salesperson"

  return (
    <Sidebar collapsible="icon" variant="inset">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton asChild tooltip="Koya Proposals">
              <Link href="/proposals"><FileCheckIcon /><span className="text-base font-semibold">Koya Proposals</span></Link>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent className="flex flex-col gap-2">
            {me.role === "salesperson" && (
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton asChild tooltip="New proposal"
                    className="bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground">
                    <Link href="/proposals/new"><PlusIcon /><span>New proposal</span></Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              </SidebarMenu>
            )}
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
                    <span className="text-muted-foreground truncate text-xs">{role}</span>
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
                <DropdownMenuItem onSelect={() => { forgetAll(); (document.getElementById("sign-out") as HTMLFormElement).submit() }}><LogOutIcon />Sign out</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
