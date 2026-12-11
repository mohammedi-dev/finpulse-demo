import { signIn } from "@/lib/auth";
import { AuthError } from "next-auth";
import { redirect } from "next/navigation";
import { Activity, ShieldCheck, Lock } from "lucide-react";

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; callbackUrl?: string }>;
}) {
  const sp = await searchParams;
  const hasGoogleOAuth = Boolean(
    process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
  );
  const hasVaultPassword = Boolean(process.env.APP_ACCESS_PASSWORD);
  const rawCallback = sp.callbackUrl || "/";
  const callbackUrl = rawCallback.startsWith("/") && !rawCallback.startsWith("//")
    ? rawCallback
    : "/";

  return (
    <div className="bg-finpulse-grid relative flex min-h-screen items-center justify-center bg-[#06070A] px-4">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 h-[360px] bg-[radial-gradient(ellipse_60%_50%_at_50%_-10%,rgba(16,185,129,0.16),transparent_70%)]"
      />
      <div className="relative z-10 w-full max-w-md rounded-2xl border border-white/10 bg-zinc-900/70 p-7 shadow-2xl backdrop-blur-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 ring-1 ring-emerald-500/35">
            <Activity className="h-5 w-5 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight text-zinc-50">FinPulse Vault</h1>
            <p className="text-xs text-zinc-400">Private Single-User Finance OS</p>
          </div>
        </div>

        {sp.error && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            Access denied. Verify your allowed email and vault credentials.
          </div>
        )}

        {hasVaultPassword && (
          <form
            action={async (formData: FormData) => {
              "use server";
              try {
                await signIn("vault-password", {
                  email: String(formData.get("email") || ""),
                  password: String(formData.get("password") || ""),
                  redirectTo: callbackUrl,
                });
              } catch (err) {
                if (err instanceof AuthError) {
                  redirect(`/auth/signin?error=CredentialsSignin`);
                }
                throw err;
              }
            }}
            className="mt-6 space-y-3.5"
          >
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Owner Email
              </label>
              <input
                name="email"
                type="email"
                required
                placeholder="you@example.com"
                className="w-full rounded-xl border border-white/10 bg-[#06070A] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-400">
                Vault Password
              </label>
              <input
                name="password"
                type="password"
                required
                placeholder="••••••••••••••••"
                className="w-full rounded-xl border border-white/10 bg-[#06070A] px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-[#F8FAFC] px-4 py-2.5 text-sm font-semibold text-[#09090B] shadow-[inset_0_1px_0_rgba(255,255,255,0.9),0_1px_3px_rgba(0,0,0,0.45)] transition-all hover:bg-white active:scale-[0.98]"
            >
              <Lock className="h-4 w-4" />
              Unlock FinPulse Vault
            </button>
          </form>
        )}

        {hasGoogleOAuth && (
          <form
            action={async () => {
              "use server";
              await signIn("google", { redirectTo: callbackUrl });
            }}
            className="mt-4"
          >
            <button
              type="submit"
              className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-white/10 bg-zinc-900 px-4 py-2.5 text-sm font-medium text-zinc-100 transition-colors hover:bg-zinc-800"
            >
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              Continue with Google
            </button>
          </form>
        )}

        <p className="mt-5 text-center text-[11px] text-zinc-500">
          Cryptographically verified server-side JWT sessions · AES-256-GCM encrypted connectors
        </p>
      </div>
    </div>
  );
}
