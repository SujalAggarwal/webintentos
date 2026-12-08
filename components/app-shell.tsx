"use client";

import React, { Suspense, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  GitCompareArrows,
  CreditCard,
  FileBarChart2,
  ShieldCheck,
  UserCog,
  Layers,
  Command,
  PanelRightOpen,
} from "lucide-react";
import { useAppStore } from "@/lib/store/app-store";
import { DEMO_USERS, Role } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";
import { FaultInjectionToggle } from "@/components/intent/fault-injection-toggle";
import { IntentWorkspace } from "@/components/intent/intent-workspace";

const NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/products", label: "Products", icon: Package },
  { href: "/compare", label: "Compare", icon: GitCompareArrows },
  { href: "/payments", label: "Payments", icon: CreditCard },
  { href: "/reports", label: "Reports", icon: FileBarChart2 },
  { href: "/audit", label: "Audit Trail", icon: ShieldCheck },
];

const ROLE_DESCRIPTIONS: Record<Role, string> = {
  viewer: "Read-only catalog, payments & logs",
  analyst: "Can generate reports & retry payments",
  admin: "Full access incl. refunds & fraud overrides",
};

const ROLE_BADGE_VARIANT: Record<Role, "secondary" | "info" | "success"> = {
  viewer: "secondary",
  analyst: "info",
  admin: "success",
};

function SidebarNav({ selectedCount }: { selectedCount: number }) {
  const pathname = usePathname();
  return (
    <nav className="flex-1 p-3 space-y-1">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active =
          item.href === "/"
            ? pathname === "/"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);

        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "flex items-center justify-between rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              active
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            )}
          >
            <span className="flex items-center gap-2.5">
              <Icon className="h-4 w-4" />
              {item.label}
            </span>
            {item.href === "/compare" && selectedCount > 0 && (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5 text-[11px] font-semibold",
                  active ? "bg-white text-slate-900" : "bg-slate-200 text-slate-800"
                )}
              >
                {selectedCount}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function MobileNav() {
  const pathname = usePathname();
  return (
    <div className="flex md:hidden items-center gap-1">
      {NAV_ITEMS.map((item) => {
        const active =
          item.href === "/"
            ? pathname === "/"
            : pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              "px-2.5 py-1 rounded-md text-xs font-medium whitespace-nowrap",
              active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </div>
  );
}

function RouterStoreSync() {
  const pathname = usePathname();
  const router = useRouter();
  const pendingNavigation = useAppStore((s) => s.pendingNavigation);
  const setCurrentRoute = useAppStore((s) => s.setCurrentRoute);
  const clearPendingNavigation = useAppStore((s) => s.clearPendingNavigation);

  useEffect(() => {
    setCurrentRoute(pathname);
  }, [pathname, setCurrentRoute]);

  useEffect(() => {
    if (pendingNavigation && pendingNavigation !== pathname) {
      router.push(pendingNavigation);
      clearPendingNavigation();
    } else if (pendingNavigation === pathname) {
      clearPendingNavigation();
    }
  }, [pendingNavigation, pathname, router, clearPendingNavigation]);

  return null;
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const role = useAppStore((s) => s.role);
  const setRole = useAppStore((s) => s.setRole);
  const selectedProductIds = useAppStore((s) => s.selectedProductIds);
  const setCommandBarOpen = useAppStore((s) => s.setCommandBarOpen);
  const workflowDrawerOpen = useAppStore((s) => s.workflowDrawerOpen);
  const setWorkflowDrawerOpen = useAppStore((s) => s.setWorkflowDrawerOpen);
  const agentChangedKeys = useAppStore((s) => s.agentChangedKeys);
  const activeUser = DEMO_USERS[role];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      <Suspense fallback={null}>
        <RouterStoreSync />
      </Suspense>
      <IntentWorkspace />
      {/* Sidebar */}
      <aside className="w-64 shrink-0 border-r border-slate-200 bg-white hidden md:flex flex-col">
        <div className="h-16 px-5 flex items-center gap-2.5 border-b border-slate-200">
          <div className="h-8 w-8 rounded-lg bg-slate-900 text-white flex items-center justify-center shadow-xs">
            <Layers className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-slate-900">
              WebIntentOS
            </div>
            <div className="text-[11px] text-slate-500">Operations Console</div>
          </div>
        </div>

        <Suspense fallback={<div className="flex-1 p-3" />}>
          <SidebarNav selectedCount={selectedProductIds.length} />
        </Suspense>

        <div className="p-4 border-t border-slate-200 bg-slate-50/70">
          <div className="text-xs font-medium text-slate-500 mb-1">Active Identity</div>
          <div className="text-sm font-semibold text-slate-900">{activeUser.name}</div>
          <div className="text-xs text-slate-500 truncate">{activeUser.email}</div>
          <div className="mt-2 flex items-center gap-2">
            <Badge variant={ROLE_BADGE_VARIANT[role]} className="uppercase tracking-wider text-[10px]">
              {role}
            </Badge>
            <span className="text-[11px] text-slate-500">{activeUser.department}</span>
          </div>
        </div>
      </aside>

      {/* Main Content Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 border-b border-slate-200 bg-white px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 overflow-x-auto">
            <div className="flex md:hidden items-center gap-2 mr-2">
              <div className="h-7 w-7 rounded-md bg-slate-900 text-white flex items-center justify-center">
                <Layers className="h-3.5 w-3.5" />
              </div>
              <span className="font-semibold text-sm">WebIntentOS</span>
            </div>
            <Suspense fallback={null}>
              <MobileNav />
            </Suspense>
            <div className="hidden lg:flex items-center gap-2 text-xs text-slate-500 min-w-0">
              <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500 shrink-0" />
              <span className="whitespace-nowrap">Intent-Native OS</span>
              <span className="text-slate-300">|</span>
              <span className="truncate">{ROLE_DESCRIPTIONS[role]}</span>
            </div>
          </div>

          {/* Command Bar Trigger, Workflow Drawer, Fault Injection & Role Switcher */}
          <div className="flex items-center gap-2 shrink-0">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setCommandBarOpen(true)}
              className="h-8 text-xs gap-2 bg-slate-50 border-slate-300 text-slate-700"
            >
              <Command className="h-3.5 w-3.5 text-indigo-600" />
              <span className="hidden sm:inline">Run Goal</span>
              <kbd className="hidden md:inline rounded bg-white border border-slate-200 px-1.5 py-0.5 text-[10px] font-mono text-slate-500">
                Ctrl+K
              </kbd>
            </Button>
            <Button
              type="button"
              variant={workflowDrawerOpen ? "default" : "outline"}
              size="sm"
              onClick={() => setWorkflowDrawerOpen(!workflowDrawerOpen)}
              className="h-8 text-xs gap-1.5"
            >
              <PanelRightOpen className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Workflow</span>
            </Button>
            <FaultInjectionToggle />
            <div className="hidden xl:flex items-center gap-1.5 text-xs text-slate-500">
              <UserCog className="h-4 w-4 text-slate-400" />
              <span>Demo Role:</span>
            </div>
            <Select
              aria-label="Demo Role Switcher"
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="w-36 h-8 text-xs font-medium bg-slate-50"
            >
              <option value="viewer">Viewer (Maya)</option>
              <option value="analyst">Analyst (Alex)</option>
              <option value="admin">Admin (Jordan)</option>
            </Select>
          </div>
        </header>

        {/* Page Body */}
        <main
          className={cn(
            "flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto transition-all",
            agentChangedKeys.includes("navigation") &&
              "ring-2 ring-indigo-400/60 ring-inset rounded-xl"
          )}
        >
          {children}
        </main>
      </div>
    </div>
  );
}
