# ST-Copilot (Fork)

An Out-of-Character AI assistant and world-management extension for [SillyTavern](https://docs.sillytavern.app/), maintained as a fork of [Supker/ST-Copilot](https://github.com/Supker/ST-Copilot).

[![SillyTavern Extension](https://img.shields.io/badge/SillyTavern-Extension-blue.svg)](https://docs.sillytavern.app/)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

ST-Copilot works outside the roleplay transcript. It provides a separate chat surface for brainstorming, continuity checks, character and lore management, context construction, and prompt engineering.

## Fork Highlights

### Context and continuity

- **Personal-extension compatibility:** adds optional context integration for my private **Plot Tracker** and **Location Atlas** extensions, plus **Summaryception** compatibility with my own fork. These integrations are tailored specifically to my local setup and personal workflow.
- **Redesigned request context inspector:** exposes the assembled request and its context categories in a clearer, category-based view.
- **Configurable displayed message limit:** lets users control how many chat messages are rendered instead of relying on a fixed display window.
- **Session-only payloads:** Copilot sessions are only created when actually needed, reducing unnecessary session data.

### Character Manager

- Dedicated Character Manager with create and edit workflows.
- A formatted, single-surface description editor for character and persona descriptions.
- Real bold and italic formatting, colored bullets and labels, and in-editor search highlights.
- Markdown and plain-text source stay synchronized; highlighting never changes the saved value or API payload.
- Undo and redo support in character editing.
- Expanded editor and manager overlays include mobile-safe viewport geometry and full-bleed panel behavior.

### Prompt management

- Native preset prompt manager integrated into the extension.
- Custom Quick Prompts with icons, macros, ordering, and reusable shortcuts.
- System prompt overrides for individual sessions and larger prompt workflows.

### Chat and window experience

- Additional alternate-swipe controls and an emoji button.
- Draggable and resizable window geometry that remains clamped to the visible viewport.
- Improved mobile overlays and compact panels.
- Search, message swiping, regeneration, streaming, and focus-aware behavior.
- Low-performance mode for reduced UI blur and paint cost.

## Core Features

| Area | Features |
| :--- | :--- |
| **Copilot chat** | Independent sessions, streaming responses, message swipes, regeneration, favorites, and copy/edit controls. |
| **Context control** | Recent-message slider, exact message picker, lorebook inclusion controls, character/persona data, author notes, system prompts, and raw payload inspection. |
| **Lorebook tools** | Browse and edit lorebooks, review AI proposals, compare diffs, override keyword activation, and track entries used in context. |
| **Character tools** | Create or edit character cards, descriptions, personality, scenario, greetings, tags, and alternate messages. |
| **Chat editing** | Propose bulk modifications or removals to chat message ranges and review changes before applying them. |
| **Attachments** | Add text files and images, view attachments, and use supported vision or image-captioning workflows. |
| **Statistics** | Track messages, regeneration, active sessions, lorebook edits, and token usage across configurable time ranges. |
| **Theming** | Presets, custom colors, transparency, blur, optional backgrounds, and theme import/export. |

## Context Inspector

The request inspector shows the final context assembled for a Copilot request. It is organized into categories, making it easier to verify:

- Which conversation messages are included.
- Which character, persona, and narrative fields are active.
- Which lorebook entries are injected.
- Which optional integrations contributed continuity data.
- How the prompt, payload, and limits affect the outgoing request.

## Character Description Editor

Character and persona description editing uses one editable content surface. Markdown markers remain in the source text while emphasis and bullet formatting are displayed inside the editor. Search matches can be navigated with previous/next controls and match counts remain available.

When saving or constructing prompts, the implementation reads the plain-text source rather than generated highlight markup.

## Installation

1. Open SillyTavern and enter the **Extensions** menu.
2. Choose **Install Extension**.
3. Enter:

   ```text
   https://github.com/haruny8/ST-Copilot
   ```

4. Restart or refresh SillyTavern.
5. Open ST-Copilot from the Extensions menu or use `Alt+Shift+C`.

To update an existing install, use SillyTavern's extension update mechanism or pull the latest changes from this fork.

## Configuration

Open the ST-Copilot settings window to configure:

- API/profile routing and generation options.
- Context depth and included SillyTavern data.
- Lorebook and location/continuity integrations.
- Character and session overrides.
- Prompt presets and Quick Prompts.
- Theme, window, performance, and notification behavior.

Settings can be defined globally and overridden for individual Copilot sessions where supported.

## Compatibility and Maintenance

This repository is an actively modified fork and does not mirror the latest upstream 3.x source tree. Its current codebase and manifest identify the extension as version `2.7.5`.

Changes in this fork focus on:

- Better context transparency and continuity controls.
- Character editing and mobile overlay reliability.
- Window viewport handling and responsive layout.
- Session and payload efficiency.
- Native prompt management.
- Fork-specific fixes and small workflow improvements.

## Development

This is a browser extension loaded directly by SillyTavern. Its main entry points are:

- `index.js` — extension initialization and event wiring.
- `api.js` / `session.js` — request assembly and session state.
- `features/` — Character, Lorebook, Chat Edit, Stats, and prompt features.
- `ui/` — chat, settings, prompt manager, widgets, and window UI.
- `css/` and `main.css` — fork-specific layout and theme styling.

After changing JavaScript or CSS, reload SillyTavern completely before validating behavior. The Character Manager and expanded description editors should be checked in the actual browser UI, especially editing, paste, selection across wrapped lines, search navigation, save/cancel, and mobile geometry.

## Original Project

The original upstream project is maintained at [Supker/ST-Copilot](https://github.com/Supker/ST-Copilot).

## License

MIT — see [LICENSE](LICENSE).