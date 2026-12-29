import { boolean, index, integer, jsonb, pgTable, real, serial, text, timestamp } from "drizzle-orm/pg-core";

export const matches = pgTable(
  "matches",
  {
    id: serial("id").primaryKey(),
    hero: text("hero").notNull(),
    mode: text("mode").notNull(),
    difficulty: real("difficulty").notNull(),
    victory: boolean("victory").notNull(),
    duration: integer("duration").notNull(),
    kills: integer("kills").notNull().default(0),
    deaths: integer("deaths").notNull().default(0),
    monsters: integer("monsters").notNull().default(0),
    shrines: integer("shrines").notNull().default(0),
    severed: integer("severed").notNull().default(0),
    shieldsBroken: integer("shields_broken").notNull().default(0),
    disarms: integer("disarms").notNull().default(0),
    chronicle: jsonb("chronicle").$type<{ t: number; text: string }[]>().notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("matches_created_idx").on(t.createdAt)],
);

export const builds = pgTable("builds", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  hero: text("hero").notNull(),
  nodes: jsonb("nodes").$type<string[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
