(function () {
  'use strict';

  const api = window.ScheduleApi;
  if (!api) return;

  const MAX_LENGTH = 1000;
  const GUEST_ACCOUNT = '1';
  let comments = [];
  let loading = false;
  let commentRevision = 0;

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'comment-fab';
  toggle.setAttribute('aria-label', '打开留言板');
  toggle.setAttribute('aria-expanded', 'false');
  toggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg><span>留言</span>';
  const badge = document.createElement('b');
  badge.className = 'comment-fab-badge';
  badge.hidden = true;
  toggle.appendChild(badge);

  const drawer = document.createElement('aside');
  drawer.className = 'comment-drawer';
  drawer.setAttribute('aria-label', '留言板');
  drawer.setAttribute('role', 'dialog');
  drawer.hidden = true;
  drawer.innerHTML = `
    <header class="comment-drawer-header">
      <div>
        <h2>留言板</h2>
        <p>对排班的意见与修改建议</p>
      </div>
      <button type="button" class="comment-close" aria-label="关闭留言板">×</button>
    </header>
    <form class="comment-form">
      <textarea maxlength="${MAX_LENGTH}" rows="4" placeholder="写下对排班的意见，例如：12.20 2号屋人手不足" aria-label="留言内容"></textarea>
      <div class="comment-form-footer">
        <span class="comment-status" aria-live="polite"></span>
        <button type="submit" class="primary">提交留言</button>
      </div>
    </form>
    <ol class="comment-list"></ol>
    <p class="comment-empty" hidden>暂无留言</p>
  `;

  const form = drawer.querySelector('.comment-form');
  const textarea = form.querySelector('textarea');
  const submit = form.querySelector('button[type="submit"]');
  const status = form.querySelector('.comment-status');
  const list = drawer.querySelector('.comment-list');
  const empty = drawer.querySelector('.comment-empty');

  function accountLabel(account) {
    return account === GUEST_ACCOUNT ? '游客' : (account || '未知账号');
  }

  function formatTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const pad = (number) => String(number).padStart(2, '0');
    return `${date.getMonth() + 1}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  function updateBadge() {
    const open = comments.filter((comment) => comment.status !== 'resolved').length;
    badge.textContent = open > 99 ? '99+' : String(open);
    badge.hidden = open === 0;
  }

  async function moderateComment(comment, nextStatus, buttons) {
    if (api.currentAccount() !== 'admin') return;
    if (!nextStatus && !await window.ScheduleDialog.ask({ title: '确定删除这条留言？', accept: '删除', danger: true })) return;
    buttons.forEach(button => { button.disabled = true; });
    try {
      const result = nextStatus
        ? await api.updateCommentStatus(comment.id, nextStatus)
        : await api.deleteComment(comment.id);
      commentRevision++;
      comments = nextStatus
        ? comments.map(item => item.id === comment.id ? result.comment : item)
        : comments.filter(item => item.id !== comment.id);
      status.textContent = nextStatus ? '状态已更新' : '留言已删除';
      renderList();
    } catch (error) {
      status.textContent = error.message || '留言操作失败';
      if (error.status === 404) loadComments();
    } finally {
      buttons.forEach(button => { button.disabled = false; });
    }
  }

  function renderList() {
    list.replaceChildren(...comments.map((comment) => {
      const item = document.createElement('li');
      item.className = comment.status === 'resolved' ? 'is-resolved' : '';
      const meta = document.createElement('div');
      meta.className = 'comment-meta';
      const author = document.createElement('strong');
      author.textContent = accountLabel(comment.account);
      const time = document.createElement('time');
      time.dateTime = comment.createdAt || '';
      time.textContent = formatTime(comment.createdAt);
      meta.append(author, time);
      const currentStatus = comment.status === 'resolved' ? 'resolved' : 'open';
      if (api.currentAccount() === 'admin') {
        const states = document.createElement('div');
        states.className = 'comment-status-switch';
        states.setAttribute('role', 'group');
        states.setAttribute('aria-label', '留言修改状态');
        const choices = [['open', '待修改'], ['resolved', '已修改']].map(([value, label]) => {
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = label;
          button.setAttribute('aria-pressed', String(value === currentStatus));
          button.addEventListener('click', () => {
            if (value !== currentStatus) moderateComment(comment, value, [...choices, remove]);
          });
          return button;
        });
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'secondary-button';
        remove.textContent = '删除';
        remove.addEventListener('click', () => moderateComment(comment, null, [...choices, remove]));
        states.append(...choices);
        meta.append(states, remove);
      } else {
        const state = document.createElement('span');
        state.className = 'comment-state';
        state.textContent = currentStatus === 'resolved' ? '已修改' : '待修改';
        meta.appendChild(state);
      }
      const body = document.createElement('p');
      body.className = 'comment-body';
      body.textContent = comment.body;
      item.append(meta, body);
      if (comment.reply) {
        const reply = document.createElement('p');
        reply.className = 'comment-reply';
        reply.textContent = comment.reply;
        item.appendChild(reply);
      }
      return item;
    }));
    empty.hidden = comments.length > 0;
    updateBadge();
  }

  async function loadComments() {
    if (loading || !api.hasToken()) return;
    loading = true;
    const revision = commentRevision;
    try {
      const payload = await api.listComments();
      if (revision !== commentRevision) return;
      comments = Array.isArray(payload.comments) ? payload.comments : [];
      renderList();
    } catch (error) {
      if (!drawer.hidden) status.textContent = error.message || '读取留言失败';
    } finally {
      loading = false;
    }
  }

  function setOpen(open) {
    drawer.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.classList.toggle('is-open', open);
    if (open) textarea.focus();
    else toggle.focus();
  }

  toggle.addEventListener('click', async () => {
    if (!drawer.hidden) {
      setOpen(false);
      return;
    }
    try {
      await api.ensureAccess();
    } catch {
      return;
    }
    setOpen(true);
    status.textContent = '';
    loadComments();
  });

  drawer.querySelector('.comment-close').addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !drawer.hidden && !document.querySelector('.schedule-modal[open]') && !document.body.classList.contains('schedule-auth-open')) {
      setOpen(false);
    }
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const body = textarea.value.trim();
    if (!body) {
      status.textContent = '请输入留言内容';
      textarea.focus();
      return;
    }
    submit.disabled = true;
    status.textContent = '提交中…';
    try {
      const payload = await api.createComment(body);
      commentRevision++;
      if (payload.comment && !comments.some(item => item.id === payload.comment.id)) comments = [payload.comment, ...comments];
      textarea.value = '';
      status.textContent = '已提交';
      renderList();
    } catch (error) {
      status.textContent = error.message || '提交留言失败';
    } finally {
      submit.disabled = false;
    }
  });

  window.addEventListener('schedule-table-ready', () => loadComments(), { once: true });

  document.body.append(toggle, drawer);
})();
