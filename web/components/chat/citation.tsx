"use client";

import type { SourceUrlUIPart } from "ai";
import { type ComponentProps, createContext, useContext } from "react";
import { withoutRelatedPages } from "@/lib/ai/answer-labels";
import { cn } from "@/lib/utils";
import { Badge } from "../ui/badge";
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "../ui/hover-card";

// The pages found for a message, so that its links can become pills.
export const CitationSourcesContext = createContext<SourceUrlUIPart[]>([]);

const LINK_URL = /\]\(([^)\s]+)/g;
// A citation without its URL, or one that is still being written.
const UNFINISHED_CITATION = /\s*\[source(?:\]?$|\](?!\()|\]\([^)]*$)/g;

// Models sometimes drop a trailing slash.
function comparableUrl(url: string): string {
  try {
    const { href } = new URL(url);
    return href.split("#")[0].replace(/\/$/, "");
  } catch {
    return url;
  }
}

function siteName(url: string): string {
  return new URL(url).hostname.replace(/^www\./, "");
}

export function removeUnfinishedCitations(text: string): string {
  return text.replace(UNFINISHED_CITATION, "");
}

// The pages the answer is based on, so not those it only lists as related.
export function findCitedSources(
  text: string,
  sources: SourceUrlUIPart[]
): SourceUrlUIPart[] {
  const cited = new Set(
    Array.from(withoutRelatedPages(text).matchAll(LINK_URL), ([, url]) =>
      comparableUrl(url)
    )
  );
  return sources.filter((source) => cited.has(comparableUrl(source.url)));
}

// Shows a link to one of the message's sources as a pill, whatever its text is.
function AnswerLink({ children, className, href = "" }: ComponentProps<"a">) {
  const sources = useContext(CitationSourcesContext);
  const source = sources.find(
    ({ url }) => comparableUrl(url) === comparableUrl(href)
  );

  if (!source) {
    return (
      <a
        className={cn(
          "wrap-anywhere font-medium text-primary underline",
          className
        )}
        href={href}
        rel="noreferrer"
        target="_blank"
      >
        {children}
      </a>
    );
  }

  const site = siteName(source.url);
  return (
    <HoverCard closeDelay={100} openDelay={200}>
      <HoverCardTrigger asChild>
        <Badge
          asChild
          className="relative -top-[2px] mx-0.5 h-4 px-1.5 py-1 align-middle font-normal text-[10.5px] text-muted-foreground no-underline transition-none hover:text-foreground"
          variant="secondary"
        >
          <a
            aria-label={`${source.title ?? site} (${site})`}
            data-testid="citation"
            href={source.url}
            rel="noreferrer"
            target="_blank"
          >
            {site}
          </a>
        </Badge>
      </HoverCardTrigger>
      <HoverCardContent className="space-y-1">
        <p className="font-medium">{source.title ?? site}</p>
        <p className="wrap-anywhere text-muted-foreground text-xs">
          {source.url}
        </p>
      </HoverCardContent>
    </HoverCard>
  );
}

export const answerComponents = { a: AnswerLink };
