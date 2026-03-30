# ⚡ CyberBot — Discord Multi-Function Bot

A feature-rich Discord bot with a **cyberpunk neon-style** web panel.

## ✨ Modules
| Module | Commands | Description |
|---|---|---|
| 👋 Welcome Bot | Auto | Greets new members with custom embed |
| 🎉 Giveaway | `!gstart` `!gend` `!greroll` | Full giveaway with 🎉 reaction entries |
| 📊 Poll | `!poll` | Reaction polls up to 9 options |
| 🎲 Fun | `!roll` `!pick` `!8ball` `!coinflip` | Random games |
| ℹ️ Info | `!userinfo` `!serverinfo` `!ping` `!avatar` | User & server info |
| 💬 Auto-Reply | Auto | Keyword-triggered responses |

## 🚀 EkNodes Startup Command
```bash
if [[ -f /home/container/package.json ]]; then npm install; fi; /usr/local/bin/node /home/container/index.js
```

## Environment Variables
| Variable | Example |
|---|---|
| `SERVER_PORT` | `10041` |

## Commands
```
!gstart <mins> <winners> <prize>   Start giveaway
!gend <id>                         End early
!greroll <id>                      Re-roll winner
!poll <q> | <opt1> | <opt2>        Create poll
!roll [max]    !coinflip            Random number / coin
!pick a | b    !8ball <q>          Pick / 8-ball
!userinfo      !serverinfo         !ping   !avatar
!help                               All commands
```

## Auto-Reply Format (panel, one per line)
```
hello=Hey there! 👾
thanks=You're welcome!
```

## Welcome Variables
`{user}` `{server}` `{count}` `{name}`

## File Structure
```
index.js    panel.html    package.json    .npm/bot.txt
```
MIT License
