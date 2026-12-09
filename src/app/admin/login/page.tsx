import { getLoginRedirect } from "@/lib/login-redirect";
import { AdminLoginForm } from "./AdminLoginForm";

interface AdminLoginPageProps {
  searchParams: Promise<{ from?: string | string[] }>;
}

export default async function AdminLoginPage({ searchParams }: AdminLoginPageProps) {
  const { from } = await searchParams;

  return (
    <div className="min-h-screen bg-slate-100 flex items-center justify-center px-4 py-12">
      <AdminLoginForm from={getLoginRedirect(from, "admin")} />
    </div>
  );
}
