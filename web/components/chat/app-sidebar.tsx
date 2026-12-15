"use client";

import { PanelLeftIcon, PlusIcon, TrashIcon } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { User } from "next-auth";
import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { useSWRConfig } from "swr";
import { unstable_serialize } from "swr/infinite";
import {
  getChatHistoryPaginationKey,
  SidebarHistory,
} from "@/components/chat/sidebar-history";
import { SidebarUserNav } from "@/components/chat/sidebar-user-nav";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { useUiText } from "@/lib/ui-language";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../ui/alert-dialog";

export function AppSidebar({ user }: { user: User | undefined }) {
  const router = useRouter();
  const { open, setOpen, setOpenMobile } = useSidebar();
  const text = useUiText();
  const openedByHoverRef = useRef(false);
  const { mutate } = useSWRConfig();
  const [showDeleteAllDialog, setShowDeleteAllDialog] = useState(false);

  const closeMobile = useCallback(() => {
    setOpenMobile(false);
  }, [setOpenMobile]);

  // Hovering the collapsed logo opens the sidebar; leaving closes it again.
  const handleHoverOpen = useCallback(() => {
    if (!open) {
      openedByHoverRef.current = true;
      setOpen(true);
    }
  }, [open, setOpen]);

  const handleSidebarMouseLeave = useCallback(() => {
    if (openedByHoverRef.current) {
      openedByHoverRef.current = false;
      setOpen(false);
    }
  }, [setOpen]);

  const handleNewChat = useCallback(() => {
    setOpenMobile(false);
    router.push("/");
  }, [router, setOpenMobile]);

  const handleShowDeleteAllDialog = useCallback(() => {
    setShowDeleteAllDialog(true);
  }, []);

  const handleDeleteAll = useCallback(() => {
    setShowDeleteAllDialog(false);
    router.replace("/");
    mutate(unstable_serialize(getChatHistoryPaginationKey), [], {
      revalidate: false,
    });

    fetch(`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/api/history`, {
      method: "DELETE",
    });

    toast.success("All chats deleted");
  }, [mutate, router]);

  return (
    <>
      <Sidebar collapsible="icon" onMouseLeave={handleSidebarMouseLeave}>
        <SidebarHeader className="pb-6 pt-5">
          <SidebarMenu>
            <SidebarMenuItem className="flex flex-row items-center justify-between group-data-[collapsible=icon]:justify-center">
              <div className="group/logo relative flex items-center justify-center">
                <SidebarMenuButton
                  asChild
                  className="h-15 w-auto !px-2 items-center justify-center group-data-[collapsible=icon]:!size-12 group-data-[collapsible=icon]:!px-0"
                >
                  <Link href="/" onClick={closeMobile}>
                    <Image
                      alt="Waseda ANSWERS"
                      className="h-15 w-auto max-w-none shrink-0 dark:hidden group-data-[collapsible=icon]:w-12 group-data-[collapsible=icon]:h-12 group-data-[collapsible=icon]:object-cover group-data-[collapsible=icon]:object-left"
                      height={160}
                      priority
                      src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/images/waseda-answers-logo.png`}
                      width={659}
                    />
                    <Image
                      alt="Waseda ANSWERS"
                      className="hidden h-15 w-auto max-w-none shrink-0 dark:block group-data-[collapsible=icon]:w-12 group-data-[collapsible=icon]:h-12 group-data-[collapsible=icon]:object-cover group-data-[collapsible=icon]:object-left"
                      height={160}
                      priority
                      src={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/images/waseda-answers-logo-dark.png`}
                      width={659}
                    />
                  </Link>
                </SidebarMenuButton>
                <SidebarMenuButton
                  aria-label="Open sidebar"
                  className="pointer-events-none absolute inset-0 size-8 opacity-0 group-data-[collapsible=icon]:!size-12 group-data-[collapsible=icon]:pointer-events-auto"
                  onClick={handleHoverOpen}
                  onMouseEnter={handleHoverOpen}
                >
                  <PanelLeftIcon className="size-4" />
                </SidebarMenuButton>
              </div>
              <div className="shrink-0 group-data-[collapsible=icon]:hidden">
                <SidebarTrigger className="text-sidebar-foreground/60 transition-colors duration-150 hover:text-sidebar-foreground" />
              </div>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarHeader>
        <SidebarContent>
          <SidebarGroup className="pt-1">
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    className="h-10 justify-center rounded-xl group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:!size-10 group-data-[collapsible=icon]:!rounded-full !bg-primary text-[14px] !text-primary-foreground shadow-md transition-opacity duration-150 hover:opacity-90 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:!p-0"
                    onClick={handleNewChat}
                    tooltip="New Chat"
                  >
                    <PlusIcon className="!size-5" />
                    <span className="font-medium group-data-[collapsible=icon]:hidden">
                      {text.newChat}
                    </span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
                {user ? (
                  <SidebarMenuItem>
                    <SidebarMenuButton
                      className="mt-4 h-10 justify-center rounded-xl group-data-[collapsible=icon]:mx-auto 
                      group-data-[collapsible=icon]:!size-11 group-data-[collapsible=icon]:!rounded-full border-2 border-primary/80 bg-card !text-primary transition-colors duration-150 hover:!bg-primary/5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:!p-0 group-data-[collapsible=icon]:border-0"
                      onClick={handleShowDeleteAllDialog}
                      tooltip="Delete All Chats"
                    >
                      <TrashIcon className="!size-5" />
                      <span className="text-[14px] font-medium group-data-[collapsible=icon]:hidden">
                        {text.deleteAll}
                      </span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ) : null}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
          <SidebarHistory user={user} />
        </SidebarContent>
        <SidebarFooter className="border-t border-sidebar-border pt-2 pb-3">
          {user ? <SidebarUserNav user={user} /> : null}
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>

      <AlertDialog
        onOpenChange={setShowDeleteAllDialog}
        open={showDeleteAllDialog}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete all chats?</AlertDialogTitle>
            <AlertDialogDescription>
              All your chats will be permanently deleted from our servers. You
              won't be able to undo this action.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDeleteAll}>
              Yes, delete all chats
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
