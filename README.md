# Markdown Twin 🚀
### Side-by-Side Synchronized Markdown & Rich Text Desktop Editor

Markdown Twin is a standalone Windows desktop application designed for seamless bidirectional markdown authoring. It features two side-by-side editing panes—one for raw Markdown syntax and one for visual Rich Text WYSIWYG—with real-time two-way synchronization and classic, traditional rich text toolbars at the top of each pane.

---

## ✨ Features

- **Side-by-Side Dual Panes:**
  - **Left Pane:** Markdown source editor with line numbers, code indentation, and syntax-inserting toolbar.
  - **Right Pane:** WYSIWYG rich text editor styled like a classic document editor with formatting toolbar.
- **True Bidirectional Synchronization:**
  - Changes in Markdown immediately update the Rich Text side.
  - Changes in Rich Text immediately serialize and update the Markdown side.
  - Anti-feedback loops and smart debounce ensure typing feels silky smooth without cursor jumps.
- **Traditional Toolbars (No Notion-style block popups):**
  - **Markdown Toolbar:** Headings (`#`, `##`, `###`), Bold (`**`), Italic (`*`), Strikethrough (`~~`), Inline Code (`` ` ``), Lists (bullet, numbered, checklist), Blockquotes (`>`), Code blocks (```` ``` ````), Tables, Links, Images, and Horizontal rules.
  - **Rich Text Toolbar:** Block Format Selector (Paragraph, H1-H4), Bold, Italic, Underline, Strikethrough, Inline Code, Bullet List, Numbered List, Checklist, Blockquote, Preformatted Code Block, Interactive Table Generator, Link Dialog, Image Dialog, Horizontal Rule, and Clear Formatting.
- **Interactive Checklists:**
  - Click checkboxes in the rich text pane to toggle `- [ ]` and `- [x]` in the markdown source in real time.
- **Synchronized Scrolling:**
  - Proportional scroll synchronization between both panes (can be toggled ON/OFF with one click).
- **File Management:**
  - Native file open & save dialogs (`Ctrl+O`, `Ctrl+S`, `Ctrl+Shift+S`, `Ctrl+N`).
  - Unsaved change warning on exit or new document.
  - Dirty indicator (`*`) and document path tracking.
  - Export document as clean standalone HTML.
- **Windows "Open With" Integration:**
  - Automatically loads files passed as Windows command-line arguments when double-clicked or opened via "Open With".
  - One-click "Register Open With in Windows" button in the app and bundled `.reg` registration file.
- **Standalone Windows Executable:**
  - Ready-to-run `.exe` located in `dist/win-unpacked/MarkdownTwin.exe` and single portable executable in `dist/`.

---

## ⌨️ Keyboard Shortcuts

| Shortcut | Description |
| :--- | :--- |
| `Ctrl + S` | Save file |
| `Ctrl + Shift + S` | Save As |
| `Ctrl + O` | Open markdown file |
| `Ctrl + N` | New document |
| `Ctrl + B` | Bold |
| `Ctrl + I` | Italic |
| `Ctrl + U` | Underline (Rich Text) |
| `Ctrl + Z` / `Ctrl + Y` | Undo / Redo |
| `Tab` / `Shift + Tab` | Indent / Unindent 2 spaces in Markdown |
| `Enter` (in list) | Auto-continue bullet, numbered, or task list |

---

## 🚀 Running the App

### Option 1: Launch the Installed App (Fastest)
A local copy is installed at:
```
%LOCALAPPDATA%\Programs\MarkdownTwin\MarkdownTwin.exe
```
Launch it from the **Markdown Twin** Start Menu shortcut (pin it for one-click access). It opens in about a second.

> **Avoid `MarkdownTwin-Standalone-*.exe` for daily use.** The portable build is a self-extracting archive: every launch unpacks the whole Electron runtime (~300 MB) to a temp folder, adding roughly 8 seconds before the editor even starts.

### Option 2: Build a Proper Installer
```powershell
npm run build:installer
```
This produces `dist\MarkdownTwin-Setup-1.0.0.exe`, which installs to a local folder and registers `.md` / `.markdown` file associations.

### Option 3: Run in Development Mode
```powershell
npm start
```

### Option 4: Associate with `.md` files
- Click the **Register "Open with"** button in the top right of the application header (run from the installed copy so it records the fast local path), or
- Double click `register-md-association.reg` in the project root to register with Windows.
