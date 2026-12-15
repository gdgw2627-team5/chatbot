import { type NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { isDevelopmentEnvironment, isStudentEmail } from "./lib/constants";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith("/ping")) {
    return new Response("pong", { status: 200 });
  }

  if (pathname.startsWith("/api/auth")) {
    return NextResponse.next();
  }

  const token = await getToken({
    req: request,
    secret: process.env.AUTH_SECRET,
    secureCookie: !isDevelopmentEnvironment,
  });

  const isSignedIn = isStudentEmail(token?.email ?? "");

  const baseUrl = process.env.NEXT_PUBLIC_BASE_PATH ?? "";
  const redirectTo = (path: string) =>
    NextResponse.redirect(new URL(`${baseUrl}${path}`, request.url));

  if (isSignedIn) {
    return pathname === "/login" ? redirectTo("/") : NextResponse.next();
  }

  if (pathname === "/login") {
    return NextResponse.next();
  }

  if (pathname.startsWith("/api/")) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }

  return redirectTo("/login");
}

export const config = {
  matcher: [
    "/",
    "/chat/:id",
    "/api/:path*",
    "/login",

    "/((?!_next/static|_next/image|images/|favicon.ico|sitemap.xml|robots.txt).*)",
  ],
};
