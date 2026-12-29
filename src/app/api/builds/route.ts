import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { builds } from "@/db/schema";
import { HEROES, TREE } from "@/game/data";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const hero = new URL(request.url).searchParams.get("hero") ?? "";
  if (!db) return Response.json({ builds: [], persistence: false });
  try {
    const rows = await db.select().from(builds).where(eq(builds.hero, hero)).orderBy(desc(builds.createdAt)).limit(8);
    return Response.json({ builds: rows });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "database" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const ids = new Set(TREE.map((n) => n.id));
  const nodes = Array.isArray(body?.nodes) ? [...new Set<string>(body.nodes)].filter((n) => ids.has(n)) : [];
  if (!body || !Object.hasOwn(HEROES, body.hero) || !nodes.length || typeof body.name !== "string" || !body.name.trim()) {
    return Response.json({ error: "invalid" }, { status: 400 });
  }
  if (!db) return Response.json({ error: "persistence_disabled" }, { status: 503 });
  try {
    const [build] = await db.insert(builds).values({ name: body.name.trim().slice(0, 80), hero: body.hero, nodes }).returning();
    return Response.json({ build }, { status: 201 });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "database" }, { status: 500 });
  }
}
