<div align="center">

# Foundry

**One workspace where code, tasks, docs, chat and a whiteboard know about each other.**

![Node.js](https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white) ![Preact](https://img.shields.io/badge/Preact-673AB8?style=flat-square&logo=preact&logoColor=white) ![Yjs](https://img.shields.io/badge/Yjs-555555?style=flat-square)

<img src="docs/screenshot.jpg" width="860" alt="Foundry">

</div>

One workspace for building things: code, tasks, docs, chat and a calendar that know about each other. It runs on this laptop.

## Quick start
```bash
git clone https://github.com/jkernel2711/foundry.git
cd foundry
cd app && npm install && node build.mjs
node server/index.js
```
Open http://127.0.0.1:7640.

On a Mac you can double-click **`OPEN.command`** instead. Needs macOS and Node.js. [Ollama](https://ollama.com) is optional and adds the AI features.

## How the parts connect
- **Start a task** and your edits count towards it: the files you touch and the time you spend coding.
- **Commit** and the task gets the commit. Write `#12` to link, or `Closes #12` to finish it. This works from the terminal too.
- **TODO, FIXME, HACK and BUG comments** show up on the Board, ready to become tasks.
- **Type `#12`, `@name` or `game.js:40`** in chat or a doc and it becomes a link.
- **Plan with AI** turns a goal into tasks. **Build with AI** writes a task's code for you to review.
- **History** plays the project back, commit by commit.

## Canvas, AI in chat, and more
- **Canvas** is a shared whiteboard: sticky notes, shapes, arrows and drawing, with everyone's cursors live. Select notes and press **Make a task** to put them on the board. Task cards on the canvas stay up to date.
- **@ai in chat** asks the local AI in front of everyone. It can look things up in the project and add tasks. It cannot change files from chat.
- **Follow someone** by clicking their picture at the top. Your window goes where they go until you press Stop.
- **History** can run a web project as it was at any commit: choose **Run it as it was**.
- The AI uses the largest Ollama model that takes up to 40% of this Mac's memory. You can pick another in the AI panel; chat always uses the default.

## Teammates
1. Click **Team**, type a name and press **Add**. Choose which projects they can open.
2. Press **Copy invite link** and send it to that person only. The first time, Foundry asks to let teammates join on this Wi-Fi. If macOS asks about incoming connections, allow them.
3. They open the link on their own computer, on the same Wi-Fi. There is nothing to install.

Each link signs in one person. You can make a new link, cancel it, or remove the person at any time. Only you, the host, can create or delete projects, manage the team, or give a project internet access. Joining is off each time Foundry starts; turn it on in **Team** and the same links work again, unless your Mac's network address changed, in which case copy a new link.

Teammates can edit files and run programs on this Mac inside the project's sandbox, so invite people you trust. The connection is not encrypted, so use a network you trust, not a public one. Teammates cannot join over the internet yet.

You can also be several people on this Mac: click your picture, and give each browser window a different person.

## Google Workspace, Teams and others
Nothing is connected, and nothing is sent anywhere. You can move work by file:
- Calendar: import and export `.ics` (Google, Outlook, Apple). Repeating events come in once, on their first date.
- Tasks: export `.csv` for Sheets, Excel or Planner.
- Docs: Markdown files, and a status report you can paste into any chat.

## What stays on the laptop
Foundry listens on this Mac only, unless you let teammates join on your Wi-Fi. The AI is Ollama on this Mac. Project code runs in a macOS sandbox that can see its own folder and nothing else of yours, and has no internet unless you turn it on in that project's settings. One thing to know: a server that you write can accept visitors from your Wi-Fi if it listens on every address, so listen on `127.0.0.1`, as the templates do. There is no limit on processor or memory use.

## Folders
- `projects/` your projects, as ordinary folders with Git
- `data/` people, tasks, chat and calendar; `data/trash/` holds anything you delete
- `app/` the code. Run `npm test` in there for the checks
