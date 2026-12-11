import crypto from "crypto";
import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";

export const isLocalSingleUserMode = () =>
  process.env.LOCAL_SINGLE_USER_MODE === "true";

const getAllowedEmail = () =>
  (process.env.ALLOWED_USER_EMAIL || "").trim().toLowerCase();

function verifyVaultPassword(provided: string, expected: string): boolean {
  if (!provided || !expected) return false;
  const hashA = crypto.createHash("sha256").update(provided, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(expected, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

const providers = [];

if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  providers.push(
    Google({
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    })
  );
}

// Single-user vault password credentials provider (restricted strictly to ALLOWED_USER_EMAIL)
providers.push(
  Credentials({
    id: "vault-password",
    name: "Vault Passcode",
    credentials: {
      email: { label: "Email", type: "email" },
      password: { label: "Vault Password", type: "password" },
    },
    async authorize(credentials) {
      const allowedEmail = getAllowedEmail();
      const expectedPassword = (process.env.APP_ACCESS_PASSWORD || "").trim();
      if (!allowedEmail || !expectedPassword) return null;

      const email = String(credentials?.email || "").trim().toLowerCase();
      const password = String(credentials?.password || "").trim();

      if (email !== allowedEmail) return null;
      if (!verifyVaultPassword(password, expectedPassword)) return null;

      return {
        id: "owner",
        email: allowedEmail,
        name: "FinPulse Owner",
      };
    },
  })
);

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers,
  session: { strategy: "jwt" },
  secret: process.env.AUTH_SECRET || "finpulse-dev-auth-secret",
  trustHost: true,
  callbacks: {
    async signIn({ user }) {
      if (isLocalSingleUserMode()) return true;
      const allowedEmail = getAllowedEmail();
      if (!allowedEmail) return false;
      return (user.email || "").trim().toLowerCase() === allowedEmail;
    },
    async jwt({ token, user }) {
      if (user?.email) {
        token.email = user.email.toLowerCase();
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.email) {
        session.user.email = String(token.email);
      }
      return session;
    },
    async redirect({ url, baseUrl }) {
      const configuredOrigin =
        process.env.AUTH_URL ||
        process.env.NEXTAUTH_URL ||
        (process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
          : process.env.VERCEL_URL
          ? `https://${process.env.VERCEL_URL}`
          : baseUrl);

      // Prefer the active request baseUrl if it is a trusted non-localhost production host
      const origin =
        baseUrl && !baseUrl.includes("localhost") && !baseUrl.includes("127.0.0.1")
          ? baseUrl
          : configuredOrigin;

      if (url.startsWith("/")) {
        return `${origin.replace(/\/$/, "")}${url}`;
      }
      try {
        const parsed = new URL(url);
        const originParsed = new URL(origin);
        const configuredParsed = new URL(configuredOrigin);
        if (
          parsed.origin === originParsed.origin ||
          parsed.origin === configuredParsed.origin
        ) {
          return url;
        }
      } catch {
        // fallback to origin
      }
      return origin;
    },
  },
  pages: {
    signIn: "/auth/signin",
  },
});
