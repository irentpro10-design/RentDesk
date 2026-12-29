/* CheckDesk: the list a person takes on a phone to go and find devices.
   One self-contained page. It carries only what helps to find a device: never Remark, Note, Status or anything about customers. */
'use strict';
(function (root) {
  const DOTS = { 'black': '#1d1d1f', 'white': '#f5f5f2', 'blue': '#3d6fd1', 'pink': '#f2b3c4', 'purple': '#a68ad6', 'green': '#5aa46b', 'red': '#c8102e',
    'yellow': '#f4d548', 'midnight': '#232b3d', 'starlight': '#efe8da', 'graphite': '#55534f', 'gold': '#d8bf8f', 'silver': '#d7d9dc', 'sierra blue': '#9bb6cf',
    'alpine green': '#4c604f', 'pacific blue': '#2f5b73', 'space gray': '#5d5d61', 'deep purple': '#4b4066', 'space black': '#2d2c2b', 'natural titanium': '#a8a39a',
    'blue titanium': '#3c4759', 'white titanium': '#e8e6e0', 'black titanium': '#3a3a3c', 'desert titanium': '#bfa48f', 'teal': '#4f9a95', 'ultramarine': '#5a6fc9',
    'cosmic orange': '#e8722c', 'lavender': '#c9b8e6', 'mist blue': '#b6cadd', 'sage': '#a7b89b' };
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const two = n => String(n).padStart(2, '0');
  const beDate = d => two(d.getDate()) + '/' + two(d.getMonth() + 1) + '/' + (d.getFullYear() + 543);
  const dotFor = color => { const c = String(color || '').toLowerCase(); const key = Object.keys(DOTS).filter(k => c.includes(k)).sort((a, b) => b.length - a.length)[0]; return key ? DOTS[key] : ''; };
  const sideOf = label => (/flyphone|my\s*rent/i.test(label) ? 'MyRent' : /i\s*rent\s*pro/i.test(label) ? 'iRentPro' : String(label || ''));

  /* parts: {model, storage, color, region} read from the description */
  function item(d, book, parts) {
    const said = (d.remark || '') + ' ' + (d.note || '');
    const price = Number((String(d.price || '').match(/\d[\d,]*(?:\.\d+)?/) || [''])[0].replace(/,/g, '')) || 0;
    const battery = String(d.battery || '').trim();
    return { side: sideOf(book), desc: d.desc || '', model: parts.model, storage: parts.storage, color: parts.color, region: parts.region, sn: d.sn || '',
      battery: /^\d{2,3}$/.test(battery) ? battery + '%' : battery, price, keep: d.keep || '',
      box: /(มี|พร้อม|ครบ)\s*กล่อง|กล่อง\s*ครบ/.test(said) && !/(ไม่มี|ไม่ครบ|ขาด)\s*กล่อง/.test(said) };
  }
  const nameOf = x => (x.model ? [x.model, x.storage].filter(Boolean).join(' ') : x.desc);
  const subOf = x => (x.model ? [x.color, x.region].filter(Boolean).join(' · ') : '');
  const money = n => n.toLocaleString('en-US') + ' ฿';
  function groups(items, by) {
    const map = new Map();
    for (const x of items) {
      const what = by === 'model' ? (x.model || 'รุ่นอื่น') : (x.keep || 'ไม่ระบุที่เก็บ');
      const key = x.side + '\n' + what;
      if (!map.has(key)) map.set(key, { side: x.side, what, list: [] });
      map.get(key).list.push(x);
    }
    const out = [...map.values()].sort((a, b) => a.side.localeCompare(b.side, 'th') || a.what.localeCompare(b.what, 'th', { numeric: true }));
    for (const g of out) g.list.sort((a, b) => nameOf(a).localeCompare(nameOf(b), 'en', { numeric: true }) || a.sn.localeCompare(b.sn));
    return out;
  }
  const extras = x => [x.battery && 'แบต ' + x.battery, x.box && 'มีกล่อง'].filter(Boolean);

  function card(x, i, opts) {
    const dot = dotFor(x.color || x.desc), head = x.sn.slice(0, -4), tail = x.sn.slice(-4);
    const chips = extras(x).concat(opts.group === 'model' && x.keep ? ['ที่เก็บ ' + x.keep] : []);
    const q = [x.sn, x.desc, x.keep].join('').toLowerCase().replace(/\s+/g, '');
    return '<label class="card" data-q="' + esc(q) + '" data-line="' + esc([nameOf(x), x.color, x.sn && 'SN ' + x.sn, x.keep && 'ที่เก็บ ' + x.keep].filter(Boolean).join(' · ')) + '">' +
      '<input type="checkbox" value="' + i + '">' +
      '<span class="what"><span class="name">' + (dot ? '<i style="background:' + dot + '"></i>' : '') + esc(nameOf(x)) + '</span>' +
      (subOf(x) ? '<span class="sub">' + esc(subOf(x)) + '</span>' : '') +
      '<span class="sn">' + (x.sn ? esc(head) + '<b>' + esc(tail) + '</b>' : 'ไม่มี SN') + '</span>' +
      (chips.length ? '<span class="chips">' + chips.map(c => '<em>' + esc(c) + '</em>').join('') + '</span>' : '') + '</span>' +
      (opts.price && x.price ? '<span class="price">' + money(x.price) + '</span>' : '') + '</label>';
  }

  const CSS = `
*{box-sizing:border-box}body{margin:0;background:#0b1b3a;color:#eef2fb;font:16px/1.45 -apple-system,BlinkMacSystemFont,"Segoe UI","Noto Sans Thai",Sarabun,sans-serif;padding-bottom:env(safe-area-inset-bottom)}
header{position:sticky;top:0;z-index:2;background:#0b1b3a;border-bottom:3px solid #f2b705;padding:14px 14px 10px}
h1{margin:0;font-size:19px;line-height:1.3}header small{color:#a9b7d6}
.tools{display:none}.js .tools{display:block}
.js header small{display:none}
.count{display:flex;justify-content:space-between;align-items:center;margin-top:6px;font-size:14px}.count b{font-size:20px}
.bar{height:6px;border-radius:3px;background:#24365f;overflow:hidden;margin:4px 0 10px}.bar i{display:block;height:100%;width:0;background:#4cc38a;transition:width .25s}
input[type=search]{width:100%;font:inherit;font-size:17px;padding:11px 12px;border-radius:10px;border:1px solid #3a4f7d;background:#122450;color:inherit}
.hide{display:flex;gap:8px;align-items:center;min-height:32px;color:#a9b7d6}.hide input{width:22px;height:22px;margin:0}
main{padding:4px 12px 16px;max-width:640px;margin:0 auto}
section{display:flex;flex-direction:column}
h2{order:-1;display:flex;justify-content:space-between;gap:10px;margin:18px 2px 8px;font-size:15px;color:#f2b705}h2 span{color:#a9b7d6;font-weight:400;white-space:nowrap}
.card{display:flex;gap:12px;align-items:flex-start;background:#14264f;border:1px solid #2a3f6e;border-radius:12px;padding:12px;margin-bottom:8px;cursor:pointer;-webkit-tap-highlight-color:transparent}
.card input{flex:0 0 28px;width:28px;height:28px;margin:2px 0 0;accent-color:#4cc38a}
.what{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.name{font-weight:700;font-size:17px}.name i{display:inline-block;width:14px;height:14px;border-radius:50%;margin-right:7px;border:1px solid #ffffff80;vertical-align:-1px}
.sub,.sn{color:#a9b7d6;font-size:14px}.sn{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;overflow-wrap:anywhere}
.sn b{display:inline-block;margin-left:2px;padding:0 5px;border-radius:5px;background:#f2b705;color:#161000;font-size:19px;letter-spacing:.06em}
.chips{display:flex;flex-wrap:wrap;gap:5px}.chips em{font-style:normal;font-size:13px;border:1px solid #3a4f7d;border-radius:999px;padding:1px 9px}
.price{font-weight:700;white-space:nowrap}
.card.done{order:1;opacity:.5}.card.done .name{text-decoration:line-through}
.card[hidden],section[hidden]{display:none}
.card:focus-within{outline:2px solid #f2b705}
footer{max-width:640px;margin:0 auto;padding:0 12px 28px;display:none;gap:8px;flex-wrap:wrap}.js footer{display:flex}
button{flex:1 1 140px;font:inherit;padding:12px;border-radius:10px;border:1px solid #3a4f7d;background:transparent;color:inherit}
button.main{background:#f2b705;border-color:#f2b705;color:#161000;font-weight:700}
textarea{width:100%;min-height:140px;font:inherit;border-radius:10px;padding:10px}
.none{display:none;text-align:center;color:#a9b7d6;padding:28px 0}
@media (prefers-reduced-motion:reduce){.bar i{transition:none}}
`;

  /* runs on the phone; ticks are remembered there and never written back to the Sheet */
  const SCRIPT = `
(function(){
var d=document,all=function(s){return Array.prototype.slice.call(d.querySelectorAll(s))};
d.documentElement.className='js';
var key='findlist:'+d.body.getAttribute('data-id'),cards=all('.card'),q=d.getElementById('q'),hide=d.getElementById('hide'),got={};
try{got=JSON.parse(localStorage.getItem(key))||{}}catch(e){}
function paint(){
  var n=0,shown=0,words=q.value.toLowerCase().replace(/\\s+/g,'');
  cards.forEach(function(c){
    var box=c.querySelector('input'),done=box.checked;if(done)n++;
    c.classList.toggle('done',done);
    c.hidden=(words&&c.getAttribute('data-q').indexOf(words)<0)||(hide.checked&&done&&!words);
    if(!c.hidden)shown++;
  });
  all('section').forEach(function(s){s.hidden=!s.querySelector('.card:not([hidden])')});
  d.getElementById('n').textContent=n;
  d.getElementById('fill').style.width=(cards.length?n*100/cards.length:0)+'%';
  d.getElementById('none').style.display=shown?'none':'block';
}
cards.forEach(function(c){var box=c.querySelector('input');box.checked=!!got[box.value];box.addEventListener('change',function(){
  if(box.checked)got[box.value]=1;else delete got[box.value];
  try{localStorage.setItem(key,JSON.stringify(got))}catch(e){}
  paint();
})});
q.addEventListener('input',paint);hide.addEventListener('change',paint);
d.getElementById('send').addEventListener('click',function(){
  var left=cards.filter(function(c){return !c.querySelector('input').checked});
  var text=d.querySelector('h1').textContent+'\\n'+(left.length?'ยังไม่เจอ '+left.length+' เครื่อง\\n'+left.map(function(c){return '- '+c.getAttribute('data-line')}).join('\\n'):'เจอครบ '+cards.length+' เครื่อง');
  var show=function(){var t=d.getElementById('out');t.hidden=false;t.value=text;t.select()};
  if(navigator.share)navigator.share({text:text}).catch(function(e){if(e&&e.name!=='AbortError')show()});
  else if(navigator.clipboard)navigator.clipboard.writeText(text).then(function(){d.getElementById('send').textContent='คัดลอกแล้ว'},show);
  else show();
});
var armed=false,clear=d.getElementById('clear');
clear.addEventListener('click',function(){
  if(!armed){armed=true;clear.textContent='กดอีกครั้งเพื่อล้าง';setTimeout(function(){armed=false;clear.textContent='ล้างเครื่องหมาย'},3000);return}
  armed=false;clear.textContent='ล้างเครื่องหมาย';got={};try{localStorage.removeItem(key)}catch(e){}
  cards.forEach(function(c){c.querySelector('input').checked=false});paint();
});
paint();
})();
`;

  function page(items, opts) {
    let i = 0;
    const body = groups(items, opts.group).map(g => {
      const total = g.list.reduce((s, x) => s + x.price, 0);
      return '<section><h2>' + esc([g.side, g.what].filter(Boolean).join(' · ')) + '<span>' + g.list.length + ' เครื่อง' + (opts.price && total ? ' · ' + money(total) : '') + '</span></h2>' +
        g.list.map(x => card(x, i++, opts)).join('') + '</section>';
    }).join('');
    const id = opts.now.getTime().toString(36);
    return '<!DOCTYPE html>\n<html lang="th">\n<head>\n<meta charset="utf-8">\n' +
      '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n<meta name="robots" content="noindex">\n<meta name="referrer" content="no-referrer">\n' +
      '<title>' + esc(opts.name) + ' ' + beDate(opts.now) + '</title>\n<style>' + CSS + '</style>\n</head>\n<body data-id="' + id + '">\n' +
      '<header><h1>' + esc(opts.name) + ' ' + beDate(opts.now) + '</h1><small>' + items.length + ' เครื่อง</small>' +
      '<div class="tools"><div class="count"><label class="hide"><input type="checkbox" id="hide">ซ่อนที่เจอแล้ว</label><span>เจอแล้ว <b id="n">0</b> / ' + items.length + '</span></div><div class="bar"><i id="fill"></i></div>' +
      '<input type="search" id="q" placeholder="พิมพ์ SN 4 ตัวท้าย หรือรุ่น" autocomplete="off" aria-label="ค้นหา SN หรือรุ่น"></div></header>\n' +
      '<main>' + body + '<p class="none" id="none">ไม่พบเครื่องตามที่พิมพ์</p></main>\n' +
      '<footer><button type="button" class="main" id="send">ส่งรายการที่ยังไม่เจอ</button><button type="button" id="clear">ล้างเครื่องหมาย</button><textarea id="out" hidden readonly></textarea></footer>\n' +
      '<script>' + SCRIPT + '</' + 'script>\n</body>\n</html>\n';
  }

  function text(items, opts) {
    const out = [opts.name + ' ' + beDate(opts.now) + ' (' + items.length + ' เครื่อง)'];
    for (const g of groups(items, opts.group)) {
      out.push('', '[' + [g.side, g.what].filter(Boolean).join(' · ') + ']');
      for (const x of g.list) out.push('- ' + [nameOf(x), x.color, x.sn && 'SN ' + x.sn, ...extras(x), opts.price && x.price ? money(x.price) : ''].filter(Boolean).join(' · '));
    }
    return out.join('\n');
  }
  const fileName = (opts, n) => 'หาเครื่อง_' + beDate(opts.now).replace(/\//g, '-') + '_' + n + 'เครื่อง.html';

  root.FindPage = { item, page, text, fileName, groups };
})(typeof window !== 'undefined' ? window : globalThis);
