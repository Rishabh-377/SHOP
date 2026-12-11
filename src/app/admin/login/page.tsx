import { getLoginRedirect } from "@/lib/login-redirect";
import { AdminLoginForm } from "./AdminLoginForm";

interface AdminLoginPageProps {
  searchParams: Promise<{ from?: string | string[]; logout?: string }>;
}

export default async function AdminLoginPage({ searchParams }: AdminLoginPageProps) {
  const { from, logout } = await searchParams;

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center gap-4 px-4 py-12">
      {logout === "unconfirmed" && <p role="alert" className="max-w-md rounded border bg-white p-4">
        This browser signed out. Server revocation could not be confirmed. Sign in from a trusted device and revoke previous sessions.
      </p>}
      <AdminLoginForm from={getLoginRedirect(from, "admin")} />
    </div>
  );
}
