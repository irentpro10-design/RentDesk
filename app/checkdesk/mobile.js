// Phone only: pop-ups leave sooner, never double up, and go away when tapped. CheckDesk's own files stay as on the computer.
(() => {
  'use strict';
  const box = () => document.getElementById('toasts');
  window.toast = (msg, type) => {
    const t = el('div', { class: 'toast ' + (type || ''), text: msg });
    box().append(t);
    setTimeout(() => t.remove(), type === 'err' ? 5000 : 2000);
  };
  const done = window.logEnd;
  window.logEnd = (entry, ok, extra) => {
    done(entry, ok, extra);
    if (!ok) return;
    entry.t = Date.now() - 13000; // the list drops finished lines after 15 s, so this one stays 2 s
    renderLog();
    setTimeout(renderLog, 2100);
  };
  const undo = window.undoBar;
  window.undoBar = moved => {
    S.log = S.log.filter(e => e.state !== 'ok'); // the undo bar already says the move worked
    renderLog();
    undo(moved);
    const bar = document.querySelector('.toast.undo');
    if (bar) setTimeout(() => bar.remove(), 8000); // undo stays available in "ประวัติการย้าย"
  };
  document.addEventListener('click', e => { const t = e.target.closest('.toast, .lg'); if (t && !e.target.closest('button')) t.remove(); });
})();
