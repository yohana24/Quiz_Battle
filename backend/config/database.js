const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");

const databaseDirectory = path.join(__dirname, "..", "database");
fs.mkdirSync(databaseDirectory, { recursive: true });

const db = new Database(path.join(databaseDirectory, "quiz-battle.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS players (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT UNIQUE,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting'
    CHECK(status IN ('waiting', 'active', 'finished')),
  current_question_index INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY(game_id) REFERENCES games(id) ON DELETE CASCADE,
  UNIQUE(id, game_id),
  UNIQUE(game_id, name)
);

CREATE TABLE IF NOT EXISTS team_members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  player_id INTEGER NOT NULL,
  game_id INTEGER NOT NULL,
  team_id INTEGER NOT NULL,
  FOREIGN KEY(player_id) REFERENCES players(id),
  FOREIGN KEY(team_id, game_id) REFERENCES teams(id, game_id) ON DELETE CASCADE,
  UNIQUE(player_id, game_id)
);

CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_text TEXT NOT NULL,
  correct_answer TEXT NOT NULL,
  options_json TEXT NOT NULL DEFAULT '[\"\",\"\",\"\",\"\"]',
  points INTEGER NOT NULL DEFAULT 10,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS game_questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL,
  question_id INTEGER NOT NULL,
  question_order INTEGER NOT NULL,
  FOREIGN KEY(game_id) REFERENCES games(id) ON DELETE CASCADE,
  FOREIGN KEY(question_id) REFERENCES questions(id),
  UNIQUE(game_id, question_order),
  UNIQUE(game_id, question_id)
);

CREATE TABLE IF NOT EXISTS answer_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL,
  question_id INTEGER NOT NULL,
  team_id INTEGER NOT NULL,
  answer_text TEXT,
  is_correct INTEGER NOT NULL CHECK(is_correct IN (0, 1)),
  points_awarded INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(game_id, question_id)
    REFERENCES game_questions(game_id, question_id),
  FOREIGN KEY(team_id, game_id)
    REFERENCES teams(id, game_id)
);
`);

// Safe migration for databases created by an earlier version.
const questionColumns = db.prepare("PRAGMA table_info(questions)").all().map(column => column.name);
if (!questionColumns.includes('options_json')) {
  db.exec("ALTER TABLE questions ADD COLUMN options_json TEXT NOT NULL DEFAULT '[\"\",\"\",\"\",\"\"]'");
}

// Pause/resume support without changing existing game status constraints.
const gameColumns = db.prepare("PRAGMA table_info(games)").all().map(column => column.name);
if (!gameColumns.includes('paused')) {
  db.exec("ALTER TABLE games ADD COLUMN paused INTEGER NOT NULL DEFAULT 0");
}



module.exports = db;
