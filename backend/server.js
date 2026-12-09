require("dotenv").config();
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const path = require("path");
const db = require("./config/database");
const { getGameState } = require("./services/gameState");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json());
const frontendPath = path.join(__dirname, "..", "frontend");
app.use(express.static(frontendPath));

// Stable links: phones can open these before a game is created.
app.get("/team/a", (req, res) => res.sendFile(path.join(frontendPath, "team", "index.html")));
app.get("/team/b", (req, res) => res.sendFile(path.join(frontendPath, "team", "index.html")));
app.get("/admin", (req, res) => res.sendFile(path.join(frontendPath, "admin", "index.html")));
app.get("/display", (req, res) => res.sendFile(path.join(frontendPath, "display", "index.html")));

function httpError(res, status, message) {
  return res.status(status).json({ error: message });
}
function positiveId(value) {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}
function emitGame(gameId) {
  const state = getGameState(db, gameId);
  if (state) io.to(`game:${gameId}`).emit("game_state", state);
  return state;
}
function currentQuestion(gameId) {
  const state = getGameState(db, gameId);
  return state && state.currentQuestion;
}

// ---------- Players ----------
app.get("/api/players", (req, res) => {
  res.json(db.prepare("SELECT * FROM players ORDER BY name").all());
});

app.post("/api/players", (req, res) => {
  const name = String(req.body.name || "").trim();
  const phone = String(req.body.phone || "").trim() || null;
  if (!name) return httpError(res, 400, "Player name is required");
  try {
    const result = db.prepare("INSERT INTO players (name, phone) VALUES (?, ?)").run(name, phone);
    res.status(201).json(db.prepare("SELECT * FROM players WHERE id = ?").get(result.lastInsertRowid));
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) return httpError(res, 409, "This phone number is already registered");
    return httpError(res, 500, error.message);
  }
});

app.put("/api/players/:id", (req, res) => {
  const id = positiveId(req.params.id);
  const name = String(req.body.name || "").trim();
  const phone = String(req.body.phone || "").trim() || null;
  if (!id || !name) return httpError(res, 400, "Valid player id and name are required");
  try {
    const result = db.prepare("UPDATE players SET name = ?, phone = ? WHERE id = ?").run(name, phone, id);
    if (!result.changes) return httpError(res, 404, "Player not found");
    res.json(db.prepare("SELECT * FROM players WHERE id = ?").get(id));
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) return httpError(res, 409, "This phone number is already registered");
    return httpError(res, 500, error.message);
  }
});

app.delete("/api/players/:id", (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return httpError(res, 400, "Invalid player id");
  try {
    const result = db.prepare("DELETE FROM players WHERE id = ?").run(id);
    if (!result.changes) return httpError(res, 404, "Player not found");
    res.json({ message: "Player deleted" });
  } catch {
    return httpError(res, 409, "Cannot delete a player assigned to an existing game");
  }
});

// ---------- Question bank ----------
app.get("/api/questions", (req, res) => {
  const questions = db.prepare("SELECT * FROM questions ORDER BY id DESC").all();
  res.json(questions.map(question => ({ ...question, options: JSON.parse(question.options_json || "[]") })));
});

app.post("/api/questions", (req, res) => {
  const question = String(req.body.question_text || "").trim();
  const answer = String(req.body.correct_answer || "").trim();
  const options = Array.isArray(req.body.options) ? req.body.options.map(value => String(value || '').trim()) : [];
  const points = Number(req.body.points ?? 10);
  if (!question || !answer || options.length !== 4 || options.some(option => !option) || !options.includes(answer) || !Number.isInteger(points) || points < 1) {
    return httpError(res, 400, "Enter a question, four choices, select the correct choice, and set positive points");
  }
  const result = db.prepare(
    "INSERT INTO questions (question_text, correct_answer, options_json, points) VALUES (?, ?, ?, ?)"
  ).run(question, answer, JSON.stringify(options), points);
  res.status(201).json(db.prepare("SELECT * FROM questions WHERE id = ?").get(result.lastInsertRowid));
});

app.put("/api/questions/:id", (req, res) => {
  const id = positiveId(req.params.id);
  const question = String(req.body.question_text || "").trim();
  const answer = String(req.body.correct_answer || "").trim();
  const options = Array.isArray(req.body.options) ? req.body.options.map(value => String(value || '').trim()) : [];
  const points = Number(req.body.points ?? 10);
  if (!id || !question || !answer || options.length !== 4 || options.some(option => !option) || !options.includes(answer) || !Number.isInteger(points) || points < 1) {
    return httpError(res, 400, "Valid question data with four choices is required");
  }
  const result = db.prepare(
    "UPDATE questions SET question_text = ?, correct_answer = ?, options_json = ?, points = ? WHERE id = ?"
  ).run(question, answer, JSON.stringify(options), points, id);
  if (!result.changes) return httpError(res, 404, "Question not found");
  res.json(db.prepare("SELECT * FROM questions WHERE id = ?").get(id));
});

app.delete("/api/questions/:id", (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return httpError(res, 400, "Invalid question id");
  try {
    const result = db.prepare("DELETE FROM questions WHERE id = ?").run(id);
    if (!result.changes) return httpError(res, 404, "Question not found");
    res.json({ message: "Question deleted" });
  } catch {
    return httpError(res, 409, "This question is already used in a game");
  }
});

// Return the newest game and the matching fixed team id for pre-shared team links.
app.get("/api/games/latest", (req, res) => {
  const game = db.prepare("SELECT id FROM games WHERE status IN ('waiting', 'active') ORDER BY id DESC LIMIT 1").get();
  if (!game) return res.json({ game: null });
  const state = getGameState(db, game.id);
  res.json({
    game: state,
    teams: {
      a: state.teams.find(team => team.name === "Team A")?.id ?? null,
      b: state.teams.find(team => team.name === "Team B")?.id ?? null
    }
  });
});

// ---------- Games ----------
app.get("/api/games", (req, res) => {
  const games = db.prepare("SELECT * FROM games ORDER BY id DESC").all();
  res.json(games.map(game => ({ ...game, teams: db.prepare(
    "SELECT id, name, score FROM teams WHERE game_id = ? ORDER BY id"
  ).all(game.id) })));
});

app.post("/api/games", (req, res) => {
  const name = String(req.body.name || "").trim();
  const selected = Array.isArray(req.body.questionIds) ? req.body.questionIds.map(Number) : [];
  if (!name) return httpError(res, 400, "Game name is required");
  if (!selected.length) return httpError(res, 400, "Choose at least one question");
  const uniqueIds = [...new Set(selected)];
  const insertGame = db.transaction(() => {
    const gameResult = db.prepare("INSERT INTO games (name) VALUES (?)").run(name);
    const gameId = Number(gameResult.lastInsertRowid);
    const insertTeam = db.prepare("INSERT INTO teams (game_id, name) VALUES (?, ?)");
    insertTeam.run(gameId, "Team A");
    insertTeam.run(gameId, "Team B");
    const insertQuestion = db.prepare(
      "INSERT INTO game_questions (game_id, question_id, question_order) VALUES (?, ?, ?)"
    );
    uniqueIds.forEach((questionId, index) => {
      const exists = db.prepare("SELECT id FROM questions WHERE id = ?").get(questionId);
      if (!exists) throw new Error(`Question ${questionId} does not exist`);
      insertQuestion.run(gameId, questionId, index + 1);
    });
    return gameId;
  });
  try {
    const gameId = insertGame();
    res.status(201).json(getGameState(db, gameId));
  } catch (error) {
    return httpError(res, 400, error.message);
  }
});

app.get("/api/games/:id", (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return httpError(res, 400, "Invalid game id");
  const state = getGameState(db, id);
  if (!state) return httpError(res, 404, "Game not found");
  res.json(state);
});

app.post("/api/games/:id/members", (req, res) => {
  const gameId = positiveId(req.params.id);
  const playerId = positiveId(req.body.playerId);
  const teamId = positiveId(req.body.teamId);
  if (!gameId || !playerId || !teamId) return httpError(res, 400, "gameId, playerId and teamId are required");
  const game = db.prepare("SELECT status FROM games WHERE id = ?").get(gameId);
  if (!game) return httpError(res, 404, "Game not found");
  if (game.status !== "waiting") return httpError(res, 409, "Members can only be changed before the game starts");
  try {
    db.prepare("INSERT INTO team_members (player_id, game_id, team_id) VALUES (?, ?, ?)").run(playerId, gameId, teamId);
    const member = db.prepare(`
      SELECT p.id, p.name, p.phone, t.id AS team_id, t.name AS team_name
      FROM team_members tm JOIN players p ON p.id = tm.player_id
      JOIN teams t ON t.id = tm.team_id
      WHERE tm.game_id = ? AND tm.player_id = ?
    `).get(gameId, playerId);
    emitGame(gameId);
    res.status(201).json(member);
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) return httpError(res, 409, "This player is already assigned in this game");
    if (String(error.message).includes("FOREIGN KEY")) return httpError(res, 400, "Player or team does not belong to this game");
    return httpError(res, 400, error.message);
  }
});

app.get("/api/games/:id/members", (req, res) => {
  const gameId = positiveId(req.params.id);
  if (!gameId) return httpError(res, 400, "Invalid game id");
  res.json(db.prepare(`
    SELECT p.id, p.name, p.phone, t.id AS team_id, t.name AS team_name
    FROM team_members tm JOIN players p ON p.id = tm.player_id
    JOIN teams t ON t.id = tm.team_id
    WHERE tm.game_id = ? ORDER BY t.id, p.name
  `).all(gameId));
});

app.delete("/api/games/:gameId/members/:playerId", (req, res) => {
  const gameId = positiveId(req.params.gameId);
  const playerId = positiveId(req.params.playerId);
  if (!gameId || !playerId) return httpError(res, 400, "Invalid ids");
  const game = db.prepare("SELECT status FROM games WHERE id = ?").get(gameId);
  if (!game) return httpError(res, 404, "Game not found");
  if (game.status !== "waiting") return httpError(res, 409, "Cannot edit teams after game starts");
  db.prepare("DELETE FROM team_members WHERE game_id = ? AND player_id = ?").run(gameId, playerId);
  emitGame(gameId);
  res.json({ message: "Member removed from this game" });
});

app.post("/api/games/:id/start", (req, res) => {
  const id = positiveId(req.params.id);
  const game = id && db.prepare("SELECT * FROM games WHERE id = ?").get(id);
  if (!game) return httpError(res, 404, "Game not found");
  const count = db.prepare("SELECT COUNT(*) AS n FROM game_questions WHERE game_id = ?").get(id).n;
  if (!count) return httpError(res, 409, "This game has no questions");
  db.prepare("UPDATE games SET status = 'active', paused = 0, current_question_index = 0 WHERE id = ?").run(id);
  db.prepare("DELETE FROM answer_history WHERE game_id = ?").run(id);
  pendingBuzz.delete(id);
  for (const key of resolvedQuestions) if (key.startsWith(`${id}:`)) resolvedQuestions.delete(key);
  emitGame(id);
  res.json(getGameState(db, id));
});

app.post("/api/games/:id/finish", (req, res) => {
  const id = positiveId(req.params.id);
  const game = id && db.prepare("SELECT * FROM games WHERE id = ?").get(id);
  if (!game) return httpError(res, 404, "Game not found");
  if (game.status === "finished") return res.json(getGameState(db, id));

  db.prepare("UPDATE games SET status = 'finished', paused = 0 WHERE id = ?").run(id);
  pendingBuzz.delete(id);
  emitGame(id);
  res.json(getGameState(db, id));
});

app.post("/api/games/:id/pause", (req, res) => {
  const id = positiveId(req.params.id);
  const state = id && getGameState(db, id);
  if (!state) return httpError(res, 404, "Game not found");
  if (state.status !== "active") return httpError(res, 409, "Only an active game can be paused");
  db.prepare("UPDATE games SET paused = 1 WHERE id = ?").run(id);
  emitGame(id);
  res.json(getGameState(db, id));
});

app.post("/api/games/:id/resume", (req, res) => {
  const id = positiveId(req.params.id);
  const state = id && getGameState(db, id);
  if (!state) return httpError(res, 404, "Game not found");
  if (state.status !== "active") return httpError(res, 409, "Only an active game can be resumed");
  db.prepare("UPDATE games SET paused = 0 WHERE id = ?").run(id);
  emitGame(id);
  res.json(getGameState(db, id));
});

app.post("/api/games/:id/next", (req, res) => {
  const id = positiveId(req.params.id);
  const state = id && getGameState(db, id);
  if (!state) return httpError(res, 404, "Game not found");
  if (state.status !== "active" || state.paused) return httpError(res, 409, "Game is not active or is paused");
  pendingBuzz.delete(id);
  if (state.current_question_index + 1 >= state.questions.length) {
    db.prepare("UPDATE games SET status = 'finished' WHERE id = ?").run(id);
  } else {
    db.prepare("UPDATE games SET current_question_index = current_question_index + 1 WHERE id = ?").run(id);
  }
  emitGame(id);
  res.json(getGameState(db, id));
});

app.post("/api/games/:id/reset-question", (req, res) => {
  const id = positiveId(req.params.id);
  const state = id && getGameState(db, id);
  if (!state) return httpError(res, 404, "Game not found");
  if (state.status !== "active" || state.paused || !state.currentQuestion) return httpError(res, 409, "No active question or game is paused");
  db.prepare("DELETE FROM answer_history WHERE game_id = ? AND question_id = ?")
    .run(id, state.currentQuestion.id);
  pendingBuzz.delete(id);
  resolvedQuestions.delete(questionKey(id, state.currentQuestion.id));
  emitGame(id);
  res.json(getGameState(db, id));
});

// ---------- Results ----------
app.get("/api/games/:id/results", (req, res) => {
  const id = positiveId(req.params.id);
  if (!id) return httpError(res, 400, "Invalid game id");
  const state = getGameState(db, id);
  if (!state) return httpError(res, 404, "Game not found");
  const history = db.prepare(`
    SELECT ah.*, q.question_text, t.name AS team_name
    FROM answer_history ah
    JOIN questions q ON q.id = ah.question_id
    JOIN teams t ON t.id = ah.team_id
    WHERE ah.game_id = ? ORDER BY ah.id
  `).all(id);
  res.json({ teams: state.teams, history });
});

// ---------- Socket.IO ----------
io.on("connection", socket => {
  socket.on("join_game", ({ gameId, role, teamId } = {}) => {
    const id = positiveId(gameId);
    if (!id || !getGameState(db, id)) return socket.emit("app_error", "Game not found");
    socket.join(`game:${id}`);
    socket.data.gameId = id;
    socket.data.role = role;
    socket.data.teamId = positiveId(teamId);
    socket.emit("game_state", getGameState(db, id));
    const pending = pendingBuzz.get(id);
    if (pending) {
      const state = getGameState(db, id);
      const team = state?.teams.find(item => item.id === pending.teamId);
      if (team) socket.emit("buzz_winner", { teamId: team.id, teamName: team.name });
    }
  });

  socket.on("buzz", ({ gameId, teamId } = {}) => {
    const id = positiveId(gameId);
    const team = positiveId(teamId);
    const state = id && getGameState(db, id);
    if (!state || socket.data.gameId !== id || state.status !== "active" || state.paused || !state.currentQuestion) {
      return socket.emit("buzz_rejected", { message: "The game is not accepting buzzers now" });
    }
    if (socket.data.teamId !== team || !state.teams.some(t => t.id === team)) {
      return socket.emit("buzz_rejected", { message: "Invalid team connection" });
    }
    if (resolvedQuestions.has(questionKey(id, state.currentQuestion.id))) {
      return socket.emit("buzz_rejected", { message: "This question has already been judged" });
    }
    const attempts = db.prepare(
      "SELECT team_id FROM answer_history WHERE game_id = ? AND question_id = ?"
    ).all(id, state.currentQuestion.id).map(row => row.team_id);
    if (attempts.includes(team)) return socket.emit("buzz_rejected", { message: "Your team has already tried this question" });
    if (attempts.length >= 2) return socket.emit("buzz_rejected", { message: "No more attempts for this question" });
    if (attempts.length === 1 && attempts[0] === team) return socket.emit("buzz_rejected", { message: "Wait for the other team" });

    // Store a pending attempt separately so the first server-received buzz wins.
    const pending = pendingBuzz.get(id);
    if (pending) return socket.emit("buzz_rejected", { message: "The other team buzzed first" });
    pendingBuzz.set(id, { teamId: team, socketId: socket.id });
    io.to(`game:${id}`).emit("buzz_winner", { teamId: team, teamName: state.teams.find(t => t.id === team).name });
  });
});

const pendingBuzz = new Map();
const resolvedQuestions = new Set();
const questionKey = (gameId, questionId) => `${gameId}:${questionId}`;

// Override judge route's team validation from the server-controlled buzzer.
app.post("/api/games/:id/judge-buzzer", (req, res) => {
  const id = positiveId(req.params.id);
  const pending = id && pendingBuzz.get(id);
  if (!pending) return httpError(res, 409, "No pending buzzer");
  const correct = req.body.correct;
  if (typeof correct !== "boolean") return httpError(res, 400, "correct must be true or false");
  const state = getGameState(db, id);
  if (!state || !state.currentQuestion) return httpError(res, 404, "No current question");
  if (state.paused || state.status !== "active") return httpError(res, 409, "Game is paused or not active");
  const team = state.teams.find(t => t.id === pending.teamId);
  const points = correct ? state.currentQuestion.points : 0;
  db.prepare(`
    INSERT INTO answer_history
      (game_id, question_id, team_id, answer_text, is_correct, points_awarded)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, state.currentQuestion.id, pending.teamId, String(req.body.answerText || ""), correct ? 1 : 0, points);

  if (correct) {
    db.prepare("UPDATE teams SET score = score + ? WHERE id = ?").run(points, pending.teamId);
    resolvedQuestions.add(questionKey(id, state.currentQuestion.id));
    pendingBuzz.delete(id);
    io.to(`game:${id}`).emit("question_result", { correct: true, teamId: pending.teamId, teamName: team.name, points });
  } else {
    pendingBuzz.delete(id);
    const tried = db.prepare(
      "SELECT DISTINCT team_id FROM answer_history WHERE game_id = ? AND question_id = ?"
    ).all(id, state.currentQuestion.id).map(x => x.team_id);
    const other = state.teams.find(t => !tried.includes(t.id));
    if (other) {
      emitGame(id);
      io.to(`game:${id}`).emit("other_team_chance", { teamId: other.id, teamName: other.name });
    } else {
      resolvedQuestions.add(questionKey(id, state.currentQuestion.id));
      emitGame(id);
      io.to(`game:${id}`).emit("question_result", { correct: false, teamId: pending.teamId, teamName: team.name, points: 0 });
    }
  }
  if (correct) emitGame(id);
  res.json({ message: correct ? "Correct answer" : "Judged wrong", state: getGameState(db, id), questionResolved: correct || db.prepare(
    "SELECT COUNT(DISTINCT team_id) AS n FROM answer_history WHERE game_id = ? AND question_id = ?"
  ).get(id, state.currentQuestion.id).n >= 2 });
});

app.get("/api/health", (req, res) => res.json({ status: "ok", app: "Quiz Battle" }));

app.get("/", (req, res) => res.sendFile(path.join(frontendPath, "display", "index.html")));

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Quiz Battle is running at http://localhost:${PORT}`);
  console.log("For phones on the same Wi-Fi, use your computer's local IPv4 address.");
});
