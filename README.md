<div align="center">

<img src="apps/ui/public/brand/bird-colored.svg" width="112" alt="Gugu">

# Gugu

### An open-source, local-first, agent-native personal workspace.

Bring your projects, files, notes, and calendar together.
Let AI organize your materials and track progress, so you have more time to create.

[![Desktop: macOS and Windows](https://img.shields.io/badge/Desktop-macOS%20%C2%B7%20Windows-625657?style=flat-square)](https://github.com/Coffeiz/gugu-workspace/releases)
[![Self-host: Docker](https://img.shields.io/badge/Self--host-Docker-54728a?style=flat-square&logo=docker&logoColor=white)](docs/quick-deploy_en.md)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-55796b?style=flat-square)](LICENSE)

[Website](https://www.gugugu.site) · [Download](https://github.com/Coffeiz/gugu-workspace/releases) · [Self-host](docs/quick-deploy_en.md) · [Documentation](docs/OVERVIEW_en.md) · [简体中文](README_zh.md)

</div>

<p align="center">
  <img src="docs/assets/workspace-en.png" width="100%" alt="Gugu workspace with the project board, calendar, and a Markdown preview">
</p>

## Features at a glance

<table>
  <tr>
    <td width="33%" valign="top"><strong>Project boards</strong><br>Stages, tasks, progress, and dedicated folders</td>
    <td width="33%" valign="top"><strong>Local files</strong><br>Existing folders, grid and list views, bulk actions, desktop drag and drop</td>
    <td width="33%" valign="top"><strong>File previews</strong><br>Image galleries, audio, video, Markdown edit suggestions, and Mermaid diagrams</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><strong>Notes</strong><br>Markdown editing and @ references to projects, files, and events</td>
    <td width="33%" valign="top"><strong>Infinite canvas</strong><br>Arrange ideas with sticky notes, images, and connections</td>
    <td width="33%" valign="top"><strong>Calendar</strong><br>Project milestones, events, and deadline reminders</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><strong>Workspace agent</strong><br>Organize files, update projects, and coordinate across sessions</td>
    <td width="33%" valign="top"><strong>Search and memory</strong><br>Full-text and image similarity search, knowledge bases, and local long-term memory</td>
    <td width="33%" valign="top"><strong>Models and media</strong><br>Local models, API keys (BYOK), transcription, and image generation</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><strong>Automation</strong><br>Scheduled tasks, custom skills, and MCP tools</td>
    <td width="33%" valign="top"><strong>Terminal and CLI</strong><br>Project working directories, interactive terminals, and the Gugu CLI</td>
    <td width="33%" valign="top"><strong>Messaging</strong><br>QQ, WeChat, Feishu, and Telegram</td>
  </tr>
</table>

Feature availability depends on your platform, model configuration, and workspace permissions.

## Open a project and pick up where you left off

An illustration commission, an animated short, an indie game, a novel in progress. Each project has room for its own working folder and production plan.

- **Files** — Source files, references, drafts, and deliverables.
- **Progress** — The current stage, completed tasks, and what to tackle next.
- **Notes** — Ideas, briefs, and feedback on revisions.
- **Schedule** — Milestones, review dates, and delivery deadlines.

When you switch projects, open the project editor to find the file you were working on alongside your next task.

<p align="center">
  <img src="docs/assets/project-en.gif" width="100%" alt="Choose a contact, rename and reorder stages, then switch from grid to list and expand project folders">
</p>

## Organize files and review your work with Gugu

Use the **file library** to find and sort assets across projects, or open files alongside tasks in the **project editor**. On desktop, link an existing folder and drag multiple files straight into your creative tools.

Browse images in the same folder or read Markdown in a formatted preview. Select a passage and click **Suggest an edit** to bring the text and a link to the file into GuguChat. Ask Gugu to revise the wording or turn the brief into tasks with time estimates.

**Smart views** show how the hours add up or how milestones fit together. When it’s time to deliver, ask Gugu to organize assets and check for missing files. Open the files or folders directly from **object cards** in the reply.

<p align="center">
  <img src="docs/assets/workflow-en.gif" width="100%" alt="Select a passage in a project brief, choose Suggest an edit, and review a breakdown of estimated hours in an expanded GuguChat window">
</p>

## Keep ideas, feedback, and deadlines connected

- **Notes and canvas** — Use `@` in notes to link projects, files, or events and jump back to the original work. Compare creative directions by placing references and sticky notes side by side on the canvas.
- **Calendar and reminders** — See milestones and deadlines across projects on one calendar to spot conflicts early. Set reminders and schedule recurring tasks.
- **Away from your desk** — Capture ideas or check progress through QQ, WeChat, Feishu, or Telegram. See [channel support](docs/agent/en/08-CHANNELS.md).

<p align="center">
  <img src="docs/assets/planning-en.gif" width="100%" alt="Follow a note to the brand canvas, review cover revisions, then open the calendar to check the handoff time">
</p>

## Meet Gugu, your workspace agent

Gugu connects your projects, files, notes, and calendar. It can turn feedback in your notes into project tasks and add delivery dates to your calendar. It can also write code and use the terminal, though coding isn’t its specialty.

- **Pick up where you left off.** Gugu uses the current workspace, conversation history, attachments, and tool results to understand the task. It can summarize long conversations and look up earlier discussions in other chats you have access to.
- **Keep your working preferences.** Long-term memory can retain details like file naming conventions and delivery preferences. When you need to check the original requirements, Gugu can search your knowledge base for the relevant documents.
- **Follow group conversations.** Gugu uses sender details and quoted replies to follow who’s talking to whom. With automatic replies enabled, it can wait for a pause and check the latest messages before deciding whether to respond. Group rules stay separate from personal preferences, and other members don’t inherit your workspace permissions.

Turn recurring workflows into [skills](docs/agent/en/05-TOOLS-AND-SKILLS.md), connect tools through MCP, or delegate subtasks to other agents. Learn more about [context](docs/agent/en/04-CONTEXT-ENGINEERING.md), [memory and reflection](docs/agent/en/07-MEMORY-AND-REFLECTION.md), and [group replies](docs/agent/en/12-GROUP-AUTO-REPLY-ALGORITHM.md).

## Keep your workspace on your computer

The desktop app works without a cloud account or a server. You can manage projects, organize files, write notes, and plan your schedule without setting up an AI model.

- **Keep files where they are.** Link an existing project folder and keep editing files in your usual creative tools. No upload required.
- **Switch models without starting over.** Gugu can store conversations and long-term memory on your computer. Whether you run Ollama locally or bring your own API key for a remote model, Gugu can reuse your naming conventions and delivery preferences in the same workspace.
- **Sync on your terms.** Run Web Host on your own server or NAS to sync projects, contacts, calendar events, regular notes, and canvases across devices. Files and attachments stay on the original device. Conversations and personal memory share a separate sync setting, off by default.

> Even with sync off, remote models and external tools may receive relevant messages, memory excerpts, or file contents to perform a task. See the [privacy policy](docs/legal/en/privacy.md).

## Get started

### Install the desktop app

1. Open [Releases](https://github.com/Coffeiz/gugu-workspace/releases) and select a 2.0 build. Beta builds are marked as pre-releases.
2. On **macOS (Apple Silicon)**, open the `.dmg` and drag Gugu to Applications. On **Windows (x64)**, run the `.exe` installer.

> **Desktop builds do not yet have a verified publisher signature.** Only continue if the installer came from this project's Releases page and the warning is about an unidentified developer or unrecognized app.
>
> - **macOS** — If Gugu is blocked on first launch, go to **System Settings → Privacy & Security**, find Gugu, click **Open Anyway**, and confirm.
> - **Windows** — If you see “Windows protected your PC,” select **More info → Run anyway**.

3. Start with a local account. Create a project, open its folder, and add your working files. The desktop app stores workspace records locally in SQLite.

### Self-host with Docker or a NAS

One container runs Web Host, the admin console, PostgreSQL, and Redis. For an existing installation, [check database compatibility and back up your data](docs/ops/deploy_en.md) before replacing the container.

- **Docker** — Follow the [quick start](docs/quick-deploy_en.md) to set `ADMIN_PASSWORD`, pull or build the image, and start the container. The example only accepts connections from the same computer.
- **NAS** — Pull the image for your device, map TCP port `9595`, and mount separate writable folders at `/data` and `/config`. See the [NAS guide](docs/ops/deploy_en.md) for offline import and backups.

Once `/health/ready` returns HTTP 200, open `/admin/login` on your server to configure it. Use the server root URL to open the workspace.

### Connect your devices and AI models

- **Sync** — In the desktop sign-in dialog, choose **Custom server**, enter the server root URL, and sign in with your web account. Enable automatic sync under **Privacy & Sync**. Conversations and memory have a separate switch.
- **AI** — Configure your own model or use one supplied by your server. Select a project workspace in GuguChat so the Agent knows which files to work with.

## Documentation

| I want to… | Start here |
| --- | --- |
| Explore the workspace | [Product overview](docs/product/overview_en.md) · [CLI](packages/cli/README.md) |
| Deploy or upgrade | [Docker](docs/quick-deploy_en.md) · [NAS, backups and migration](docs/ops/deploy_en.md) · [Shell sandbox](apps/web-host/deploy/bubblewrap/README.md) |
| Extend the Agent | [Agent guide](docs/agent/en/00-INDEX.md) · [Tools and skills](docs/agent/en/05-TOOLS-AND-SKILLS.md) · [Messaging](docs/agent/en/08-CHANNELS.md) |
| Understand what the Agent remembers | [Context](docs/agent/en/04-CONTEXT-ENGINEERING.md) · [Knowledge retrieval](docs/agent/en/06-RAG-AND-KNOWLEDGE.md) · [Memory](docs/agent/en/07-MEMORY-AND-REFLECTION.md) |
| Work on the code | [Architecture](docs/architecture/README.md) · [Shared UI](docs/frontend/README.md) · [Core](packages/core/README.md) · [Desktop](apps/desktop/README.md) · [Web Host](apps/web-host/README.md) |

[All documentation](docs/OVERVIEW_en.md) · [Changelog](CHANGELOG.md) · [Privacy](docs/legal/en/privacy.md) · [Terms](docs/legal/en/terms.md) · [Apache 2.0](LICENSE)

## Contributing

**Report a bug or suggest an improvement.** Search [existing issues](https://github.com/Coffeiz/gugu-workspace/issues) first. For bugs, include the version, platform, steps to reproduce, and expected and actual results. Remove credentials and private data from screenshots and logs. For a feature request, describe the task you want to complete and where you get stuck.

**Run Gugu locally.** Fork and clone the repository. With Node.js 26.13+ (26.x) and pnpm 12.30.1, run these commands from the repository root to start the desktop app on a supported platform.

```sh
pnpm --filter './apps/desktop...' --filter './apps/ui' install --frozen-lockfile
node apps/desktop/node_modules/electron/install.js
pnpm --dir apps/desktop dev
```

For server work, follow the [Web Host setup guide](apps/web-host/README.md). Desktop and web share the Vue interface and TypeScript Core. Put common behavior there and keep platform integrations in the host.

**Open a pull request.** Keep the change focused, update the relevant docs, and run [tests](docs/testing/README.md) and type checks for the affected packages. For user-visible changes, add a [bilingual Changeset](docs/ops/release.md). Use the [PR template](.github/PULL_REQUEST_TEMPLATE.md) to explain what changed, how you verified it, and what remains untested.

## Contact and community

<p align="center">
  <a href="https://www.gugugu.site">Gugu website</a> ·
  <a href="mailto:coffeiz216@gmail.com">coffeiz216@gmail.com</a> ·
  <a href="https://coffeiz.space">Personal website</a>
</p>

<p align="center">
  <img src="docs/assets/QRCode/QQGroup.jpg" width="148" alt="Scan with QQ to join the Gugu group"><br>
  <strong>QQ group</strong> · 699484238
</p>
