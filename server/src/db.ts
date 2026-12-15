import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { levelOf, type ProfileSnapshot } from "@capsa/shared";

export interface StoredProfile {
  id: string;
  nickname: string;
  gold: number;
  xp: number;
  wins: number;
}

export interface BoardRow {
  nickname: string;
  wins: number;
  gold: number;
  level: number;
}

export function openDb(path: string) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS profiles (
      id TEXT PRIMARY KEY,
      nickname TEXT NOT NULL,
      gold INTEGER NOT NULL,
      xp INTEGER NOT NULL,
      wins INTEGER NOT NULL
    )
  `);
  const select = db.prepare("SELECT id, nickname, gold, xp, wins FROM profiles WHERE id = ?");
  const insert = db.prepare("INSERT INTO profiles (id, nickname, gold, xp, wins) VALUES (?, ?, 100, 0, 0)");
  const rename = db.prepare("UPDATE profiles SET nickname = ? WHERE id = ?");
  const saveStmt = db.prepare("UPDATE profiles SET nickname = ?, gold = ?, xp = ?, wins = ? WHERE id = ?");
  const board = db.prepare(
    "SELECT nickname, wins, gold, xp FROM profiles ORDER BY wins DESC, gold DESC LIMIT 20",
  );

  return {
    get(id: string): StoredProfile | null {
      return (select.get(id) as StoredProfile | undefined) ?? null;
    },
    getOrCreate(id: string, nickname: string): StoredProfile {
      const existing = select.get(id) as StoredProfile | undefined;
      if (!existing) {
        insert.run(id, nickname);
        return { id, nickname, gold: 100, xp: 0, wins: 0 };
      }
      if (existing.nickname !== nickname) {
        rename.run(nickname, id);
        existing.nickname = nickname;
      }
      return existing;
    },
    save(profile: ProfileSnapshot) {
      saveStmt.run(profile.nickname, profile.gold, profile.xp, profile.wins, profile.profileId);
    },
    leaderboard(): BoardRow[] {
      const rows = board.all() as { nickname: string; wins: number; gold: number; xp: number }[];
      return rows.map((row) => ({
        nickname: row.nickname,
        wins: Number(row.wins),
        gold: Number(row.gold),
        level: levelOf(Number(row.xp)),
      }));
    },
    close() {
      db.close();
    },
  };
}

export type ProfileDb = ReturnType<typeof openDb>;
