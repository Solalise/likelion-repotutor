import { timedPage } from "@/lib/performance";
import { Suspense } from "react";
import { WorkspaceLoading } from "@/components/ui-platform/WorkspaceLoading";
import { DashboardUI } from "@/components/ui-platform/PlatformViews";
import { currentUserId } from "@/lib/auth/currentUser";
import { loadDashboard } from "@/lib/results/dashboard";
export const metadata = { title: "대시보드" };
export const dynamic = "force-dynamic";
async function DashboardData() { const data = await loadDashboard(await currentUserId()); return <DashboardUI data={data}/>; }
function Page() { return <Suspense fallback={<WorkspaceLoading title="대시보드"/>}><DashboardData/></Suspense>; }

export default timedPage("page.dashboard.data", Page);
