import { Suspense } from "react";
import { ResultsPageData } from "@/components/results/ResultsPageContent";
import { WorkspaceLoading } from "@/components/ui-platform/WorkspaceLoading";
import { timedPage } from "@/lib/performance";
export const dynamic = "force-dynamic";
export const metadata = { title: "서비스별 검증 결과" };
function Page() { return <Suspense fallback={<WorkspaceLoading title="검증 결과"/>}><ResultsPageData/></Suspense>; }
export default timedPage("page.results.shell", Page);
