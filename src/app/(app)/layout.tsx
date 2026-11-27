import { AppHeader } from "@/components/app-header";
import { AppNav } from "@/components/app-nav";
import { requireSession } from "@/lib/auth/dal";
import { modulesForRole } from "@/lib/modules/access";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await requireSession();
  const modules = modulesForRole(session.role);

  return (
    <div className="flex min-h-dvh">
      <AppNav restaurantName={session.restaurant.name} modules={modules} />
      <div className="flex min-w-0 flex-1 flex-col">
        <AppHeader session={session} />
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-6 sm:px-6 lg:pb-10">
          {children}
        </main>
      </div>
    </div>
  );
}
