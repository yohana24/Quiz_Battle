const socket = io();
const $ = id => document.getElementById(id);
let selectedGame = null;
let currentState = null;
let pendingTeamId = null;
const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(url, options={}) {
  const response = await fetch(url, { headers: {"Content-Type":"application/json"}, ...options });
  const data = await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(data.error || data.message || "حدث خطأ");
  return data;
}
function message(text) { $("message").textContent=text; $("message").classList.remove("hidden"); setTimeout(()=>$("message").classList.add("hidden"),4000); }
async function loadPlayers() {
  const players = await api("/api/players");
  $("playersList").innerHTML = players.map(p=>`<div class="item"><span>${esc(p.name)} <small>#${p.id}</small></span><button class="danger" data-delete-player="${p.id}">حذف</button></div>`).join("") || '<p class="muted">لا يوجد مشاركون حتى الآن</p>';
  $("assignPlayer").innerHTML = players.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join("");
}
async function loadQuestions() {
  const questions = await api("/api/questions");
  $("questionsList").innerHTML = questions.map(q=>`<div class="item"><span>${esc(q.question_text)} <small>(${q.points} نقطة) — ${ (q.options||[]).map(esc).join(" | ") }</small></span><small>#${q.id}</small></div>`).join("") || '<p class="muted">لا توجد أسئلة</p>';
  $("questionChoices").innerHTML = questions.map(q=>`<label class="check"><input type="checkbox" value="${q.id}"><span>${esc(q.question_text)} <small>— ${q.points} نقطة</small></span></label>`).join("") || '<p class="muted">أضف أسئلة أولًا</p>';
}
async function loadGames() {
  const games = await api("/api/games");
  $("gameSelect").innerHTML = '<option value="">اختر مسابقة</option>'+games.map(g=>`<option value="${g.id}">${esc(g.name)} (#${g.id}) — ${g.status}</option>`).join("");
}
function renderState(state) {
  currentState=state;
  const teams=state.teams||[];
  $("adminScores").innerHTML=teams.map(t=>`<div class="score"><h2>${esc(t.name)}</h2><strong>${t.score}</strong><span class="muted">نقطة</span></div>`).join("");
  const q=state.currentQuestion;
  $("adminGameStatus").innerHTML = state.status==="waiting" ? "المسابقة جاهزة. وزّع المشاركين ثم اضغط ابدأ." :
    state.status==="finished" ? "انتهت المسابقة! 🎉" :
    q ? `<b>السؤال ${state.current_question_index+1} من ${state.questions.length}</b><br>${esc(q.question_text)}<br><small>الإجابة الصحيحة: ${esc((state.questions||[]).find(x=>x.id===q.id)?.correct_answer || "تظهر في بنك الأسئلة")}</small>` : "لا يوجد سؤال حالي";
  $("startGame").disabled=state.status!=="waiting";
  $("judgeCorrect").disabled=!pendingTeamId||!!state.paused;
  $("judgeWrong").disabled=!pendingTeamId||!!state.paused;
  const isActive=state.status==="active";
  const isPaused=!!state.paused;
  $("nextQuestion").disabled=!isActive||isPaused;
  $("resetQuestion").disabled=!isActive||isPaused;
  $("pauseGame").disabled=!isActive;
  $("pauseGame").textContent=isPaused?"استئناف المسابقة":"توقف مؤقت";
  $("pauseGame").classList.toggle("success",isPaused);
  $("pauseGame").classList.toggle("secondary",!isPaused);
  $("finishGame").disabled=!isActive;
  $("assignTeam").innerHTML=teams.map(t=>`<option value="${t.id}">${esc(t.name)}</option>`).join("");
  $("gameLinks").innerHTML=`<div class="item"><span>Team A — رابط ثابت</span><a style="color:#b7a7ff" target="_blank" href="/team/a">فتح الرابط</a></div>`+
    `<div class="item"><span>Team B — رابط ثابت</span><a style="color:#b7a7ff" target="_blank" href="/team/b">فتح الرابط</a></div>`+
    `<div class="item"><span>شاشة العرض — تتصل تلقائيًا</span><a style="color:#b7a7ff" target="_blank" href="/display">فتح الشاشة</a></div>`;
  $("gameArea").classList.remove("hidden");
}
async function loadMembers() {
  if(!selectedGame)return;
  const members=await api(`/api/games/${selectedGame}/members`);
  $("membersList").innerHTML=members.map(m=>`<div class="item"><span>${esc(m.name)} <small>— ${esc(m.team_name)}</small></span><button class="danger" data-remove-member="${m.id}">إزالة</button></div>`).join("")||'<p class="muted">لم يتم توزيع المشاركين بعد</p>';
}
async function selectGame(id) {
  selectedGame=id?Number(id):null; pendingTeamId=null;
  if(!selectedGame){$("gameArea").classList.add("hidden");return;}
  const state=await api(`/api/games/${selectedGame}`);
  renderState(state); await loadMembers();
  socket.emit("join_game",{gameId:selectedGame,role:"admin"});
}
$("playerForm").addEventListener("submit",async e=>{e.preventDefault();try{await api("/api/players",{method:"POST",body:JSON.stringify({name:$("playerName").value,phone:$("playerPhone").value})});e.target.reset();await loadPlayers();message("تمت إضافة المشارك");}catch(err){message(err.message)}});
$("questionForm").addEventListener("submit",async e=>{e.preventDefault();try{const options=[1,2,3,4].map(n=>$(`option${n}`).value.trim());const correct_answer=options[Number($("correctOption").value)];await api("/api/questions",{method:"POST",body:JSON.stringify({question_text:$("questionText").value,options,correct_answer,points:Number($("questionPoints").value)})});e.target.reset();$("questionPoints").value=10;await loadQuestions();message("تم حفظ السؤال");}catch(err){message(err.message)}});
$("gameForm").addEventListener("submit",async e=>{e.preventDefault();try{const questionIds=[...$("questionChoices").querySelectorAll("input:checked")].map(x=>Number(x.value));const game=await api("/api/games",{method:"POST",body:JSON.stringify({name:$("gameName").value,questionIds})});e.target.reset();await loadGames();$("gameSelect").value=game.id;await selectGame(game.id);message("تم إنشاء المسابقة والفريقين");}catch(err){message(err.message)}});
$("gameSelect").addEventListener("change",e=>selectGame(e.target.value).catch(err=>message(err.message)));
$("refreshGame").addEventListener("click",()=>selectGame(selectedGame).catch(err=>message(err.message)));
$("assignForm").addEventListener("submit",async e=>{e.preventDefault();try{await api(`/api/games/${selectedGame}/members`,{method:"POST",body:JSON.stringify({playerId:Number($("assignPlayer").value),teamId:Number($("assignTeam").value)})});await loadMembers();message("تم توزيع المشارك");}catch(err){message(err.message)}});
$("playersList").addEventListener("click",async e=>{const id=e.target.dataset.deletePlayer;if(!id)return;if(!confirm("حذف المشارك؟"))return;try{await api(`/api/players/${id}`,{method:"DELETE"});await loadPlayers();}catch(err){message(err.message)}});
$("membersList").addEventListener("click",async e=>{const id=e.target.dataset.removeMember;if(!id)return;try{await api(`/api/games/${selectedGame}/members/${id}`,{method:"DELETE"});await loadMembers();}catch(err){message(err.message)}});
$("startGame").addEventListener("click",async()=>{try{pendingTeamId=null;renderState(await api(`/api/games/${selectedGame}/start`,{method:"POST"}));}catch(err){message(err.message)}});
async function judge(correct){if(!pendingTeamId)return;try{const result=await api(`/api/games/${selectedGame}/judge-buzzer`,{method:"POST",body:JSON.stringify({correct})});pendingTeamId=null;renderState(result.state);message(result.message);}catch(err){message(err.message)}}
$("judgeCorrect").addEventListener("click",()=>judge(true));
$("judgeWrong").addEventListener("click",()=>judge(false));
$("nextQuestion").addEventListener("click",async()=>{try{pendingTeamId=null;renderState(await api(`/api/games/${selectedGame}/next`,{method:"POST"}));}catch(err){message(err.message)}});
$("resetQuestion").addEventListener("click",async()=>{try{await api(`/api/games/${selectedGame}/reset-question`,{method:"POST"});pendingTeamId=null;message("تمت إعادة السؤال");}catch(err){message(err.message)}});
$("pauseGame").addEventListener("click",async()=>{
  if(!selectedGame||!currentState||currentState.status!=="active")return;
  const paused=!!currentState.paused;
  const promptText=paused?"استئناف المسابقة الآن؟":"إيقاف المسابقة مؤقتًا؟";
  if(!confirm(promptText))return;
  try{
    const action=paused?"resume":"pause";
    renderState(await api(`/api/games/${selectedGame}/${action}`,{method:"POST"}));
    message(paused?"تم استئناف المسابقة":"تم إيقاف المسابقة مؤقتًا");
  }catch(err){message(err.message)}
});
$("finishGame").addEventListener("click",async()=>{if(!selectedGame||!confirm("هل أنت متأكد من إنهاء المسابقة؟ لن تتمكن الفرق من الضغط على زر BUZZ بعد ذلك."))return;try{pendingTeamId=null;renderState(await api(`/api/games/${selectedGame}/finish`,{method:"POST"}));message("تم إنهاء المسابقة");}catch(err){message(err.message)}});
socket.on("game_state",state=>{if(selectedGame===state.id)renderState(state)});
socket.on("buzz_winner",data=>{if(currentState?.paused)return;pendingTeamId=data.teamId; $("adminGameStatus").innerHTML=`<div class="winner">🔔 ${esc(data.teamName)} ضغط أولًا!</div>`; $("judgeCorrect").disabled=false;$("judgeWrong").disabled=false;});
socket.on("other_team_chance",data=>{pendingTeamId=null;$("adminGameStatus").innerHTML=`<div class="winner">${esc(data.teamName)} عنده فرصة للإجابة الآن</div>`;$("judgeCorrect").disabled=true;$("judgeWrong").disabled=true;});
socket.on("question_result",data=>{pendingTeamId=null;$("adminGameStatus").innerHTML=data.correct?`<div class="winner">إجابة صحيحة! +${data.points} نقطة لـ ${esc(data.teamName)}</div>`:`<div class="winner">إجابة خاطئة</div>`;$("judgeCorrect").disabled=true;$("judgeWrong").disabled=true;});
socket.on("app_error",message);
Promise.all([loadPlayers(),loadQuestions(),loadGames()]).catch(err=>message(err.message));
