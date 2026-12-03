import { call } from "@/lib/db";
import { currentSession } from "@/lib/session";

const headers = { "Cache-Control": "private, no-store" };

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  try {
    const session = await currentSession();
    if (!session || session.workspace.slug !== slug) {
      return new Response(null, { status: 404, headers });
    }
    const counts = await call<{ waiting: number; due: number; latest: string | null }>(
      "lh_queue_count", { p_token: session.token },
    );
    // Do not return any lead rows, IDs, session metadata or customer fields.
    return Response.json({ waiting: counts.waiting, due: counts.due, latest: counts.latest }, { headers });
  } catch {
    return new Response(null, { status: 503, headers });
  }
}
