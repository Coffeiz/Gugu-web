<div align="center">

<img src="apps/ui/public/brand/bird-colored.svg" width="112" alt="Gugu">

# Gugu

### An open-source, agent-native personal workspace.

Give each project its own folder and let AI organize files, capture ideas, and track tasks.

[![Desktop: macOS and Windows](https://img.shields.io/badge/Desktop-macOS%20%C2%B7%20Windows-625657?style=flat-square)](https://github.com/Coffeiz/Gugu-web/releases)
[![Self-host: Docker](https://img.shields.io/badge/Self--host-Docker-54728a?style=flat-square&logo=docker&logoColor=white)](docs/quick-deploy_en.md)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-55796b?style=flat-square)](LICENSE)

[Website](https://www.gugugu.site) · [Download](https://github.com/Coffeiz/Gugu-web/releases) · [Self-host](docs/quick-deploy_en.md) · [Documentation](docs/OVERVIEW.md) · [简体中文](README_zh.md)

</div>

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="Workspace overview"><br>
  <sub>Image placeholder · Workspace overview</sub>
</p>

## Features at a glance

<table>
  <tr>
    <td width="33%" valign="top"><strong>Project boards</strong><br>Stages, tasks, progress, and dedicated folders</td>
    <td width="33%" valign="top"><strong>File manager</strong><br>Grid and list views, bulk actions, desktop drag and drop</td>
    <td width="33%" valign="top"><strong>File previews</strong><br>Image galleries, audio, video, Markdown edit suggestions, and Mermaid diagrams</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><strong>Notes</strong><br>Markdown editing and @ references to projects, files, and events</td>
    <td width="33%" valign="top"><strong>Infinite canvas</strong><br>Arrange ideas with sticky notes, images, and connections</td>
    <td width="33%" valign="top"><strong>Calendar</strong><br>Project milestones, events, and deadline reminders</td>
  </tr>
  <tr>
    <td width="33%" valign="top"><strong>Workspace agent</strong><br>Organize files, update projects, and coordinate across sessions</td>
    <td width="33%" valign="top"><strong>Search and memory</strong><br>Full-text and image similarity search, knowledge bases, and long-term memory</td>
    <td width="33%" valign="top"><strong>Models and media</strong><br>Bring your own API key, transcribe audio, and generate images</td>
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
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="Project editor demo · Switching projects, stages, tasks, and folders"><br>
  <sub>Image placeholder · Project editor demo · Switching projects, stages, tasks, and folders</sub>
</p>

## Manage projects with a built-in file manager

Browse your entire collection in the file library, or work directly with the files in front of you in the project editor.

| File library | Project workspace |
| --- | --- |
| Browse personal files and assets from all your projects | Focus on the current project’s source files and assets |
| Find and reuse files across folders | Open files while checking progress |
| Copy or move images, videos, and documents in batches | Switch between project files, personal files, and authorized workspaces |

Scan thumbnails for references, switch to a list to compare file sizes and modification dates, or flip through images in the same folder without leaving the preview.

On desktop, link an existing folder and drag multiple files into other apps. Keep using the creative tools you know and let Gugu keep the work organized.

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="File library and project editor side by side"><br>
  <sub>Image placeholder · File library and project editor side by side</sub>
</p>

## Suggest edits as you read

Review the document Gugu wrote without switching to source code. Markdown opens in preview mode with a centered reading column and clear spacing between headings and paragraphs. Wide tables scroll sideways without moving the rest of the page.

**Select a passage and click “Suggest an edit.”** Gugu adds the selected text and a reference to the source file to your chat draft. Describe the change and send it. No need to paste a file path or explain which paragraph you mean.

Prefer to make a quick fix yourself? Switch to source mode in an editable document, make the change, then return to the preview to check the layout.

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="Selecting a passage in Markdown preview and suggesting an edit in GuguChat"><br>
  <sub>Demo placeholder · Select text → Suggest an edit → Add instructions in GuguChat</sub>
</p>

## Let AI handle the repetitive work

Choose a project workspace and describe how you organize files and what you need to deliver. The agent can read and write project files, update tasks, and schedule events.

- **Sort incoming assets.** Create folders by purpose, rename files, or copy them into place. Limit changes to new arrivals to leave linked assets untouched.
- **Plan production.** Turn the brief and deadline into stages and tasks, leaving time for review and revisions.
- **Capture ideas.** Save a thought from a conversation as a note linked to the project.
- **Prepare a handoff.** Check the delivery folder against the brief, flag missing files, and write a guide for the client.

In GuguChat, open an **object card** in a reply to jump straight to the project, file, or note and keep editing. The agent can also use **smart views** to show milestones on a timeline or compare data in a filterable chart.

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="GuguChat organizing files and the results in the file library"><br>
  <sub>Image placeholder · GuguChat organizing files and the results in the file library</sub>
</p>

## Keep feedback connected to the work

Jot down an idea or ask Gugu to turn decisions from a conversation into a note. Write in Markdown and use `@` to reference projects, files, and calendar events. When you revisit feedback, open the file it refers to directly from the note.

To compare creative directions, arrange and connect references, sticky notes, and projects on an infinite canvas.

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="Linked notes and visual references"><br>
  <sub>Image placeholder · Linked notes and visual references</sub>
</p>

## Spot overlapping deadlines

See milestones and delivery dates across projects alongside your calendar events. Set reminders and schedule recurring tasks. Away from your desk, capture ideas or check progress through QQ, WeChat, Feishu, or Telegram. [Channel support](docs/agent/en/08-CHANNELS.md) varies by platform and permissions.

## How the built-in Agent Harness works

You can organize projects and files without configuring an AI model. When you connect one, Gugu gives the agent tools to work on the same projects you see on screen.

- **Context and memory** — Select a workspace, look up previous material, and carry decisions across conversations. [Context](docs/agent/en/04-CONTEXT-ENGINEERING.md) · [Memory](docs/agent/en/07-MEMORY-AND-REFLECTION.md)
- **Tools and skills** — Turn recurring steps into reusable skills, connect MCP services, and delegate subtasks. [Tools and skills](docs/agent/en/05-TOOLS-AND-SKILLS.md)
- **Models and permissions** — Bring your own API key or use models configured on your server. Voice and image capabilities depend on the provider. File access follows workspace permissions. Shell execution depends on the host’s sandbox policy.

## Get started

1. **Desktop** — Choose a macOS or Windows installer from [Releases](https://github.com/Coffeiz/Gugu-web/releases). Open a local workspace and create your first project.
2. **Self-hosting** — To run Gugu in a browser, follow the [Docker guide](docs/quick-deploy_en.md). For an existing installation, check the [upgrade and backup guide](docs/ops/deploy.md) first.
3. **Optional AI setup** — Connect a model, select the project workspace in GuguChat, and specify which folder to work in and what to do.

## Architecture and documentation

Desktop runs Electron with local SQLite. The self-hosted web app runs Fastify with PostgreSQL and Redis. Both share the Vue workspace and TypeScript Core. The same project can be edited through the UI or through authorized agent tools.

[Agent guide](docs/agent/en/00-INDEX.md) · [Architecture](docs/architecture/monorepo.md) · [Desktop development](apps/desktop/README.md) · [Web Host development](apps/web-host/README.md) · [CLI](packages/cli/README.md) · [Changelog](CHANGELOG.md)

[Privacy](docs/legal/en/privacy.md) · [Terms](docs/legal/en/terms.md) · [Apache 2.0](LICENSE)

## Contributing

[Issues](https://github.com/Coffeiz/Gugu-web/issues) and pull requests are welcome. Include steps to reproduce bugs and remove credentials and private data from screenshots and logs.

[Email](mailto:coffeiz216@gmail.com) · [Website](https://coffeiz.space)

<p align="center">
  <img src="docs/assets/preview-placeholder.svg" width="100%" alt="QQ group QR code"><br>
  <sub>Image placeholder · QQ group QR code</sub>
</p>
