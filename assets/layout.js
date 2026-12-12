/* Native details keeps the history usable with keyboard and without scripts. */
(() => {
  const panel = document.querySelector('#updates-panel');
  if (!panel) return;
  const sidebar = document.querySelector('#updates-sidebar');
  const layout = sidebar.parentElement;
  const narrow = matchMedia('(max-width:880px)');
  const updateSticky = () => {
    const top = parseFloat(getComputedStyle(sidebar).top) || 0;
    sidebar.dataset.sticky = String(!narrow.matches && sidebar.scrollHeight <= innerHeight - top * 2);
  };
  const adapt = () => {
    const focused = sidebar.contains(document.activeElement) ? document.activeElement : null;
    if (narrow.matches) layout.prepend(sidebar);
    else layout.append(sidebar);
    panel.open = !narrow.matches || Boolean(focused);
    if (focused) focused.focus({preventScroll:true});
    updateSticky();
  };
  adapt();
  narrow.addEventListener('change', adapt);
  window.addEventListener('resize', updateSticky);
  panel.addEventListener('toggle', updateSticky);
  if ('ResizeObserver' in window) new ResizeObserver(updateSticky).observe(sidebar);
})();

/* Keep the plain list and tag controls available without JavaScript. */
(() => {
  const icon = paths => {
    const holder = document.createElement('span');
    holder.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">' + paths + '</svg>';
    return holder.firstElementChild;
  };
  for (const dialog of document.querySelectorAll('dialog.access-dialog')) {
    const form = dialog.querySelector('form');
    if (!form) continue;
    // Never let the browser send an access code as a query string.
    form.addEventListener('submit', event => event.preventDefault());
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'access-close';
    close.setAttribute('aria-label','关闭');
    close.append(icon('<path d="m6 6 12 12M6 18 18 6"/>'));
    close.addEventListener('click',() => {
      if (dialog.requestClose) dialog.requestClose();
      else if (dialog.dispatchEvent(new Event('cancel',{cancelable:true}))) dialog.close();
    });
    dialog.append(close);
    const submit = document.createElement('button');
    submit.className = 'access-go';
    submit.type = 'submit';
    submit.setAttribute('aria-label','验证访问码');
    submit.append(icon('<path d="M4 12h16m-7-7 7 7-7 7"/>'));
    form.append(submit);
  }
  const timeline = document.querySelector('#updates-panel summary');
  if (timeline) {
    const history = icon('<path d="M3 11a9 9 0 1 1 2.3 7M3 5v6h6M12 7v5l3.5 2"/>');
    history.classList.add('history-icon');
    timeline.prepend(history);
  }
  const theme = document.querySelector('#theme');
  const moon = theme?.querySelector('svg');
  if (moon) {
    const sun = icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>');
    const update = () => {
      const active = theme.getAttribute('aria-pressed') === 'true' ? sun : moon;
      theme.querySelector('svg').replaceWith(active);
    };
    update();
    new MutationObserver(update).observe(theme, {attributes:true,attributeFilter:['aria-pressed']});
  }
  document.querySelectorAll('.home-main .post-card[data-priority]').forEach(card => {
    const tags = card.querySelector('.post-tags');
    if (!tags || !(Number(card.dataset.priority) > 0)) return;
    const pin = document.createElement('span');
    pin.className = 'pin';
    pin.append(icon('<path d="m14 3 7 7-3 1-4 4v4l-9-9h4l4-4zM9.5 14.5 3 21"/>'), '置顶');
    tags.prepend(pin);
  });
  const input = document.querySelector('#search');
  if (!input) return;
  const head = input.closest('.section-head');
  const count = head.querySelector('.count');
  const filters = document.querySelector('.filters');
  const key = document.createElement('kbd');
  key.setAttribute('aria-hidden','true');
  key.textContent = '/';
  input.after(key);
  input.setAttribute('aria-keyshortcuts','/');
  document.addEventListener('keydown',event => {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || event.isComposing ||
        event.target.isContentEditable || event.target.closest('input,textarea,select,dialog,[role=textbox]') ||
        document.querySelector('dialog[open]')) return;
    event.preventDefault();
    input.focus();
    input.select();
  });
  const recount = () => {
    if (count) count.textContent = String(document.querySelectorAll('#posts .post-card:not([hidden])').length);
  };
  input.addEventListener('input',recount);
  recount();
  if (!filters || filters.childElementCount < 2) return;
  const picker = document.createElement('details');
  picker.className = 'tag-picker';
  const summary = document.createElement('summary');
  const title = document.createElement('span');
  summary.append(icon('<path d="M3 6h5m4 0h9M3 12h10m4 0h4M3 18h3m4 0h11"/><circle cx="10" cy="6" r="2"/><circle cx="15" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>'),title);
  picker.append(summary,filters);
  head.append(picker);
  const sync = () => {
    const current = filters.querySelector('[aria-pressed=true]')?.dataset.tag;
    picker.toggleAttribute('data-filtered',Boolean(current));
    title.textContent = current || '标签';
    summary.setAttribute('aria-label',current ? '按标签筛选，当前为' + current : '按标签筛选');
    recount();
  };
  sync();
  filters.addEventListener('click',event => {
    if (!event.target.closest('button')) return;
    sync();
    picker.open = false;
    summary.focus({preventScroll:true});
  });
  picker.addEventListener('keydown',event => {
    if (event.key === 'Escape') {
      picker.open = false;
      summary.focus({preventScroll:true});
    }
  });
  for (const type of ['click','focusin']) document.addEventListener(type,event => {
    if (!picker.contains(event.target)) picker.open = false;
  });
})();
