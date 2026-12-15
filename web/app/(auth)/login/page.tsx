import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { signIn } from "../auth";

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
        <Button className="w-full cursor-pointer" type="submit">
          Sign in with Google
        </Button>
      </form>
    </>
  );
}
