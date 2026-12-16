# Faisal Discord Bot + Dashboard (single-server mode)

## Important security
The Discord token was shared in chat. Treat it as exposed and reset it in Discord Developer Portal before deploying. Never put a real token in GitHub or inside this ZIP.

## FadeHost setup
Add exactly these environment variables:
- `DISCORD_TOKEN`: the NEW token from Discord Developer Portal
- `DASHBOARD_PASSWORD`: your private dashboard password
- `SESSION_SECRET`: a long random secret string

You do NOT need to find the server ID or configure a port manually unless FadeHost explicitly asks for one. The app uses the port supplied by the host, or 3000 as a local fallback.

## GitHub
Upload the contents of this folder to your repository. Do not upload `.env`, real tokens, or passwords.
Build/install command: `npm install`
Start command: `npm start`

## Single-server behavior
The bot automatically selects the first server it is in, saves that server ID in `data/config.json`, and leaves any other server it joins. Keep `data/` persistent on the host so it remembers the selected server after restarts. If persistent storage is unavailable and the config is lost, the bot may select whichever server is first after restart; test this before relying on it.

## Discord setup
Enable Server Members Intent and Message Content Intent in Discord Developer Portal.
Invite with appropriate permissions: View Channels, Send Messages, Read Message History, Manage Channels, Kick Members, Ban Members. Keep the bot's role above roles it must moderate.
The host must support a persistent Node.js process and expose an HTTP port for the dashboard.

## Features
Welcome messages (channel and DM), image/GIF upload, ticket panel, private ticket channels, staff claim/close buttons, channel announcements, and role-restricted Arabic shortcuts.
Mass unsolicited DMs are intentionally not included. DM delivery for welcome messages depends on each member's privacy settings.
