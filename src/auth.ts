import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { isAllowedEmail, isAllowedGoogleProfile } from "@/lib/authorization";

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [Google],
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  pages: { signIn: "/login", error: "/login" },
  callbacks: {
    signIn({ account, profile }) {
      return account?.provider === "google" && isAllowedGoogleProfile(profile);
    },
    jwt({ token }) {
      return isAllowedEmail(token.email) ? token : null;
    },
  },
});
