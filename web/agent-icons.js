// Built-in marks are shared by the desktop switcher and offline overview.
const agentMark = (() => {
  // Draw every mark on the same grid so it stays readable at 26–48 CSS pixels.
  const pictograms = {
    overview: '<g fill="white">' + [0,.45,.8,.45,.8,1,1,1,1].map((v,i) =>
      v ? `<rect x="${5+i%3*8}" y="${5+Math.floor(i/3)*8}" width="6" height="6" rx="1.6" opacity="${v}"/>` : ''
    ).join('') + '</g>',
    codex: '<g stroke="white" stroke-width="2.15" stroke-linecap="round">' +
      Array.from({length:6},(_,i) =>
        `<path transform="rotate(${i*60} 16 16)" d="M11.4 18.66V10.1a5.9 5.9 0 0 1 11.45-2"/>`
      ).join('') + '</g>',
    // Each tapered ray has its own angle, length and half-width.
    claude: '<g fill="white" transform="translate(16 16)">' +
      [[-25,13,1.7],[6,11.5,1.3],[36,12.5,1.6],[68,11.7,1.2],[95,12.6,1.45],[125,12.1,1.7],
       [154,11.5,1.25],[178,12.8,1.35],[208,11.5,1.7],[237,13,1.3],[270,12.3,1.26],[301,12.2,1.55]]
        .map(([angle,r,w]) => `<path transform="rotate(${angle})"
          d="M-.52 .5 L${-w} ${1.4-r} q0-1.4 ${w}-1.4 t${w} 1.4 L.6 .5Z"/>`).join('') +
      '<circle r="3.6"/></g>',
    antigravity: '<path fill="white" d="M3 23.4C9 21.2 9.1 5.8 16 5.8S23 21.2 29 23.4v2.2c-8.9-.4-9.8-13-13-13s-4.1 12.6-13 13Z"/>',
    gemini: '<path fill="white" d="M16 2.6C17.3 10.9 21.1 14.7 29.4 16 21.1 17.3 17.3 21.1 16 29.4 14.7 21.1 10.9 17.3 2.6 16 10.9 14.7 14.7 10.9 16 2.6Z"/>',
    opencode: '<path fill="white" fill-rule="evenodd" d="M6 5h20v22H6zM11 10h10v12H11z"/><path fill="#92939d" d="M11 15h10v7H11z"/>',
    dsh: `<path stroke="white" stroke-width="2.45" stroke-linecap="round" stroke-linejoin="round"
      d="M7.5 26.5 10 17.6C6.1 13.4 6.4 7.9 8.4 5c.44-.64 1.16-.6 1.78-.12l6.18 6
         C21.7 11.6 25 14.1 27 17c.9 1.2.3 1.9-1 1.9H16.8c-1.93 0-2.6.93-2.16 2.6l1.5 5"/>`,
    workbuddy: '<g transform="rotate(-25 16 16)" fill="white">' +
      '<path d="M5.7 11 7.9 5q.45-1.1 1.5-.6l3.6 1.7a30 30 0 0 1 6 0l3.6-1.7q1.05-.5 1.5.6l2.2 6Q16 9 5.7 11Z"/>' +
      '<path d="M4.3 17c0-2.6 1.5-4.1 4.4-4.4a63 63 0 0 1 14.6 0c2.9.3 4.4 1.8 4.4 4.4v2.2c0 5.1-3.7 7.4-11.7 7.4S4.3 24.3 4.3 19.2Z"/>' +
      '<path d="M11.6 17.4v3.4m8.8-3.4v3.4" stroke="var(--badge)" stroke-width="3.1" stroke-linecap="round"/></g>',
    qwen: '<g fill="white" stroke="white" stroke-width=".55" stroke-linejoin="round">' +
      [0,120,240].map(angle => `<path transform="rotate(${angle} 16 16)" d="M4 9H12L16 2.25 19.35 8H15.5L13 12.4H10L13.5 18.5H9.5Z"/>`).join('') + '</g>',
    kimi: '<path fill="white" d="M6 6h4.8v8.2c4.9 0 8-3.6 9.2-8.2h5c-.7 4.5-3.1 8-6.6 10.2L26 26h-6l-6-7.8-3.2.6V26H6Z"/>' +
      '<circle fill="#51a1ff" cx="24.3" cy="5.8" r="3.6" stroke="var(--badge)" stroke-width="1.7"/>'
  };
  return a => {
    const img = node('span',undefined,'agent-icon ' + a.id);
    img.innerHTML = '<svg viewBox="0 0 32 32" fill="none">' + pictograms[a.id] + '</svg>';
    img.setAttribute('aria-hidden','true');
    return img;
  };
})();
