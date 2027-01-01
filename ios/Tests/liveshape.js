(() => {
  const box = document.querySelector('[data-e2e="live-chat-container"], [data-e2e="chat-room"]'); if (!box) return 'no chat box';
  const draw = (e, d) => { const own = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data.trim().length).filter(Boolean); const kids = [...e.children];
    return '<' + e.tagName.toLowerCase() + (e.dataset.e2e ? ' e2e=' + e.dataset.e2e : '') + (e.dataset.index ? ' index' : '') + ' c="' + String(e.className?.baseVal ?? e.className).split(/\s+/).slice(0, 5).join(' ').slice(0, 90) + '"' + (own.length ? ' text' + own : '') + (d > 13 ? ' …' : '>' + (kids.length > 5 ? '[' + kids.length + ' kids]' : '') + kids.slice(-3).map(k => draw(k, d + 1)).join('') ) + '</>'; };
  return draw(box, 0).slice(0, 7000);
})()
