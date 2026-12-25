/**
 * Markdown Twin - Dual Synchronized Editor
 * Real-time bidirectional synchronization between Markdown Source and Rich Text WYSIWYG
 */

(function () {
  'use strict';

  // State
  let currentFilePath = null;
  let currentFileName = 'Untitled.md';
  let isDirty = false;
  let isSyncing = false; // Prevents recursive loops
  let syncScrollEnabled = true;
  let isScrolling = false;
  let scrollTimeout = null;
  let viewMode = 'split'; // 'split' | 'md-only' | 'rich-only'
  let lastFocusedEditor = 'md'; // 'md' | 'rich' - which pane shortcuts should target
  let lastDirtyReport = ''; // Avoid sending duplicate dirty-state messages over IPC

  // Converters
  let localTurndown = null;

  // DOM Elements
  const workspace = document.getElementById('workspace');
  const markdownPane = document.getElementById('markdownPane');
  const richPane = document.getElementById('richPane');
  const dragResizer = document.getElementById('dragResizer');

  const mdEditor = document.getElementById('mdEditor');
  const mdLineNumbers = document.getElementById('mdLineNumbers');
  const richEditor = document.getElementById('richEditor');
  const richScrollContainer = document.getElementById('richScrollContainer');

  const fileNameDisplay = document.getElementById('fileNameDisplay');
  const dirtyIndicator = document.getElementById('dirtyIndicator');
  const statusMessage = document.getElementById('statusMessage');
  const syncStatus = document.getElementById('syncStatus');

  const statWords = document.getElementById('statWords');
  const statChars = document.getElementById('statChars');
  const statLines = document.getElementById('statLines');
  const statCursor = document.getElementById('statCursor');

  // Buttons
  const btnNew = document.getElementById('btnNew');
  const btnOpen = document.getElementById('btnOpen');
  const btnSave = document.getElementById('btnSave');
  const btnSaveAs = document.getElementById('btnSaveAs');
  const btnExportHtml = document.getElementById('btnExportHtml');
  const btnSyncScroll = document.getElementById('btnSyncScroll');
  const btnThemeToggle = document.getElementById('btnThemeToggle');
  const themeIconSun = document.getElementById('themeIconSun');
  const themeIconMoon = document.getElementById('themeIconMoon');
  const btnRegisterOpenWith = document.getElementById('btnRegisterOpenWith');
  const btnShortcutsHelp = document.getElementById('btnShortcutsHelp');

  // View switch buttons
  const viewSplit = document.getElementById('viewSplit');
  const viewMdOnly = document.getElementById('viewMdOnly');
  const viewRichOnly = document.getElementById('viewRichOnly');

  // Modals
  const modalOverlay = document.getElementById('modalOverlay');
  const modalTitle = document.getElementById('modalTitle');
  const modalBody = document.getElementById('modalBody');
  const modalClose = document.getElementById('modalClose');
  const modalCancel = document.getElementById('modalCancel');
  const modalSubmit = document.getElementById('modalSubmit');

  const shortcutsModal = document.getElementById('shortcutsModal');
  const shortcutsClose = document.getElementById('shortcutsClose');
  const shortcutsOk = document.getElementById('shortcutsOk');

  // Initial Markdown sample template
  const defaultMarkdown = `# Welcome to Markdown Twin! 🚀

A modern, side-by-side **Markdown** and **Rich Text** editor with standard toolbars on both sides and real-time two-way synchronization.

---

### Features at a Glance:
- **Two-way Synchronized:** Edit on either pane; changes immediately sync to the other.
- **Classic Toolbars:** Standard rich text editor toolbars at the top of both sides.
- **GFM Table Support:** Create and edit tables seamlessly.
- **Interactive Checklists:** Check and uncheck tasks in the rich text pane!

### Interactive Task List:
- [x] Create project architecture
- [x] Build dual-pane interface with toolbars
- [ ] Try editing in both sides
- [ ] Test saving and opening files

### Sample Table:
| Feature | Markdown Side | Rich Text Side |
| :--- | :--- | :--- |
| Formatting | Markdown Syntax (\`**bold**\`) | Visual WYSIWYG (**bold**) |
| Toolbars | Syntax Wrappers | Word Processor Controls |
| Sync | Instant | Instant |

> *"Simplicity is prerequisite for reliability."* — Edsger W. Dijkstra

\`\`\`javascript
// Enjoy clean, synchronized markdown editing!
function greet() {
  console.log("Welcome to Markdown Twin!");
}
\`\`\`
`;

  /* ==========================================================================
     Converters Setup (Marked & Turndown)
     ========================================================================== */
  function initConverters() {
    try {
      if (typeof window.marked !== 'undefined') {
        const markedInstance = window.marked.marked || window.marked;
        if (typeof markedInstance.setOptions === 'function') {
          markedInstance.setOptions({
            gfm: true,
            breaks: true
          });
        }
      }

      if (typeof window.TurndownService !== 'undefined') {
        localTurndown = new window.TurndownService({
          headingStyle: 'atx',
          hr: '---',
          bulletListMarker: '-',
          codeBlockStyle: 'fenced',
          emDelimiter: '*'
        });

        if (window.turndownPluginGfm && window.turndownPluginGfm.gfm) {
          localTurndown.use(window.turndownPluginGfm.gfm);
        }

        localTurndown.addRule('fencedCodeBlock', {
          filter: function (node) {
            return (
              node.nodeName === 'PRE' &&
              node.firstChild &&
              node.firstChild.nodeName === 'CODE'
            );
          },
          replacement: function (content, node) {
            const code = node.firstChild.textContent || '';
            const className = node.firstChild.getAttribute('class') || '';
            const langMatch = className.match(/language-(\S+)/);
            const lang = langMatch ? langMatch[1] : '';
            return '\n\n```' + lang + '\n' + code.replace(/\n+$/, '') + '\n```\n\n';
          }
        });
      }
    } catch (e) {
      console.warn('Error initializing in-page converters:', e);
    }
  }

  function convertMarkdownToHtml(md) {
    // 1. Try electronAPI
    if (window.electronAPI && typeof window.electronAPI.markdownToHtml === 'function') {
      const res = window.electronAPI.markdownToHtml(md);
      if (res !== null && res !== undefined) return res;
    }
    // 2. Try window.marked
    if (typeof window.marked !== 'undefined') {
      const markedInstance = window.marked.marked || window.marked;
      if (typeof markedInstance.parse === 'function') {
        return markedInstance.parse(md || '');
      }
    }
    return md || '';
  }

  function convertHtmlToMarkdown(html) {
    // 1. Try electronAPI
    if (window.electronAPI && typeof window.electronAPI.htmlToMarkdown === 'function') {
      const res = window.electronAPI.htmlToMarkdown(html);
      if (res !== null && res !== undefined) return res;
    }
    // 2. Try localTurndown
    if (localTurndown && typeof localTurndown.turndown === 'function') {
      return localTurndown.turndown(html || '');
    }
    return html || '';
  }

  /* ==========================================================================
     Initialization
     ========================================================================== */
  function init() {
    initConverters();
    loadSavedTheme();
    setupEventListeners();
    setupMarkdownToolbar();
    setupRichToolbar();
    setupResizer();
    setupKeyboardShortcuts();
    setupElectronIPC();

    // Load initial content
    setEditorContent(defaultMarkdown, false);
    updateStatus('Ready');
  }

  /* ==========================================================================
     Two-Way Synchronization Engine
     ========================================================================== */

  // Markdown -> Rich Text Sync
  function syncFromMarkdown() {
    if (isSyncing) return;
    isSyncing = true;

    try {
      const mdText = mdEditor.value;
      const html = convertMarkdownToHtml(mdText);

      // Only update rich editor if HTML differs
      if (richEditor.innerHTML !== html) {
        richEditor.innerHTML = html;
        attachCheckboxListeners();
      }

      updateLineNumbers();
      updateStatistics();
      setDirty(true);
      updateStatus('Synced to Rich Text');
    } catch (err) {
      console.error('Error syncing from Markdown:', err);
    } finally {
      isSyncing = false;
    }
  }

  // Rich Text -> Markdown Sync
  function syncFromRich() {
    if (isSyncing) return;
    isSyncing = true;

    try {
      const html = richEditor.innerHTML;
      const mdText = convertHtmlToMarkdown(html);

      // Only update md editor if text differs
      if (mdEditor.value !== mdText) {
        mdEditor.value = mdText;
      }

      updateLineNumbers();
      updateStatistics();
      setDirty(true);
      updateStatus('Synced to Markdown');
    } catch (err) {
      console.error('Error syncing from Rich Text:', err);
    } finally {
      isSyncing = false;
    }
  }

  // Set editor content programmatically
  function setEditorContent(mdText, markAsDirty = false) {
    isSyncing = true;
    try {
      mdEditor.value = mdText;
      const html = convertMarkdownToHtml(mdText);
      richEditor.innerHTML = html;
      attachCheckboxListeners();

      updateLineNumbers();
      updateStatistics();
      setDirty(markAsDirty);
    } catch (err) {
      console.error('Error setting editor content:', err);
    } finally {
      isSyncing = false;
    }
  }

  // Interactive Task List Checkboxes in Rich Text
  function attachCheckboxListeners() {
    const checkboxes = richEditor.querySelectorAll('input[type="checkbox"]');
    checkboxes.forEach((cb) => {
      cb.removeAttribute('disabled');
      cb.onchange = (e) => {
        if (e.target.checked) {
          e.target.setAttribute('checked', 'checked');
        } else {
          e.target.removeAttribute('checked');
        }
        syncFromRich();
      };
    });
  }

  /* ==========================================================================
     Synchronized Scrolling
     ========================================================================== */
  function setupScrollSync() {
    mdEditor.addEventListener('scroll', () => {
      mdLineNumbers.scrollTop = mdEditor.scrollTop;
      updateCursorPosition();

      if (!syncScrollEnabled || isScrolling) return;
      isScrolling = true;

      const maxMdScroll = mdEditor.scrollHeight - mdEditor.clientHeight;
      if (maxMdScroll > 0) {
        const scrollPercent = mdEditor.scrollTop / maxMdScroll;
        const maxRichScroll = richScrollContainer.scrollHeight - richScrollContainer.clientHeight;
        richScrollContainer.scrollTop = scrollPercent * maxRichScroll;
      }

      clearTimeout(scrollTimeout);
      scrollTimeout = setTimeout(() => { isScrolling = false; }, 40);
    });

    richScrollContainer.addEventListener('scroll', () => {
      if (!syncScrollEnabled || isScrolling) return;
      isScrolling = true;

      const maxRichScroll = richScrollContainer.scrollHeight - richScrollContainer.clientHeight;
      if (maxRichScroll > 0) {
        const scrollPercent = richScrollContainer.scrollTop / maxRichScroll;
        const maxMdScroll = mdEditor.scrollHeight - mdEditor.clientHeight;
        mdEditor.scrollTop = scrollPercent * maxMdScroll;
        mdLineNumbers.scrollTop = mdEditor.scrollTop;
      }

      clearTimeout(scrollTimeout);
      scrollTimeout = setTimeout(() => { isScrolling = false; }, 40);
    });
  }

  /* ==========================================================================
     Markdown Source Toolbar & Helpers
     ========================================================================== */
  function wrapSelection(before, after = before, defaultText = 'text') {
    mdEditor.focus();
    const start = mdEditor.selectionStart;
    const end = mdEditor.selectionEnd;
    const value = mdEditor.value;

    let selected = value.substring(start, end);
    if (!selected) selected = defaultText;

    const replacement = before + selected + after;
    mdEditor.setRangeText(replacement, start, end, 'select');

    mdEditor.selectionStart = start + before.length;
    mdEditor.selectionEnd = start + before.length + selected.length;

    syncFromMarkdown();
  }

  function insertAtLineStart(prefix) {
    mdEditor.focus();
    const start = mdEditor.selectionStart;
    const value = mdEditor.value;

    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const lineEnd = value.indexOf('\n', start);
    const currentLine = value.substring(lineStart, lineEnd === -1 ? value.length : lineEnd);

    let newLine = '';
    if (currentLine.startsWith(prefix)) {
      newLine = currentLine.substring(prefix.length);
    } else {
      newLine = prefix + currentLine;
    }

    const endTarget = lineEnd === -1 ? value.length : lineEnd;
    mdEditor.setRangeText(newLine, lineStart, endTarget, 'end');

    syncFromMarkdown();
  }

  function setupMarkdownToolbar() {
    // Headings
    document.getElementById('mdH1').onclick = () => insertAtLineStart('# ');
    document.getElementById('mdH2').onclick = () => insertAtLineStart('## ');
    document.getElementById('mdH3').onclick = () => insertAtLineStart('### ');

    // Inline formats
    document.getElementById('mdBold').onclick = () => wrapSelection('**', '**', 'bold text');
    document.getElementById('mdItalic').onclick = () => wrapSelection('*', '*', 'italic text');
    document.getElementById('mdStrike').onclick = () => wrapSelection('~~', '~~', 'strikethrough');
    document.getElementById('mdCode').onclick = () => wrapSelection('`', '`', 'code');

    // Lists
    document.getElementById('mdBulletList').onclick = () => insertAtLineStart('- ');
    document.getElementById('mdNumberList').onclick = () => insertAtLineStart('1. ');
    document.getElementById('mdTaskList').onclick = () => insertAtLineStart('- [ ] ');

    // Blocks
    document.getElementById('mdQuote').onclick = () => insertAtLineStart('> ');
    document.getElementById('mdCodeBlock').onclick = () => wrapSelection('```javascript\n', '\n```', '// code');
    document.getElementById('mdTable').onclick = () => {
      wrapSelection(
        '\n| Column 1 | Column 2 | Column 3 |\n| --- | --- | --- |\n| Item 1 | Details | Value |\n| Item 2 | Details | Value |\n',
        '',
        ''
      );
    };

    // Inserts
    document.getElementById('mdLink').onclick = () => {
      showLinkModal((url, text) => {
        wrapSelection(`[${text || 'link'}](${url})`, '', '');
      });
    };

    document.getElementById('mdImage').onclick = () => {
      showImageModal((url, alt) => {
        wrapSelection(`![${alt || 'image'}](${url})`, '', '');
      });
    };

    document.getElementById('mdHr').onclick = () => wrapSelection('\n---\n', '', '');
  }

  /* ==========================================================================
     Rich Text WYSIWYG Toolbar & Helpers
     ========================================================================== */
  function execRich(command, value = null) {
    richEditor.focus();
    document.execCommand(command, false, value);
    syncFromRich();
  }

  function setupRichToolbar() {
    const formatBlock = document.getElementById('richFormatBlock');
    formatBlock.onchange = () => {
      const val = formatBlock.value;
      if (val === 'p') {
        execRich('formatBlock', '<p>');
      } else {
        execRich('formatBlock', `<${val}>`);
      }
    };

    document.getElementById('richBold').onclick = () => execRich('bold');
    document.getElementById('richItalic').onclick = () => execRich('italic');
    document.getElementById('richUnderline').onclick = () => execRich('underline');
    document.getElementById('richStrike').onclick = () => execRich('strikeThrough');

    document.getElementById('richCode').onclick = () => {
      richEditor.focus();
      const selection = window.getSelection();
      if (!selection.rangeCount) return;
      const range = selection.getRangeAt(0);

      const codeNode = document.createElement('code');
      codeNode.textContent = range.toString() || 'code';
      range.deleteContents();
      range.insertNode(codeNode);
      syncFromRich();
    };

    document.getElementById('richBulletList').onclick = () => execRich('insertUnorderedList');
    document.getElementById('richNumberList').onclick = () => execRich('insertOrderedList');

    document.getElementById('richTaskList').onclick = () => {
      richEditor.focus();
      const checklistHtml = '<ul><li><input type="checkbox"> Task item</li></ul>';
      document.execCommand('insertHTML', false, checklistHtml);
      attachCheckboxListeners();
      syncFromRich();
    };

    document.getElementById('richQuote').onclick = () => execRich('formatBlock', '<blockquote>');

    document.getElementById('richCodeBlock').onclick = () => {
      richEditor.focus();
      const selection = window.getSelection();
      const selectedText = selection.toString() || '// your code here';
      const blockHtml = `<pre><code>${escapeHtml(selectedText)}</code></pre><p><br></p>`;
      document.execCommand('insertHTML', false, blockHtml);
      syncFromRich();
    };

    document.getElementById('richTable').onclick = () => {
      showTableModal((rows, cols) => {
        richEditor.focus();
        let tableHtml = '<table><thead><tr>';
        for (let c = 1; c <= cols; c++) {
          tableHtml += `<th>Header ${c}</th>`;
        }
        tableHtml += '</tr></thead><tbody>';
        for (let r = 1; r <= rows; r++) {
          tableHtml += '<tr>';
          for (let c = 1; c <= cols; c++) {
            tableHtml += `<td>Cell ${r},${c}</td>`;
          }
          tableHtml += '</tr>';
        }
        tableHtml += '</tbody></table><p><br></p>';
        document.execCommand('insertHTML', false, tableHtml);
        syncFromRich();
      });
    };

    document.getElementById('richLink').onclick = () => {
      showLinkModal((url, text) => {
        richEditor.focus();
        if (text) {
          const linkHtml = `<a href="${url}" target="_blank">${escapeHtml(text)}</a>`;
          document.execCommand('insertHTML', false, linkHtml);
        } else {
          execRich('createLink', url);
        }
      });
    };

    document.getElementById('richImage').onclick = () => {
      showImageModal((url, alt) => {
        richEditor.focus();
        const imgHtml = `<img src="${url}" alt="${escapeHtml(alt || '')}" /><p><br></p>`;
        document.execCommand('insertHTML', false, imgHtml);
        syncFromRich();
      });
    };

    document.getElementById('richHr').onclick = () => execRich('insertHorizontalRule');
    document.getElementById('richClearFormat').onclick = () => execRich('removeFormat');
  }

  /* ==========================================================================
     Smart Textarea Editing (Tabs, Auto-Lists)
     ========================================================================== */
  function setupSmartTextarea() {
    mdEditor.addEventListener('focus', () => { lastFocusedEditor = 'md'; });
    richEditor.addEventListener('focus', () => { lastFocusedEditor = 'rich'; });

    mdEditor.addEventListener('keydown', (e) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const start = mdEditor.selectionStart;
        const end = mdEditor.selectionEnd;

        if (e.shiftKey) {
          const value = mdEditor.value;
          const lineStart = value.lastIndexOf('\n', start - 1) + 1;
          if (value.substring(lineStart, lineStart + 2) === '  ') {
            mdEditor.setRangeText('', lineStart, lineStart + 2, 'end');
          }
        } else {
          mdEditor.setRangeText('  ', start, end, 'end');
        }
        syncFromMarkdown();
        return;
      }

      if (e.key === 'Enter') {
        const start = mdEditor.selectionStart;
        const value = mdEditor.value;
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        const currentLine = value.substring(lineStart, start);

        const taskMatch = currentLine.match(/^(\s*-\s*\[[ x]\]\s+)(.*)$/);
        if (taskMatch) {
          e.preventDefault();
          if (taskMatch[2].trim() === '') {
            mdEditor.setRangeText('', lineStart, start, 'end');
          } else {
            mdEditor.setRangeText('\n- [ ] ', start, start, 'end');
          }
          syncFromMarkdown();
          return;
        }

        const bulletMatch = currentLine.match(/^(\s*[-*]\s+)(.*)$/);
        if (bulletMatch) {
          e.preventDefault();
          if (bulletMatch[2].trim() === '') {
            mdEditor.setRangeText('', lineStart, start, 'end');
          } else {
            mdEditor.setRangeText('\n' + bulletMatch[1], start, start, 'end');
          }
          syncFromMarkdown();
          return;
        }

        const numMatch = currentLine.match(/^(\s*)(\d+)\.\s+(.*)$/);
        if (numMatch) {
          e.preventDefault();
          if (numMatch[3].trim() === '') {
            mdEditor.setRangeText('', lineStart, start, 'end');
          } else {
            const nextNum = parseInt(numMatch[2], 10) + 1;
            mdEditor.setRangeText(`\n${numMatch[1]}${nextNum}. `, start, start, 'end');
          }
          syncFromMarkdown();
          return;
        }

        const quoteMatch = currentLine.match(/^(\s*>\s+)(.*)$/);
        if (quoteMatch) {
          e.preventDefault();
          if (quoteMatch[2].trim() === '') {
            mdEditor.setRangeText('', lineStart, start, 'end');
          } else {
            mdEditor.setRangeText('\n> ', start, start, 'end');
          }
          syncFromMarkdown();
          return;
        }
      }
    });

    // Real-time input listeners
    mdEditor.addEventListener('input', () => {
      syncFromMarkdown();
    });

    richEditor.addEventListener('input', () => {
      syncFromRich();
    });

    richEditor.addEventListener('keyup', (e) => {
      if (['Backspace', 'Delete', 'Enter'].includes(e.key)) {
        syncFromRich();
      }
    });

    richEditor.addEventListener('paste', () => {
      setTimeout(() => {
        attachCheckboxListeners();
        syncFromRich();
      }, 10);
    });
  }

  /* ==========================================================================
     Line Numbers, Stats & Utilities
     ========================================================================== */
  function updateLineNumbers() {
    const lines = mdEditor.value.split('\n').length;
    let numStr = '';
    for (let i = 1; i <= lines; i++) {
      numStr += i + '<br>';
    }
    mdLineNumbers.innerHTML = numStr;
    statLines.textContent = `${lines} ${lines === 1 ? 'line' : 'lines'}`;
  }

  function updateStatistics() {
    const text = mdEditor.value;
    const words = text.trim() ? text.trim().split(/\s+/).length : 0;
    const chars = text.length;

    statWords.textContent = `${words} ${words === 1 ? 'word' : 'words'}`;
    statChars.textContent = `${chars} ${chars === 1 ? 'char' : 'chars'}`;
  }

  function updateCursorPosition() {
    const pos = mdEditor.selectionStart;
    const value = mdEditor.value.substring(0, pos);
    const line = value.split('\n').length;
    const col = pos - value.lastIndexOf('\n');
    statCursor.textContent = `Ln ${line}, Col ${col}`;
  }

  function setDirty(dirty) {
    isDirty = dirty;
    if (dirty) {
      dirtyIndicator.classList.add('visible');
    } else {
      dirtyIndicator.classList.remove('visible');
    }

    const titlePrefix = dirty ? '* ' : '';
    const fullTitle = `${titlePrefix}${currentFileName} - Markdown Twin`;
    if (window.electronAPI && window.electronAPI.setTitle) {
      window.electronAPI.setTitle({ title: fullTitle });
    }

    // Keep the main process informed so it can prompt when the window closes.
    const report = `${dirty}|${currentFileName}`;
    if (report !== lastDirtyReport) {
      lastDirtyReport = report;
      if (window.electronAPI && window.electronAPI.setDirtyState) {
        window.electronAPI.setDirtyState({ dirty, fileName: currentFileName });
      }
    }
  }

  function updateStatus(msg) {
    statusMessage.textContent = msg;
  }

  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  /* ==========================================================================
     Draggable Pane Resizer
     ========================================================================== */
  function setupResizer() {
    let isDragging = false;

    dragResizer.addEventListener('mousedown', () => {
      isDragging = true;
      dragResizer.classList.add('dragging');
      document.body.style.cursor = 'col-resize';
    });

    document.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const containerRect = workspace.getBoundingClientRect();
      const offsetLeft = e.clientX - containerRect.left;
      const totalWidth = containerRect.width;

      const percentage = Math.max(20, Math.min(80, (offsetLeft / totalWidth) * 100));
      markdownPane.style.flex = `0 0 ${percentage}%`;
      richPane.style.flex = `0 0 ${100 - percentage}%`;
    });

    document.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        dragResizer.classList.remove('dragging');
        document.body.style.cursor = '';
      }
    });
  }

  /* ==========================================================================
     Layout View Modes & Themes
     ========================================================================== */
  function setViewMode(mode) {
    viewMode = mode;
    workspace.classList.remove('mode-md-only', 'mode-rich-only');
    viewSplit.classList.remove('active');
    viewMdOnly.classList.remove('active');
    viewRichOnly.classList.remove('active');

    if (mode === 'md-only') {
      workspace.classList.add('mode-md-only');
      viewMdOnly.classList.add('active');
    } else if (mode === 'rich-only') {
      workspace.classList.add('mode-rich-only');
      viewRichOnly.classList.add('active');
    } else {
      viewSplit.classList.add('active');
      markdownPane.style.flex = '1';
      richPane.style.flex = '1';
    }
  }

  function toggleTheme() {
    if (document.body.classList.contains('theme-dark')) {
      document.body.classList.replace('theme-dark', 'theme-light');
      themeIconSun.classList.add('hidden');
      themeIconMoon.classList.remove('hidden');
      localStorage.setItem('mdtwin-theme', 'light');
    } else {
      document.body.classList.replace('theme-light', 'theme-dark');
      themeIconMoon.classList.add('hidden');
      themeIconSun.classList.remove('hidden');
      localStorage.setItem('mdtwin-theme', 'dark');
    }
  }

  function loadSavedTheme() {
    const saved = localStorage.getItem('mdtwin-theme');
    if (saved === 'light') {
      document.body.classList.replace('theme-dark', 'theme-light');
      themeIconMoon.classList.remove('hidden');
      themeIconSun.classList.add('hidden');
    } else {
      document.body.classList.add('theme-dark');
      themeIconSun.classList.remove('hidden');
      themeIconMoon.classList.add('hidden');
    }
  }

  /* ==========================================================================
     File Operations: New, Open, Save, Save As, Export
     ========================================================================== */

  // Prompt user to save unsaved changes. Returns true to proceed, false to cancel.
  async function promptUnsavedChanges() {
    if (!isDirty) return true;
    if (!window.electronAPI || !window.electronAPI.confirmDiscard) return true;

    try {
      const choice = await window.electronAPI.confirmDiscard({ fileName: currentFileName });
      if (choice === 0) {
        // User chose "Save"
        const saved = await _doSave();
        return saved;
      } else if (choice === 2) {
        // User chose "Cancel"
        return false;
      }
      // choice === 1 means "Don't Save" — proceed without saving
      return true;
    } catch (err) {
      console.error('Error in confirmDiscard:', err);
      // On error, proceed anyway
      return true;
    }
  }

  async function handleNewFile() {
    try {
      const proceed = await promptUnsavedChanges();
      if (!proceed) return;

      currentFilePath = null;
      currentFileName = 'Untitled.md';
      fileNameDisplay.textContent = currentFileName;
      setEditorContent('# Untitled\n\nStart typing here...', false);
      updateStatus('New document created');
    } catch (err) {
      console.error('handleNewFile error:', err);
      updateStatus('Error: ' + err.message);
    }
  }

  async function handleOpenFile() {
    try {
      if (!window.electronAPI || !window.electronAPI.openFile) {
        updateStatus('Error: File API not available');
        return;
      }

      const proceed = await promptUnsavedChanges();
      if (!proceed) return;

      updateStatus('Opening file...');
      const result = await window.electronAPI.openFile();
      if (result && result.filePath) {
        currentFilePath = result.filePath;
        currentFileName = result.fileName;
        fileNameDisplay.textContent = currentFileName;
        setEditorContent(result.content, false);
        updateStatus('Opened: ' + result.fileName);
      } else {
        updateStatus('Open cancelled');
      }
    } catch (err) {
      console.error('handleOpenFile error:', err);
      updateStatus('Error opening file: ' + err.message);
    }
  }

  // Internal save implementation (no try-catch, called from promptUnsavedChanges)
  async function _doSave() {
    if (!window.electronAPI || !window.electronAPI.saveFile) return false;
    const content = mdEditor.value;
    const result = await window.electronAPI.saveFile({
      filePath: currentFilePath,
      content
    });
    if (result && result.success) {
      currentFilePath = result.filePath;
      currentFileName = result.fileName;
      fileNameDisplay.textContent = currentFileName;
      setDirty(false);
      updateStatus('Saved: ' + result.fileName);
      return true;
    }
    return false;
  }

  async function handleSave() {
    try {
      if (!window.electronAPI || !window.electronAPI.saveFile) {
        updateStatus('Error: File API not available');
        return false;
      }
      updateStatus('Saving...');
      return await _doSave();
    } catch (err) {
      console.error('handleSave error:', err);
      updateStatus('Error saving: ' + err.message);
      return false;
    }
  }

  async function handleSaveAs() {
    try {
      if (!window.electronAPI || !window.electronAPI.saveFileAs) {
        updateStatus('Error: File API not available');
        return false;
      }
      updateStatus('Save As...');
      const content = mdEditor.value;
      const result = await window.electronAPI.saveFileAs({
        content,
        defaultName: currentFileName
      });

      if (result && result.success) {
        currentFilePath = result.filePath;
        currentFileName = result.fileName;
        fileNameDisplay.textContent = currentFileName;
        setDirty(false);
        updateStatus('Saved As: ' + result.fileName);
        return true;
      }
      updateStatus('Save As cancelled');
      return false;
    } catch (err) {
      console.error('handleSaveAs error:', err);
      updateStatus('Error saving: ' + err.message);
      return false;
    }
  }

  async function handleExportHtml() {
    try {
      if (!window.electronAPI || !window.electronAPI.exportHtml) {
        updateStatus('Error: Export API not available');
        return;
      }
      updateStatus('Exporting HTML...');
      const html = richEditor.innerHTML;
      const title = currentFileName.replace(/\.md$/i, '');
      const result = await window.electronAPI.exportHtml({
        html,
        defaultTitle: title
      });

      if (result && result.success) {
        updateStatus('HTML exported successfully');
      } else {
        updateStatus('Export cancelled');
      }
    } catch (err) {
      console.error('handleExportHtml error:', err);
      updateStatus('Error exporting: ' + err.message);
    }
  }

  /* ==========================================================================
     Modal Prompts: Link, Image, Table
     ========================================================================== */
  function openModal(title, bodyHtml, onSubmit) {
    modalTitle.textContent = title;
    modalBody.innerHTML = bodyHtml;
    modalOverlay.classList.remove('hidden');

    const firstInput = modalBody.querySelector('input');
    if (firstInput) setTimeout(() => firstInput.focus(), 50);

    const submitHandler = () => {
      onSubmit();
      closeModal();
    };

    modalSubmit.onclick = submitHandler;

    modalBody.onkeydown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitHandler();
      }
    };
  }

  function closeModal() {
    modalOverlay.classList.add('hidden');
    modalBody.innerHTML = '';
  }

  function showLinkModal(onInsert) {
    const html = `
      <div class="form-group">
        <label class="form-label">Link URL</label>
        <input class="form-input" id="modalLinkUrl" type="text" placeholder="https://example.com" />
      </div>
      <div class="form-group">
        <label class="form-label">Link Text (Optional)</label>
        <input class="form-input" id="modalLinkText" type="text" placeholder="Link description" />
      </div>
    `;

    openModal('Insert Link', html, () => {
      const url = document.getElementById('modalLinkUrl').value.trim();
      const text = document.getElementById('modalLinkText').value.trim();
      if (url) onInsert(url, text);
    });
  }

  function showImageModal(onInsert) {
    const html = `
      <div class="form-group">
        <label class="form-label">Image URL</label>
        <input class="form-input" id="modalImgUrl" type="text" placeholder="https://example.com/image.png" />
      </div>
      <div class="form-group">
        <label class="form-label">Alt Text (Optional)</label>
        <input class="form-input" id="modalImgAlt" type="text" placeholder="Description of image" />
      </div>
    `;

    openModal('Insert Image', html, () => {
      const url = document.getElementById('modalImgUrl').value.trim();
      const alt = document.getElementById('modalImgAlt').value.trim();
      if (url) onInsert(url, alt);
    });
  }

  function showTableModal(onInsert) {
    const html = `
      <div class="form-group">
        <label class="form-label">Number of Rows</label>
        <input class="form-input" id="modalTableRows" type="number" min="1" max="50" value="3" />
      </div>
      <div class="form-group">
        <label class="form-label">Number of Columns</label>
        <input class="form-input" id="modalTableCols" type="number" min="1" max="20" value="3" />
      </div>
    `;

    openModal('Insert Table', html, () => {
      const rows = parseInt(document.getElementById('modalTableRows').value, 10) || 3;
      const cols = parseInt(document.getElementById('modalTableCols').value, 10) || 3;
      onInsert(rows, cols);
    });
  }

  /* ==========================================================================
     Shortcuts & Event Listeners
     ========================================================================== */
  function setupKeyboardShortcuts() {
    window.addEventListener('keydown', (e) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 's' || e.key === 'S') {
          e.preventDefault();
          if (e.shiftKey) {
            handleSaveAs();
          } else {
            handleSave();
          }
        } else if (e.key === 'o' || e.key === 'O') {
          e.preventDefault();
          handleOpenFile();
        } else if (e.key === 'n' || e.key === 'N') {
          e.preventDefault();
          handleNewFile();
        } else if ((e.key === 'b' || e.key === 'B') && lastFocusedEditor === 'md') {
          // Rich text handles Ctrl+B natively; only wrap syntax in the Markdown pane.
          e.preventDefault();
          wrapSelection('**', '**', 'bold text');
        } else if ((e.key === 'i' || e.key === 'I') && lastFocusedEditor === 'md') {
          e.preventDefault();
          wrapSelection('*', '*', 'italic text');
        }
      }

      if (e.key === 'Escape') {
        closeModal();
        shortcutsModal.classList.add('hidden');
      }
    });
  }

  function setupEventListeners() {
    // Wrap async handlers to catch and surface errors
    function safeAsync(fn) {
      return function (e) {
        fn(e).catch(err => {
          console.error('Button handler error:', err);
          updateStatus('Error: ' + err.message);
        });
      };
    }

    btnNew.onclick = safeAsync(handleNewFile);
    btnOpen.onclick = safeAsync(handleOpenFile);
    btnSave.onclick = safeAsync(handleSave);
    btnSaveAs.onclick = safeAsync(handleSaveAs);
    btnExportHtml.onclick = safeAsync(handleExportHtml);

    btnSyncScroll.onclick = () => {
      syncScrollEnabled = !syncScrollEnabled;
      btnSyncScroll.classList.toggle('active', syncScrollEnabled);
      updateStatus(`Synchronized scrolling ${syncScrollEnabled ? 'enabled' : 'disabled'}`);
    };

    btnThemeToggle.onclick = toggleTheme;

    btnRegisterOpenWith.onclick = () => {
      if (window.electronAPI && window.electronAPI.registerFileAssociation) {
        window.electronAPI.registerFileAssociation();
      }
    };

    btnShortcutsHelp.onclick = () => {
      shortcutsModal.classList.remove('hidden');
    };

    shortcutsClose.onclick = () => shortcutsModal.classList.add('hidden');
    shortcutsOk.onclick = () => shortcutsModal.classList.add('hidden');

    modalClose.onclick = closeModal;
    modalCancel.onclick = closeModal;

    viewSplit.onclick = () => setViewMode('split');
    viewMdOnly.onclick = () => setViewMode('md-only');
    viewRichOnly.onclick = () => setViewMode('rich-only');

    setupSmartTextarea();
    setupScrollSync();
  }

  /* ==========================================================================
     Electron IPC Callbacks
     ========================================================================== */
  function setupElectronIPC() {
    if (!window.electronAPI) return;

    window.electronAPI.onFileLoaded((data) => {
      currentFilePath = data.filePath;
      currentFileName = data.fileName;
      fileNameDisplay.textContent = currentFileName;
      setEditorContent(data.content, false);
      updateStatus(`Loaded: ${data.fileName}`);
    });

    // Main process asks us to save before allowing the window to close.
    if (window.electronAPI.onSaveForClose) {
      window.electronAPI.onSaveForClose(async (id) => {
        let success = false;
        try {
          success = await _doSave();
        } catch (err) {
          console.error('Close save error:', err);
        }
        window.electronAPI.reportCloseSave(id, success);
      });
    }

    window.electronAPI.onMenuNewFile(handleNewFile);
    window.electronAPI.onMenuSave(handleSave);
    window.electronAPI.onMenuSaveAs(handleSaveAs);
    window.electronAPI.onMenuExportHtml(handleExportHtml);
    window.electronAPI.onMenuViewMode((mode) => setViewMode(mode));
    window.electronAPI.onMenuToggleSyncScroll(() => btnSyncScroll.click());
    window.electronAPI.onMenuToggleTheme(toggleTheme);
    window.electronAPI.onMenuShowShortcuts(() => shortcutsModal.classList.remove('hidden'));
  }

  // Start app
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
