"use client";

import type { ReactNode } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import { cn } from "cn";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side: "left" | "right";
  title: string; // read by screen readers, the visible heading is up to the content
  children: ReactNode;
  className?: string;
};

// Slide-over panel for small screens. Base UI handles focus trapping, Escape and scroll lock.
export function Drawer({ open, onOpenChange, side, title, children, className }: Props) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-40 bg-primary/35 transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
        <Dialog.Popup
          className={cn(
            "fixed inset-y-0 z-50 flex w-[min(90vw,360px)] flex-col bg-surface shadow-[0_0_40px_-12px_rgb(40_60_49/0.45)] outline-none",
            "transition-transform duration-300 ease-[cubic-bezier(0.16,1,0.3,1)]",
            side === "left"
              ? "left-0 border-r data-[ending-style]:-translate-x-full data-[starting-style]:-translate-x-full"
              : "right-0 border-l data-[ending-style]:translate-x-full data-[starting-style]:translate-x-full",
            className,
          )}
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          {children}
          <Dialog.Close
            aria-label={`Close ${title.toLowerCase()}`}
            className="absolute right-3 top-3.5 flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-sage-100 hover:text-foreground"
          >
            <X className="size-4" />
          </Dialog.Close>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
