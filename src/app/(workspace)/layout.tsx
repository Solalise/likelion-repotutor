import { PlatformShell } from "@/components/ui-platform/PlatformShell";
import { PlatformFrame } from "@/components/ui-platform/PlatformFrame";
import { WorkspaceLoading } from "@/components/ui-platform/WorkspaceLoading";
import { Suspense } from "react";
import type { ReactNode } from "react";

// Kept mounted across dashboard/results navigation; data suspense lives below the frame.
export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PlatformFrame accountPending><WorkspaceLoading/></PlatformFrame>}>
    <PlatformShell>{children}</PlatformShell>
  </Suspense>;
}
