import { timedPage } from "@/lib/performance";
import { PlatformShell } from "@/components/ui-platform/PlatformShell";
import { LearningDashboard } from "@/components/learning/Learning";
export const metadata = { title: "기초 보안 학습" };
function Page() { return <PlatformShell><LearningDashboard /></PlatformShell>; }

export default timedPage("page.learn.data", Page);
