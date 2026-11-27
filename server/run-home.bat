@echo off
rem Runs the arena server on this computer and opens a free public https address with Cloudflare's quick tunnel.
rem Install cloudflared (free) first: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
cd /d "%~dp0\.."
if "%PORT%"=="" set PORT=8787
start "arena server" cmd /k node server\server.js
cloudflared tunnel --url http://localhost:%PORT%
