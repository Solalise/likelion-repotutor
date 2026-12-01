import { timedPage } from "@/lib/performance";
import { currentUserId } from "@/lib/auth/currentUser";
import { db as database } from "@/lib/db";
import { timedQueries } from "@/lib/performance";
import { notFound, redirect } from "next/navigation";
import { ResultDetail } from "@/components/results/ResultDetail";
import type { SavedRecord } from "@/components/results/RecordPersistence";
async function Page({ params }: { params: Promise<{ id: string }> }) {
 const userId = await currentUserId(); if (!userId) redirect("/login");
 const record = await db.securityTestRecord.findFirst({ where: { id: (await params).id, userId } }); if (!record) notFound();
 return <ResultDetail record={JSON.parse(JSON.stringify(record)) as SavedRecord} />;
}

export default timedPage("page.result-detail.data", Page);

const db = timedQueries(database, "result-detail");
