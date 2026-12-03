"use client";

import { useAuth } from "@/contexts/AuthContext";
import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useVisibleDocumentWorkspaces } from "@/hooks/useDocumentWorkspaces";

export default function DocumentsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, loading, permissions, isSuperAdmin } = useAuth();
  const { items: visibleWorkspaces, loading: loadingWorkspaces } = useVisibleDocumentWorkspaces();
  const router = useRouter();
  const [isAuthorized, setIsAuthorized] = useState(false);

  // Quem só tem um espaço de trabalho também entra: a página abre direto na aba dele.
  const canViewAnyLibrary =
    isSuperAdmin || permissions.canViewDocuments || visibleWorkspaces.length > 0;

  useEffect(() => {
    // Sem esperar os espaços, quem só tem acesso a um deles seria mandado embora.
    if (!loading && !loadingWorkspaces) {
      if (!user) {
        router.replace("/login");
      } else if (!canViewAnyLibrary) {
        router.replace("/dashboard");
      } else {
        setIsAuthorized(true);
      }
    }
  }, [user, loading, loadingWorkspaces, canViewAnyLibrary, router]);

  if (loading || loadingWorkspaces || !isAuthorized) {
    return (
      <div className="flex h-[calc(100vh-var(--header-height))] w-full items-center justify-center bg-background">
        <LoadingSpinner />
      </div>
    );
  }

  return <div className="flex-grow h-[calc(100vh-var(--header-height))]">{children}</div>;
}
