(function () {
  'use strict';

  const api = window.ScheduleApi;
  const badge = document.querySelector('#access-mode-badge');
  if (!api || !badge) return;

  const rulesButton = document.createElement('button');
  rulesButton.type = 'button';
  rulesButton.textContent = '排班规则';
  rulesButton.style.display = 'none';
  badge.parentElement.appendChild(rulesButton);

  const GUEST_ACCOUNT = '1';
  let docs = [];
  let activeSlug = '';
  let canEditRules = false;
  let editing = false;
  let saving = false;

  function canViewRules() {
    const account = api.currentAccount();
    return api.hasToken() && Boolean(account) && account !== GUEST_ACCOUNT;
  }

  function syncBadge() {
    const allowed = canViewRules();
    rulesButton.style.display = allowed ? '' : 'none';
    badge.classList.toggle('is-rules-link', allowed);
    if (allowed) {
      badge.setAttribute('role', 'button');
      badge.tabIndex = 0;
      badge.title = '查看排班规则';
    } else {
      badge.removeAttribute('role');
      badge.removeAttribute('tabindex');
      badge.removeAttribute('title');
    }
  }

  function escapeHtml(text) {
    return text.replace(/[&<>"']/g, (char) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    })[char]);
  }

  function inline(text) {
    return escapeHtml(text)
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (match, label, target) => {
        const slug = target.match(/^([a-z0-9-]+)\.md(?:#.*)?$/)?.[1];
        return slug ? `<a href="#" data-rule-link="${slug}">${label}</a>` : label;
      });
  }

  function splitRow(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
  }

  function renderTable(lines) {
    const head = splitRow(lines[0]);
    const rows = lines.slice(2).map(splitRow);
    return `<div class="rules-table-wrap"><table><thead><tr>${head.map((cell) => `<th>${inline(cell)}</th>`).join('')}</tr></thead>`
      + `<tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${inline(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }

  function renderList(items) {
    let html = '';
    const stack = [];
    for (const item of items) {
      while (stack.length && item.indent < stack[stack.length - 1].indent) {
        html += `</li></${stack.pop().tag}>`;
      }
      const top = stack[stack.length - 1];
      if (!top || item.indent > top.indent) {
        const tag = item.ordered ? 'ol' : 'ul';
        html += `<${tag}>`;
        stack.push({ indent: item.indent, tag });
      } else {
        html += '</li>';
      }
      html += `<li>${inline(item.text)}`;
    }
    while (stack.length) html += `</li></${stack.pop().tag}>`;
    return html;
  }

  function renderMarkdown(source) {
    const lines = source.replace(/\r\n?/g, '\n').split('\n');
    const listPattern = /^(\s*)([-*]|\d+\.)\s+(.*)$/;
    let html = '';
    let index = 0;
    while (index < lines.length) {
      const line = lines[index];
      if (!line.trim()) {
        index += 1;
        continue;
      }
      const heading = line.match(/^(#{1,6})\s+(.*)$/);
      if (heading) {
        const level = Math.min(heading[1].length + 1, 6);
        html += `<h${level}>${inline(heading[2])}</h${level}>`;
        index += 1;
        continue;
      }
      if (/^\s*-{3,}\s*$/.test(line)) {
        html += '<hr />';
        index += 1;
        continue;
      }
      if (/^>/.test(line)) {
        const quote = [];
        while (index < lines.length && /^>/.test(lines[index])) {
          quote.push(lines[index].replace(/^>\s?/, ''));
          index += 1;
        }
        html += `<blockquote>${inline(quote.join(' '))}</blockquote>`;
        continue;
      }
      if (/^\s*\|/.test(line) && /^\s*\|?\s*:?-{3,}/.test(lines[index + 1] || '')) {
        const table = [];
        while (index < lines.length && /^\s*\|/.test(lines[index])) {
          table.push(lines[index]);
          index += 1;
        }
        html += renderTable(table);
        continue;
      }
      if (listPattern.test(line)) {
        const items = [];
        while (index < lines.length && lines[index].trim()) {
          const match = lines[index].match(listPattern);
          if (match) {
            items.push({ indent: match[1].length, ordered: /\d/.test(match[2]), text: match[3] });
          } else if (items.length) {
            items[items.length - 1].text += ` ${lines[index].trim()}`;
          }
          index += 1;
        }
        html += renderList(items);
        continue;
      }
      const paragraph = [];
      while (index < lines.length && lines[index].trim() && !/^(#{1,6}\s|>|\s*\||\s*([-*]|\d+\.)\s)/.test(lines[index])) {
        paragraph.push(lines[index].trim());
        index += 1;
      }
      if (!paragraph.length) {
        paragraph.push(line.trim());
        index += 1;
      }
      html += `<p>${inline(paragraph.join(' '))}</p>`;
    }
    return html;
  }

  const overlay = document.createElement('div');
  overlay.className = 'rules-overlay';
  overlay.hidden = true;
  overlay.innerHTML = `
    <section class="rules-panel" role="dialog" aria-modal="true" aria-labelledby="rulesPanelTitle">
      <header class="rules-header">
        <h2 id="rulesPanelTitle">排班规则</h2>
        <div class="rules-actions">
          <span class="rules-status" aria-live="polite"></span>
          <button type="button" class="rules-download" hidden>下载</button>
          <button type="button" class="rules-edit" hidden>编辑</button>
          <button type="button" class="rules-cancel" hidden>取消</button>
          <button type="button" class="rules-save primary" hidden>保存</button>
          <button type="button" class="rules-close" aria-label="关闭排班规则">×</button>
        </div>
      </header>
      <nav class="rules-tabs" role="tablist" aria-label="规则文件"></nav>
      <p class="rules-meta"></p>
      <div class="rules-body">
        <textarea class="rules-editor" spellcheck="false" aria-label="规则 Markdown 原文" hidden></textarea>
        <article class="rules-content"></article>
      </div>
    </section>
  `;

  const panel = overlay.querySelector('.rules-panel');
  const tabs = overlay.querySelector('.rules-tabs');
  const meta = overlay.querySelector('.rules-meta');
  const status = overlay.querySelector('.rules-status');
  const editor = overlay.querySelector('.rules-editor');
  const content = overlay.querySelector('.rules-content');
  const downloadButton = overlay.querySelector('.rules-download');
  const editButton = overlay.querySelector('.rules-edit');
  const cancelButton = overlay.querySelector('.rules-cancel');
  const saveButton = overlay.querySelector('.rules-save');

  function activeDoc() {
    return docs.find((doc) => doc.slug === activeSlug) || null;
  }

  function formatTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (number) => String(number).padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function isDirty() {
    const doc = activeDoc();
    return editing && Boolean(doc) && editor.value !== doc.content;
  }

  async function confirmDiscard() {
    return !isDirty() || await window.ScheduleDialog.ask({ title: '放弃未保存的规则修改？', accept: '放弃', danger: true });
  }

  function render() {
    const doc = activeDoc();
    tabs.replaceChildren(...docs.map((item) => {
      const tab = document.createElement('button');
      tab.type = 'button';
      tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(item.slug === activeSlug));
      tab.dataset.slug = item.slug;
      tab.textContent = item.title;
      return tab;
    }));
    panel.classList.toggle('is-editing', editing);
    editor.hidden = !editing;
    downloadButton.hidden = !doc;
    editButton.hidden = !canEditRules || editing || !doc;
    cancelButton.hidden = !editing;
    saveButton.hidden = !editing;
    saveButton.disabled = saving;
    if (!doc) {
      meta.textContent = '';
      content.innerHTML = '';
      return;
    }
    const by = doc.updatedBy && doc.updatedBy !== 'import' ? ` · ${doc.updatedBy}` : '';
    meta.textContent = `第 ${doc.revision} 版 · 更新于 ${formatTime(doc.updatedAt)}${by}`;
    content.innerHTML = renderMarkdown(editing ? editor.value : doc.content);
  }

  async function selectDoc(slug) {
    if (slug === activeSlug || !docs.some((doc) => doc.slug === slug)) return;
    if (!await confirmDiscard()) return;
    editing = false;
    activeSlug = slug;
    status.textContent = '';
    render();
    content.scrollTop = 0;
  }

  async function loadDocs() {
    status.textContent = '读取中…';
    try {
      const payload = await api.getRules();
      docs = (Array.isArray(payload.docs) ? payload.docs : []).filter((doc) => String(doc.slug || '').endsWith('-2027') || doc.slug === 'heatmap-annotations');
      canEditRules = payload.canEdit === true;
      if (!docs.some((doc) => doc.slug === activeSlug)) activeSlug = docs[0]?.slug || '';
      status.textContent = '';
    } catch (error) {
      status.textContent = error.message || '读取排班规则失败';
    }
    render();
  }

  function setOpen(open) {
    overlay.hidden = !open;
    document.body.classList.toggle('rules-open', open);
  }

  async function close() {
    if (!await confirmDiscard()) return;
    editing = false;
    setOpen(false);
  }

  async function open() {
    if (!canViewRules()) return;
    editing = false;
    setOpen(true);
    render();
    await loadDocs();
  }

  rulesButton.addEventListener('click', open);
  badge.addEventListener('click', open);
  badge.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      open();
    }
  });

  tabs.addEventListener('click', (event) => {
    const tab = event.target.closest('button[data-slug]');
    if (tab) selectDoc(tab.dataset.slug);
  });
  content.addEventListener('click', (event) => {
    const link = event.target.closest('a[data-rule-link]');
    if (!link) return;
    event.preventDefault();
    selectDoc(link.dataset.ruleLink);
  });

  downloadButton.addEventListener('click', () => {
    const doc = activeDoc();
    if (!doc || !canViewRules()) return;
    const url = URL.createObjectURL(new Blob([doc.content], { type: 'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${doc.slug}.md`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });

  editButton.addEventListener('click', () => {
    const doc = activeDoc();
    if (!doc) return;
    editing = true;
    editor.value = doc.content;
    status.textContent = '';
    render();
    editor.focus();
  });
  cancelButton.addEventListener('click', async () => {
    if (!await confirmDiscard()) return;
    editing = false;
    status.textContent = '';
    render();
  });
  editor.addEventListener('input', () => {
    content.innerHTML = renderMarkdown(editor.value);
  });
  saveButton.addEventListener('click', async () => {
    const doc = activeDoc();
    if (!doc || saving) return;
    if (!editor.value.trim()) {
      status.textContent = '规则内容不能为空';
      return;
    }
    saving = true;
    status.textContent = '保存中…';
    render();
    try {
      const payload = await api.saveRule(doc.slug, editor.value, doc.revision);
      Object.assign(doc, payload.doc);
      editing = false;
      status.textContent = '已保存';
    } catch (error) {
      status.textContent = error.message || '保存排班规则失败';
    } finally {
      saving = false;
      render();
    }
  });

  overlay.querySelector('.rules-close').addEventListener('click', close);
  overlay.addEventListener('click', (event) => {
    if (event.target === overlay) close();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !overlay.hidden && !document.querySelector('.schedule-modal[open]') && !document.body.classList.contains('schedule-auth-open')) close();
  });
  window.addEventListener('beforeunload', (event) => {
    if (isDirty()) event.preventDefault();
  });

  new MutationObserver(syncBadge).observe(badge, { childList: true, characterData: true, subtree: true });
  window.addEventListener('schedule-access-paired', syncBadge);
  document.body.appendChild(overlay);
  syncBadge();
})();
