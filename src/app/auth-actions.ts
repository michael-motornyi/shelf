"use server";

import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { signIn, signOut } from "@/auth";
import { isAuthConfigured, isAuthEnabled } from "@/lib/authorization";

export async function logIn() {
  if (!isAuthEnabled()) redirect("/");
  if (!isAuthConfigured()) redirect("/login?error=Configuration");
  try {
    await signIn("google", { redirectTo: "/" });
  } catch (error) {
    if (!(error instanceof AuthError)) throw error;
    console.error("Google sign-in failed:", error.type);
    redirect("/login?error=SignIn");
  }
}

export async function logOut() {
  if (!isAuthEnabled()) redirect("/");
  await signOut({ redirectTo: "/login" });
}
