(function () {
  'use strict';

  function ask({ title, value, accept = '确定', danger = false }) {
    if (document.querySelector('.schedule-modal[open]')) return Promise.resolve(null);
    const returnFocus = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'schedule-modal recycle-panel';
    dialog.setAttribute('aria-label', title);
    const form = document.createElement('form');
    const heading = document.createElement('p');
    heading.textContent = title;
    form.append(heading);
    let input;
    if (value !== undefined) {
      input = document.createElement('input');
      input.value = value;
      input.maxLength = 60;
      input.setAttribute('aria-label', '版本名称');
      form.append(input);
    }
    const actions = document.createElement('div');
    actions.className = 'recycle-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.className = 'secondary-button';
    cancel.textContent = '取消';
    const submit = document.createElement('button');
    submit.type = 'submit';
    submit.className = 'secondary-button';
    if (danger) submit.classList.add('is-danger');
    submit.textContent = accept;
    actions.append(cancel, submit);
    form.append(actions);
    dialog.append(form);
    document.body.append(dialog);
    return new Promise((resolve) => {
      let result = null;
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        result = input ? input.value : true;
        dialog.close();
      });
      cancel.addEventListener('click', () => dialog.close());
      dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
      });
      dialog.addEventListener('close', () => {
        dialog.remove();
        returnFocus?.focus();
        resolve(result);
      }, { once: true });
      dialog.showModal();
      if (input) input.select();
      else cancel.focus();
    });
  }

  window.ScheduleDialog = { ask };
})();
