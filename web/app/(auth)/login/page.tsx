import { Google_Sans } from "next/font/google";
import Image from "next/image";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { signIn } from "../auth";

const googleSans = Google_Sans({
  adjustFontFallback: false,
  subsets: ["latin"],
  weight: "500",
});

async function signInWithGoogle() {
  "use server";
  await signIn("google", { redirectTo: "/" });
}

async function SignInError({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;

  let message: string | null = null;
  if (error === "AccessDenied") {
    message =
      "Please sign in with your Waseda student Google account, such as one ending in @akane.waseda.jp.";
  } else if (error) {
    message = "Sign-in failed. Please try again.";
  }

  if (message === null) {
    return null;
  }
  return <p className="text-sm text-destructive pb-4">{message}</p>;
}

export default function Page({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  return (
    <>
      <h1 className="text-3xl font-semibold tracking-tight">
        Sign in to Waseda Answers
      </h1>
      <p className="text-sm text-muted-foreground pb-8">
        You need a Waseda student Google account to continue.
      </p>
      <Suspense fallback={null}>
        <SignInError searchParams={searchParams} />
      </Suspense>
      <form action={signInWithGoogle}>
        <Button
          className={`${googleSans.className} h-10 w-full cursor-pointer gap-2.5 rounded-[4px] border-[#8E918F] bg-[#131314] px-3 text-sm leading-5 font-medium text-[#E3E3E3] hover:bg-[#131314]/90 dark:border-transparent dark:bg-[#F2F2F2] dark:text-[#1F1F1F] dark:hover:bg-[#F2F2F2]/90`}
          type="submit"
        >
          <Image alt="" height={20} src="/images/google-g.svg" width={20} />
          Continue with Google
        </Button>
      </form>
    </>
  );
}
