import { timedPage } from "@/lib/performance";
import { PlatformShell } from "@/components/ui-platform/PlatformShell";
import { PracticeDashboard } from "@/components/ui-platform/PracticeDashboard";
export const metadata = { title: "공격 실습" };
function Page() { return <PlatformShell><PracticeDashboard /></PlatformShell>; }

export default timedPage("page.practice.data", Page);
