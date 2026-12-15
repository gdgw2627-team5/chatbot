"use client";

import { CheckIcon, GlobeIcon } from "lucide-react";
import { useCallback } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  setUiLanguage,
  UI_LANGUAGE_BADGE,
  UI_LANGUAGE_OPTIONS,
  type UiLanguage,
  useUiLanguage,
  useUiText,
} from "@/lib/ui-language";
import { cn } from "@/lib/utils";

/** Small globe button next to the send button. Picks the language of the
 *  screen text and of the answers. */
export function LanguageButton() {
  const picked = useUiLanguage();
  const text = useUiText();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          aria-label={text.languageTooltip}
          className="flex h-9 items-center gap-1 rounded-full border border-border bg-card px-2.5 text-[12px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary"
          data-testid="language-button"
          title={text.languageTooltip}
          type="button"
        >
          <GlobeIcon className="size-4" />
          <span>{UI_LANGUAGE_BADGE[picked]}</span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-36" side="top">
        {UI_LANGUAGE_OPTIONS.map((option) => (
          <LanguageItem
            isPicked={option.value === picked}
            key={option.value}
            label={option.label}
            value={option.value}
          />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function LanguageItem({
  isPicked,
  label,
  value,
}: {
  isPicked: boolean;
  label: string;
  value: UiLanguage;
}) {
  const handleSelect = useCallback(() => setUiLanguage(value), [value]);
  return (
    <DropdownMenuItem
      className={cn("justify-between", isPicked && "font-medium text-primary")}
      onSelect={handleSelect}
    >
      {label}
      {isPicked ? <CheckIcon className="size-4" /> : null}
    </DropdownMenuItem>
  );
}
