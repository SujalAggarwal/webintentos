"use client";

import React, { useState } from "react";
import { Bug, ChevronDown } from "lucide-react";
import { FaultType, useAppStore } from "@/lib/store/app-store";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/input";

const FAULT_OPTIONS: Array<{ value: FaultType; label: string }> = [
  { value: "transient_once", label: "Transient timeout on step (recovers on retry)" },
  { value: "transient_always", label: "Persistent network outage (exhausts retries)" },
  { value: "invalid_param", label: "Missing / invalid parameter (pause & clarify)" },
  { value: "precondition_failed", label: "Precondition failed (re-plan from current state)" },
  { value: "permission_denied", label: "Permission denied (skip & escalate)" },
  { value: "postcondition_failed", label: "Postcondition mismatch (UNVERIFIED + rollback)" },
];

export function FaultInjectionToggle() {
  const faultInjection = useAppStore((s) => s.faultInjection);
  const setFaultInjection = useAppStore((s) => s.setFaultInjection);
  const resetFaultInjection = useAppStore((s) => s.resetFaultInjection);
  const [open, setOpen] = useState(false);

  const toggleQuickFault = () => {
    if (faultInjection.enabled) {
      resetFaultInjection();
    } else {
      setFaultInjection({
        enabled: true,
        targetStepIndex: faultInjection.targetStepIndex || 2,
        faultType:
          faultInjection.faultType === "none" ? "transient_once" : faultInjection.faultType,
      });
    }
  };

  return (
    <div className="relative">
      <div className="flex items-center gap-1">
        <Button
          type="button"
          size="sm"
          variant={faultInjection.enabled ? "destructive" : "outline"}
          onClick={toggleQuickFault}
          className="h-8 text-xs gap-1.5"
          title="Simulate failure on step 2 for live verification demo"
        >
          <Bug className="h-3.5 w-3.5" />
          <span className="hidden lg:inline">
            {faultInjection.enabled
              ? `Fault: Step ${faultInjection.targetStepIndex}`
              : "Fault Sim"}
          </span>
        </Button>
        <Button
          type="button"
          size="icon"
          variant="outline"
          aria-label="Configure fault injection"
          onClick={() => setOpen((o) => !o)}
          className="h-8 w-7"
        >
          <ChevronDown className="h-3.5 w-3.5" />
        </Button>
      </div>

      {open && (
        <div className="absolute right-0 mt-2 w-80 rounded-xl border border-slate-200 bg-white p-4 shadow-lg z-40 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold text-slate-900">Fault Injection Simulator</div>
            <Badge variant={faultInjection.enabled ? "destructive" : "secondary"}>
              {faultInjection.enabled ? "Active" : "Off"}
            </Badge>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-slate-600">Target Step</label>
            <Select
              value={String(faultInjection.targetStepIndex)}
              onChange={(e) =>
                setFaultInjection({ targetStepIndex: Number(e.target.value), enabled: true })
              }
              className="h-8 text-xs"
            >
              <option value="1">Step 1</option>
              <option value="2">Step 2 (Default)</option>
              <option value="3">Step 3</option>
              <option value="4">Step 4</option>
            </Select>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-slate-600">Failure Mode</label>
            <Select
              value={faultInjection.faultType === "none" ? "transient_once" : faultInjection.faultType}
              onChange={(e) =>
                setFaultInjection({
                  faultType: e.target.value as FaultType,
                  enabled: true,
                })
              }
              className="h-8 text-xs"
            >
              {FAULT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </Select>
          </div>

          <div className="flex justify-between pt-1">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                resetFaultInjection();
                setOpen(false);
              }}
            >
              Disable
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => {
                if (!faultInjection.enabled) {
                  setFaultInjection({
                    enabled: true,
                    faultType:
                      faultInjection.faultType === "none"
                        ? "transient_once"
                        : faultInjection.faultType,
                  });
                }
                setOpen(false);
              }}
            >
              Apply
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
