import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { isAllowedEmail } from "@/lib/allowed-emails";

export const { handlers, signIn, signOut, auth } = NextAuth({
  trustHost: true,
  session: { strategy: "jwt" },
  providers: [Google],
  pages: { signIn: "/signin" },
  callbacks: {
    // Restrict sign-in to the household allowlist; anyone else is denied.
    signIn({ user }) {
      return isAllowedEmail(user.email);
    },
    // Used by proxy.ts (Next 16 middleware) to gate routes. Checks the allowlist
    // again, so removing an account ends the sessions it already has.
    authorized({ auth }) {
      return isAllowedEmail(auth?.user?.email);
    },
  },
});
