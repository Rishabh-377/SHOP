import { getLoginRedirect } from "@/lib/login-redirect";
import { LoginForm } from "./LoginForm";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const { from } = await searchParams;
  return <div className="flex min-h-[80vh] items-center justify-center bg-slate-50 px-4 py-12">
    <LoginForm from={getLoginRedirect(from, "customer")} />
  </div>;
}
