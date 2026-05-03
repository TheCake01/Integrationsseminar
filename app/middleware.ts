import { NextRequest, NextResponse } from "next/server";

const protectedRoutes = ["/angebot"];

export function middleware(req: NextRequest) {
  const { nextUrl } = req;
  const token = req.cookies.get("auth_token")?.value;
  const isLoggedIn = !!token;

  const isProtected = protectedRoutes.some((route) =>
    nextUrl.pathname.startsWith(route)
  );

  if (isProtected && !isLoggedIn) {
    return NextResponse.redirect(new URL("/login", nextUrl));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
