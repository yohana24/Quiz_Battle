function getGameState(db, gameId) {
  const game = db.prepare("SELECT * FROM games WHERE id = ?").get(gameId);
  if (!game) return null;

  const teams = db.prepare(
    "SELECT id, name, score FROM teams WHERE game_id = ? ORDER BY id"
  ).all(gameId);

  const questions = db.prepare(`
    SELECT gq.question_order, q.id, q.question_text, q.options_json, q.points
    FROM game_questions gq
    JOIN questions q ON q.id = gq.question_id
    WHERE gq.game_id = ?
    ORDER BY gq.question_order
  `).all(gameId);

  const currentQuestion = questions[game.current_question_index] || null;
  for (const question of questions) {
    try { question.options = JSON.parse(question.options_json || '[]'); }
    catch { question.options = []; }
    delete question.options_json;
  }

  const attempts = currentQuestion
    ? db.prepare(`
        SELECT DISTINCT team_id
        FROM answer_history
        WHERE game_id = ? AND question_id = ?
      `).all(gameId, currentQuestion.id).map(row => row.team_id)
    : [];

  const latestAnswer = currentQuestion
    ? db.prepare(`
        SELECT ah.*, t.name AS team_name
        FROM answer_history ah
        JOIN teams t ON t.id = ah.team_id
        WHERE ah.game_id = ? AND ah.question_id = ?
        ORDER BY ah.id DESC LIMIT 1
      `).get(gameId, currentQuestion.id) || null
    : null;

  return {
    ...game,
    teams,
    questions,
    currentQuestion,
    attempts,
    latestAnswer
  };
}

module.exports = { getGameState };
