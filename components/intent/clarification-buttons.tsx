"use client";

import React from "react";
import { HelpCircle, Sparkles } from "lucide-react";
import { ClarificationRequest, QuickReplyOption } from "@/lib/intent/schema";
import { Button } from "@/components/ui/button";

interface ClarificationQuickRepliesProps {
  clarification: ClarificationRequest;
  onSelect: (option: QuickReplyOption) => void;
  disabled?: boolean;
}

export function ClarificationQuickReplies({
  clarification,
  onSelect,
  disabled = false,
}: ClarificationQuickRepliesProps) {
  if (!clarification.needed) return null;

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 space-y-3">
      <div className="flex items-start gap-2.5">
        <HelpCircle className="h-4 w-4 text-amber-700 mt-0.5 shrink-0" />
        <div className="space-y-1">
          <div className="text-sm font-medium text-amber-950">{clarification.prompt}</div>
          <div className="text-xs text-amber-800">
            Missing: {clarification.missingFields.join(", ")} — select an option to continue:
          </div>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {clarification.options.map((opt) => (
          <Button
            key={opt.id}
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={() => onSelect(opt)}
            className="bg-white border-amber-300 text-slate-900 hover:bg-amber-100/70"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-600" />
            {opt.label}
          </Button>
        ))}
      </div>
    </div>
  );
}
