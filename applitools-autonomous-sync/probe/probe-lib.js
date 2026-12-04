(function () {
  // Idempotent: a second load (a repeat flow call, or a "before each step" hook that runs before every step)
  // returns the last probe/read result, so a Verify step after it still sees that result as the js result.
  if (window.__ap && window.__ap.v === 25) return window.__ap.ret;
  var ap = window.__ap = { v: 25, last: '', ret: 'ap loaded' };
  var XHTML = 'http://www.w3.org/1999/xhtml';
  var norm = function (s) { return String(s || '').replace(/\s+/g, ' ').trim(); };
  var safe = function (s, max) {
    s = norm(s).replace(/"/g, "'");
    // braces, backtick, backslash: dropped without writing them in a regex (the step text is not taken verbatim)
    ['{', '}', String.fromCharCode(96), String.fromCharCode(92)].forEach(function (c) { s = s.split(c).join(''); });
    return s.length > max ? s.slice(0, max - 3) + '...' : s;
  };
  var frameName = function (f) {
    if (f.id) return '#' + f.id;
    if (f.name) return 'name=' + f.name;
    return (f.getAttribute('src') || 'iframe').split('?')[0].split('/').pop() || 'iframe';
  };
  // every document and open shadow root on the page: top, same-origin frames (nested), shadow roots
  var roots = function () {
    var out = [];
    var walk = function (root, where) {
      out.push({ root: root, where: where });
      var all = root.querySelectorAll('*');
      for (var i = 0; i < all.length; i++) {
        var e = all[i];
        if (e.shadowRoot) walk(e.shadowRoot, where + ' > shadow ' + e.tagName.toLowerCase());
        if (/^i?frame$/i.test(e.tagName)) {
          var d = null;
          try { d = e.contentDocument; } catch (x) { d = null; }
          if (d && d.documentElement) walk(d, where + ' > frame ' + frameName(e));
        }
      }
    };
    walk(document, 'top');
    return out;
  };
  var whereOf = function (e, list) {
    var r = e.getRootNode();
    for (var i = 0; i < list.length; i++) if (list[i].root === r) return list[i].where;
    return '?';
  };
  var win = function (e) { return e.ownerDocument.defaultView || window; };
  var shown = function (e) {
    var r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && win(e).getComputedStyle(e).visibility !== 'hidden';
  };
  // all label sources, not the first non-empty one; SVG has no innerText, so read textContent
  var texts = function (e) {
    var t = [];
    ['aria-label', 'title', 'placeholder', 'alt', 'value'].forEach(function (a) {
      var v = e.getAttribute(a);
      if (v) t.push(v);
    });
    if (/^(input|textarea|select)$/i.test(e.tagName) && e.value) t.push(e.value);
    var it = e.namespaceURI === XHTML && typeof e.innerText === 'string' ? e.innerText : e.textContent;
    if (it) t.push(it);
    return t.map(norm);
  };
  var probeText = '', probeCompact = '', probeExact = false;
  var maybe = function (e) {
    var raw = (e.textContent || '') + ' ' + (typeof e.value === 'string' ? e.value : '') + ' ' + [].map.call(e.attributes, function (a) { return a.value; }).join(' ');
    return raw.replace(/\s+/g, '').toLowerCase().indexOf(probeCompact) !== -1;
  };
  var hit = function (e) {
    if (!probeText) return true;
    return maybe(e) && texts(e).some(function (t) {
      return probeExact ? t === probeText : t.toLowerCase().indexOf(probeText) !== -1;
    });
  };
  var xpath = function (e) {
    var parts = [];
    for (; e && e.nodeType === 1 && e.tagName.toLowerCase() !== 'body'; e = e.parentElement) {
      if (e.id) {
        parts.unshift(e.id.indexOf("'") === -1 ? "//*[@id='" + e.id + "']" : '//*[@id="' + e.id + '"]');
        return parts.join('/');
      }
      var i = 1;
      for (var s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === e.tagName) i++;
      parts.unshift((e.namespaceURI === XHTML ? e.tagName.toLowerCase() : "*[name()='" + e.tagName + "']") + '[' + i + ']');
    }
    return '/html/body/' + parts.join('/');
  };
  var css = function (e) {
    var parts = [];
    for (; e && e.nodeType === 1 && e.tagName.toLowerCase() !== 'body'; e = e.parentElement) {
      if (e.id) { parts.unshift('#' + CSS.escape(e.id)); return parts.join(' > '); }
      var i = 1;
      for (var s = e.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === e.tagName) i++;
      parts.unshift(e.tagName.toLowerCase() + ':nth-of-type(' + i + ')');
    }
    return 'body > ' + parts.join(' > ');
  };
  // visible / off-screen / clipped (by an overflow ancestor) / covered (elementFromPoint at the centre)
  var state = function (e) {
    var r = e.getBoundingClientRect(), w = win(e);
    var x = r.left + r.width / 2, y = r.top + r.height / 2;
    if (x < 0 || y < 0 || x >= w.innerWidth || y >= w.innerHeight) return 'off-screen';
    for (var a = e.parentElement; a; a = a.parentElement) {
      var cs = w.getComputedStyle(a);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') {
        var ar = a.getBoundingClientRect();
        if (x < ar.left || x > ar.right || y < ar.top || y > ar.bottom) return 'clipped';
      }
    }
    var root = e.getRootNode();
    var top = root.elementFromPoint ? root.elementFromPoint(x, y) : null;
    if (!top || top === e || e.contains(top) || top.contains(e)) return 'visible';
    return 'covered by <' + top.tagName.toLowerCase() + (top.className && typeof top.className === 'string' ? '.' + top.className.trim().split(/\s+/)[0] : '') + '>';
  };
  // a shown leaf text that can anchor a wording for e: not e's own text, not around or inside e, not probe UI
  var anchorable = function (x, e, own) {
    var t = norm(x.textContent);
    return x.children.length === 0 && t && t.toLowerCase() !== own && !x.contains(e) && !e.contains(x) && !x.closest('.auto-probe') && shown(x);
  };
  var anchor = function (e) {
    var own = norm(texts(e).slice(-1)[0]).toLowerCase();
    for (var a = e.parentElement; a && a.tagName.toLowerCase() !== 'body'; a = a.parentElement) {
      var leaves = [].slice.call(a.querySelectorAll('*')).filter(function (x) { return anchorable(x, e, own); });
      // the nearest ancestor with any other text (one level further gave the first row of a table, not this row's)
      if (leaves.length) return leaves[0];
    }
    return null;
  };
  var kind = function (e) {
    var t = e.tagName.toLowerCase(), r = e.getAttribute('role') || '';
    if (t === 'button' || r === 'button') return 'button';
    if (t === 'a' || r === 'link') return 'link';
    if (t === 'input' && /checkbox|radio/.test(e.type)) return e.type;
    if (t === 'input' || t === 'textarea' || t === 'select') return 'field';
    return 'text';
  };
  // ---- say wording, unique per match. Measured NLP rule (2026-12-02): "X below of A" resolves to the FIRST element
  // in DOM order named X anywhere lower on the page than A, not the nearest one. The other relations are unmeasured
  // and assumed to follow the same first-in-DOM rule. A wording is offered only when that rule, simulated over the
  // probe's own matches, reaches this match; it is still unproven until a dry-click (what_was_clicked) proves it.
  var relOf = function (ra, re) {
    return ra.bottom <= re.top ? 'below of' : ra.top >= re.bottom ? 'above' : ra.right <= re.left ? 'to the right of' : 'to the left of';
  };
  // the match itself must clear the anchor's edge
  var holds = function (rel, ra, r) {
    return rel === 'below of' ? ra.bottom <= r.top : rel === 'above' ? ra.top >= r.bottom :
      rel === 'to the right of' ? ra.right <= r.left : ra.left >= r.right;
  };
  // an earlier same-name match counts against a wording as soon as its centre is past the anchor's centre (conservative)
  var mayHold = function (rel, ra, r) {
    var ax = (ra.left + ra.right) / 2, ay = (ra.top + ra.bottom) / 2, x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
    return rel === 'below of' ? y > ay : rel === 'above' ? y < ay : rel === 'to the right of' ? x > ax : x < ax;
  };
  // items: one per match in DOM order, with name, kind, nameless, rect, doc and cands (anchor candidates in
  // preference order, each with text, rect, doc). Frame rects are frame-relative, so only matches in the anchor's
  // document compete. page: every shown leaf text on the page (all frames and shadow roots), lower case.
  // Returns one say per item; no two are the same.
  // anchor and row texts in a wording are cut to 40 characters on a whole word: the NLP found nothing for a text
  // cut mid-word, while a whole-word cut of the same text worked (measured 2026-12-02). No whole word fits: ''.
  var cut40 = function (s) {
    s = norm(s);
    return s.length <= 40 ? s : s.slice(0, 41).replace(/\s*\S*$/, '').replace(/[\s,;:]+$/, '');
  };
  var sayRows = function (items, page) {
    var used = Object.create(null), once = Object.create(null);
    // the anchor text as written must name one leaf on the page: no other leaf equal to it or containing it
    var single = function (lt) {
      if (!(lt in once)) once[lt] = page.filter(function (p) { return p.indexOf(lt) !== -1; }).length === 1;
      return once[lt];
    };
    return items.map(function (it, i) {
      if (it.nameless) return '';
      var key = it.name.toLowerCase();
      var group = items.filter(function (o) { return !o.nameless && o.name.toLowerCase() === key; });
      var base = 'the "' + it.name + '" ' + it.kind, say = '';
      for (var c = 0; c < it.cands.length && !say; c++) {
        var a = it.cands[c], t = cut40(a.text);
        if (!t || a.doc !== it.doc || !single(t.toLowerCase())) continue;
        var rel = relOf(a.rect, it.rect);
        if (!holds(rel, a.rect, it.rect)) continue;
        var first = null;
        for (var g = 0; g < group.length && !first; g++) {
          var o = group[g];
          if (o === it || (o.doc === a.doc && mayHold(rel, a.rect, o.rect))) first = o;
        }
        if (first === it) say = base + ' ' + rel + ' the "' + t + '" text';
      }
      if (!say && group.length === 1) say = base;
      if (!say || used[say]) say = 'none unique, use xpath or click_element(..., ' + (i + 1) + ')';
      used[say] = true;
      return say;
    });
  };
  // ---- end say wording
  // every shown leaf text on the page, lower case (for the anchor uniqueness check)
  var pageTexts = function (list) {
    var out = [];
    list.forEach(function (x) {
      [].slice.call(x.root.querySelectorAll('*')).forEach(function (l) {
        var t = norm(l.textContent);
        if (l.children.length === 0 && t && !l.closest('.auto-probe') && shown(l)) out.push(t.toLowerCase());
      });
    });
    return out;
  };
  // anchor candidates for e in its own document or shadow root: today's anchor first (so a wording that was
  // already unique does not change), then the nearest 25 leaf texts by distance between centres
  var anchorCands = function (e) {
    var own = norm(texts(e).slice(-1)[0]).toLowerCase(), root = e.getRootNode(), first = anchor(e);
    var scope = root.nodeType === 9 ? (root.body || root.documentElement) : root;
    var mid = function (r) { return [(r.left + r.right) / 2, (r.top + r.bottom) / 2]; }, m = mid(e.getBoundingClientRect());
    var cand = function (x) {
      var r = x.getBoundingClientRect(), c = mid(r);
      return { text: x.textContent, rect: r, doc: x.ownerDocument, d: Math.pow(c[0] - m[0], 2) + Math.pow(c[1] - m[1], 2) };
    };
    var out = [].slice.call(scope.querySelectorAll('*')).filter(function (x) {
      return x !== first && anchorable(x, e, own);
    }).map(cand).sort(function (a, b) { return a.d - b.d; }).slice(0, 25);
    if (first) out.unshift(cand(first));
    return out;
  };
  // ---- nameless matches: an icon or control with no text, aria-label, title, alt or placeholder (an icon-font
  // glyph, an SVG, a background image). No text wording can reach it, so the legend says why, names it in prose
  // for a person, and suggests a CSS selector that picks this one element (check it with find_element('css:...')).
  var nameless = function (e) { return !texts(e).some(Boolean); };
  // the icon font's name when the element draws a glyph in ::before (read before the badge replaces ::before)
  var glyph = function (e) {
    var w = win(e), b = w.getComputedStyle(e, '::before').content;
    return b && b !== 'none' && b !== 'normal' ? w.getComputedStyle(e).fontFamily.split(',')[0].replace(/^['"]|['"]$/g, '') : '';
  };
  var iconName = function (e) {
    var cls = String(e.getAttribute('class') || '').split(/\s+/);
    for (var i = 0; i < cls.length; i++) {
      var m = cls[i].match(/^(?:fa|glyphicon|bi|mdi|icon|ti|ion)-(.+)$/);
      if (m && !/^(solid|regular|light|thin|duotone|brands|lg|xs|sm|[0-9]+x|fw|spin|pulse|border|inverse|pull-.+)$/.test(m[1]))
        return /^(times|xmark|close|remove|x|cross)$/.test(m[1]) ? 'x' : m[1].replace(/-/g, ' ');
    }
    var t = e.tagName.toLowerCase();
    return t === 'svg' || e.querySelector('svg') ? 'svg' : t === 'img' ? 'image' : t;
  };
  var whyNameless = function (e) {
    var w = win(e), cs = w.getComputedStyle(e), out = ['no text, aria-label, title, alt or placeholder'], g = glyph(e);
    if (g) out.push('drawn by the font ' + g + ' in ::before');
    else if (e.tagName.toLowerCase() === 'svg' || e.querySelector('svg')) out.push('drawn as SVG');
    else if (cs.backgroundImage !== 'none') out.push('drawn as a background image');
    var cls = norm(e.getAttribute('class'));
    if (cls) out.push('class ' + cls);
    if (e.hasAttribute('onclick')) out.push('clickable (inline onclick)');
    else if (cs.cursor === 'pointer') out.push('clickable (pointer cursor)');
    return out.join('; ');
  };
  // the first line of text of the row (tr, li, role row/listitem/treeitem) the element sits in, else a neighbour's text
  var rowText = function (e) {
    for (var a = e.parentElement; a && a.tagName.toLowerCase() !== 'body'; a = a.parentElement) {
      if (!/^(tr|li)$/i.test(a.tagName) && !/row|item/.test(a.getAttribute('role') || '')) continue;
      // a lone leading character is a badge or type letter (the N in 'N REQ-12: ...'), not the row's name
      var line = norm(((a.innerText || '').split('\n').map(norm).filter(Boolean)[0] || '').replace(/^\S\s+(?=\S)/, ''));
      if (line) return { row: true, text: line.slice(0, 50) };
    }
    var n = anchor(e);
    return n ? { row: false, text: norm(n.textContent).slice(0, 50) } : null;
  };
  var prose = function (e) {
    var r = rowText(e), what = 'the ' + iconName(e) + ' icon';
    return r ? what + (r.row ? ' in the row ' : ' next to ') + "'" + r.text + "'" : what;
  };
  // shortest CSS that matches this element alone in its own document: classes, then classes plus one attribute
  // (word-like values first, long values as a prefix), then scoped under an ancestor with a unique id
  var pickCss = function (e) {
    var doc = e.getRootNode();
    var base = e.tagName.toLowerCase() + norm(e.getAttribute('class')).split(' ').filter(function (c) {
      return c && c.indexOf('auto-probe') === -1;
    }).map(function (c) { return '.' + CSS.escape(c); }).join('');
    var one = function (sel) {
      try { var all = doc.querySelectorAll(sel); return all.length === 1 && all[0] === e; } catch (x) { return false; }
    };
    if (one(base)) return base;
    var attrs = [].slice.call(e.attributes).filter(function (a) {
      return a.value && a.value.indexOf("'") === -1 && !/^(class|style|on.+|data-auto-probe.*)$/i.test(a.name);
    }).sort(function (a, b) {
      var wa = /[a-z]{3,} [a-z]/i.test(a.value) ? 0 : 1, wb = /[a-z]{3,} [a-z]/i.test(b.value) ? 0 : 1;
      return wa - wb;
    });
    for (var i = 0; i < attrs.length; i++) {
      var a = attrs[i], v = a.value;
      if (v.length <= 40 && one(base + '[' + a.name + "='" + v + "']")) return base + '[' + a.name + "='" + v + "']";
      for (var n = 24; n < v.length; n += 16) {
        var sel = base + '[' + a.name + "^='" + v.slice(0, n) + "']";
        if (one(sel)) return sel;
      }
    }
    for (var p = e.parentElement; p; p = p.parentElement) {
      if (p.id && one('#' + CSS.escape(p.id) + ' ' + base)) return '#' + CSS.escape(p.id) + ' ' + base;
    }
    return css(e);
  };
  var lightUp = function (e, color) {
    if (!e.hasAttribute('data-auto-probe-style')) e.setAttribute('data-auto-probe-style', e.getAttribute('style') || '');
    e.style.setProperty('outline', '3px solid ' + color, 'important');
    e.style.setProperty('outline-offset', '2px', 'important');
    if (color === '#ff00ff') {
      e.style.setProperty('box-shadow', '0 0 0 6px rgba(255,0,255,.35)', 'important');
      e.style.setProperty('background-color', '#ffeb3b', 'important');
    }
  };
  // the number badge is a ::before on the element itself, so it moves with it in any scroll container
  var badgeCss = '[data-auto-probe-n]::before{content:attr(data-auto-probe-n) !important;display:inline-block !important;' +
    'margin:0 4px 0 0 !important;padding:0 5px !important;background:#ff00ff !important;color:#fff !important;' +
    'font:bold 13px/17px sans-serif !important;text-transform:none !important;letter-spacing:0 !important;' +
    'position:static !important;width:auto !important;height:auto !important;border:0 !important;border-radius:2px !important}';
  var addStyle = function (root) {
    if (root.querySelector('style.auto-probe')) return;
    var doc = root.nodeType === 9 ? root : root.ownerDocument;
    var s = doc.createElement('style');
    s.className = 'auto-probe';
    s.textContent = badgeCss;
    (root.nodeType === 9 ? (root.head || root.documentElement) : root).appendChild(s);
  };
  // elements that cannot show a ::before (form fields, images, SVG) get a positioned box in their own document
  var noBefore = function (e) {
    return e.namespaceURI !== XHTML || /^(input|img|select|textarea|iframe|frame|video|canvas|br|hr|object|embed)$/i.test(e.tagName);
  };
  var box = function (e, n) {
    var doc = e.ownerDocument, w = win(e), r = e.getBoundingClientRect();
    var b = doc.createElement('div'), tag = doc.createElement('span');
    var top = r.top + w.scrollY - 3;
    b.className = 'auto-probe';
    tag.textContent = n;
    tag.style.cssText = 'position:absolute;left:-3px;' + (top < 24 ? 'top:100%' : 'top:-22px') +
      ';padding:0 5px;background:#ff00ff;color:#fff;font:bold 13px/17px sans-serif';
    b.appendChild(tag);
    b.style.cssText = 'position:absolute;z-index:2147483647;pointer-events:none;border:3px solid #ff00ff;' +
      'left:' + Math.max(0, r.left + w.scrollX - 3) + 'px;top:' + Math.max(0, top) + 'px;width:' + r.width + 'px;height:' + r.height + 'px';
    doc.body.appendChild(b);
  };
  var reset = function (list) {
    var n = 0;
    list.forEach(function (x) {
      // the table modal stays (see legendBox); a new probe or rescue replaces it
      [].slice.call(x.root.querySelectorAll('.auto-probe')).forEach(function (b) { if (!b.closest('.auto-probe-modal')) b.remove(); });
      [].slice.call(x.root.querySelectorAll('[data-auto-probe-n]')).forEach(function (e) { e.removeAttribute('data-auto-probe-n'); });
      [].slice.call(x.root.querySelectorAll('[data-auto-probe-style]')).forEach(function (e) {
        var old = e.getAttribute('data-auto-probe-style');
        if (old) e.setAttribute('style', old); else e.removeAttribute('style');
        e.removeAttribute('data-auto-probe-style');
        n++;
      });
    });
    return n;
  };

  // magenta outline + number badge on each hit (probe and rescue)
  var mark = function (hits) {
    hits.forEach(function (e, n) {
      lightUp(e, '#ff00ff');
      if (noBefore(e) || glyph(e)) { box(e, n + 1); return; }
      addStyle(e.getRootNode());
      e.setAttribute('data-auto-probe-n', String(n + 1));
    });
  };

  // copy text to the clipboard of the browser the page runs in, and flash the clicked element green
  var copyText = function (t, el) {
    var done = function () {
      // say in the title bar what went to the clipboard, so a wrong copy is visible at once
      var m = el.closest && el.closest('.auto-probe-modal'), h = m && m.querySelector('.ap-hint');
      if (h) h.textContent = 'Copied: ' + (t.length > 90 ? t.slice(0, 87) + '...' : t);
      var was = el.style.background;
      el.style.background = '#b9f6ca';
      setTimeout(function () { el.style.background = was; }, 700);
    };
    var fallback = function () {
      var ta = document.createElement('textarea'), was = document.activeElement;
      ta.value = t;
      ta.style.cssText = 'position:fixed;left:-9999px;top:0';
      document.body.appendChild(ta);
      // focus first: without it execCommand copies whatever text is selected elsewhere on the page
      ta.focus();
      ta.select();
      ta.setSelectionRange(0, t.length);
      try { document.execCommand('copy'); } catch (x) { /* nothing more to try */ }
      ta.remove();
      if (was && was.focus) try { was.focus(); } catch (x) { /* gone */ }
      done();
    };
    // a selection left anywhere else on the page must not ride along or block the next copy
    try { getSelection().removeAllRanges(); } catch (x) { /* no selection api */ }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, fallback);
    else fallback();
  };
  // flash(e): scroll e into view and blink a cyan box over it for about 2 s. The box goes into e's own document
  // (an element in a frame blinks in that frame) and e's own style is never touched. Returns '' or why it could not.
  // flash(e, true) does not scroll: a live click or hover must not move the page under the pointer.
  var flash = function (e, still) {
    if (!e || !e.isConnected) return 'gone';
    if (!still && e.scrollIntoView) e.scrollIntoView({ block: 'center', inline: 'center' });
    var doc = e.ownerDocument, w = win(e), r = e.getBoundingClientRect();
    if (!r.width && !r.height) return 'hidden';
    var o = doc.createElement('div');
    o.className = 'auto-probe auto-probe-flash';
    o.style.cssText = 'position:absolute;z-index:2147483647;pointer-events:none;box-sizing:border-box;border:4px solid #00e5ff;' +
      'background:rgba(0,229,255,.35);left:' + (r.left + w.scrollX - 6) + 'px;top:' + (r.top + w.scrollY - 6) + 'px;' +
      'width:' + (r.width + 12) + 'px;height:' + (r.height + 12) + 'px';
    doc.body.appendChild(o);
    var k = 0, t = setInterval(function () {
      k++;
      o.style.visibility = k % 2 ? 'hidden' : 'visible';
      if (k >= 9) { clearInterval(t); o.remove(); }
    }, 220);
    return '';
  };
  // the full result as a box on the page, so a checkpoint shows it (fixed box along the bottom of an app shell,
  // else appended at the end). With a table (probe, rescue) the box is a real table a person can use in a live
  // session: select any text, click a cell to copy it, or copy the whole table as markdown.
  // Every look comes from the panel's own style sheet (class names ap-...), set in full, so the host page's global
  // table, td or button rules never reach it. Font names need no quotes (a quote here would break the step text).
  var SANS = 'font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,Helvetica Neue,Arial,sans-serif;';
  var MONO = 'font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,Liberation Mono,monospace;';
  var DOT = ' ' + String.fromCharCode(183) + ' ', TIMES = String.fromCharCode(215);
  var panelCss = function (color) {
    var M = '.auto-probe-modal ';
    return [
      M + '.ap,' + M + '.ap *{box-sizing:border-box;margin:0;float:none;letter-spacing:normal;text-transform:none;' +
        'text-shadow:none;text-indent:0;text-decoration:none;font-style:normal;' + SANS + 'color:#1f2430}',
      M + '.ap-panel{position:fixed;left:1.5vw;top:5vh;display:flex;flex-direction:column;max-width:97vw;max-height:88vh;' +
        'min-width:320px;min-height:140px;overflow:hidden;resize:both;background:#fff;border:1px solid #d5d8df;' +
        'border-top:3px solid ' + color + ';border-radius:10px;box-shadow:0 12px 40px rgba(15,18,28,.28),0 2px 6px rgba(15,18,28,.12);' +
        'font-size:12px;line-height:1.4;cursor:auto;user-select:text;-webkit-user-select:text}',
      M + '.ap-bar{flex:none;display:flex;align-items:center;gap:12px;padding:7px 8px 7px 14px;background:#f6f7f9;' +
        'border-bottom:1px solid #e3e5ea;cursor:move;user-select:none;-webkit-user-select:none}',
      M + '.ap-title{font-size:13px;font-weight:600;white-space:nowrap}',
      M + '.ap-title .ap-meta{font-weight:400;color:#4b5263}',
      M + '.ap-hint{flex:1;min-width:0;font-size:11px;color:#7a8191;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      M + 'button.ap-btn{display:inline-block;width:auto;height:auto;font-size:12px;font-weight:500;line-height:16px;padding:4px 10px;' +
        'border:1px solid #cfd3db;border-radius:6px;background:#fff;color:#1f2430;cursor:pointer;white-space:nowrap}',
      M + 'button.ap-btn:hover{background:#eef0f4}',
      M + 'button.ap-x{width:26px;height:26px;padding:0;border:0;background:transparent;font-size:18px;line-height:26px;color:#4b5263}',
      M + 'button.ap-x:hover{background:#e6e8ed;color:#1f2430}',
      M + 'button:focus-visible{outline:2px solid ' + color + ';outline-offset:1px}',
      M + '.ap-body{flex:1;min-height:0;overflow:auto;background:#fff}',
      M + 'table.ap-table{border-collapse:separate;border-spacing:0;width:100%;border:0;background:#fff;table-layout:auto;font-size:12px}',
      M + '.ap-table th,' + M + '.ap-table td{border:0;border-bottom:1px solid #eceef2;padding:5px 8px;text-align:left;vertical-align:top;' +
        'height:auto;width:auto;background:#fff;font-size:12px;line-height:17px;font-weight:400}',
      M + '.ap-table th{position:sticky;top:0;z-index:1;background:#f6f7f9;border-bottom:1px solid #dfe2e8;font-size:11px;' +
        'font-weight:600;color:#4b5263;white-space:nowrap}',
      M + '.ap-table tr:nth-child(odd) td{background:#fafbfc}',
      M + '.ap-table td{cursor:copy}',
      M + '.ap-table tr:hover td{background:#fdf0fd}',
      // the row of the highlighted element a person clicked to bring the table back
      M + '.ap-table tr.ap-pick td{background:#fff6b3}',
      M + '.ap-table tr.ap-pick td:first-child{box-shadow:inset 4px 0 0 #ff00ff}',
      M + '.ap-table td.ap-nw{white-space:nowrap}',
      M + '.ap-table td.ap-wrap{width:140px;overflow-wrap:break-word}',
      M + '.ap-table td.ap-in{width:104px}',
      M + '.ap-table td.ap-say{width:210px;overflow-wrap:break-word;font-weight:500}',
      M + '.ap-table td.ap-loc{' + MONO + 'font-size:10.5px;line-height:15px;color:#3b4252;overflow-wrap:break-word}',
      M + '.ap-table td.ap-loc span{white-space:nowrap}',
      // fixed widths (30% under what the columns took on their own) so a long locator wraps onto more lines and the
      // panel no longer fills the window
      M + '.ap-table td.ap-xp{width:160px}',
      M + '.ap-table td.ap-css{width:330px}',
      M + '.ap-table td.ap-fc{width:1%;padding-right:2px;cursor:auto}',
      M + '.ap-chip{display:inline-block;min-width:20px;padding:0 6px;border-radius:3px;background:#ff00ff;color:#fff;' +
        'font-size:12px;font-weight:700;line-height:17px;text-align:center;white-space:nowrap}',
      M + 'button.ap-flash{display:inline-block;width:auto;height:auto;font-size:11px;font-weight:600;line-height:15px;padding:1px 8px;' +
        'border:1px solid #8adbe7;border-radius:999px;background:#ecfbfd;color:#00707f;cursor:pointer;white-space:nowrap}',
      M + 'button.ap-flash:hover{background:#d3f5fa}',
      M + 'button.ap-corner{position:fixed;top:10px;right:10px;z-index:2147483647;width:auto;height:auto;padding:7px 14px;border:0;' +
        'border-radius:999px;background:#1f2430;color:#fff;font-size:12px;font-weight:600;line-height:16px;cursor:pointer;' +
        'box-shadow:0 4px 14px rgba(15,18,28,.35)}',
      M + 'button.ap-corner .ap-key{color:#aab0bd;font-weight:400;margin-left:6px}',
      M + 'button.ap-corner:hover{background:#353b4a}'
    ].join('');
  };
  // which look a column gets: a number chip, short values on one line, wordings and text wrapped, locators in mono
  var colKind = function (h) {
    if (h === '#') return 'ap-nw ap-n';
    if (h === 'xpath') return 'ap-loc ap-xp';
    if (h === 'css') return 'ap-loc ap-css';
    if (/^say|wording/.test(h)) return 'ap-say';
    if (h === 'in') return 'ap-wrap ap-in';
    if (h === 'text' || h === 'row') return 'ap-wrap';
    return 'ap-nw';
  };
  // a locator cell: each step of the value in an unbreakable span, with a break point after each / and at each
  // space (wbr adds nothing to the copied text), so a long xpath or css wraps between its steps, never inside
  // nth-of-type or an id; a step over 40 characters stays breakable so it can not push the column wide
  var fillLoc = function (td, v) {
    var span = function (t) { var sp = document.createElement('span'); sp.textContent = t; td.appendChild(sp); };
    String(v).split(/( > |[/ ])/).forEach(function (p) {
      if (!p) return;
      // a css child step: the > stays at the end of its line, the break comes after it
      if (p === ' > ') { span(' >'); td.appendChild(document.createTextNode(' ')); return; }
      if (p === '/' || p === ' ' || p.length > 40) td.appendChild(document.createTextNode(p));
      else span(p);
      if (p === '/') td.appendChild(document.createElement('wbr'));
    });
  };
  // after a person closes the table (Escape, the x, the corner button or the backdrop), a click on an element the
  // probe or rescue still outlines brings the table back with that element's rows marked. That click and the presses
  // around it never reach the app. A new table, close_table() (a step), block_next_click(), watch_hover() and Clear
  // highlights switch it off, so a test step that clicks the element after close_table() still reaches the app.
  var litOf = function (ev) {
    if (window.__ap !== ap || !ap.reopen || ap.dry || ap.hov || !ap.tab || !ap.tab.els) return null;
    if (document.querySelector('.auto-probe-modal')) return null;
    var path = ev.composedPath ? ev.composedPath() : [ev.target];
    for (var i = 0; i < path.length; i++) {
      if (ap.tab.els.indexOf(path[i]) !== -1 && path[i].hasAttribute('data-auto-probe-style')) return path[i];
    }
    return null;
  };
  var onLit = function (ev) {
    var e = litOf(ev);
    if (!e) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    if (ev.type === 'click') legendBox(ap.tabDetail, '#ff00ff', ap.tab, e);
  };
  var armReopen = function (els) {
    els.forEach(function (e) {
      var w = e && e.isConnected && win(e);
      if (!w || w.__apReopen === ap) return;
      w.__apReopen = ap;
      ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'contextmenu'].forEach(function (t) {
        w.addEventListener(t, onLit, true);
      });
    });
  };
  // pick: the element whose rows are marked and scrolled into view (a click on a highlighted element)
  var legendBox = function (detail, color, tab, pick) {
    var legend = document.createElement('div');
    legend.className = 'auto-probe auto-probe-legend';
    var shell = document.documentElement.scrollHeight <= innerHeight + 50;
    if (!tab) {
      legend.style.cssText = (shell ? 'position:fixed;right:8px;bottom:8px;max-width:640px;max-height:45vh;overflow:auto;z-index:2147483647;pointer-events:none;' : 'margin:16px;') +
        'box-sizing:border-box;padding:8px 12px;border:1px solid #d5d8df;border-left:4px solid ' + color + ';border-radius:8px;' +
        'background:#fff;color:#1f2430;box-shadow:0 6px 24px rgba(15,18,28,.22);text-align:left;' +
        MONO + 'font-size:12px;line-height:1.5;font-weight:400;white-space:pre-wrap;word-break:break-all';
      legend.textContent = detail;
      document.body.appendChild(legend);
      return;
    }
    // a modal: it stays until a person closes it (close button or Escape) or the next probe or rescue replaces it;
    // clear_highlights() keeps it, block_next_click() and watch_hover() hide it like every legend. Events stop inside it, so the app never sees them.
    [].slice.call(document.querySelectorAll('.auto-probe-modal')).forEach(function (m) { m.remove(); });
    ap.reopen = false;
    var modal = document.createElement('div');
    modal.className = 'auto-probe auto-probe-legend auto-probe-modal';
    modal.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;background:rgba(15,18,28,0.28);overflow:hidden;pointer-events:auto';
    var sheet = document.createElement('style');
    sheet.textContent = panelCss(color);
    modal.appendChild(sheet);
    var close = function () { modal.remove(); document.removeEventListener('keydown', onKey, true); ap.reopen = true; };
    var onKey = function (ev) {
      if (!modal.isConnected) return document.removeEventListener('keydown', onKey, true);
      if (ev.key === 'Escape' && modal.style.display !== 'none') { ev.preventDefault(); ev.stopPropagation(); close(); }
    };
    document.addEventListener('keydown', onKey, true);
    ['click', 'dblclick', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'keydown', 'keyup', 'wheel'].forEach(function (t) {
      modal.addEventListener(t, function (ev) { ev.stopPropagation(); });
    });
    // a click on the dimmed backdrop closes it too; a click inside the table does not, and neither does a drag or a
    // resize that only ENDS over the backdrop (its click lands on the backdrop, so the press must start there too)
    var downOnBackdrop = false;
    modal.addEventListener('pointerdown', function (ev) { downOnBackdrop = ev.target === modal; }, true);
    modal.addEventListener('click', function (ev) { if (ev.target === modal && downOnBackdrop) close(); });
    // the panel can be dragged partly off screen, so the overlay corner gets a close that never moves
    var corner = document.createElement('button');
    corner.type = 'button';
    corner.className = 'ap ap-corner';
    corner.textContent = TIMES + ' Close table';
    var key = document.createElement('span');
    key.className = 'ap-key';
    key.textContent = 'Esc';
    corner.appendChild(key);
    corner.title = 'close (Escape)';
    corner.addEventListener('click', close);
    modal.appendChild(corner);
    // a floating panel: drag it by its title bar, resize it from the bottom-right corner, so it can be moved off the
    // element it describes
    legend.className = 'auto-probe ap ap-panel';
    var head = document.createElement('div');
    head.className = 'ap-bar';
    head.title = 'drag to move; resize from the bottom-right corner';
    var drag = null;
    head.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0 || ev.target.closest('button')) return;
      var r = legend.getBoundingClientRect();
      drag = { dx: ev.clientX - r.left, dy: ev.clientY - r.top };
      // fix the size first: a fixed panel of auto width shrinks as its left edge nears the right of the window, so
      // a drag squeezed it against the edge. With a fixed size it slides off screen and keeps its shape.
      legend.style.width = r.width + 'px';
      legend.style.height = r.height + 'px';
      legend.style.maxWidth = 'none';
      legend.style.maxHeight = 'none';
      try { head.setPointerCapture(ev.pointerId); } catch (x) { /* the drag still follows inside the window */ }
      ev.preventDefault();
    });
    head.addEventListener('pointermove', function (ev) {
      if (!drag) return;
      // keep a grip of the title bar on screen
      legend.style.left = Math.min(innerWidth - 60, Math.max(60 - legend.offsetWidth, ev.clientX - drag.dx)) + 'px';
      legend.style.top = Math.min(innerHeight - 30, Math.max(0, ev.clientY - drag.dy)) + 'px';
    });
    var stop = function () { drag = null; };
    head.addEventListener('pointerup', stop);
    head.addEventListener('pointercancel', stop);
    // title: tab.kind and tab.bits when the caller gives them (Probe, text = N, 7 matches), else tab.title as is
    var title = document.createElement('span');
    title.className = 'ap-title';
    title.textContent = tab.kind || tab.title;
    if (tab.kind && tab.bits) {
      var meta = document.createElement('span');
      meta.className = 'ap-meta';
      meta.textContent = DOT + tab.bits.join(DOT);
      title.appendChild(meta);
    }
    var hint = document.createElement('span');
    hint.className = 'ap-hint';
    hint.textContent = 'Click a cell to copy it. Closed, a click on a highlighted element brings this back at its row.';
    var all = document.createElement('button');
    all.type = 'button';
    all.className = 'ap-btn';
    all.textContent = 'Copy table';
    all.title = 'copy the whole table as markdown';
    all.addEventListener('click', function () { copyText(ap.results_table(), all); });
    // clears outlines, badges and boxes on the page and keeps the table. It calls reset itself: the wrapped
    // clear_highlights() would replace ap.ret, so a Verify after a click in the builder would read restored=N.
    var clr = document.createElement('button');
    clr.type = 'button';
    clr.className = 'ap-btn';
    clr.textContent = 'Clear highlights';
    clr.title = 'remove the outlines and numbers from the page; the table stays';
    clr.addEventListener('click', function () { ap.lit = null; clr.textContent = 'Cleared ' + reset(roots()); });
    var x = document.createElement('button');
    x.type = 'button';
    x.className = 'ap-btn ap-x';
    x.textContent = TIMES;
    x.title = 'close (Escape)';
    x.addEventListener('click', close);
    head.appendChild(title);
    head.appendChild(hint);
    head.appendChild(clr);
    head.appendChild(all);
    head.appendChild(x);
    legend.appendChild(head);
    var body = document.createElement('div');
    body.className = 'ap-body';
    var table = document.createElement('table');
    table.className = 'ap-table';
    var kinds = tab.head.map(colKind);
    // tab.els: the element of each row; a flash button in front of the row scrolls to it and blinks it (not in results_table)
    var els = tab.els || [], picked = [];
    armReopen(els);
    [tab.head].concat(tab.rows).forEach(function (r, i) {
      var tr = table.insertRow();
      if (i && pick && els[i - 1] === pick) { tr.className = 'ap-pick'; picked.push(tr); }
      if (els.length) {
        var fc = document.createElement(i ? 'td' : 'th');
        fc.className = 'ap-fc';
        if (i) {
          var fb = document.createElement('button'), el = els[i - 1];
          fb.type = 'button';
          fb.className = 'auto-probe-flash-btn ap-flash';
          fb.textContent = 'Flash';
          fb.title = 'scroll the page to this element and flash it';
          fb.addEventListener('click', function () { var why = flash(el); fb.textContent = why || 'Flash'; });
          fc.appendChild(fb);
        }
        tr.appendChild(fc);
      }
      r.forEach(function (v, k) {
        var td = document.createElement(i ? 'td' : 'th');
        if (!i) td.textContent = String(v);
        else {
          td.className = kinds[k];
          if (k === 0 && tab.head[0] === '#') {
            var chip = document.createElement('span');
            chip.className = 'ap-chip';
            chip.textContent = String(v);
            td.appendChild(chip);
          } else if (/ap-loc/.test(kinds[k])) fillLoc(td, v);
          else td.textContent = String(v);
          // a short value in a wrapping column stays on one line and lets the column shrink to it
          if (/ap-wrap|ap-say/.test(kinds[k]) && String(v).length < 24) td.className = 'ap-nw';
          // a drag to select text in this cell also ends in a click: then keep the selection and copy nothing.
          // A selection anywhere else (another cell, the page) never blocks the copy of this cell.
          td.addEventListener('click', function () {
            var sel = getSelection();
            if (String(sel) && sel.anchorNode && td.contains(sel.anchorNode) && td.contains(sel.focusNode)) return;
            copyText(td.textContent, td);
          });
        }
        tr.appendChild(td);
      });
    });
    body.appendChild(table);
    legend.appendChild(body);
    modal.appendChild(legend);
    document.body.appendChild(modal);
    legend.style.left = Math.max(8, (innerWidth - legend.offsetWidth) / 2) + 'px';
    if (picked.length) {
      // centre the first marked row in the scrolling body (scrollIntoView could move the page as well)
      var br = body.getBoundingClientRect(), tr0 = picked[0].getBoundingClientRect();
      body.scrollTop += tr0.top - br.top - (body.clientHeight - tr0.height) / 2;
      hint.textContent = 'Row ' + picked[0].cells[els.length ? 1 : 0].textContent + ' is the element you clicked. Click a cell to copy it.';
    }
  };
  // a legend holds the searched text, so the NLP of the step under test can pick the legend instead of the app
  // (measured 2026-12-01: a rescue for Sign in clicked its own legend). block_next_click() and watch_hover() hide every legend;
  // what_was_clicked(), what_was_hovered() and check_candidate() show them again for the checkpoint.
  var legends = function (show) {
    [].slice.call(document.querySelectorAll('.auto-probe-legend')).forEach(function (l) { l.style.display = show ? '' : 'none'; });
  };

  // results_table(): the last probe or rescue legend as a markdown table, text you can select and copy (the legend on the
  // page only reaches a checkpoint as an image). Read it where the page runs in your own browser:
  // page.evaluate(() => __ap.results_table()) in Playwright, or copy(__ap.results_table()) in the DevTools console.
  // Every markdown mark in a cell gets a backslash, so the rendered table shows the locator exactly (a pipe in an
  // id, a CSS backslash). Backslash and backtick are built from char codes: a backslash pair or a backtick in a
  // step broke the library (2026-12-01).
  var BS = String.fromCharCode(92), MD = String.fromCharCode(92, 96, 42, 95, 91, 93, 60, 62, 124);
  var cell = function (v) {
    return norm(v).split('').map(function (c) { return MD.indexOf(c) === -1 ? c : BS + c; }).join('') || ' ';
  };
  ap.results_table = function () {
    var t = ap.tab;
    if (!t) return 'no probe or rescue yet';
    var line = function (r) { return '| ' + r.map(cell).join(' | ') + ' |'; };
    return [t.title, '', line(t.head), line(t.head.map(function () { return '---'; }))].concat(t.rows.map(line)).join('\n');
  };

  // find_element(text, css)
  //   text  "Save draft" contains, case-insensitive (default)
  //         "=N"         exact: some label source (text, aria-label, title, placeholder, alt, value) is exactly N, case-sensitive
  //         ""           any text (needs css)
  //   css   optional selector the matches must also satisfy, e.g. "td", "button.primary", "[data-status]"
  //   find_element("css:td.status") is short for find_element("", "td.status")
  ap.find_element = function (q, sel) {
    q = q == null ? '' : String(q);
    if (!sel && q.indexOf('css:') === 0) { sel = q.slice(4).trim(); q = ''; }
    sel = sel ? String(sel).trim() : '';
    var list = roots();
    reset(list);
    probeExact = q.charAt(0) === '=';
    probeText = probeExact ? norm(q.slice(1)) : norm(q).toLowerCase();
    probeCompact = probeText.replace(/\s+/g, '').toLowerCase();
    if (!probeText && !sel) return (ap.last = 'matches=0; empty probe');
    var what = (sel ? 'css ' + sel + ' ' : '') + (probeText ? (probeExact ? 'text = ' : 'text contains ') + probeText : '');
    // innermost matches only: drop a match that contains another match at any depth
    // (a direct-child test lets a big container through when a zero-size wrapper sits in between)
    var cands = [];
    list.forEach(function (x) {
      var scope = x.root.nodeType === 9 ? (x.root.body || x.root.documentElement) : x.root;
      var found;
      try { found = scope.querySelectorAll(sel || '*'); } catch (x) { found = []; what = 'BAD CSS ' + sel; }
      [].slice.call(found).forEach(function (e) {
        if (!e.closest('.auto-probe') && hit(e) && shown(e)) cands.push(e);
      });
    });
    var hits = cands.filter(function (e) {
      return !probeText || !cands.some(function (c) { return c !== e && e.contains(c); });
    });
    var says = sayRows(hits.map(function (e) {
      var nl = nameless(e);
      return { name: nameOf(e), kind: kind(e), nameless: nl, rect: e.getBoundingClientRect(), doc: e.ownerDocument, cands: nl ? [] : anchorCands(e) };
    }), hits.length ? pageTexts(list) : []);
    var rows = hits.map(function (e, n) {
      return { n: n + 1, tag: e.tagName.toLowerCase(), text: norm(texts(e).slice(-1)[0]).slice(0, 40), state: state(e),
        where: whereOf(e, list), say: says[n], xpath: xpath(e), css: css(e),
        nameless: nameless(e) ? { why: whyNameless(e), prose: prose(e), pick: pickCss(e) } : null };
    });
    mark(hits);
    var detail = 'probe ' + what + ': ' + rows.length + ' match(es)\n' + rows.map(function (r) {
      var nl = r.nameless;
      return '#' + r.n + ' <' + r.tag + '> ' + (nl ? '(no text)' : JSON.stringify(r.text)) + '  [' + r.state + ', in ' + r.where + ']' +
        (nl ? '\n   why:   ' + nl.why + '\n   prose: ' + nl.prose + '\n   pick:  ' + nl.pick
          : '\n   say:   ' + r.say) + '\n   xpath: ' + r.xpath + '\n   css:   ' + r.css;
    }).join('\n');
    ap.last = ap.tabDetail = detail;
    // what_was_clicked(n, w) checks a dry-click against match n and writes the outcome in the proven column
    ap.hits = hits;
    ap.checks = [];
    ap.lit = null;
    ap.tab = { probe: true, title: 'probe ' + what + ': ' + rows.length + ' match(es)',
      kind: 'Probe', bits: [what || 'all elements', rows.length + (rows.length === 1 ? ' match' : ' matches')],
      head: ['#', 'element', 'text', 'state', 'in', 'say (or pick, for no text)', 'row', 'xpath', 'css', 'proven'],
      rows: rows.map(function (r, i) {
        var nl = r.nameless, p = nl ? null : parts(hits[i]);
        var row = p && p.name && p.cell ? 'the ' + DQ + p.name + DQ + ' ' + p.kind + ' in the ' + DQ + p.cell + DQ + ' row' : '';
        return [r.n, r.tag, nl ? '(no text) ' + nl.prose : r.text, r.state, r.where, nl ? nl.pick : r.say, row, r.xpath, r.css, ''];
      }), els: hits.slice() };
    legendBox(detail, '#ff00ff', ap.tab);
    // the js result goes into a Verify sentence: one line, no double quotes or braces, capped
    return safe('matches=' + rows.length + '; ' + (rows.length ? '' : 'probe ' + what) + rows.map(function (r) {
      return '#' + r.n + ' ' + r.tag + " '" + r.text + "' " + r.state + ' in ' + r.where + ' xpath ' + r.xpath;
    }).join(' | '), 400);
  };

  ap.clear_highlights = function () {
    ap.lit = null;
    return 'restored=' + reset(roots());
  };

  // dry-click: swallow the next real click in the top page and every same-origin frame, remember the target
  ap.block_next_click = function () {
    if (ap.dry) return 'armed';
    var d = ap.dry = { hits: [], pts: [], wins: [], lit: [] };
    legends(false);
    var types = ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'click', 'dblclick', 'contextmenu'];
    var stop = function (ev) {
      // cancel first: nothing below (a flash that throws) may let the swallowed click through
      if (ev.cancelable) ev.preventDefault();
      ev.stopImmediatePropagation();
      if (/click|contextmenu|touchend/.test(ev.type)) {
        d.hits.push(ev.composedPath ? ev.composedPath()[0] : ev.target);
        // where the click was and whether the browser made it (a real pointer) or a script dispatched it
        d.pts.push({ x: ev.clientX, y: ev.clientY, v: ev.view, real: ev.isTrusted });
        // flash what it landed on now, without scrolling, once per element (a click fires several of these events)
        var c = control(d.hits[d.hits.length - 1]);
        if (c && d.lit.indexOf(c) < 0 && !c.closest('.auto-probe')) {
          d.lit.push(c);
          try { flash(c, true); } catch (x) { /* no flash, the click stays swallowed */ }
        }
      }
    };
    roots().forEach(function (x) {
      if (x.root.nodeType !== 9 || !x.root.defaultView) return;
      var w = x.root.defaultView;
      types.forEach(function (t) { w.addEventListener(t, stop, { capture: true, passive: false }); });
      d.wins.push(w);
    });
    d.off = function () {
      d.wins.forEach(function (w) { types.forEach(function (t) { w.removeEventListener(t, stop, { capture: true }); }); });
    };
    return 'armed ' + d.wins.length + ' window(s)';
  };

  // climb to the control the target belongs to, but not to a container role (a click in a tree names the tree)
  var control = function (e) {
    if (e && e.nodeType !== 1) e = e.parentElement;
    if (!e || !e.closest) return null;
    var c = e.closest('button,a,input,select,textarea,label,[onclick],[role=button],[role=link],[role=menuitem],[role=tab],' +
      '[role=treeitem],[role=option],[role=checkbox],[role=radio],[role=switch]');
    // a page that puts onclick on body or html would name the whole page, not what was clicked
    return c && !/^(body|html)$/i.test(c.tagName) ? c : e;
  };
  // highlight e and describe it as  <label>=<tag> 'own text' near 'neighbour' in <frame> xpath ...  (read and seen)
  var describe = function (e, label, color, extra) {
    var own = norm(texts(e).slice(-1)[0]);
    var near = '';
    for (var a = e.parentElement; a && a.tagName.toLowerCase() !== 'body' && !near; a = a.parentElement) {
      var lines = (a.innerText || '').split('\n').map(function (t) { return t.trim(); }).filter(function (t) { return t && t !== own; });
      // the nearest ancestor with any other text: one level further found the first row of a table, not this row's
      if (lines.length) near = lines[0].slice(0, 30);
    }
    lightUp(e, color);
    var where = whereOf(e, roots());
    ap.last = label + '=<' + e.tagName.toLowerCase() + '> ' + JSON.stringify(own.slice(0, 60)) + ' near ' + JSON.stringify(near) +
      ' in ' + where + '\n   xpath: ' + xpath(e) + '\n   page: ' + location.pathname + (extra ? '\n   ' + extra : '');
    return safe(label + '=<' + e.tagName.toLowerCase() + "> '" + own.slice(0, 40) + "' near '" + near + "' in " + where +
      ' xpath ' + xpath(e) + '; path=' + location.pathname + (extra ? '; ' + extra : ''), 400);
  };
  // undo one lightUp (reset does every element at once)
  var unlight = function (e) {
    if (!e.hasAttribute('data-auto-probe-style')) return;
    var old = e.getAttribute('data-auto-probe-style');
    if (old) e.setAttribute('style', old); else e.removeAttribute('style');
    e.removeAttribute('data-auto-probe-style');
  };

  // landed(n, w, raw, pt): did the click reach probe match n? ok when the event target is match n or inside it,
  // which is what the element's own handlers need. A wording can resolve to an ancestor (measured 2026-12-02:
  // a one-letter badge's own say wording clicked the table cell around it), so the point is reported as well.
  var landed = function (n, w, raw, pt) {
    var m = (ap.hits || [])[n - 1], label = 'match #' + n + (w ? ' ' + w : '');
    if (!m) return label + ' unknown, run find_element first';
    var t = raw && raw.nodeType !== 1 ? raw.parentElement : raw, how = 'none', inBox = false;
    if (t) how = t === m ? 'on it' : m.contains(t) ? 'inside it' : t.contains(m) ? 'on its parent ' + t.tagName.toLowerCase() : 'elsewhere';
    if (t && pt && pt.v === win(m) && pt.x != null) {
      var r = m.getBoundingClientRect();
      inBox = pt.x >= r.left && pt.x <= r.right && pt.y >= r.top && pt.y <= r.bottom;
    }
    var ok = how === 'on it' || how === 'inside it';
    var verdict = !t ? 'none' : ok ? 'ok' : 'miss';
    (ap.checks = ap.checks || []).push({ n: n, w: w || 'click', v: verdict, how: how, box: inBox });
    var tr = ap.tab && ap.tab.probe && ap.tab.rows[n - 1];
    if (tr) {
      // the proven column is updated in the data (results_table) always, on the page only when a table is showing:
      // a dry-click read never opens the table
      tr[tr.length - 1] = norm(tr[tr.length - 1] + ' ' + (w || 'click') + '=' + verdict);
      var shown = [].some.call(document.querySelectorAll('.auto-probe-legend'), function (l) { return l.style.display !== 'none'; });
      if (shown) legendBox(ap.tabDetail, '#ff00ff', ap.tab);
    }
    return label + ' ' + verdict + (t ? ', landed ' + how + ', point ' + (inBox ? 'inside' : 'outside') + ' its box' +
      (pt && !pt.real ? ', script click' : '') : '');
  };
  // what_was_clicked(n, w): n and w are optional; with n, check the click against probe match n and record wording w
  ap.what_was_clicked = function (n, w) {
    var d = ap.dry;
    if (!d) return 'clicked=not armed';
    d.off();
    ap.dry = null;
    // the table stays as block_next_click() left it (hidden): this step only flashes the element it landed on
    if (ap.lit) {
      // one green at a time: the last read's element goes back to how the probe left it
      unlight(ap.lit);
      if ((ap.hits || []).indexOf(ap.lit) !== -1) lightUp(ap.lit, '#ff00ff');
      ap.lit = null;
    }
    var raw = d.hits[d.hits.length - 1], e = control(raw);
    var check = n ? landed(n, w, raw, d.pts[d.pts.length - 1]) : '';
    if (!e) return (ap.last = (check ? check + '; ' : '') + 'clicked=none; path=' + location.pathname);
    ap.lit = e;
    var out = describe(e, 'clicked', '#00c853', '');
    out = check ? safe(check + '; ' + out, 400) : out;
    // flash the element the click landed on, and resolve once the blink is over, so a checkpoint right after
    // this step sees a still page (Autonomous awaits a returned promise)
    if (flash(e)) return out;
    return new Promise(function (r) { setTimeout(function () { r(out); }, 2200); });
  };
  // wording_report(): every what_was_clicked(n, w) check since the last probe, short enough for a Verify readout
  ap.wording_report = function () {
    var cs = ap.checks || [];
    return safe('proven=' + cs.filter(function (c) { return c.v === 'ok'; }).length + '/' + cs.length + '; ' + cs.map(function (c) {
      return '#' + c.n + ' ' + c.w + ' ' + c.v + (c.v === 'miss' ? ' (' + c.how + ', point ' + (c.box ? 'in' : 'out') + ')' : '');
    }).join('; '), 180);
  };

  // hover probe: cancels nothing. Passive capture listeners in the top page and every same-origin frame
  // light up (blue) whatever the pointer is over as it happens, and move the light when the target changes.
  var hoverTypes = ['pointerover', 'mouseover', 'pointermove', 'mousemove'];
  var short = function (e) { return e.tagName.toLowerCase() + ' ' + norm(texts(e).slice(-1)[0]).slice(0, 16); };
  ap.watch_hover = function () {
    if (ap.hov) return 'watching';
    var h = ap.hov = { e: null, n: 0, trail: [], counts: Object(), wins: [], lit: [], tm: null };
    legends(false);
    var on = function (ev) {
      h.counts[ev.type] = (h.counts[ev.type] || 0) + 1;
      var e = control(ev.composedPath ? ev.composedPath()[0] : ev.target);
      if (!e || e === h.e || e.closest('.auto-probe')) return;
      if (h.e) unlight(h.e);
      h.e = e;
      h.n++;
      h.trail.push(short(e));
      lightUp(e, '#2979ff');
      // flash only the control the pointer settles on (still the hovered control 150 ms later), without scrolling,
      // once per element per watch. One pending timer: a new target cancels it.
      clearTimeout(h.tm);
      h.tm = setTimeout(function () {
        h.tm = null;
        if (ap.hov === h && h.e === e && h.lit.indexOf(e) < 0) { h.lit.push(e); flash(e, true); }
      }, 150);
    };
    roots().forEach(function (x) {
      if (x.root.nodeType !== 9 || !x.root.defaultView) return;
      var w = x.root.defaultView;
      hoverTypes.forEach(function (t) { w.addEventListener(t, on, { capture: true, passive: true }); });
      h.wins.push(w);
    });
    h.off = function () {
      clearTimeout(h.tm);
      h.tm = null;
      h.wins.forEach(function (w) { hoverTypes.forEach(function (t) { w.removeEventListener(t, on, { capture: true }); }); });
    };
    return 'watching ' + h.wins.length + ' window(s)';
  };

  // stop watching; name the last hovered element (it stays lit) plus which events fired and every target the light visited
  ap.what_was_hovered = function () {
    var h = ap.hov;
    if (!h) return 'hovered=not watching';
    h.off();
    ap.hov = null;
    // the table stays hidden (watch_hover() hid it): this step only flashes the element the pointer is over
    var e = h.e, via = 'event';
    if (!e) {
      // no event fired: fall back to the deepest :hover element (CSS hover state), top page or frame
      via = 'css-hover';
      roots().forEach(function (x) {
        if (x.root.nodeType !== 9) return;
        var all = x.root.querySelectorAll(':hover');
        if (all.length) e = control(all[all.length - 1]);
      });
    }
    var c = h.counts;
    var stats = 'via ' + via + ' po=' + (c.pointerover || 0) + ' mo=' + (c.mouseover || 0) + ' pm=' + (c.pointermove || 0) +
      ' mm=' + (c.mousemove || 0) + ' targets=' + h.n + (h.n > 1 ? ' first ' + h.trail[0] + ' last3 ' + h.trail.slice(-3).join(' > ') : '');
    if (!e) return (ap.last = 'hovered=none; path=' + location.pathname + '; ' + stats);
    var out = describe(e, 'hovered', '#2979ff', stats);
    // resolve once the blink is over, so a checkpoint right after this step sees a still page
    if (flash(e)) return out;
    return new Promise(function (r) { setTimeout(function () { r(out); }, 2200); });
  };

  // ---- rescue: a step failed with element-not-found. Widen the search for its quoted text, word each
  // candidate as replacement sentences, then prove a wording with block_next_click(), a real step that may find nothing, and check_candidate().
  // Double quote characters are built from char codes in this block: literal ones made the server refuse to save
  // the library step (measured 2026-12-01).
  var DQ = String.fromCharCode(34), SQ = String.fromCharCode(39);
  // quotes break a wording; ~ and ^ are the field and record marks of the compact readout (code below)
  var hasQuote = function (t) { return [DQ, SQ, '~', '^'].some(function (c) { return t.indexOf(c) !== -1; }); };
  var compact = function (s) { return norm(s).replace(/\s+/g, '').toLowerCase(); };
  var ownText = function (e) {
    return norm(e.namespaceURI === XHTML && typeof e.innerText === 'string' ? e.innerText : e.textContent);
  };
  var attrTexts = function (e) {
    return ['aria-label', 'title', 'placeholder'].map(function (a) { return norm(e.getAttribute(a)); }).filter(Boolean);
  };
  // control selectors per kind, assembled from parts: written out as literal selector strings, the button and
  // link selectors together made the server refuse to save the library step (measured 2026-12-01)
  var typ = function (t) { return 'input[type=' + t + ']'; };
  var rol = function (r) { return '[role=' + r + ']'; };
  var roleCss = Object();
  roleCss.button = ['button', rol('button'), typ('button'), typ('submit')].join(',');
  roleCss.link = ['a' + '[href]', rol('link')].join(',');
  roleCss.field = ['input:not(' + ['hidden', 'button', 'submit', 'checkbox', 'radio'].map(function (t) { return '[type=' + t + ']'; }).join('):not(') + ')',
    'textarea', 'select', '[contenteditable=true]', rol('textbox'), rol('combobox')].join(',');
  roleCss.checkbox = [typ('checkbox'), rol('checkbox')].join(',');
  roleCss.radio = [typ('radio'), rol('radio')].join(',');
  roleCss.any = [roleCss.button, roleCss.link].concat(['tab', 'menuitem', 'treeitem', 'option'].map(rol)).join(',');
  // like(a, b): 0..1 text similarity (Dice over letter pairs, spaces and case ignored). Letters alone rank
  // Logout above LOG IN for a failed Logon, so a few common same-meaning labels are folded to one word first.
  var SAME = [['login', 'logon', 'signin'], ['logout', 'logoff', 'signout'], ['signup', 'register', 'createaccount']];
  var fold = function (c) {
    SAME.forEach(function (g) { g.forEach(function (w) { c = c.split(w).join(g[0]); }); });
    return c;
  };
  var pairs = function (s) { var g = []; for (var i = 0; i < s.length - 1; i++) g.push(s.slice(i, i + 2)); return g; };
  var like = function (a, b) {
    a = fold(compact(a)); b = fold(compact(b));
    if (!a || !b) return 0;
    if (a === b) return 1;
    var x = pairs(a), y = pairs(b), n = x.length + y.length, m = 0;
    if (!n) return 0;
    x.forEach(function (g) { var i = y.indexOf(g); if (i !== -1) { m++; y.splice(i, 1); } });
    return 2 * m / n;
  };
  var inSome = function (list, c) { return list.some(function (t) { return compact(t).indexOf(c) !== -1; }); };
  // the ladder, narrowest evidence first; the first rung with hits wins. Rungs 1-4 search the top page
  // only, rung 5 every same-origin frame and open shadow root, rung 6 is every visible control of the kind.
  var rungs = [
    { name: 'contains', test: function (e, q) { return ownText(e).toLowerCase().indexOf(q.toLowerCase()) !== -1; } },
    { name: 'exact', test: function (e, q) { return texts(e).some(function (t) { return t.toLowerCase() === q.toLowerCase(); }); } },
    { name: 'compact', test: function (e, q) { return compact(ownText(e)).indexOf(compact(q)) !== -1; } },
    { name: 'attribute', test: function (e, q) { return inSome(attrTexts(e), compact(q)); } },
    { name: 'frames', deep: true, test: function (e, q) { return inSome(texts(e), compact(q)); } },
    { name: 'role', deep: true, role: true }
  ];
  // the text a person (and the NLP) reads on the element: rendered text, else its aria-label, placeholder, title
  var nameOf = function (e) {
    var t = ownText(e) || attrTexts(e)[0] || '';
    t = norm(t);
    return t.length > 40 || hasQuote(t) ? '' : t;
  };
  // the pieces every wording is built from; rescue.mjs rebuilds the same sentences, in the same order, from them
  var RELS = Object();
  RELS.b = 'below of'; RELS.r = 'to the right of'; RELS.l = 'to the left of'; RELS.a = 'above';
  var parts = function (e) {
    var p = { name: nameOf(e), kind: kind(e), cell: '', rel: '', at: '', xpath: '' };
    if (p.name) {
      var row = e.closest('tr,[role=row]');
      if (row) {
        // a lone leading character is a badge or type letter (the N in 'N REQ-12: ...'), not the row's name
        p.cell = cut40(((row.innerText || '').split('\n').map(function (t) { return norm(norm(t).replace(/^\S\s+(?=\S)/, '')); })
          .filter(function (t) { return t && t !== p.name && !hasQuote(t); })[0] || ''));
      }
      var a = anchor(e);
      var at = a ? cut40(a.textContent) : '';
      if (at && !hasQuote(at)) {
        var ra = a.getBoundingClientRect(), re = e.getBoundingClientRect();
        p.rel = ra.bottom <= re.top ? 'b' : ra.right <= re.left ? 'r' : ra.left >= re.right ? 'l' : ra.top >= re.bottom ? 'a' : '';
        if (p.rel) p.at = at;
      }
    }
    var x = xpath(e);
    if (!hasQuote(x.split('@id=' + SQ).join('').split(SQ + ']').join(''))) p.xpath = x;
    return p;
  };
  var wordings = function (e) {
    var p = parts(e), q = function (t) { return DQ + t + DQ; }, out = [];
    if (p.name) {
      out.push('the ' + q(p.name) + ' ' + p.kind);
      if (p.cell) out.push('the ' + q(p.name) + ' ' + p.kind + ' in the ' + q(p.cell) + ' row');
      if (p.rel) out.push('the ' + q(p.name) + ' ' + p.kind + ' ' + RELS[p.rel] + ' the ' + q(p.at) + ' text');
    }
    // the id predicate in double quotes, measured to work inside xpath selector '...'
    if (p.xpath) out.push('the element with xpath selector ' + SQ + p.xpath.split('@id=' + SQ).join('@id=' + DQ).split(SQ + ']').join(DQ + ']') + SQ);
    return out;
  };
  // compact readout: R1~count~rung~xpath prefix^n~kind~name~cell~rel~anchor~xpath rest^...
  // A failed Verify's message is dropped from the run result past about 255 characters (measured 2026-12-02),
  // so rescue.mjs reads this code back in pieces with readout_piece(k), one run per piece.
  var compactCode = function (rows, count, rung) {
    var xs = rows.map(function (x) { return x.p.xpath; }).filter(Boolean), pre = xs[0] || '';
    xs.forEach(function (x) { while (pre && x.indexOf(pre) !== 0) pre = pre.slice(0, -1); });
    pre = pre.slice(0, pre.lastIndexOf('/') + 1);
    return ['R1', count, rung, pre].join('~') + rows.map(function (x) {
      var p = x.p;
      return '^' + [x.n, p.kind, p.name, p.cell, p.rel, p.at, p.xpath ? p.xpath.slice(pre.length) : ''].join('~');
    }).join('');
  };
  // readout_piece(k): piece k of the compact code, framed so a trimmed or padded js result shows: c<k>/<pieces> <hash>:<piece>:e
  var hash = function (t) { var h = 5381; for (var i = 0; i < t.length; i++) h = (h * 33 + t.charCodeAt(i)) % 2147483647; return h.toString(36); };
  ap.readout_piece = function (k, size) {
    var t = ap.code || '', n = size || 140, all = Math.max(1, Math.ceil(t.length / n));
    return 'c' + k + '/' + all + ' ' + hash(t) + ':' + t.slice(k * n, (k + 1) * n) + ':e';
  };

  // rescue_failed_step(text, kind, max)  text: the failed step's quoted text; kind: its noun (button, link, field, ...),
  // optional; max: candidates in the compact code (default 4; the page legend lists up to 12)
  ap.rescue_failed_step = function (q, hint, max) {
    q = norm(q);
    hint = roleCss[hint] ? hint : 'any';
    var list = roots();
    reset(list);
    var hits = [], used = '';
    for (var r = 0; r < rungs.length && !hits.length; r++) {
      var g = rungs[r], cands = [];
      if (!g.role && !q) continue;
      list.forEach(function (x) {
        if (!g.deep && x.root !== document) return;
        if (g.name === 'frames' && x.root === document) return;
        var scope = x.root.nodeType === 9 ? (x.root.body || x.root.documentElement) : x.root;
        [].slice.call(scope.querySelectorAll(g.role ? roleCss[hint] : '*')).forEach(function (e) {
          if (e.closest('.auto-probe') || !shown(e)) return;
          if (g.role || (compact((e.textContent || '') + ' ' + [].map.call(e.attributes, function (a) { return a.value; }).join(' ')).indexOf(compact(q)) !== -1 && g.test(e, q))) cands.push(e);
        });
      });
      // innermost text match, then climbed to its control (button, link, field) and de-duplicated
      cands = cands.filter(function (e) { return g.role || !cands.some(function (c) { return c !== e && e.contains(c); }); });
      cands.forEach(function (e) {
        var c = g.role ? e : control(e);
        if (c && hits.indexOf(c) === -1) hits.push(c);
      });
      used = g.name;
    }
    // the role rung holds every control of the kind in page order; rank it by how close each control's text is
    // to the failed text instead, so the first candidate (and the first proven wording) is the likeliest intent.
    // Ties keep page order. Ranked before the cut to 12, so the best match is never cut off a long page.
    if (used === 'role' && q) {
      hits = hits.map(function (e, i) {
        return { e: e, i: i, s: Math.max.apply(null, [0].concat(texts(e).map(function (t) { return like(t, q); }))) };
      }).sort(function (a, b) { return b.s - a.s || a.i - b.i; }).map(function (x) { return x.e; });
    }
    hits = hits.slice(0, 12);
    var rows = hits.map(function (e, n) {
      return { n: n + 1, tag: e.tagName.toLowerCase(), text: norm(texts(e).slice(-1)[0]).slice(0, 40), state: state(e),
        where: whereOf(e, list), words: wordings(e), xpath: xpath(e), p: parts(e) };
    });
    ap.code = compactCode(rows.slice(0, max || 4), rows.length, used || 'none');
    ap.res = hits;
    ap.words = rows.map(function (x) { return x.words; });
    ap.proofs = [];
    mark(hits);
    var detail = 'rescue for ' + JSON.stringify(q) + ' (' + hint + '): ' + rows.length + ' candidate(s), rung ' + (used || 'none') + '\n' + rows.map(function (x) {
      return '#' + x.n + ' <' + x.tag + '> ' + JSON.stringify(x.text) + '  [' + x.state + ', in ' + x.where + ']' +
        x.words.map(function (w, i) { return '\n   ' + (i + 1) + ') ' + w; }).join('');
    }).join('\n');
    ap.last = detail;
    ap.tab = { title: 'rescue for ' + q + ' (' + hint + '): ' + rows.length + ' candidate(s), rung ' + (used || 'none'),
      kind: 'Rescue', bits: ['for ' + q + ' (' + hint + ')', rows.length + (rows.length === 1 ? ' candidate' : ' candidates'), 'rung ' + (used || 'none')],
      head: ['#', 'element', 'text', 'state', 'in', 'replacement wording'],
      rows: [].concat.apply([], rows.map(function (x) {
        return x.words.map(function (w, i) { return [x.n + '.' + (i + 1), x.tag, x.text, x.state, x.where, w]; });
      })), els: [].concat.apply([], rows.map(function (x) { return x.words.map(function () { return hits[x.n - 1]; }); })) };
    legendBox(detail, '#ff00ff', ap.tab);
    // short on purpose (see compactCode); the candidates come back through readout_piece(k)
    return safe('rescue=' + rows.length + ' rung=' + (used || 'none') + ' pieces=' + Math.max(1, Math.ceil(ap.code.length / 140)), 150);
  };

  // check_candidate(n, w): after block_next_click() (or watch_hover()) and a step that tries wording w of candidate n, did the
  // action land on candidate n? Lights the hit green (ok) or red (miss) and records it for best_wording().
  ap.check_candidate = function (n, w) {
    var c = ap.res && ap.res[n - 1], got = null;
    if (ap.dry) { ap.dry.off(); got = control(ap.dry.hits[ap.dry.hits.length - 1]); ap.dry = null; }
    else if (ap.hov) { ap.hov.off(); got = ap.hov.e; ap.hov = null; }
    legends(true);
    var ok = !!(got && c && (got === c || c.contains(got) || control(c) === got));
    if (got) lightUp(got, ok ? '#00c853' : '#ff1744');
    var p = { n: n, w: w, ok: ok, got: got ? short(got) : 'none' };
    (ap.proofs = ap.proofs || []).push(p);
    return safe('proof #' + n + '.' + w + ' ' + (ok ? 'ok' : got ? 'miss, landed on ' + p.got : 'none, the wording found nothing'), 400);
  };

  // best_wording(): the first proven wording, in the order the proofs ran (most readable first), plus every proof
  ap.best_wording = function () {
    var ps = ap.proofs || [], win = ps.filter(function (p) { return p.ok; })[0];
    var say = function (p) { return ((ap.words || [])[p.n - 1] || [])[p.w - 1] || '?'; };
    var detail = 'rescue verdict: ' + (win ? 'WIN #' + win.n + '.' + win.w + '  ' + say(win) : 'no wording proven') + '\n' + ps.map(function (p) {
      return '#' + p.n + '.' + p.w + ' ' + (p.ok ? 'ok  ' : p.got === 'none' ? 'none' : 'miss') + '  ' + say(p) + (p.ok || p.got === 'none' ? '' : '  (landed on ' + p.got + ')');
    }).join('\n');
    legendBox(detail, win ? '#00c853' : '#ff1744');
    ap.last = detail;
    return safe('verdict=' + (win ? 'WIN #' + win.n + '.' + win.w : 'NONE') + '; ' + ps.map(function (p) {
      return '#' + p.n + '.' + p.w + ' ' + (p.ok ? 'ok' : p.got === 'none' ? 'none' : 'miss');
    }).join(' '), 150);
  };

  // click_element(text, n, x, y, css): find_element, then click match n. With one match n is optional; with more
  // than one it clicks nothing and asks for n, since a guess is the wrong-element click the probe exists to avoid.
  // x, y: optional pixels from the match's top-left corner (default its centre); the click then goes to the
  // innermost element at that point inside the match, e.g. a small badge in the corner of a cell.
  // The events are dispatched on that element, so a cover or the table window cannot catch them. Highlights and
  // the table are removed first (a badge shifts the layout) and nothing is left behind.
  // right_click_element, double_click_element and hover_element take the same arguments.
  // highlight_element takes them too and fires nothing: it outlines the element click_element would act on, leaves
  // the outline for the checkpoint (clear_highlights removes it), flashes it, and returns once the blink is over.
  var act = function (how, q, n, x, y, sel) {
    var found = ap.find_element(q, sel), hits = ap.hits || [];
    n = n == null || n === '' ? 0 : Number(n);
    reset(roots());
    ap.close_table();
    var done = function (out) { reset(roots()); return safe(out, 400); };
    var verb = how === 'hover' ? 'hovered' : how === 'click' ? 'clicked' : how.replace('_', '-') + 'ed';
    if (!hits.length) return done(verb + '=none; ' + found);
    if (!n && hits.length > 1) return done(verb + '=none; ' + hits.length + ' matches, pass a number 1-' + hits.length + ' as the second argument; ' + found);
    var e = hits[(n || 1) - 1];
    if (!e) return done(verb + '=none; no match #' + n + ', ' + hits.length + ' found');
    if (e.scrollIntoView) e.scrollIntoView({ block: 'center', inline: 'center' });
    var w = win(e), r = e.getBoundingClientRect(), at = x != null && x !== '' && y != null && y !== '';
    var px = r.left + (at ? Number(x) : r.width / 2), py = r.top + (at ? Number(y) : r.height / 2), t = e;
    if (at) {
      // the innermost element under that point, if it belongs to the match; else the match itself
      var under = e.getRootNode().elementFromPoint ? e.getRootNode().elementFromPoint(px, py) : null;
      if (under && e.contains(under)) t = under;
    }
    if (how === 'highlight') {
      var line = safe('match #' + (n || 1) + ' of ' + hits.length + (at ? ' at ' + Number(x) + ',' + Number(y) : '') + '; ' +
        describe(t, 'highlighted', '#ff00ff', ''), 400);
      if (flash(t)) return line;
      return new Promise(function (r) { setTimeout(function () { r(line); }, 2200); });
    }
    var Ptr = w.PointerEvent || w.MouseEvent, M = w.MouseEvent;
    var fire = function (type, C, button, detail, bubbles) {
      t.dispatchEvent(new C(type, { bubbles: bubbles !== false, cancelable: true, composed: true, view: w, clientX: px, clientY: py,
        button: button, buttons: /down/.test(type) ? (button === 2 ? 2 : 1) : 0, detail: detail || 0 }));
    };
    var press = function (button, detail) {
      fire('pointerdown', Ptr, button, detail); fire('mousedown', M, button, detail);
      fire('pointerup', Ptr, button, detail); fire('mouseup', M, button, detail);
    };
    if (how === 'hover') {
      fire('pointerover', Ptr, 0); fire('pointerenter', Ptr, 0, 0, false); fire('mouseover', M, 0); fire('mouseenter', M, 0, 0, false);
      fire('pointermove', Ptr, 0); fire('mousemove', M, 0);
    } else if (how === 'right_click') {
      press(2, 1); fire('contextmenu', M, 2, 1);
    } else {
      press(0, 1); fire('click', M, 0, 1);
      if (how === 'double_click') { press(0, 2); fire('click', M, 0, 2); fire('dblclick', M, 0, 2); }
    }
    if (how !== 'hover' && /^(input|textarea|select)$/i.test(t.tagName) && t.focus) t.focus();
    return done('match #' + (n || 1) + ' of ' + hits.length + (at ? ' at ' + Number(x) + ',' + Number(y) : '') + '; ' + describe(t, verb, '#00c853', ''));
  };
  ap.click_element = function (q, n, x, y, sel) { return act('click', q, n, x, y, sel); };
  ap.right_click_element = function (q, n, x, y, sel) { return act('right_click', q, n, x, y, sel); };
  ap.double_click_element = function (q, n, x, y, sel) { return act('double_click', q, n, x, y, sel); };
  ap.hover_element = function (q, n, x, y, sel) { return act('hover', q, n, x, y, sel); };
  ap.highlight_element = function (q, n, x, y, sel) { return act('highlight', q, n, x, y, sel); };
  // close_table(): remove the table modal, so the steps after it click the app, not the modal
  ap.close_table = function () {
    ap.reopen = false;
    var ms = document.querySelectorAll('.auto-probe-modal');
    [].slice.call(ms).forEach(function (m) { m.remove(); });
    return 'closed ' + ms.length + ' table(s)';
  };

  // ---- tree walk: pure (texts and rows in, decisions out), so the tests run it without a page
  // treePath('A -> B > C'): the segments, whitespace folded, empty ones dropped
  var treePath = function (p) {
    return String(p == null ? '' : p).split(/->|>/).map(norm).filter(Boolean);
  };
  // how a tree label is compared: whitespace folded, case ignored, the whole label (not contains)
  var treeKey = function (s) { return norm(s).toLowerCase(); };
  // treeScan(rows, want, pd, last): rows top to bottom, each with d (depth, top level 0), lb (treeKey of the label),
  // txt (the label) and abs (offset in the scrolled list). Reads the rows below offset last for a child of depth
  // pd + 1 whose lb is want (pd -1: the top level). ended: a row at depth pd or less closed the parent's children.
  // last: the last row read without a hit. seen: the other labels at that depth, for the not-found message.
  var treeScan = function (rows, want, pd, last) {
    var out = { row: null, ended: false, last: last, seen: [] };
    for (var k = 0; k < rows.length; k++) {
      var r = rows[k];
      if (r.abs <= out.last) continue;
      if (pd >= 0 && r.d <= pd) { out.ended = true; break; }
      if (r.d === pd + 1) {
        if (r.lb === want) { out.row = r; break; }
        if (out.seen.indexOf(r.txt) < 0) out.seen.push(r.txt);
      }
      out.last = r.abs;
    }
    return out;
  };
  // the not-found message, under 200 characters: a failed Verify message over about 255 is lost in Autonomous
  var treeMiss = function (want, under, seen) {
    var q = function (s) {
      s = norm(s).split(DQ).join(SQ);
      return DQ + (s.length > 50 ? s.slice(0, 47) + '...' : s) + DQ;
    };
    var head = 'tree node not found: ' + q(want) + ' under ' + (under ? q(under) : 'the top level') + ' (has: ', has = [];
    for (var i = 0; i < seen.length; i++) {
      var t = norm(seen[i]);
      if ((head + has.concat(t).join(', ')).length > 188) { has.push('...'); break; }
      has.push(t);
    }
    return head + (has.length ? has.join(', ') : 'nothing') + ')';
  };
  // treeExpand(k, r, io, deadline): tap the toggle of the collapsed row r and wait until it shows open. A tap that
  // lands while the app is still busy with the parent's expand is swallowed (measured on an antd tree 2026-12-03:
  // the node stayed closed and the walk then found no children), so tap again every 1.5 s until the walk's
  // deadline. The row is read again by label, depth and position (a virtual list re-renders its elements).
  // k: the tree (rows, closed, toggle, settle); io: tap(el), wait(ms) (a Promise), now(). Returns the taps used.
  var treeExpand = async function (k, r, io, deadline) {
    var find = function () {
      return k.rows().filter(function (x) { return x.lb === r.lb && x.d === r.d && Math.abs(x.abs - r.abs) < 4; })[0] || null;
    };
    var taps = 0, cur = r;
    while (cur && k.closed(cur.el)) {
      if (taps && io.now() > deadline) {
        var t = norm(r.txt).split(DQ).join(SQ);
        throw new Error('tree node did not open after ' + taps + ' taps: ' + DQ + (t.length > 50 ? t.slice(0, 47) + '...' : t) + DQ);
      }
      io.tap(k.toggle(cur.el));
      taps++;
      var t1 = io.now();
      await io.wait(100);
      await k.settle();
      while ((cur = find()) && k.closed(cur.el) && io.now() - t1 < 1500) await io.wait(100);
    }
    return taps;
  };
  // ---- end tree walk

  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  // pointer and mouse down and up, then a real click (a summary opens its details only on a real click)
  var tap = function (e) {
    if (!e) return;
    if (e.scrollIntoView) e.scrollIntoView({ block: 'nearest' });
    var w = win(e), r = e.getBoundingClientRect();
    var o = { bubbles: true, cancelable: true, composed: true, view: w, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    ['pointerdown', 'mousedown', 'pointerup', 'mouseup'].forEach(function (t) {
      var C = /^pointer/.test(t) && w.PointerEvent ? w.PointerEvent : w.MouseEvent;
      e.dispatchEvent(new C(t, o));
    });
    e.click();
  };
  // the element that scrolls a tree: the tree or an ancestor below the body (never the page)
  var scroller = function (t) {
    for (var e = t; e && e.nodeType === 1 && e !== e.ownerDocument.body && e !== e.ownerDocument.documentElement; e = e.parentElement) {
      if (/auto|scroll/.test(win(e).getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1) return e;
    }
    return t;
  };
  // one tree kind: t (the tree), h (its scroller), items(), depth(e), label(e), closed(e), opened(e),
  // toggle(e) (what to click to expand), target(e) (the label to click on the leaf), busy() (animating)
  var treeOf = function (k) {
    k.rows = function () {
      var top = k.h.getBoundingClientRect().top, st = k.h.scrollTop;
      return k.items().filter(shown).map(function (e) {
        var tx = k.label(e);
        return { el: e, d: k.depth(e), txt: tx, lb: treeKey(tx), abs: Math.round(e.getBoundingClientRect().top - top + st) };
      }).filter(function (r) { return r.txt; }).sort(function (a, b) { return a.abs - b.abs; });
    };
    k.settle = async function () {
      var s0 = Date.now();
      while (k.busy && k.busy() && Date.now() - s0 < 3000) await sleep(50);
    };
    return k;
  };
  // rc-tree and antd Tree: a virtual list, depth by indent units, rows inside a motion block are animating
  var rcTree = function (t) {
    var p = t.classList.contains('ant-tree') ? '.ant-tree-' : '.rc-tree-';
    var q = function (e, c) { return e.querySelector(p + c); };
    return treeOf({ t: t, h: q(t, 'list-holder') || scroller(t),
      items: function () {
        return [].filter.call(t.querySelectorAll(p + 'treenode'), function (r) { return !r.parentElement.closest(p + 'treenode-motion'); });
      },
      depth: function (r) { return r.querySelectorAll(p + 'indent-unit').length; },
      label: function (r) { var e = q(r, 'title'); return e ? norm(e.textContent) : ''; },
      closed: function (r) { return !!q(r, 'switcher_close'); },
      opened: function (r) { return !!q(r, 'switcher_open'); },
      toggle: function (r) { return q(r, 'switcher'); },
      target: function (r) { return q(r, 'node-content-wrapper') || q(r, 'title') || r; },
      busy: function () { return !!q(t, 'treenode-motion'); } });
  };
  // ARIA tree: treeitems, aria-expanded false = collapsed, depth from aria-level or nesting
  var TOGGLE = '[class*=toggle],[class*=expand],[class*=switcher],[class*=caret],[class*=twist],[class*=chevron],[class*=arrow]';
  var ariaTree = function (t) {
    var own = function (it) { return function (e) { return e.closest('[role=treeitem]') === it; }; };
    var bare = function (e) { return !/[a-z0-9]/i.test(e.textContent || ''); };
    // the item's own text: not its children (group, treeitem), hidden icons or a glyph-only toggle
    var ownText = function (e) {
      var s = '';
      [].forEach.call(e.childNodes, function (c) {
        if (c.nodeType === 3) s += ' ' + c.data;
        else if (c.nodeType === 1 && !c.matches('[role=group], [role=treeitem], [aria-hidden=true]') && !(c.matches(TOGGLE) && bare(c))) s += ' ' + ownText(c);
      });
      return s;
    };
    var label = function (it) { return norm(ownText(it)) || norm(it.getAttribute('aria-label')); };
    // the innermost own element that holds the whole label, else the item
    var ariaTarget = function (it) {
      var lb = treeKey(label(it));
      var m = [].filter.call(it.querySelectorAll('*'), function (e) { var g = e.closest('[role=group]');
        return own(it)(e) && !(g && it.contains(g)) && treeKey(e.textContent) === lb; });
      return m.length ? m[m.length - 1] : it;
    };
    return treeOf({ t: t, h: scroller(t),
      items: function () {
        return [].filter.call(t.querySelectorAll('[role=treeitem]'), function (e) { return e.closest('[role=tree]') === t; });
      },
      depth: function (it) {
        var lv = Number(it.getAttribute('aria-level'));
        if (lv > 0) return lv - 1;
        var n = 0;
        for (var e = it.parentElement; e && e !== t; e = e.parentElement) if (e.getAttribute('role') === 'treeitem') n++;
        return n;
      },
      label: label,
      closed: function (it) { return it.getAttribute('aria-expanded') === 'false'; },
      opened: function (it) { return it.getAttribute('aria-expanded') === 'true'; },
      // no toggle element: tap the label, not the item. A click bubbles up, never down, so a handler on the
      // item's row (MUI Tree View: div.MuiTreeItem-content inside the li) never sees a click on the li itself
      // (measured on the MUI demo 2026-12-03); a handler on the item still sees a click on its label.
      toggle: function (it) { return [].filter.call(it.querySelectorAll(TOGGLE), own(it))[0] || ariaTarget(it); },
      target: function (it) { return ariaTarget(it); } });
  };
  // details and summary nesting: a details is a node (its summary is the label and the toggle);
  // a link, button or list item inside a details, with no details inside it, is a leaf (innermost kept)
  var detailsTree = function (b) {
    var isD = function (e) { return e.tagName === 'DETAILS'; };
    var sum = function (d) { return [].filter.call(d.children, function (c) { return c.tagName === 'SUMMARY'; })[0] || null; };
    return treeOf({ t: b, h: scroller(b),
      items: function () {
        var ls = [].filter.call(b.querySelectorAll('a, button, li'), function (e) {
          return e.closest('details') && !e.closest('summary') && !e.querySelector('details');
        });
        ls = ls.filter(function (e) {
          var k = treeKey(e.textContent);
          return !ls.some(function (o) { return o !== e && e.contains(o) && treeKey(o.textContent) === k; });
        });
        return [].filter.call(b.querySelectorAll('details, a, button, li'), function (e) { return isD(e) || ls.indexOf(e) >= 0; });
      },
      depth: function (e) {
        var n = 0;
        for (var x = e.parentElement; x && x !== b; x = x.parentElement) if (isD(x)) n++;
        return n;
      },
      label: function (e) { var s = isD(e) ? sum(e) : e; return s ? norm(s.textContent) : ''; },
      closed: function (e) { return isD(e) && !e.open; },
      opened: function (e) { return isD(e) && e.open; },
      toggle: function (e) { return sum(e) || e; },
      target: function (e) { return isD(e) ? sum(e) || e : e; } });
  };
  // every visible tree on the page (top, same-origin frames, open shadow roots); sel (CSS) keeps the trees that
  // match it or sit inside an element that does
  var trees = function (sel) {
    var out = [], RC = '.ant-tree, .rc-tree';
    var ok = function (t) {
      if (!sel) return true;
      try { return !!(t.matches(sel) || t.closest(sel)); } catch (x) { return false; }
    };
    var outer = function (t, s) { return !(t.parentElement && t.parentElement.closest(s)); };
    roots().forEach(function (x) {
      [].forEach.call(x.root.querySelectorAll(RC), function (t) {
        if (shown(t) && ok(t) && outer(t, RC)) out.push(rcTree(t));
      });
      [].forEach.call(x.root.querySelectorAll('[role=tree]'), function (t) {
        if (shown(t) && ok(t) && !t.closest(RC) && outer(t, '[role=tree]')) out.push(ariaTree(t));
      });
      var boxes = [];
      [].forEach.call(x.root.querySelectorAll('details'), function (d) {
        var b = d.parentElement;
        if (!b || b.closest('details') || boxes.indexOf(b) >= 0 || !shown(d) || b.closest('[role=tree], ' + RC)) return;
        boxes.push(b);
        if (ok(b)) out.push(detailsTree(b));
      });
    });
    return out;
  };

  // open_tree_node('A -> B -> C', css): walks a tree from the top level, finds each segment as a child of the one
  // before (so 'X -> X' picks the nested X), expands a node only when it is collapsed, then clicks the leaf's label.
  // A click that collapsed the leaf is undone, so a second call leaves the tree as it is. Virtual lists are scrolled
  // to reach rows not in the DOM; lazy children are waited for, 20 s for the whole walk. Returns a Promise; ap.ret
  // holds the resolved line (or the error message), so a library reload in a before-each step returns it.
  ap.open_tree_node = function (p, sel) {
    var segs = treePath(p), fin = function (s) { ap.ret = s; return s; };
    ap.ret = 'open_tree_node running';
    var run = async function () {
      if (!segs.length) throw new Error('open_tree_node: no path, pass A -> B -> C');
      var deadline = Date.now() + 20000, first = treeKey(segs[0]), a = null;
      while (!a) {
        var ts = trees(sel);
        for (var j = 0; j < ts.length && !a; j++) {
          ts[j].h.scrollTop = 0;
          if (ts[j].rows().some(function (r) { return r.d === 0 && r.lb === first; })) a = ts[j];
        }
        if (!a && ts.length) a = ts[0];
        if (!a && Date.now() > deadline) throw new Error('open_tree_node: no tree is visible' + (sel ? ' in ' + safe(sel, 60) : ''));
        if (!a) await sleep(250);
      }
      var i = 0, pd = -1, parentAbs = -1, last = -1, seen = [], n = segs.length - 1, k = 0, hit = null;
      var io = { tap: tap, wait: sleep, now: function () { return Date.now(); } };
      a.h.scrollTop = 0;
      await sleep(50);
      await a.settle();
      while (!hit) {
        var s = treeScan(a.rows(), treeKey(segs[i]), pd, last);
        s.seen.forEach(function (t) { if (seen.indexOf(t) < 0) seen.push(t); });
        last = s.last;
        if (s.row && i === n) { hit = s.row; break; }
        if (s.row) {
          if (a.closed(s.row.el)) {
            await treeExpand(a, s.row, io, deadline);
            k++;
          }
          i++;
          pd = s.row.d;
          parentAbs = last = s.row.abs;
          seen = [];
          continue;
        }
        if (!s.ended) {
          var before = a.h.scrollTop;
          a.h.scrollTop = Math.max(0, last - 48);
          await sleep(80);
          if (a.h.scrollTop !== before) continue;
        }
        if (Date.now() > deadline) throw new Error(treeMiss(segs[i], i ? segs[i - 1] : '', seen));
        await sleep(250);
        last = parentAbs;
        seen = [];
        a.h.scrollTop = Math.max(0, parentAbs - 48);
        await sleep(80);
      }
      var was = a.opened(hit.el);
      tap(a.target(hit.el));
      await sleep(100);
      await a.settle();
      if (was && hit.el.isConnected && a.closed(hit.el)) {
        tap(a.toggle(hit.el));
        await sleep(100);
        await a.settle();
      }
      return 'opened ' + DQ + safe(hit.txt, 60) + DQ + ' (expanded ' + k + ' of ' + n + ')';
    };
    return run().then(fin, function (e) {
      var m = String(e && e.message || e);
      fin(m);
      throw e instanceof Error ? e : new Error(m);
    });
  };
  // wait_for_text(text, css, seconds): wait until an element matching css (top page, same-origin frames, open shadow
  // roots) has text that STARTS with text (whitespace folded, case ignored) and its document has finished loading.
  // A tree path (A -> B -> C) waits for its last label, so it can follow open_tree_node with the same path.
  // The js result is 'found <tag> <text>'; after seconds (default 20) the step fails.
  ap.wait_for_text = function (text, sel, secs) {
    var segs = treePath(text), want = treeKey(segs[segs.length - 1] || ''), wait = Number(secs) || 20;
    var fin = function (s) { ap.ret = s; return s; };
    ap.ret = 'wait_for_text running';
    var hit = function () {
      var list = roots();
      for (var i = 0; i < list.length; i++) {
        var doc = list[i].root.nodeType === 9 ? list[i].root : list[i].root.ownerDocument;
        if (doc.readyState !== 'complete') continue;
        var es = list[i].root.querySelectorAll(sel);
        for (var j = 0; j < es.length; j++) if (treeKey(es[j].textContent).indexOf(want) === 0) return es[j];
      }
      return null;
    };
    var run = async function () {
      if (!want) throw new Error('wait_for_text: no text');
      if (!sel) throw new Error('wait_for_text: pass a css selector for where the text shows, e.g. h1');
      var deadline = Date.now() + 1000 * wait, e = null;
      while (!(e = hit()) && Date.now() < deadline) await sleep(250);
      if (!e) throw new Error('wait_for_text: no ' + safe(sel, 60) + ' starting with ' + safe(want, 60) + ' after ' + wait + ' s');
      return 'found ' + e.tagName.toLowerCase() + ' ' + safe(e.textContent, 60);
    };
    return run().then(fin, function (e) {
      var m = String(e && e.message || e);
      fin(m);
      throw e instanceof Error ? e : new Error(m);
    });
  };
  ['find_element', 'click_element', 'right_click_element', 'double_click_element', 'hover_element', 'highlight_element', 'clear_highlights', 'block_next_click', 'what_was_clicked', 'wording_report', 'watch_hover', 'what_was_hovered',
    'rescue_failed_step', 'readout_piece', 'check_candidate', 'best_wording', 'close_table'].forEach(function (k) {
    var f = ap[k];
    ap[k] = function (a, b, c, d, e) {
      var r = f(a, b, c, d, e);
      if (!r || typeof r.then !== 'function') return (ap.ret = r);
      // a promise (what_was_clicked waits for its flash): ap.ret gets the line, not the promise
      return r.then(function (x) { return (ap.ret = x); });
    };
  });
  // the names before v9, kept so tests saved with them still run
  var OLD = { probe: 'find_element', clear: 'clear_highlights', arm: 'block_next_click', read: 'what_was_clicked',
    watch: 'watch_hover', seen: 'what_was_hovered', table: 'results_table', rescue: 'rescue_failed_step', chunk: 'readout_piece',
    proof: 'check_candidate', verdict: 'best_wording' };
  Object.keys(OLD).forEach(function (k) { ap[k] = ap[OLD[k]]; });
  // plain names: a step can say open_tree_node(...) instead of __ap.open_tree_node(...). Each one calls the
  // library loaded at call time. A name the page already uses for something else is left alone (ap.taken lists
  // it; call it as __ap.<name> there), so the library never breaks the app.
  ap.names = ['find_element', 'click_element', 'right_click_element', 'double_click_element', 'hover_element',
    'clear_highlights', 'block_next_click', 'what_was_clicked', 'wording_report', 'watch_hover', 'what_was_hovered',
    'results_table', 'rescue_failed_step', 'readout_piece', 'check_candidate', 'best_wording', 'close_table',
    'open_tree_node', 'wait_for_text', 'highlight_element'];
  ap.taken = [];
  ap.names.forEach(function (k) {
    var cur;
    try { cur = window[k]; } catch (e) { cur = e; }
    if (cur !== undefined && !(cur && cur.__ap_plain)) { ap.taken.push(k); return; }
    var g = function () { return window.__ap[k].apply(window.__ap, arguments); };
    g.__ap_plain = true;
    try { window[k] = g; } catch (e) { ap.taken.push(k); }
  });
  if (ap.taken.length) ap.ret = 'ap loaded; taken, use __ap.<name>: ' + ap.taken.join(', ');
  return ap.ret;
})()
