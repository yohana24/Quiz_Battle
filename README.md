# Quiz Battle

تطبيق مسابقة محلية (Buzzer Quiz) يعمل على شبكة Wi-Fi المحلية. الخادم مبني بـ Node.js ويقدّم واجهة الأدمن/العرض/الفِرَق + API + Socket.IO من نفس السيرفر.

## الفكرة
- الأدمن ينشئ اللاعبين والأسئلة ثم ينشئ لعبة ويختار أسئلتها.
- كل لعبة تحتوي فريقين ثابتين: **Team A** و **Team B**.
- فريق A وفريق B يفتحون روابط ثابتة على الموبايل ويضغطون زر **BUZZ**.
- أول فريق يضغط (حسب وصول الطلب للسيرفر) يحصل على فرصة الإجابة، والأدمن يحكم صح/غلط.
- شاشة العرض (`/display`) تعرض السؤال والاختيارات والنتيجة والسكور (مناسبة للابتوب/البروجكتور).

## المتطلبات
- Node.js (يفضل LTS)
- جهازين أو أكثر على نفس شبكة Wi-Fi

## التشغيل
من داخل مجلد المشروع:

```powershell
npm install
Copy-Item .env.example .env
npm run dev
```

أو للتشغيل العادي:

```powershell
npm start
```

السيرفر يعمل افتراضيًا على:
- `http://localhost:3000`

> ملف البيئة `.env` يحتوي حاليًا على `PORT=3000` فقط.

## الروابط (Pages)
- الصفحة الرئيسية: `/` (تعرض صفحة العرض)
- الأدمن: `/admin`
- شاشة العرض/البروجكتور: `/display`
- فريق A (رابط ثابت): `/team/a`
- فريق B (رابط ثابت): `/team/b`

### روابط الموبايل على نفس الشبكة
اعرف IP جهازك (IPv4) ثم استخدمه:

```powershell
ipconfig
```

مثال لو الـ IP هو `192.168.1.5`:
- Admin: `http://192.168.1.5:3000/admin`
- Team A: `http://192.168.1.5:3000/team/a`
- Team B: `http://192.168.1.5:3000/team/b`
- Display (على اللابتوب): `http://localhost:3000/display`

ملاحظات:
- روابط الفريقين ثابتة: يمكن فتحها قبل إنشاء اللعبة، وستتصل تلقائيًا بأحدث لعبة (`waiting` أو `active`).
- شاشة العرض تتصل أيضًا تلقائيًا بأحدث لعبة.

## طريقة الاستخدام (Flow)
1. افتح `/admin`.
2. أضف اللاعبين (اسم + هاتف اختياري).
3. أضف الأسئلة (سؤال + 4 اختيارات + الإجابة الصحيحة + نقاط).
4. أنشئ لعبة واختر الأسئلة الخاصة بها.
5. (اختياري قبل البدء) وزّع اللاعبين على Team A / Team B.
6. اضغط **بدء اللعبة**.
7. افتح `/team/a` و `/team/b` على موبايلات الفريقين و`/display` على شاشة العرض.
8. عندما يظهر السؤال، أول فريق يضغط BUZZ يفوز بفرصة الإجابة.
9. الأدمن يحكم: **إجابة صحيحة** أو **إجابة خاطئة**.
   - إذا صحيحة: تُضاف النقاط ويتم حسم السؤال.
   - إذا خاطئة: تُعطى فرصة للفريق الآخر (إذا لم يحاول).
10. استخدم **السؤال التالي** / **إعادة السؤال** / **إيقاف مؤقت** / **استئناف** / **إنهاء اللعبة** حسب الحاجة.

## الـ API (الحالي في المشروع)
Base URL: `http://localhost:3000`

### Health
- `GET /api/health`

### Players
- `GET /api/players`
- `POST /api/players`  
  body: `{ "name": "Yohana", "phone": "010..." }`
- `PUT /api/players/:id`  
  body: `{ "name": "...", "phone": "..." }`
- `DELETE /api/players/:id`

### Questions (بنك الأسئلة)
- `GET /api/questions`
- `POST /api/questions`  
  body:
  ```json
  {
    "question_text": "ما هي ...؟",
    "options": ["اختيار 1", "اختيار 2", "اختيار 3", "اختيار 4"],
    "correct_answer": "اختيار 1",
    "points": 10
  }
  ```
- `PUT /api/questions/:id` (نفس شكل الإنشاء)
- `DELETE /api/questions/:id`

### Games
- `GET /api/games` (قائمة الألعاب + الفرق)
- `GET /api/games/latest` (أحدث لعبة waiting/active + معرفات Team A/B) — يستخدمه رابط الفريق/العرض
- `POST /api/games`  
  body: `{ "name": "مسابقة 1", "questionIds": [1,2,3] }`
- `GET /api/games/:id` (حالة اللعبة الكاملة)
- `POST /api/games/:id/start`
- `POST /api/games/:id/pause`
- `POST /api/games/:id/resume`
- `POST /api/games/:id/next`
- `POST /api/games/:id/reset-question`
- `POST /api/games/:id/finish`
- `POST /api/games/:id/judge-buzzer`  
  body: `{ "correct": true, "answerText": "..." }`  
  (يتم الحكم على الفريق الذي ضغط buzzer أولًا ويكون Pending)
- `GET /api/games/:id/results`

### Game Members (توزيع اللاعبين على الفرق)
- `GET /api/games/:id/members`
- `POST /api/games/:id/members`  
  body: `{ "playerId": 1, "teamId": 1 }`
- `DELETE /api/games/:gameId/members/:playerId`

> ملاحظة: تعديل أعضاء الفرق مسموح فقط قبل بدء اللعبة (`waiting`).

## Socket.IO Events
Client -> Server:
- `join_game` `{ gameId, role, teamId }`
- `buzz` `{ gameId, teamId }`

Server -> Client:
- `game_state`
- `buzz_winner`
- `other_team_chance`
- `question_result`
- `buzz_rejected`
- `app_error`

## قاعدة البيانات
- SQLite (يتم إنشاؤها تلقائيًا): `backend/database/quiz-battle.db`
- الجداول: `players`, `games`, `teams`, `team_members`, `questions`, `game_questions`, `answer_history`
- يوجد migration بسيط داخل الكود لإضافة `questions.options_json` و `games.paused` إذا كانت قاعدة بيانات قديمة.

## هيكل المشروع
```text
quiz-battle/
  backend/
    config/database.js      # SQLite + schema/migrations
    services/gameState.js   # تجميع حالة اللعبة
    server.js               # Express + API + Socket.IO
  frontend/
    admin/                  # لوحة الأدمن
    display/                # شاشة العرض
    team/                   # صفحة البازر للفريق
    css/style.css
    js/admin.js
    js/display.js
    js/team.js
  .env.example
  package.json
  README.md
```

## ملاحظات تشغيل مهمة
- كل الأجهزة لازم تكون على **نفس شبكة Wi-Fi**.
- على الموبايل لا تستخدم `localhost`؛ استخدم IPv4 الخاص بجهاز السيرفر.
- لو الموبايل لا يفتح الصفحة: تأكد من Windows Firewall (السماح لـ Node.js / المنفذ 3000 على الشبكة الخاصة).
- لو الشبكة تفصل الأجهزة عن بعض (AP Isolation) لن تعمل الاتصالات.
- التطبيق مصمم للاستخدام المحلي على LAN (بدون نظام صلاحيات/مستخدمين للأدمن).
