/* ============================================================
   主题化下拉框
   把原生 <select> 增强为与主题一致的自定义菜单(玻璃浮层)
   - 原生 select 仍保留在 DOM 中(值/change 事件不变), 仅视觉隐藏
   - 菜单挂到 body 上并用 fixed 定位, 避免被滚动容器裁切
   - 每次展开按最新 options 重建, 支持音源异步加载
   ============================================================ */
(function () {
  'use strict';

  const openSet = new Set();

  function closeAll(except) {
    openSet.forEach((api) => {
      if (api !== except) api.hide();
    });
  }

  function enhance(select) {
    if (!select || select.dataset.cs === '1') return;
    select.dataset.cs = '1';

    // 原生 select: 隐藏但保留值与 change 事件
    select.classList.add('cs-native');
    select.tabIndex = -1;

    const wrap = document.createElement('div');
    wrap.className = 'cs';
    select.parentNode.insertBefore(wrap, select);
    wrap.appendChild(select);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cs-btn';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML =
      '<span class="cs-label"></span>' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    wrap.appendChild(btn);

    const label = btn.querySelector('.cs-label');

    // 浮层挂 body, fixed 定位
    const menu = document.createElement('div');
    menu.className = 'cs-menu';
    menu.setAttribute('role', 'listbox');
    menu.hidden = true;
    document.body.appendChild(menu);

    function syncLabel() {
      const opt = select.options[select.selectedIndex];
      const text = opt ? opt.textContent.trim() : '';
      label.textContent = text;
      btn.title = text;
    }
    select._csSync = syncLabel;

    function build() {
      menu.innerHTML = '';
      Array.from(select.options).forEach((opt, i) => {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'cs-opt' + (i === select.selectedIndex ? ' active' : '');
        item.setAttribute('role', 'option');
        item.setAttribute('aria-selected', i === select.selectedIndex ? 'true' : 'false');
        item.textContent = opt.textContent.trim();
        item.addEventListener('click', (e) => {
          e.stopPropagation();
          if (select.selectedIndex !== i) {
            select.selectedIndex = i;
            select.dispatchEvent(new Event('change', { bubbles: true }));
          }
          syncLabel();
          hide();
          btn.focus();
        });
        menu.appendChild(item);
      });
    }

    function place() {
      const r = btn.getBoundingClientRect();
      const mw = menu.offsetWidth;
      const mh = menu.offsetHeight;
      const gap = 8;
      let left = Math.min(r.left, window.innerWidth - mw - gap);
      left = Math.max(gap, left);
      const openUp = r.bottom + gap + mh > window.innerHeight - gap && r.top > mh + gap;
      menu.style.left = left + 'px';
      menu.style.top = (openUp ? r.top - gap - mh : r.bottom + gap) + 'px';
    }

    function show() {
      closeAll(api);
      build();
      menu.hidden = false;
      menu.style.minWidth = Math.max(btn.getBoundingClientRect().width, 132) + 'px';
      place();
      wrap.classList.add('open');
      btn.setAttribute('aria-expanded', 'true');
      openSet.add(api);
      const active = menu.querySelector('.cs-opt.active') || menu.firstElementChild;
      if (active) active.focus({ preventScroll: true });
    }

    function hide() {
      menu.hidden = true;
      wrap.classList.remove('open');
      btn.setAttribute('aria-expanded', 'false');
      openSet.delete(api);
    }

    const api = { show, hide };

    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (menu.hidden) show();
      else hide();
    });

    btn.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        show();
      }
    });

    menu.addEventListener('keydown', (e) => {
      const items = Array.from(menu.querySelectorAll('.cs-opt'));
      const idx = items.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        (items[idx + 1] || items[0]).focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        (items[idx - 1] || items[items.length - 1]).focus();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        hide();
        btn.focus();
      } else if (e.key === 'Tab') {
        hide();
      }
    });

    // 页面滚动/缩放时收起, 避免浮层漂移; 但菜单自身滚动不收起
    window.addEventListener(
      'scroll',
      (e) => {
        if (menu.hidden) return;
        const t = e.target;
        if (t === menu || (t && typeof t.contains === 'function' && t.contains(menu))) return;
        if (t && menu.contains(t)) return;
        hide();
      },
      true
    );
    window.addEventListener('resize', () => { if (!menu.hidden) hide(); });

    syncLabel();
  }

  /** 选项或选中值由 JS 变更后, 同步显示文字 */
  window.refreshSelects = function () {
    document.querySelectorAll('select[data-cs="1"]').forEach((s) => {
      if (typeof s._csSync === 'function') s._csSync();
    });
  };

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.cs') && !e.target.closest('.cs-menu')) closeAll(null);
  });

  function init() {
    document.querySelectorAll('select').forEach(enhance);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
