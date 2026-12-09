const socket = io();
const $ = id => document.getElementById(id);
let gameId = null;
let polling = false;
async function checkForGame() {
  if (polling) return;
  polling = true;
  try {
    const response = await fetch("/api/games/latest", { cache: "no-store" });
    const data = await response.json();
    if (data.game && Number(data.game.id) !== gameId) {
      gameId = Number(data.game.id);
      socket.emit("join_game", { gameId, role: "display" });
    }
  } catch { $("status").textContent = "تعذر الاتصال بالسيرفر"; }
  finally { polling = false; }
}
socket.on("game_state", state => {
  if (Number(state.id) !== gameId) return;
  $("scores").innerHTML = state.teams.map(team => `<div class="score"><h2>${team.name}</h2><strong>${team.score}</strong><span class="muted">نقطة</span></div>`).join("");
  $("question").textContent = state.currentQuestion ? state.currentQuestion.question_text : (state.status === "finished" ? "انتهت المسابقة!" : "في انتظار بدء المسابقة...");
  $("answerOptions").innerHTML = state.currentQuestion ? (state.currentQuestion.options || []).map((option, index) => `<div class="answer-option"><b>${String.fromCharCode(65 + index)}</b><span>${option}</span></div>`).join("") : "";
  $("status").textContent = state.status === "waiting" ? "المسابقة جاهزة ولم تبدأ بعد" : state.status === "finished" ? "المسابقة انتهت" : state.paused ? "توقف مؤقت — المسابقة متوقفة مؤقتًا" : `السؤال ${state.current_question_index + 1} من ${state.questions.length}`;
});
socket.on("buzz_winner", data => { $("winner").textContent = `🔔 ${data.teamName} ضغط أولًا!`; });
socket.on("other_team_chance", data => { $("winner").textContent = `الفرصة الآن لـ ${data.teamName}`; });
socket.on("question_result", data => { $("winner").textContent = data.correct ? `إجابة صحيحة! ${data.teamName} +${data.points}` : "إجابة خاطئة"; });
socket.on("connect", checkForGame);
checkForGame();
setInterval(checkForGame, 2000);
