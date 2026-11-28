/* Whiskerwise — cat artwork, drawn as inline SVG so it scales crisply at any size
 * and picks up theme colours from CSS variables (--fur, --ink). */
(function (root) {
  'use strict';

  // Fur colours, chosen to read well on every region colour in both themes.
  const FURS = ['#FFB677', '#C9C1D6', '#FFE3BF', '#9C90A8', '#FFFDF8', '#F6C08E', '#AEB9CC', '#FFD9A8', '#D9B49C', '#E8E4EE'];

  const EARS = '<path class="cat-fur" d="M15 46 L20 9 L45 29 Z M85 46 L80 9 L55 29 Z"/>' +
    '<path class="cat-ear" d="M23 38 L25 21 L37 31 Z M77 38 L75 21 L63 31 Z"/>';
  const HEAD = '<ellipse class="cat-fur" cx="50" cy="59" rx="39" ry="32"/>';
  const CHEEKS = '<ellipse class="cat-cheek" cx="25" cy="69" rx="7" ry="4.5"/><ellipse class="cat-cheek" cx="75" cy="69" rx="7" ry="4.5"/>';
  const NOSE = '<path class="cat-nose" d="M45 65.5 h10 l-5 5.5 z"/>';

  const FACES = {
    calm:
      '<g class="cat-eyes"><ellipse cx="36" cy="57" rx="5" ry="6.5"/><ellipse cx="64" cy="57" rx="5" ry="6.5"/>' +
      '<circle class="cat-glint" cx="37.6" cy="54.6" r="1.8"/><circle class="cat-glint" cx="65.6" cy="54.6" r="1.8"/></g>' +
      CHEEKS + NOSE + '<path class="cat-line" d="M50 71 q-4 6 -9 3 M50 71 q4 6 9 3"/>',
    alarm:
      '<circle class="cat-ink" cx="36" cy="56" r="7.5"/><circle class="cat-ink" cx="64" cy="56" r="7.5"/>' +
      '<circle class="cat-glint" cx="38" cy="53.5" r="2.6"/><circle class="cat-glint" cx="66" cy="53.5" r="2.6"/>' +
      '<path class="cat-line" d="M26 41 l14 6 M74 41 l-14 6"/>' +
      '<ellipse class="cat-ink" cx="50" cy="76" rx="4.5" ry="5.5"/>' +
      '<path class="cat-sweat" d="M84 30 q5 8 0 11 q-5 -3 0 -11z"/>',
    joy:
      '<path class="cat-line" d="M29 58 q7 -9 14 0 M57 58 q7 -9 14 0"/>' + CHEEKS +
      '<path class="cat-ink" d="M39 68 q11 15 22 0 z"/><path class="cat-tongue" d="M45 73 q5 5 10 0 z"/>',
    sleep:
      '<path class="cat-line" d="M29 60 q7 5 14 0 M57 60 q7 5 14 0"/>' + CHEEKS + NOSE +
      '<path class="cat-line" d="M47 74 q3 2 6 0"/>',
  };

  /** A cat face for a board cell. */
  function catFace(expression, fur) {
    return '<svg class="cat cat-' + expression + '" viewBox="0 0 100 100" aria-hidden="true" focusable="false" style="--fur:' + fur + '">' +
      '<g class="cat-body">' + EARS + HEAD + (FACES[expression] || FACES.calm) + '</g></svg>';
  }

  /** The big sitting mascot used on the menu, victory sheet and loading screen. */
  function mascot(opts) {
    opts = opts || {};
    const fur = opts.fur || '#FFB677';
    const face = opts.face || 'happy';
    let eyes;
    if (face === 'sleep') eyes = '<path class="cat-line thick" d="M74 82 q9 6 18 0 M108 82 q9 6 18 0"/>';
    else if (face === 'open') eyes = '<g class="cat-eyes"><ellipse cx="83" cy="80" rx="6" ry="7.5"/><ellipse cx="117" cy="80" rx="6" ry="7.5"/><circle class="cat-glint" cx="85" cy="77" r="2.2"/><circle class="cat-glint" cx="119" cy="77" r="2.2"/></g>';
    else eyes = '<path class="cat-line thick" d="M74 82 q9 -10 18 0 M108 82 q9 -10 18 0"/>';
    const mouth = face === 'sleep'
      ? '<path class="cat-line" d="M95 104 q5 3 10 0"/>'
      : '<path class="cat-nose" d="M94 94 h12 l-6 7 z"/><path class="cat-line" d="M100 101 q-5 8 -12 4 M100 101 q5 8 12 4"/>';
    const zzz = face === 'sleep'
      ? '<g class="mascot-zzz"><text x="150" y="40">z</text><text x="165" y="22">z</text></g>' : '';
    return '<svg class="mascot-svg" viewBox="0 0 200 180" aria-hidden="true" focusable="false" style="--fur:' + fur + '">' +
      '<ellipse class="mascot-shadow" cx="100" cy="172" rx="70" ry="8"/>' +
      '<g class="mascot-tail"><path class="tail-outline" d="M150 150 C190 140 192 96 166 84"/><path class="tail-fill" d="M150 150 C190 140 192 96 166 84"/></g>' +
      '<g class="mascot-body">' +
      '<ellipse class="cat-fur" cx="100" cy="136" rx="52" ry="36"/>' +
      '<ellipse class="mascot-belly" cx="100" cy="146" rx="28" ry="22"/>' +
      '<ellipse class="cat-fur" cx="80" cy="168" rx="15" ry="9"/><ellipse class="cat-fur" cx="120" cy="168" rx="15" ry="9"/>' +
      '</g>' +
      '<g class="mascot-head">' +
      '<path class="cat-fur" d="M54 66 L60 18 L92 44 Z"/><path class="cat-fur" d="M146 66 L140 18 L108 44 Z"/>' +
      '<path class="cat-ear" d="M64 56 L66 32 L82 46 Z M136 56 L134 32 L118 46 Z"/>' +
      '<ellipse class="cat-fur" cx="100" cy="80" rx="54" ry="44"/>' +
      '<path class="mascot-stripes" d="M92 40 l2 12 M100 38 v14 M108 40 l-2 12"/>' +
      eyes +
      '<ellipse class="cat-cheek" cx="68" cy="96" rx="9" ry="5.5"/><ellipse class="cat-cheek" cx="132" cy="96" rx="9" ry="5.5"/>' +
      mouth +
      '<path class="cat-line whisker" d="M44 88 h-20 M46 98 l-18 6 M156 88 h20 M154 98 l18 6"/>' +
      '</g>' + zzz + '</svg>';
  }

  /** Little cat-head icon used in the legend. */
  function catIcon() {
    return '<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false" class="cat cat-icon" style="--fur:#FFB677">' +
      '<g class="cat-body">' + EARS + HEAD + '</g></svg>';
  }

  const api = { FURS, catFace, mascot, catIcon };
  root.WW = root.WW || {};
  root.WW.art = api;
})(typeof window !== 'undefined' ? window : globalThis);
