import { desc } from "drizzle-orm";
import { db } from "@/db";
import { matches } from "@/db/schema";
import { HEROES } from "@/game/data";

export const dynamic = "force-dynamic";

const int = (x: unknown, max = 100000) => (typeof x === "number" && Number.isFinite(x) ? Math.max(0, Math.min(max, Math.round(x))) : 0);

export async function GET() {
  if (!db) return Response.json({ matches: [], persistence: false });
  try {
    const rows = await db.select().from(matches).orderBy(desc(matches.createdAt)).limit(30);
    return Response.json({ matches: rows });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "database" }, { status: 500 });
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  if (!body || !Object.hasOwn(HEROES, body.hero) || !["duel", "siege3", "siege5"].includes(body.mode) || typeof body.victory !== "boolean") {
    return Response.json({ error: "invalid" }, { status: 400 });
  }
  const chronicle = (Array.isArray(body.chronicle) ? body.chronicle : [])
    .slice(-40)
    .map((e: { t?: unknown; text?: unknown }) => ({ t: int(e?.t), text: String(e?.text ?? "").slice(0, 160) }));
  if (!db) return Response.json({ error: "persistence_disabled" }, { status: 503 });
  try {
    const [row] = await db
      .insert(matches)
      .values({
        hero: body.hero,
        mode: body.mode,
        difficulty: Math.max(0, Math.min(1, Number(body.difficulty) || 0)),
        victory: body.victory,
        duration: int(body.duration),
        kills: int(body.kills),
        deaths: int(body.deaths),
        monsters: int(body.monsters),
        shrines: int(body.shrines),
        severed: int(body.severed),
        shieldsBroken: int(body.shieldsBroken),
        disarms: int(body.disarms),
        chronicle,
      })
      .returning({ id: matches.id });
    return Response.json({ id: row.id }, { status: 201 });
  } catch (error) {
    console.error(error);
    return Response.json({ error: "database" }, { status: 500 });
  }
}
