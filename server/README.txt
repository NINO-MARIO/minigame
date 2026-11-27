ZOMBIE WAREHOUSE - arena server
================================
Needs Node.js 18 or newer. No packages to install.
Run on your computer:   node server/server.js      then open http://localhost:8787

================================================================
PUT IT ON RENDER (FREE WEB SERVICE) - STEP BY STEP
================================================================
1. Make a free GitHub account and create a new repository (for example "zombie-warehouse").
   Upload everything in the minigame folder to it (index.html, minigame.html, config.js,
   assets/, server/, .gitignore). Do not upload server/data.json.
2. Make a free Render account at https://render.com (sign in with GitHub).
3. In Render choose "New +" -> "Blueprint", pick the repository. Render reads server/render.yaml.
   Confirm, and wait for the first deploy (a few minutes). The address looks like
   https://zombie-warehouse.onrender.com . Open it: the game front page comes up.
4. Share that address with your friends. Nothing else to configure: the page and the server
   are the same address.

What to expect on the free plan
- The service sleeps after about 15 minutes with no visitors. The next visit wakes it;
  the game shows "กำลังเปิดเซิร์ฟเวอร์..." and joins as soon as it is awake (about 30 seconds).
- Scores are kept in memory and on the local disk. The free disk is erased on a restart
  (Render restarts after deploys and sometimes on its own), so the leaderboard can reset.
- To keep the leaderboard across restarts, use any free store that speaks plain HTTP:
  set STORE_URL to its address (GET returns {"board":{...}}, PUT accepts the same body) and
  STORE_KEY if it needs a key (sent as "Authorization: Bearer ...").
  In Render: Environment -> add STORE_URL and STORE_KEY.

================================================================
OTHER OPTIONS
================================================================
- Your own computer + Cloudflare quick tunnel: run-home.sh / run-home.bat (free, no account;
  the address changes every run and the computer must stay on).
- Oracle Cloud Always Free VM with Docker: Dockerfile in this folder
  (docker build -f server/Dockerfile -t zombie-warehouse .   then   docker run -d -p 80:8787 zombie-warehouse)

================================================================
API
================================================================
    POST /api/join                   join the open arena now, or pick a room with {"arena": id} (404 unknown, 409 full); returns arena, seed, token
    GET  /api/arenas                 the rooms with players in them now (id, seed, players, capacity)
    POST /api/room/sync              the shared arena (monsters and players): send your moves and swings, get the room back
                                     (the server decides every hit and hook; the first swing to reach it wins)
    GET  /api/room/world?arena=id    the field: trees in the forest, pillars and ruins to hook onto (sent once)
    POST /api/presence               share your position in the arena
    GET  /api/presence?arena=ID      who is in the arena
    POST /api/submit                 send a finished run; the server replays it and returns 202 + id
    GET  /api/submit?id=ID           the verdict (200 verified, 422 rejected)
    GET  /api/leaderboard?limit=50   the best verified score per player
    GET  /health                     status check (Render uses it)

Tests (run from the server folder):  node test_server.js   node codec_test.js   node store_test.js   node peers_test.js   node rooms_test.js   node room_test.js   node room_http_test.js
