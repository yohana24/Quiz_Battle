const socket = io();
const buzzButton = document.getElementById("buzz");
const side = location.pathname.toLowerCase().includes("/team/b") ? "b" : "a";
let gameId = null;
let teamId = null;
let canBuzz = false;
let polling = false;

// Give each team's buzzer a distinct accent while keeping the page minimal.
document.body.classList.add(side === "a" ? "buzzer-team-a" : "buzzer-team-b");

function setButton(enabled, label) {
  canBuzz = enabled;
  buzzButton.disabled = !enabled;
  buzzButton.textContent = label;
}

function connectToLatest(data) {
  const nextGameId = Number(data.game?.id);
  const nextTeamId = Number(data.teams?.[side]);
  if (!nextGameId || !nextTeamId) return;
  if (gameId === nextGameId && teamId === nextTeamId) return;

  gameId = nextGameId;
  teamId = nextTeamId;
  setButton(false, "WAIT");
  socket.emit("join_game", { gameId, teamId, role: "team" });
}

async function checkForGame() {
  if (polling) return;
  polling = true;
  try {
    const response = await fetch("/api/games/latest", { cache: "no-store" });
    if (!response.ok) throw new Error("Server unavailable");
    const data = await response.json();
    if (data.game) connectToLatest(data);
    else setButton(false, "WAIT");
  } catch {
    setButton(false, "OFFLINE");
  } finally {
    polling = false;
  }
}

buzzButton.addEventListener("click", () => {
  if (!canBuzz || !gameId || !teamId) return;
  setButton(false, "SENT!");
  socket.emit("buzz", { gameId, teamId });
});

socket.on("game_state", state => {
  if (Number(state.id) !== gameId) return;
  const isActive = state.status === "active" && !!state.currentQuestion;
  if (state.paused) {
    setButton(false, "PAUSED");
    return;
  }
  const alreadyTried = (state.attempts || []).includes(teamId);
  if (!isActive) {
    setButton(false, "WAIT");
  } else if (alreadyTried) {
    setButton(false, "WAIT");
  } else {
    setButton(true, "BUZZ!");
  }
});

socket.on("buzz_winner", data => {
  if (Number(data.teamId) === teamId) setButton(false, "YOU BUZZED!");
  else setButton(false, "TOO LATE");
});

socket.on("other_team_chance", data => {
  if (Number(data.teamId) === teamId) setButton(true, "BUZZ!");
  else setButton(false, "WAIT");
});

socket.on("question_result", () => setButton(false, "WAIT"));
socket.on("buzz_rejected", () => setButton(false, "WAIT"));
socket.on("app_error", () => setButton(false, "OFFLINE"));
socket.on("connect", checkForGame);
socket.on("disconnect", () => setButton(false, "OFFLINE"));

checkForGame();
setInterval(checkForGame, 2000);
