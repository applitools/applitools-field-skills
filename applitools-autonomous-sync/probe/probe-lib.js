(function () {
  // Idempotent: a second load (a repeat flow call, or a "before each step" hook that runs before every step)
  // returns the last probe/read result, so a Verify step after it still sees that result as the js result.
  // A load is also the start of a step: a dry-click that has swallowed its click stops blocking here (newStep below).
  if (window.__ap && window.__ap.v === 42) {
    if (window.__ap._newStep) window.__ap._newStep();
    return window.__ap.ret;
  }
  var ap = window.__ap = { v: 42, last: '', ret: 'ap loaded' };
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
  // all: the wrapper keys to honour; a listener passes the ones its arming call captured (ap.cx is back to the defaults by then)
  var lightUp = function (e, color, all) {
    if (!(all || ap.cx.all).highlightElements) return;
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
    if (!ap.cx.all.highlightElements) return;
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
  // closing the table: every outline and number on the page goes (as the table's Clear highlights button does)
  var unmarkAll = function () { ap.lit = null; return reset(roots()); };
  var reset = function (list) {
    var n = 0;
    if (ap.shown) ap.shown.off();
    list.forEach(function (x) {
      // the table modal stays (see legendBox); a new probe or rescue replaces it. So does the reopen icon (see reopenIcon)
      [].slice.call(x.root.querySelectorAll('.auto-probe')).forEach(function (b) {
        if (!b.closest('.auto-probe-modal') && !b.closest('.auto-probe-reopen')) b.remove();
      });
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
    if (!ap.cx.all.highlightElements) return;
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
  // all: as for lightUp. With flashElements off it returns 'off', so a caller does not wait out a blink that never happens.
  // hold: an object that gets stop(), which ends the blink early (a live click or hover keeps one blink at a time).
  var flash = function (e, still, all, hold) {
    if (!(all || ap.cx.all).flashElements) return 'off';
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
    if (hold) hold.stop = function () { clearInterval(t); o.remove(); };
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
  var legendBox = function (detail, color, tab) {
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
    // Closing it removes the outlines and numbers too (lib v30): the table and its highlights go together.
    [].slice.call(document.querySelectorAll('.auto-probe-modal')).forEach(function (m) { m.remove(); });
    reopenIcon(false);
    var modal = document.createElement('div');
    modal.className = 'auto-probe auto-probe-legend auto-probe-modal';
    modal.style.cssText = 'position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;background:rgba(15,18,28,0.28);overflow:hidden;pointer-events:auto';
    var sheet = document.createElement('style');
    sheet.textContent = panelCss(color);
    modal.appendChild(sheet);
    var close = function () { modal.remove(); document.removeEventListener('keydown', onKey, true); unmarkAll(); reopenIcon(true); };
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
    // the reopen icon takes this spot once the table closes: the second click of a double click must not reopen
    // it (see reopenIcon), and the second click of a double click on the icon must not close it again
    corner.addEventListener('click', function (ev) { if (ev.detail > 1) return; close(); });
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
    hint.textContent = 'Click a cell to copy it. Closed, the icon at the top right of the page brings it back.';
    var all = document.createElement('button');
    all.type = 'button';
    all.className = 'ap-btn';
    all.textContent = 'Copy table';
    all.title = 'copy the whole table as markdown';
    all.addEventListener('click', function () { copyText(resultsTableOriginal(), all); });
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
    var els = tab.els || [];
    [tab.head].concat(tab.rows).forEach(function (r, i) {
      var tr = table.insertRow();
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
  };
  // a legend holds the searched text, so the NLP of the step under test can pick the legend instead of the app
  // (measured 2026-12-01: a rescue for Sign in clicked its own legend). block_next_click() and watch_hover() hide every legend;
  // what_was_clicked(), what_was_hovered() and check_candidate() show them again for the checkpoint.
  var legends = function (show) {
    [].slice.call(document.querySelectorAll('.auto-probe-legend')).forEach(function (l) { l.style.display = show ? '' : 'none'; });
    iconShown(show);
  };
  var iconShown = function (show) {
    [].slice.call(document.querySelectorAll('.auto-probe-reopen')).forEach(function (l) { l.style.display = show ? '' : 'none'; });
  };
  // reopen icon (lib v30): once a person has closed the table by hand (Escape, the x, Close table, the backdrop), a
  // small icon at the top right of the page brings it back with its last rows and outlines (the last probe or rescue).
  // It goes when the table is open again. A test's own close (close_table(), and click_element and the other actions,
  // which call it) shows none and removes one that is there: the icon would cover the app's top-right corner.
  // data-applitools-skip: the Applitools DOM snapshot a checkpoint is rendered from leaves the node out, so the icon
  // never reaches a checkpoint or its baseline. Its events stop in window capture listeners added with it, before the
  // app's document, body and later window listeners see them; mousedown's default is prevented, so the app's focus stays.
  // An app window capture listener added before the icon still runs first.
  // An SPA route change (pushState, Back, a hash change) removes it: the table belongs to the page it was found on.
  // block_next_click() and watch_hover() hide it (like the table) until they end.
  var iconOff = null, iconUrl = '';
  var reopenIcon = function (show) {
    [].slice.call(document.querySelectorAll('.auto-probe-reopen')).forEach(function (m) { m.remove(); });
    if (iconOff) { iconOff(); iconOff = null; }
    if (!show || !ap.tab || !document.body) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'auto-probe auto-probe-reopen';
    b.setAttribute('data-applitools-skip', '');
    b.title = 'show the element table again';
    b.setAttribute('aria-label', b.title);
    b.textContent = String.fromCharCode(9638);
    b.style.cssText = 'position:fixed;top:10px;right:10px;z-index:2147483647;box-sizing:border-box;width:30px;height:30px;' +
      'margin:0;padding:0;border:0;border-radius:6px;background:#232733;color:#fff;font:16px/30px sans-serif;' +
      'text-align:center;cursor:pointer;opacity:.85;box-shadow:0 2px 8px rgba(15,18,28,.35)';
    var types = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick', 'contextmenu', 'touchstart', 'touchend'];
    var trap = function (ev) {
      if ((ev.composedPath ? ev.composedPath() : [ev.target]).indexOf(b) === -1) return;
      // the press must not take the focus from the app's field (a blur would run its validation)
      if (ev.type === 'mousedown') ev.preventDefault();
      ev.stopImmediatePropagation();
      // the second click of a double click on Close table lands here: it must not reopen the table
      if (ev.type !== 'click' || ev.detail > 1) return;
      if (moved()) return;
      var t = ap.tab, hs = t.probe ? ap.hits : ap.res;
      legendBox('', '#ff00ff', t);
      if (hs) mark(hs.filter(function (e) { return e.isConnected; }));
    };
    var moved = function () {
      if (location.href === iconUrl) return false;
      reopenIcon(false);
      return true;
    };
    types.forEach(function (t) { window.addEventListener(t, trap, true); });
    // a hash change fires popstate too
    window.addEventListener('popstate', moved);
    iconUrl = location.href;
    iconOff = function () {
      types.forEach(function (t) { window.removeEventListener(t, trap, true); });
      window.removeEventListener('popstate', moved);
    };
    document.body.appendChild(b);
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
    sel = sel ? String(sel).trim() : (ap.cx.fam && ap.cx.fam.css || '');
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
    if (ap.cx.all.showDetails) legendBox(detail, '#ff00ff', ap.tab);
    // the js result goes into a Verify sentence: one line, no double quotes or braces, capped
    return safe('matches=' + rows.length + '; ' + (rows.length ? '' : 'probe ' + what) + rows.map(function (r) {
      return '#' + r.n + ' ' + r.tag + " '" + r.text + "' " + r.state + ' in ' + r.where + ' xpath ' + r.xpath;
    }).join(' | '), 400);
  };

  ap.clear_highlights = function () {
    ap.lit = null;
    return 'restored=' + reset(roots());
  };

  // what_was_clicked() lights one element at a time: the last one goes back to how the probe left it
  var unmarkClicked = function () {
    if (!ap.lit) return;
    unlight(ap.lit);
    if ((ap.hits || []).indexOf(ap.lit) !== -1) lightUp(ap.lit, '#ff00ff');
    ap.lit = null;
  };
  // what a blocked click hit, in words:  link "Edit" . A checkbox is named by its label, not by its value ("on")
  var hitName = function (e) {
    var tick = /^(checkbox|radio)$/.test(kind(e)) && e.labels && e.labels[0];
    return (tick && norm(tick.textContent) || nameOf(e) || norm(texts(e).slice(-1)[0])).slice(0, 40);
  };
  var hitText = function (e) {
    var name = hitName(e), role = e.getAttribute('role');
    return 'Blocked click: ' + (kind(e) === 'text' ? (role || e.tagName.toLowerCase()) : kind(e)) + (name ? ' ' + DQ + name + DQ : '');
  };
  var LATE = 'block was still on from an earlier step';
  // the label of a blocked click. Drawn on a canvas, not written as text: a step picks its target from the words on
  // the page, and a label with the words Edit link in it could be picked or verified. Never wider than max.
  var hitLabel = function (doc, text, late, max) {
    var c = doc.createElement('canvas'), g = c.getContext('2d'), font = 'bold 13px sans-serif';
    c.className = 'auto-probe auto-probe-label';
    c.setAttribute('aria-hidden', 'true');
    c.setAttribute('data-auto-probe-label', text + (late ? ' (' + LATE + ')' : ''));
    if (!g) return c;
    g.font = font;
    var lines = (late ? [text, '(' + LATE + ')'] : [text]).map(function (t) {
      var n = t.length, x = t;
      while (n > 1 && g.measureText(x).width > max - 12) x = t.slice(0, --n) + '...';
      return x;
    });
    var w = Math.min(max, Math.ceil(Math.max.apply(null, lines.map(function (t) { return g.measureText(t).width; }))) + 12), h = 2 + 18 * lines.length;
    // twice the size, so it stays sharp on a dense screen
    c.width = w * 2; c.height = h * 2;
    c.style.cssText = 'position:absolute;left:0;top:0;z-index:2147483647;pointer-events:none;margin:0;padding:0;border:0;max-width:none;' +
      'width:' + w + 'px;height:' + h + 'px';
    g.scale(2, 2);
    g.fillStyle = late ? '#b34700' : '#00702e'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff'; g.font = font; g.textBaseline = 'middle';
    lines.forEach(function (t, i) { g.fillText(t, 6, 11 + 18 * i); });
    return c;
  };
  // the page's own code is on the call stack (it has an address there; a test tool's script has none), or no stack is kept
  var byPage = function () { var s = String(new Error().stack); return s.indexOf('\n') < 0 || /\b(https?|file|blob|data|about|webpack[a-z-]*|[a-z-]+-extension):/.test(s); };
  // the top page and every same-origin frame
  var eachWindow = function (f) {
    roots().forEach(function (x) { if (x.root.nodeType === 9 && x.root.defaultView) f(x.root.defaultView); });
  };
  // follow(f): f(window) for each of them now, at the load of a frame, and every 50 ms for a frame that has no load yet
  // (f must bear a repeat). Returns the stop. window[i] costs no walk over the page, but has no frame inside a shadow root.
  var follow = function (f) {
    var each = function (w) {
      try { f(w); } catch (x) { return; /* another site's */ }
      for (var i = 0; i < w.length; i++) each(w[i]);
    };
    var now = function () { each(window); }, t = setInterval(now, 50);
    eachWindow(f);
    document.addEventListener('load', now, true);
    return function () { clearInterval(t); document.removeEventListener('load', now, true); };
  };
  // listen: fn on window w for these events, never twice. docs: the documents seen. A new frame can keep the window of
  // its empty first document; Chromium then holds on to the listener but no longer calls it (measured: a click 300 ms
  // later went through), so for a new document it is taken off and put on again
  var listen = function (w, types, fn, docs) {
    var fresh = !docs.has(w.document);
    docs.add(w.document);
    types.forEach(function (t) {
      if (fresh) w.removeEventListener(t, fn, true);
      w.addEventListener(t, fn, { capture: true, passive: false });
    });
  };
  // showClicked(e): a green box and the label over e, until the next real click, the next block_next_click() or
  // clear_highlights(). It writes nothing on the app's elements and watches nothing, so it cannot get into a loop with
  // an app that undoes or answers every change: all the app can see is one node added, and what moves is in that node's
  // shadow root. draw() puts it in place, and back when the app took it out: at the click and at every step's library
  // load, each time once at once and 8 times more in the 13 s after it. Nothing else calls it.
  var showClicked = function (e, all, late) {
    if (ap.shown) ap.shown.off();
    unmarkClicked();
    if (!all.highlightElements) return;
    var doc = e.ownerDocument, w = win(e), root = e.getRootNode(), html = doc.documentElement, path = xpath(e), url = location.href;
    // the text around it (its row): the same position and name can be another row's button after a redraw
    var around = function (x) {
      var own = norm(x.textContent);
      for (var a = x.parentElement; a; a = a.parentElement) { var t = norm(a.textContent); if (t !== own) return t; }
      return '';
    };
    var name = hitName(e), near = around(e), host = null, last = null, lost = 0, loads = 0, wait = 50, tm = null;
    // the node drawn in e's place: at the same path, else the only one, of that kind with that name and text around it
    var same = function (x) { return x && x.tagName === e.tagName && hitName(x) === name && around(x) === near; };
    var again = function () {
      var x = null;
      try { x = root.nodeType === 9 ? doc.evaluate(path, doc, null, 9, null).singleNodeValue : null; } catch (y) { /* not a plain path */ }
      if (same(x)) return x;
      var all = [].filter.call(root.querySelectorAll(e.tagName), same);
      return all.length === 1 ? all[0] : null;
    };
    // a modal dialog or an open popover is drawn over everything else: what must be seen on it goes inside it. Else
    // html, or body when the app took it out of html
    var findHost = function () {
      for (var a = e; a; a = a.parentElement || a.getRootNode().host) {
        try { if (a.matches(':is(:modal,:popover-open)')) return a; } catch (x) { break; }
      }
      return lost % 2 && doc.body || html;
    };
    var node = doc.createElement('div'), box = doc.createElement('div'), label = null;
    node.className = 'auto-probe auto-probe-shown';
    node.setAttribute('aria-hidden', 'true');
    node.style.cssText = 'all:initial!important;display:contents!important';
    box.className = 'auto-probe auto-probe-ghost';
    var LOOK = 'left:0;top:0;z-index:2147483647;pointer-events:none;box-sizing:border-box;border:3px solid #00c853;position:';
    node.attachShadow({ mode: 'open' }).appendChild(box);
    // its place, null when it is hidden or gone
    var rect = function () {
      var r = e.getBoundingClientRect();
      return r.width && r.height && win(e).getComputedStyle(e).visibility !== 'hidden' ? r : null;
    };
    // how many of the window's pixels one pixel of the box and label is: not 1 on a zoomed page or in a scaled dialog
    var kx = 1, ky = 1;
    // put x at a point of the window, whatever its place is counted from. Returns where it is; null, and x in the
    // host's corner, when it cannot be there (a turned dialog)
    var put = function (x, left, top) {
      x.style.position = box.style.position;
      x.style.left = x.style.top = '0px';
      var r = x.getBoundingClientRect();
      x.style.left = (left - r.left) / kx + 'px';
      x.style.top = (top - r.top) / ky + 'px';
      r = x.getBoundingClientRect();
      if (Math.abs(r.left - left) < 2 && Math.abs(r.top - top) < 2) return r;
      x.style.left = x.style.top = '0px';
      return null;
    };
    var draw = function () {
      var r = rect(), x = !e.isConnected && again();
      if (x) { e = x; r = rect(); }
      // another screen: nothing of the click is left on it. On the same address the box of an element that is hidden or
      // gone stays for one step, the checkpoint
      if (!r && (location.href !== url || loads > 1)) return gone();
      if (host && !(node.parentNode === host && host.isConnected)) lost++;
      if (e.isConnected || !host || !host.isConnected) host = findHost();
      if (node.parentNode !== host) host.appendChild(node);
      if (r) last = { left: r.left + w.scrollX, top: r.top + w.scrollY, width: r.width, height: r.height };
      // a box of 100 by 100 tells the scale; then it is made small, so it does not count in the size of the page
      var flat = host === html || host === doc.body;
      box.style.cssText = LOOK + (flat ? 'absolute' : 'fixed') + ';width:100px;height:100px';
      var m = box.getBoundingClientRect();
      kx = m.width / 100 || 1; ky = m.height / 100 || 1;
      box.style.width = box.style.height = '0px';
      // where both may be, in the window's coordinates: the page, or the dialog (it cuts off what sticks out)
      var h = host.getBoundingClientRect(), l = h.left + host.clientLeft * kx, t = h.top + host.clientTop * ky, p = doc.scrollingElement || html;
      var b = flat ? { l: 0, t: -w.scrollY, r: p.clientWidth, b: p.scrollHeight - w.scrollY } :
        { l: l, t: t, r: l + host.clientWidth * kx, b: t + host.clientHeight * ky };
      if (!label) node.shadowRoot.appendChild(label = hitLabel(doc, hitText(e), late, Math.max(20, (b.r - b.l) / kx)));
      // an element that never had a size gets the label only
      var a = last || { left: w.scrollX, top: w.scrollY, width: 0, height: 0 }, left = a.left - w.scrollX, top = a.top - w.scrollY;
      var bw = Math.min(a.width + 10, b.r - left + 5), bh = Math.min(a.height + 10, b.b - top + 5);
      box.style.width = bw / kx + 'px';
      box.style.height = bh / ky + 'px';
      // no box is better than one around another control
      var q = put(box, left - 5, top - 5);
      if (!last || !q || Math.abs(q.width - bw) > 2 || Math.abs(q.height - bh) > 2) box.style.display = 'none';
      // above the element, below it when there is no room, and always inside the page
      var s = label.getBoundingClientRect(), up = top - 7 - s.height, down = top + a.height + 7;
      put(label, Math.max(b.l, Math.min(left - 5, b.r - s.width)), up >= b.t ? up : Math.max(b.t, Math.min(down, b.b - s.height)));
    };
    var tick = function () {
      try { draw(); } catch (x) { return; /* the page went away */ }
      if (ap.shown === me && wait <= 6400) { tm = setTimeout(tick, wait); wait *= 2; }
    };
    var gone = function (ev) {
      // the app's own script click is not a step
      if (ev && ev.type === 'click' && !ev.isTrusted && byPage()) return;
      if (ap.dry && ap.dry.blink.stop) ap.dry.blink.stop();
      me.off(); unmarkClicked();
    };
    // click: Enter, Space and a script's click come with no press before them
    var ends = ['pointerdown', 'mousedown', 'touchstart', 'click'], wins = [], docs = new WeakSet();
    var me = ap.shown = { hit: e, off: function () {
      if (ap.shown === me) ap.shown = null;
      clearTimeout(tm);
      unfollow();
      wins.forEach(function (x) { try { ends.forEach(function (t) { x.removeEventListener(t, gone, true); }); } catch (y) { /* another site now */ } });
      node.remove();
    }, step: function () {
      loads++;
      clearTimeout(tm);
      wait = 50;
      tick();
    } };
    // the block's own listener comes first and stops a blocked event, so only a click that reaches the app gets here
    var unfollow = follow(function (x) {
      listen(x, ends, gone, docs);
      if (wins.indexOf(x) < 0) wins.push(x);
    });
    tick();
  };
  // dry-click: swallow the next real click in the top page and every same-origin frame, show what it hit (green, a
  // label, and a blink at click time) and stop blocking. Nothing has to be called after it: what_was_clicked() only
  // reads the name. The block stays on until it has caught one click: a Wait, a Verify, a screenshot, a JavaScript step
  // or a click step that found nothing does not use it up, for the library cannot tell them from a click step that is
  // run again, and a click that goes through is the worse mistake. A click caught later than in the step right after
  // block_next_click() says so (LATE): on the label, in the console and in the js result.
  // After the catch the block ends
  //   - at the next step's library load ("before each step"), so all else that step clicks is swallowed with it;
  //   - with the library loaded once: GAP ms after the last event of that click, or at once when another control is
  //     pressed (a double click's second half and the release of a right click belong to the click);
  //   - at once after a click by the library itself (click_element).
  // what_was_clicked() ends an unused one.
  // A page load takes the library away and the block with it: the page that goes leaves a NOTE in sessionStorage, and the
  // next library load on that site within two minutes puts the block back on. The note is there only between two pages, so
  // a tab the app opens (it starts with a copy of sessionStorage) does not get it.
  var GAP = 350, NOTE = '__ap_block';
  ap.block_next_click = function () {
    var was = ap.dry;
    if (was && !was.done) {
      if (!was.spent) { was.loads = 0; was.all = ap.cx.all; return 'armed'; }
      was.off();
    }
    // the last blocked click's highlight goes
    if (ap.shown) { ap.shown.off(); unmarkClicked(); }
    // the listener runs after this call settled: keep this call's wrapper keys (per call or overlay) for its flash.
    // loads counts the steps started (library loads) since arming; it stays 0 with the library loaded once
    var d = ap.dry = { hits: [], pts: [], wins: [], docs: new WeakSet(), lit: [], blink: {}, all: ap.cx.all, loads: 0, since: 0, spent: false, late: false, down: false, tm: null };
    legends(false);
    var types = ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'touchend', 'click', 'dblclick', 'contextmenu', 'auxclick'];
    var last = null;
    // the control of the caught click, or the one drawn in its place since
    var again = function (x) {
      var a = control(d.hits[d.hits.length - 1]), b = control(x);
      return a === b || (a && b && !a.isConnected && hitText(a) === hitText(b));
    };
    var stop = function (ev) {
      if (d.done) return;
      var hit = ev.composedPath ? ev.composedPath()[0] : ev.target;
      if (d.spent && !d.loads && ev.type === 'pointerdown' && !(last && ev.view === last.v && Math.abs(ev.clientX - last.x) < 6 && Math.abs(ev.clientY - last.y) < 6) &&
        !again(hit)) {
        // a press on another control is the next click: it is the app's
        d.off();
        return;
      }
      // cancel first: nothing below (a flash that throws) may let the swallowed click through
      if (ev.cancelable) ev.preventDefault();
      ev.stopImmediatePropagation();
      // on the library's own table: not the click the block waits for
      if (hit.closest && hit.closest('.auto-probe')) return;
      if (/down|touchstart/.test(ev.type)) d.down = true;
      if (/up|touchend/.test(ev.type)) d.down = false;
      // a disabled control gets no click event: the release over it is the click
      if (/click|contextmenu|touchend/.test(ev.type) || (ev.type === 'pointerup' && ev.isTrusted && hit.closest && hit.closest(':disabled'))) {
        d.hits.push(hit);
        // where the click was and whether the browser made it (a real pointer) or a script dispatched it
        d.pts.push({ x: ev.clientX, y: ev.clientY, v: ev.view, real: ev.isTrusted });
        // light, label and flash what it landed on now, without scrolling, once per element (a click fires several of these events)
        var c = control(hit);
        // the click step's click uses the block up: the browser's own, or a script's click on a checkbox or radio (the
        // engine clicks those so). An app's script click does not, nor any other script's: when in doubt, block.
        var counts = ev.isTrusted || (hit.matches && hit.matches('input[type=checkbox], input[type=radio]') && !byPage());
        if (counts && !d.spent && d.loads > 1) d.tell(c);
        if (c && d.lit.indexOf(c) < 0) {
          d.lit.push(c);
          try {
            if (d.blink.stop) d.blink.stop();
            showClicked(c, d.all, d.late);
            flash(c, true, d.all, d.blink);
          } catch (x) { /* no light or flash, the click stays swallowed */ }
        }
        if (counts) { last = d.pts[d.pts.length - 1]; d.spend(); }
      } else if (d.spent) d.spend();
    };
    // tell: the click came later than the step after block_next_click(). The next step's load returns ap.ret as its js result
    d.tell = function (c) {
      d.late = true;
      // one the app's script click lit before is labelled again
      d.lit = [];
      var t = (c ? hitText(c) : 'Blocked click') + ' (' + LATE + ')';
      try { console.warn(t); } catch (x) { /* no console */ }
      ap.ret = safe(t, 200) + '; ' + ap.ret;
    };
    // spend: caught. With no step loads to end it, the click is over once nothing more of it came for GAP ms and no button is held
    d.spend = function () {
      d.spent = true;
      clearTimeout(d.tm);
      if (d.loads) return;
      d.tm = setTimeout(function () { if (d.down) d.spend(); else d.off(); }, GAP);
    };
    var leave = function () {
      if (!d.spent) try { sessionStorage.setItem(NOTE, JSON.stringify({ at: Date.now(), loads: d.loads, all: d.all })); } catch (x) { /* no storage */ }
      // the page can come back as it was (Back)
      d.off();
    };
    d.attach = function (w) {
      if (w === window) w.addEventListener('pagehide', leave);
      listen(w, types, stop, d.docs);
      if (d.wins.indexOf(w) < 0) d.wins.push(w);
    };
    d.unfollow = follow(d.attach);
    d.off = function () {
      if (d.done) return;
      d.done = true;
      clearTimeout(d.tm);
      d.unfollow();
      window.removeEventListener('pagehide', leave);
      iconShown(true);
      d.wins.forEach(function (w) { try { types.forEach(function (t) { w.removeEventListener(t, stop, { capture: true }); }); } catch (x) { /* another site now */ } });
    };
    return 'armed ' + d.wins.length + ' window(s)';
  };
  // the note of the page before: the block goes on, with its options and its count of steps. A count of 0 stays 0: the
  // library may be loaded once, and then the block must end by itself
  var arm = ap.block_next_click, takeUp = function () {
    var n = null;
    try { n = JSON.parse(sessionStorage.getItem(NOTE)); sessionStorage.removeItem(NOTE); } catch (x) { /* no storage */ }
    if (!n || Date.now() - n.at > 120000 || (ap.dry && !ap.dry.done)) return;
    arm();
    ap.dry.all = n.all; ap.dry.loads = n.loads && n.loads + 1; ap.dry.since = Date.now();
  };
  // the library load of every step (the "before each step" init) calls this. A block that has caught its click ends here;
  // an unused one stays on and counts the step. A click step that is run again after its click was caught loads the
  // library like the next step does: the two look the same from here, so that rerun's click is real.
  // Two loads less than 100 ms apart are one step: a step that runs other steps (a shared flow) loads the library for
  // itself and at once for its first inner step.
  // The hover watch stops once the pointer reached a control after a step load.
  // The records stay, so what_was_clicked(), what_was_hovered() and check_candidate() still read them.
  ap._newStep = function () {
    takeUp();
    var d = ap.dry, h = ap.hov, now = Date.now();
    // pushState fires no event: a step on a new route removes the icon (see reopenIcon)
    if (iconOff && location.href !== iconUrl) reopenIcon(false);
    if (d) {
      if (!d.done) {
        if (d.spent) d.off();
        else { if (!d.loads || now - d.since >= 100) d.loads++; d.since = now; eachWindow(d.attach); }
      }
      // the blink is for a person who watches: a checkpoint in this step gets a still picture
      if (d.done && d.blink.stop) d.blink.stop();
    }
    if (ap.shown) ap.shown.step();
    if (h && !h.done) {
      if (h.at >= 1) h.stop(); else h.loads++;
    }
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
    if (color) lightUp(e, color);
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
      if (shown && ap.cx.all.showDetails) legendBox(ap.tabDetail, '#ff00ff', ap.tab);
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
    // this step's own blink replaces the one from click time
    if (d.blink.stop) d.blink.stop();
    // the table stays as block_next_click() left it (hidden): this step only flashes the element it landed on
    // one green at a time; the blocked click's own highlight stays, with its label
    var raw = d.hits[d.hits.length - 1], e = control(raw);
    var check = n ? landed(n, w, raw, d.pts[d.pts.length - 1]) : '';
    if (!e) return (ap.last = (check ? check + '; ' : '') + 'clicked=none; path=' + location.pathname);
    var boxed = ap.shown && ap.shown.hit === e;
    if (!boxed) { unmarkClicked(); ap.lit = e; }
    var out = describe(e, 'clicked', boxed ? '' : '#00c853', d.late ? LATE : '');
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
  // light up (blue) and flash the control the pointer settles on, and only that one (lib v30).
  var hoverTypes = ['pointerover', 'mouseover', 'pointermove', 'mousemove'];
  var short = function (e) { return e.tagName.toLowerCase() + ' ' + norm(texts(e).slice(-1)[0]).slice(0, 16); };
  ap.watch_hover = function () {
    if (ap.hov && !ap.hov.done) return 'watching';
    // as in block_next_click, the listener keeps this call's wrapper keys; loads and at as in block_next_click
    // (at: the step load count when the pointer last reached a new control, -1 before any)
    var h = ap.hov = { e: null, n: 0, trail: [], counts: Object(), wins: [], blink: {}, tm: null, all: ap.cx.all, loads: 0, at: -1 };
    legends(false);
    var on = function (ev) {
      h.counts[ev.type] = (h.counts[ev.type] || 0) + 1;
      var e = control(ev.composedPath ? ev.composedPath()[0] : ev.target);
      if (!e || e === h.e || e.closest('.auto-probe')) return;
      if (h.e) unlight(h.e);
      h.e = e;
      h.at = h.loads;
      h.n++;
      h.trail.push(short(e));
      // only the last control is outlined and blinks: a control the pointer moves off (a travel-through) loses its
      // outline and blink at once, and the one it settles on (still the hovered control 150 ms later) gets both,
      // without scrolling. One pending timer: a new target cancels it.
      if (h.blink.stop) h.blink.stop();
      clearTimeout(h.tm);
      h.tm = setTimeout(function () {
        h.tm = null;
        if (ap.hov !== h || h.e !== e) return;
        lightUp(e, '#2979ff', h.all);
        flash(e, true, h.all, h.blink);
      }, 150);
    };
    roots().forEach(function (x) {
      if (x.root.nodeType !== 9 || !x.root.defaultView) return;
      var w = x.root.defaultView;
      hoverTypes.forEach(function (t) { w.addEventListener(t, on, { capture: true, passive: true }); });
      h.wins.push(w);
    });
    // stop: the step after the hover (newStep) ends the watch; a pending settle still outlines and blinks its control
    h.stop = function () {
      h.done = true;
      iconShown(true);
      h.wins.forEach(function (w) { hoverTypes.forEach(function (t) { w.removeEventListener(t, on, { capture: true }); }); });
    };
    h.off = function () {
      clearTimeout(h.tm);
      h.tm = null;
      h.stop();
    };
    return 'watching ' + h.wins.length + ' window(s)';
  };

  // stop watching; name the last hovered element (it stays lit) plus which events fired and every target the light visited
  ap.what_was_hovered = function () {
    var h = ap.hov;
    if (!h) return 'hovered=not watching';
    h.off();
    ap.hov = null;
    // this step's own blink replaces the watch's
    if (h.blink.stop) h.blink.stop();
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
    if (ap.cx.all.showDetails) legendBox(detail, '#ff00ff', ap.tab);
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
    if (ap.cx.all.showDetails) legendBox(detail, win ? '#00c853' : '#ff1744');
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
  // press(e, how, px, py): fires on e itself at page point px,py (default: e's centre). No hit-test here: a caller
  // that wants the element under a point (act, given x,y) resolves it first and passes it in.
  var press = function (e, how, px, py) {
    var w = win(e), r = e.getBoundingClientRect(), t = e;
    if (px == null || py == null) { px = r.left + r.width / 2; py = r.top + r.height / 2; }
    var Ptr = w.PointerEvent || w.MouseEvent, M = w.MouseEvent;
    var fire = function (type, C, button, detail, bubbles) {
      t.dispatchEvent(new C(type, { bubbles: bubbles !== false, cancelable: true, composed: true, view: w, clientX: px, clientY: py,
        button: button, buttons: /down/.test(type) ? (button === 2 ? 2 : 1) : 0, detail: detail || 0 }));
    };
    var downup = function (button, detail) {
      fire('pointerdown', Ptr, button, detail); fire('mousedown', M, button, detail);
      fire('pointerup', Ptr, button, detail); fire('mouseup', M, button, detail);
    };
    if (how === 'hover') {
      fire('pointerover', Ptr, 0); fire('pointerenter', Ptr, 0, 0, false); fire('mouseover', M, 0); fire('mouseenter', M, 0, 0, false);
      fire('pointermove', Ptr, 0); fire('mousemove', M, 0);
    } else if (how === 'right_click') {
      downup(2, 1); fire('contextmenu', M, 2, 1);
    } else {
      downup(0, 1); fire('click', M, 0, 1);
      if (how === 'double_click') { downup(0, 2); fire('click', M, 0, 2); fire('dblclick', M, 0, 2); }
    }
    // a click by the library is a test's click: a block it ran into is used up
    var d = ap.dry, late = how !== 'hover' && d && !d.done && d.hits.length && d.loads > 1;
    if (late && !d.spent) d.tell(control(t));
    if (how !== 'hover' && d && !d.done && d.hits.length) d.off();
    if (how !== 'hover' && /^(input|textarea|select)$/i.test(t.tagName) && t.focus) t.focus();
    var verb = how === 'hover' ? 'hovered' : how === 'click' ? 'clicked' : how.replace('_', '-') + 'ed';
    return describe(t, verb, '#00c853', late ? LATE : '');
  };
  var act = function (how, q, n, x, y, sel) {
    sel = sel || (ap.cx.fam && ap.cx.fam.css || '');
    var finder = ap._replaced && ap._replaced.find_element ? ap._raw.find_element : ap.find_element;
    var found = finder.call(ap, q, sel), hits = ap.hits || [];
    n = n == null || n === '' ? 0 : Number(n);
    reset(roots());
    var closer = ap._replaced && ap._replaced.close_table ? ap._raw.close_table : ap.close_table;
    closer.call(ap);
    var done = function (out) { reset(roots()); return safe(out, 400); };
    var verb = how === 'hover' ? 'hovered' : how === 'click' ? 'clicked' : how.replace('_', '-') + 'ed';
    if (!hits.length) return done(verb + '=none; ' + found);
    if (!n && hits.length > 1) return done(verb + '=none; ' + hits.length + ' matches, pass a number 1-' + hits.length + ' as the second argument; ' + found);
    var e = hits[(n || 1) - 1];
    if (!e) return done(verb + '=none; no match #' + n + ', ' + hits.length + ' found');
    if (e.scrollIntoView) e.scrollIntoView({ block: 'center', inline: 'center' });
    var r = e.getBoundingClientRect(), at = x != null && x !== '' && y != null && y !== '';
    // no x,y: the match itself at its centre, no hit-test (a control over the centre must not take the event)
    var px = r.left + (at ? Number(x) : r.width / 2), py = r.top + (at ? Number(y) : r.height / 2), t = e;
    if (at) {
      // x,y given: the innermost element under that point, if it belongs to the match; else the match itself
      var under = e.getRootNode().elementFromPoint ? e.getRootNode().elementFromPoint(px, py) : null;
      if (under && e.contains(under)) t = under;
    }
    if (how === 'highlight') {
      var line = safe('match #' + (n || 1) + ' of ' + hits.length + (at ? ' at ' + Number(x) + ',' + Number(y) : '') + '; ' +
        describe(t, 'highlighted', '#ff00ff', ''), 400);
      if (flash(t)) return line;
      return new Promise(function (r) { setTimeout(function () { r(line); }, 2200); });
    }
    return done('match #' + (n || 1) + ' of ' + hits.length + (at ? ' at ' + Number(x) + ',' + Number(y) : '') + '; ' + press(t, how, px, py));
  };
  ap.click_element = function (q, n, x, y, sel) { return act('click', q, n, x, y, sel); };
  ap.right_click_element = function (q, n, x, y, sel) { return act('right_click', q, n, x, y, sel); };
  ap.double_click_element = function (q, n, x, y, sel) { return act('double_click', q, n, x, y, sel); };
  ap.hover_element = function (q, n, x, y, sel) { return act('hover', q, n, x, y, sel); };
  ap.highlight_element = function (q, n, x, y, sel) { return act('highlight', q, n, x, y, sel); };
  // close_table(): remove the table modal, so the steps after it click the app, not the modal
  ap.close_table = function () {
    var ms = document.querySelectorAll('.auto-probe-modal');
    [].slice.call(ms).forEach(function (m) { m.remove(); });
    // the table's outlines and numbers go with it (lib v30). A test's own close shows no reopen icon and removes one
    // left by a close by hand: it would cover the app's top-right corner (see reopenIcon)
    if (ms.length) unmarkAll();
    reopenIcon(false);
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

  // ---- options: pure
  // the checks of all rows, by their names
  var TOTAL = 'table_total_validate', ROWS = 'table_rows_validate', MATH = 'table_math_validate', COLUMN = 'table_column_validate', SORT = 'table_sort_validate', WHOLE = /total|rows|math|column|sort/;
  var OPT_GROUPS = {
    all: { highlightElements: { def: true, type: 'boolean' }, flashElements: { def: true, type: 'boolean' }, showDetails: { def: true, type: 'boolean' } },
    table: { lines: { def: '', type: 'string', cell: 1 }, ignore: { def: 'a,button', type: 'string', cell: 1 }, css: { def: '', type: 'string' }, cols: { def: null, type: 'array' }, totalCss: { def: '', type: 'string', only: /total/ }, within: { def: 0, type: 'number', only: /total|math/ }, part: { def: false, type: 'boolean', only: WHOLE }, decimal: { def: '', type: 'string', only: WHOLE }, date: { def: '', type: 'string', only: /rows|math|column|sort/ }, as: { def: '', type: 'string', only: /sort/ }, match: { def: 'exact', type: 'string', only: /rows/ }, gridTypeSearchOrder: { def: ['ROLETABLE', 'HTMLTABLE'], type: 'array' } },
    find: { css: { def: '', type: 'string' } },
    tree: { css: { def: '', type: 'string' } },
    wait: { css: { def: '', type: 'string' }, secs: { def: 20, type: 'number' } },
    links: { mark: { def: true, type: 'boolean' }, images: { def: true, type: 'boolean' }, skip: { def: '', type: 'patterns' }, skipSignOut: { def: true, type: 'boolean' }, external: { def: true, type: 'boolean' }, externalMax: { def: 50, type: 'number' }, externalTime: { def: 8000, type: 'number' }, skipActions: { def: true, type: 'boolean' }, timeout: { def: 5000, type: 'number' }, concurrency: { def: 6, type: 'number' } }
  };
  var OPT_FN = {};
  ['table_cell_get', 'table_cell_click', 'table_cell_validate', 'table_row_count', 'table_total_validate', 'table_rows_validate', 'table_math_validate', COLUMN, SORT].forEach(function (k) { OPT_FN[k] = 'table'; });
  ['find_element', 'click_element', 'right_click_element', 'double_click_element', 'hover_element', 'highlight_element'].forEach(function (k) { OPT_FN[k] = 'find'; });
  OPT_FN.open_tree_node = 'tree'; OPT_FN.wait_for_text = 'wait'; OPT_FN.link_checker = 'links';
  ['results_table', 'close_table', 'clear_highlights', 'block_next_click', 'what_was_clicked', 'wording_report', 'watch_hover', 'what_was_hovered', 'rescue_failed_step', 'readout_piece', 'check_candidate', 'best_wording', 'link_checker_clear'].forEach(function (k) { OPT_FN[k] = null; });
  var optType = function (v, d) {
    if (v === null) return true;
    if (d.type === 'array') return Array.isArray(v) || typeof v === 'string';
    if (d.type === 'patterns') return Array.isArray(v) || typeof v === 'string' || v instanceof RegExp;
    return typeof v === d.type;
  };
  var optResolve = function (fnName, perCall, site) {
    perCall = perCall && typeof perCall === 'object' && !Array.isArray(perCall) ? perCall : {};
    site = site && typeof site === 'object' ? site : {};
    var famName = OPT_FN[fnName], all = {}, fam = {}, ignored = [], k, d, v;
    Object.keys(OPT_GROUPS.all).forEach(function (x) { d = OPT_GROUPS.all[x]; v = site.all && site.all[x] !== undefined ? site.all[x] : d.def; all[x] = v; });
    if (famName) Object.keys(OPT_GROUPS[famName]).forEach(function (x) { d = OPT_GROUPS[famName][x]; v = site[famName] && site[famName][x] !== undefined ? site[famName][x] : d.def; fam[x] = v; });
    Object.keys(perCall).forEach(function (x) {
      d = OPT_GROUPS.all[x] || (famName && OPT_GROUPS[famName][x]);
      if (!d || (d.only && !d.only.test(fnName)) || (d.cell && WHOLE.test(fnName)) || !optType(perCall[x], d)) { ignored.push(x); return; }
      v = perCall[x];
      if (v === null) v = d.def;
      if (OPT_GROUPS.all[x]) all[x] = v; else fam[x] = v;
    });
    return { all: all, fam: fam, ignored: ignored };
  };
  var defaultCx = { all: { highlightElements: true, flashElements: true, showDetails: true }, fam: {} }, cxDepth = 0, cxBase;
  if (typeof ap !== 'undefined') ap.cx = defaultCx;
  // ---- end options

  ap.site = {};
  // _ext: the overlays that applied, each with its groups; _refused: why an overlay did not apply
  ap._ext = Object.create(null);
  ap._refused = Object.create(null);
  ap._replaced = Object.create(null);
  var extendOne = function (o) {
    if (!o || typeof o !== 'object') throw new Error('extend: overlay must be an object');
    if (o.name == null) throw new Error('extend: missing name');
    if (typeof o.name !== 'string' || !/^[a-z][a-z0-9]*$/.test(o.name)) throw new Error('extend: bad name ' + String(o.name).slice(0, 40));
    if (o.needs == null) throw new Error('extend ' + o.name + ': missing needs');
    if (!Number.isInteger(o.needs)) throw new Error('extend ' + o.name + ': needs must be an integer');
    if (o.needs > ap.v) throw new Error('needs v' + o.needs + ', library is v' + ap.v);
    var reserved = { name: 1, needs: 1, actions: 1, replaces: 1 }, keys = [], groups = {}, d, v, own = Object.prototype.hasOwnProperty;
    var replacements = o.replaces == null ? [] : Array.isArray(o.replaces) ? o.replaces.slice() : null;
    if (!replacements) throw new Error('extend ' + o.name + ': wrong type replaces');
    // an overlay name may not be a group name or the first word of a built-in (table, find, click, open, ...)
    if (own.call(OPT_GROUPS, o.name) || Object.keys(ap.builtins).some(function (k) { return k.split('_')[0] === o.name; })) throw new Error('extend: reserved overlay name ' + o.name);
    // a pre-v9 alias or a library property (v, ret, names, extensions, builtins, util, ...) is never an action;
    // an own property of ap that is neither a built-in nor an applied overlay's action is a library property
    var isReserved = function (name) {
      return own.call(OLD, name) || ['v', 'ret', 'names', 'taken', 'extend', 'extensions', 'util', 'builtins', 'site'].indexOf(name) >= 0 ||
        (own.call(ap, name) && ap.names.indexOf(name) < 0 && !Object.keys(ap._ext).some(function (n) { return ap._ext[n].actions.indexOf(name) >= 0; }));
    };
    replacements.forEach(function (name) { if (typeof name === 'string' && isReserved(name)) throw new Error('extend ' + o.name + ': reserved action ' + name); });
    if (replacements.some(function (x) { return typeof x !== 'string' || ap.names.indexOf(x) < 0; })) throw new Error('extend ' + o.name + ': replaces names a function that is not a built-in');
    Object.keys(o).forEach(function (g) {
      if (reserved[g]) return;
      if (!OPT_GROUPS[g]) throw new Error('extend ' + o.name + ': unknown group ' + g);
      if (!o[g] || typeof o[g] !== 'object' || Array.isArray(o[g])) throw new Error('extend ' + o.name + ': wrong type ' + g);
      groups[g] = {};
      Object.keys(o[g]).forEach(function (key) {
        d = OPT_GROUPS[g][key];
        if (!d) throw new Error('extend ' + o.name + ': unknown key ' + g + '.' + key);
        v = o[g][key];
        if (!optType(v, d) || v === null) throw new Error('extend ' + o.name + ': wrong type ' + g + '.' + key);
        groups[g][key] = v; keys.push(g + '.' + key);
      });
    });
    var actionNames = [];
    if (o.actions !== undefined) {
      if (!o.actions || typeof o.actions !== 'object' || Array.isArray(o.actions)) throw new Error('extend ' + o.name + ': wrong type actions');
      Object.keys(o.actions).forEach(function (name) {
        if (isReserved(name)) throw new Error('extend ' + o.name + ': reserved action ' + name);
        var replacement = replacements.indexOf(name) >= 0;
        if (ap.builtins[name] && !replacement) throw new Error('extend ' + o.name + ': built-in action ' + name + ' must be listed in replaces');
        if ((!replacement && (name.indexOf(o.name + '_') !== 0 || name.length === o.name.length + 1)) || typeof o.actions[name] !== 'function') throw new Error('extend ' + o.name + ': action ' + name + ' must start with ' + o.name + '_ and be a function');
        actionNames.push(name);
      });
    }
    replacements.forEach(function (name) { if (!o.actions || typeof o.actions[name] !== 'function') throw new Error('extend ' + o.name + ': built-in ' + name + ' must be listed in replaces with an action'); });
    Object.keys(ap._ext).forEach(function (n) {
      if (n === o.name) return;
      Object.keys(ap._ext[n].keys).forEach(function (key) { if (keys.indexOf(key) >= 0) throw new Error('extend ' + o.name + ': conflicts with ' + n + ' on ' + key); });
      ap._ext[n].replaces.forEach(function (r) { if (replacements.indexOf(r) >= 0) throw new Error('extend ' + o.name + ': conflicts with ' + n + ' on replaces ' + r); });
    });
    var prefixed = actionNames.filter(function (name) { return replacements.indexOf(name) < 0; });
    var entry = { obj: o, groups: groups, actions: actionNames, replaces: replacements, keys: keys.reduce(function (a, q) { a[q] = 1; return a; }, {}), line: 'ext ' + o.name + ' needs ' + o.needs + (keys.length ? ': ' + keys.join(', ') : '') + (prefixed.length ? '; actions ' + prefixed.join(', ') : '') + (replacements.length ? '; replaces ' + replacements.join(', ') : '') };
    // build the new site from scratch (a re-applied overlay drops the keys it no longer sets), then commit both
    var site = {}, add = function (e) {
      Object.keys(e.groups).forEach(function (g) { site[g] = site[g] || {}; Object.keys(e.groups[g]).forEach(function (q) { site[g][q] = e.groups[g][q]; }); });
    };
    Object.keys(ap._ext).forEach(function (n) { add(n === o.name ? entry : ap._ext[n]); });
    if (!ap._ext[o.name]) add(entry);
    // the pre-v9 aliases of a built-in point at whatever __ap.<built-in> is now
    var aliases = function (name) { Object.keys(OLD).forEach(function (k) { if (OLD[k] === name) ap[k] = ap[name]; }); };
    var untake = function (name) { var i = ap.taken.indexOf(name); if (i >= 0) ap.taken.splice(i, 1); return i >= 0; };
    var priorEntry = ap._ext[o.name];
    // take the prior call's actions out: a built-in gets its wrapped original back (its plain global already calls
    // __ap.<name>); a prefixed action goes, with its plain global unless the page owns that name
    if (priorEntry) priorEntry.actions.forEach(function (name) {
      if (ap.builtins[name]) { ap[name] = ap._wrapped[name]; aliases(name); return; }
      try { delete ap[name]; } catch (x) {}
      if (!untake(name)) try { if (window[name] && window[name].__ap_plain) delete window[name]; } catch (x) {}
    });
    ap._ext[o.name] = entry;
    if (priorEntry) priorEntry.replaces.forEach(function (name) { delete ap._replaced[name]; });
    replacements.forEach(function (name) { ap._replaced[name] = 1; });
    actionNames.forEach(function (name) {
      var fn = o.actions[name], wrapped = function () {
        var split = splitOpts(name, arguments), resolved = optResolve(name, split.perCall, ap.site || {}), outer = ap._actionContext, old = ap.cx;
        // an action called from another action inherits its wrapper keys, as a built-in does
        if (outer && outer.all) Object.keys(outer.all).forEach(function (x) { if (!own.call(split.perCall, x)) resolved.all[x] = outer.all[x]; });
        var mine = ap.cx = { all: resolved.all, fam: resolved.fam, of: OPT_FN[name], ignored: resolved.ignored }, note = resolved.ignored.length ? '; ignored: ' + resolved.ignored.join(', ') : '';
        ap._actionContext = mine;
        cxDepth++;
        var restore = function () { cxDepth--; ap.cx = old; ap._actionContext = outer; };
        var cut = function (s) { var room = 400 - note.length; return s.length > room ? s.slice(0, Math.max(0, room - 3)) + '...' : s; };
        var finish = function (x) { var s = safe(x, 400); if (note) s = cut(s) + note; restore(); return ap.ret = s; };
        // a throw carries the note too, so a typo that caused it is visible; with no note it goes on untouched
        var fail = function (e) {
          restore();
          if (!note) throw e;
          var m = ap.ret = cut(String(e && e.message || e)) + note;
          if (e instanceof Error) { try { Object.defineProperty(e, 'message', { value: m, configurable: true, writable: true }); } catch (x) { /* frozen */ } if (e.message === m) throw e; }
          throw new Error(m);
        };
        var out;
        try { out = fn.apply(ap, split.args); } catch (e) { return fail(e); }
        return out && typeof out.then === 'function' ? out.then(finish, fail) : finish(out);
      };
      ap[name] = wrapped;
      if (ap.builtins[name]) { aliases(name); return; }
      // a prefixed action gets a plain global under the ap.taken rule
      var plain = function () { return window.__ap[name].apply(window.__ap, arguments); }; plain.__ap_plain = true;
      try { if (window[name] === undefined || (window[name] && window[name].__ap_plain)) window[name] = plain; else ap.taken.push(name); } catch (x) { ap.taken.push(name); }
    });
    delete ap._refused[o.name];
    ap.site = site;
  };
  ap.extend = function (o) {
    try { extendOne(o); } catch (e) {
      // an overlay that never applied says why in extensions(name); one already applied keeps its settings
      if (o && typeof o.name === 'string' && !ap._ext[o.name]) ap._refused[o.name] = e.message || String(e);
      throw e;
    }
    return ap.ret;
  };
  ap.extensions = function (name) {
    if (name == null) throw new Error('extensions: pass an overlay name');
    var e = ap._ext[name];
    if (e) return e.line;
    if (ap._refused[name]) throw new Error(ap._refused[name]);
    throw new Error('extension ' + name + ': not loaded');
  };

  // the place of the options of a table action
  var TABLE_SLOT = { table_cell_get: 3, table_cell_click: 5, table_cell_validate: 5, table_row_count: 2, table_total_validate: 2, table_rows_validate: 2, table_math_validate: 2, table_column_validate: 3, table_sort_validate: 3 };
  var splitOpts = function (fnName, argv) {
    var args = [].slice.call(argv), perCall = {}, oi = -1;
    var i = args.length - 1;
    if (i >= 0 && args[i] && typeof args[i] === 'object' && !Array.isArray(args[i]) &&
        !(i === 0 && (fnName === 'table_cell_get' || fnName === 'table_cell_click' || fnName === 'table_cell_validate')) && !(i === 1 && fnName === COLUMN)) { oi = i; perCall = args[i]; }
    if (oi < 0) {
      var tableSlot = TABLE_SLOT[fnName];
      if (tableSlot !== undefined && args[tableSlot] && (typeof args[tableSlot] === 'object' || typeof args[tableSlot] === 'string')) {
        var inSlot = args[tableSlot], slotCall = {};
        if (typeof inSlot === 'string') { var eq = inSlot.indexOf('='); if (eq >= 0) slotCall[inSlot.slice(0, eq).trim().toLowerCase()] = inSlot.slice(eq + 1).trim(); }
        else Object.keys(inSlot).forEach(function (x) { slotCall[x] = inSlot[x]; });
        return { args: args, perCall: slotCall };
      }
      return { args: args, perCall: perCall };
    }
    args.splice(oi, 1);
    var slots = TABLE_SLOT;
    if (slots[fnName] !== undefined) {
      var slot = args[slots[fnName]], merged = {};
    if (typeof slot === 'string') { var p = slot.indexOf('='); if (p >= 0) merged[slot.slice(0, p).trim().toLowerCase()] = slot.slice(p + 1).trim(); }
      else if (slot && typeof slot === 'object') Object.keys(slot).forEach(function (k) { merged[k] = slot[k]; });
      Object.keys(perCall).forEach(function (k) { merged[k] = perCall[k]; });
      args[slots[fnName]] = Object.keys(merged).length ? merged : perCall;
      perCall = merged;
    }
    return { args: args, perCall: perCall };
  };

  // ---- table: pure (selector parsing and row/column matching, independent of the DOM)
  var tableSel = function (rowSelector) {
    var out = { index: null, keys: [], instance: 0 }, add = function (col, val) {
      col = norm(col);
      out.keys.push({ col: /^[0-9]+$/.test(col) ? Number(col) : col, val: norm(val) });
    };
    if (typeof rowSelector === 'number') { out.index = rowSelector; return out; }
    if (typeof rowSelector === 'string') {
      var eq = rowSelector.indexOf('=');
      if (eq >= 0) {
        var sk = norm(rowSelector.slice(0, eq)), sv = norm(rowSelector.slice(eq + 1));
        if (sk.toLowerCase() === 'index') out.index = Number(sv);
        else add(sk, sv);
      } else if (/^[0-9]+$/.test(norm(rowSelector))) out.index = Number(norm(rowSelector));
      return out;
    }
    if (rowSelector && typeof rowSelector === 'object') {
      Object.keys(rowSelector).forEach(function (k) {
        if (k.toLowerCase() === 'instance') out.instance = Number(rowSelector[k]) || 0;
        else if (k.toLowerCase() === 'index') out.index = Number(rowSelector[k]);
        else add(k, rowSelector[k]);
      });
    }
    return out;
  };
  var tableMatch = function (text, want, matchType) {
    var a = norm(text), b = norm(want), m = (matchType || 'exact').toLowerCase();
    if (m === 'startswith') return a.toLowerCase().indexOf(b.toLowerCase()) === 0;
    if (m === 'endswith') return a.toLowerCase().slice(-b.length) === b.toLowerCase();
    if (m === 'includes') return a.toLowerCase().indexOf(b.toLowerCase()) >= 0;
    if (m === 'regex') return new RegExp(b, 'i').test(a);
    return a.toLowerCase() === b.toLowerCase();
  };
  // a heading without its sort marks: arrows (with their place in the sort order), icon font signs, words for screen
  // readers. A bare asc or desc goes only after such a mark or word: Item Desc is a name
  var tablePlain = function (t) {
    var s = norm(norm(t).replace(/[\u02c4\u02c5\u2190-\u21ff\u2303\u2304\u25b2-\u25c5\u2b00-\u2bff\ue000-\uf8ff]\ufe0f?(\s*\d+$)?/g, ' \u25b2 '));
    return norm(s.replace(/(\s*(\u25b2|\b((un|not )?sort(ed|able)?( by| in)?|(asc|desc)ending))( (asc|desc)\b)?( order)?)+$/i, '').replace(/\u25b2/g, ' '));
  };
  // every column a name fits: the heading as it is written first, then the heading without its sort marks (headers.alt)
  var tableHits = function (headers, columnSelector) {
    if (typeof columnSelector === 'number') return columnSelector >= 0 && columnSelector < headers.length ? [columnSelector] : [];
    var want = norm(columnSelector).toLowerCase(), at = function (hs) {
      return headers.map(function (h, i) { return i; }).filter(function (i) { return norm(hs[i]).toLowerCase() === want; });
    }, raw = at(headers);
    return raw.length || !want ? raw : at(headers.alt || headers.map(tablePlain));
  };
  var tableCol = function (headers, columnSelector) { var hits = tableHits(headers, columnSelector); return hits.length ? hits[0] : -1; };
  var tableRow = function (rows, headers, sel, matchType, read) {
    var s = tableSel(sel);
    if (s.index !== null) return s.index >= 0 && s.index < rows.length ? s.index : -1;
    if (!s.keys.length) throw new Error('table row selector must name a column or provide an index');
    var fits = function (mt) {
      return rows.map(function (row, r) { return r; }).filter(function (r) {
        return s.keys.every(function (k) { var c = tableCol(headers, k.col); return c >= 0 && tableMatch(rows[r][c], k.val, mt); });
      });
    };
    // the row key is matched exactly first: matchType loosens it only when no row matches exactly, and a loose key
    // that fits several rows is refused unless an instance names one (Team must not bind to Team Leads)
    // Several rows that match exactly are refused the same way: the first one could be the wrong one.
    var m = (matchType || 'exact').toLowerCase(), hit = fits('exact');
    var named = sel && typeof sel === 'object' && Object.keys(sel).some(function (k) { return k.toLowerCase() === 'instance'; });
    var cut = function (t, max) { return t.length > max ? t.slice(0, max - 3) + '...' : t; };
    if (hit.length > 1 && !named) {
      // matching ignores case: a row with the key in its very letters is the one meant (Pen, not PEN)
      var letters = hit.filter(function (r) { return s.keys.every(function (k) { return norm(rows[r][tableCol(headers, k.col)]) === k.val; }); });
      if (letters.length === 1) hit = letters;
      // rows equal in every cell give the same answer when it is only read
      else if (read && hit.every(function (r) { return rows[r].join('\n') === rows[hit[0]].join('\n'); })) hit = [hit[0]];
    }
    if (hit.length > 1 && !named) {
      // both rows by number (from 0, as in the js result) and by their cells, cut so that the whole line fits in 190
      throw new Error(hit.length + ' rows match ' + cut(s.keys.map(function (k) { return k.col + '=' + k.val; }).join(', '), 40) + ' exactly: ' +
        hit.slice(0, 2).map(function (r) { return 'row ' + r + ' (' + cut(rows[r].filter(Boolean).join(', '), 30) + ')'; }).join(' and ') +
        (hit.length > 2 ? ' and more' : '') + '; add a column or an instance');
    }
    if (!hit.length && m !== 'exact') {
      hit = fits(m);
      if (hit.length > 1 && !named) throw new Error((hit.length + ' rows match ' + s.keys.map(function (k) { return k.col + '=' + k.val; }).join(', ') +
        ' with ' + m + '; name the row exactly or add an instance').slice(0, 190));
    }
    return s.instance >= 0 && s.instance < hit.length ? hit[s.instance] : -1;
  };
  // nothing, a dash or N/A. A zero in accounting style, a dash after the currency sign, counts as a blank too
  var tableDash = function (t) { return norm(t).replace(/[\u2212\u2013\u2014]/g, '-'); };
  var tableBlank = function (t) { return /^([$\u00a3-\u00a5\u20a0-\u20cf] ?-+|-*|n\/a)$/i.test(tableDash(t)); };
  // The numbers in texts of one kind, such as a column; null for a blank. All texts together settle the decimal sign and the
  // currency. dec: the decimal sign, when the step gives it. bad(i, why) must throw. The answer is a list of
  // {n, unit, text, shape}: n is a BigInt that counts in the smallest decimal (cents), so that sums are exact
  var tableNums = function (texts, dec, bad) {
    // s as plain digits with a point, when d is its decimal sign; else false
    var read = function (s, d) {
      if (d === ',') s = s.replace(/[.,]/g, function (c) { return c === d ? '.' : d; });
      return /^(?=.*\d)(\d+|[1-9]\d?\d?([, '\u2019])\d\d\d(\2\d\d\d)*|)(\.\d+)?$/.test(s) && s.replace(/[^\d.]/g, '');
    };
    var unit = '', max = 0, mark = '';
    var all = texts.map(function (t, i) {
      var digits = '', rest = tableDash(t);
      if (tableBlank(t)) return null;
      // a plus before the number says nothing, unless there is another sign
      rest = rest.replace(/^([^\d.,()+-]*)\+(?=[^()+-]*\d[^()+-]*$)/, '$1');
      var around = rest.replace(/[\d.,](.*\d)?/, function (z) { digits = z; return ''; });
      var x = { digits: digits, shape: rest.replace(/[-()]/g, ''), unit: around.replace(/[-() ]/g, ''), minus: around.replace(/[^-()]/g, '') };
      x.point = read(digits, '.'); x.comma = read(digits, ',');
      // a unit is a currency sign, three capitals, both ($5 USD) or %. A short form such as 1.2M or 3 MIO is not the exact
      // value, and NEG turns the sign round
      var odd = !/^([A-Z]{0,3}[$\u00a3-\u00a5\u20a0-\u20cf]|[$\u00a3-\u00a5\u20a0-\u20cf]?(?!MIO|MIL|MLN|BIO|BIL|BLN|MRD|TRN|TSD|NEG)[A-Z][A-Z][A-Z]|kr|z\u0142|%)?$/.test(x.unit);
      if (!(x.point || x.comma) || !/^(-?|\(\))$/.test(x.minus) || odd) bad(i, 'is not a number' + (odd && /\d/.test(digits) ? ", because of '" + x.unit.replace(/^[$\u00a3-\u00a5\u20a0-\u20cf]/, '').slice(0, 20) + "'" : ''));
      mark = mark || (!x.comma ? '.' : !x.point ? ',' : '');
      unit = unit || x.unit;
      return x;
    });
    dec = dec || mark;
    // $2,397: with a $ or a pound sign before the amount, a comma is for thousands, unless an amount in the column has another
    // separator. After it (2,397 $) it says nothing: there the comma can stand before the decimals
    if (!dec && /^[$\u00a3]$/.test(unit) && all.some(function (x) { return x && /^ ?[$\u00a3]/.test(x.shape) && /,/.test(x.digits); }) && !all.some(function (x) { return x && /[^\d,]/.test(x.digits); })) dec = '.';
    all.forEach(function (x, i) {
      if (!x) return;
      if (x.unit !== unit && (x.unit || unit === '%')) bad(i, 'is mixed with ' + unit);
      var plain = dec ? read(x.digits, dec) : x.point === x.comma && x.point;
      if (!plain) bad(i, dec ? "does not fit the decimal sign '" + dec + "'" : 'is unclear', dec ? '' : "; add {decimal: '.'} or {decimal: ','}");
      x.parts = plain.split('.').concat('');
      max = Math.max(max, x.parts[1].length);
    });
    all.forEach(function (x) { if (x) x.n = BigInt((x.minus && '-') + x.parts[0] + x.parts[1].padEnd(max, '0')); });
    all.max = max;
    all.dec = dec || '';
    // the number n, written the way x is
    all.write = function (n, x) {
      var s = String(n).replace('-', '').padStart(max + 1, '0'), at = s.length - max;
      var digits = s.slice(0, at).replace(/\B(?=(\d\d\d)+$)/g, dec === ',' ? '.' : ',') + (max ? dec + s.slice(at) : '');
      return (n < 0 ? '-' : '') + x.shape.replace(x.digits, function () { return digits; });
    };
    return all;
  };
  // why a text alone is not a number, or '' (a blank, or 1.234, which the column must settle). dec: the decimal sign it proves by
  // itself; $1,234 proves none. INV-7, INV7 and 007 are codes: as numbers, INV-8 would be less
  // than INV-7. So a currency in letters needs a space: USD 100
  var tableNum = function (t) {
    var out = { why: /[a-z]-?\d|^\D*0\d/i.test(tableDash(t)) ? 'is not a number' : '', dec: '' };
    try { out.dec = tableNums([t], '', function (i, why) { if (/^is not/.test(why)) out.why = why; throw 0; }).dec; } catch (e) { /* why says it */ }
    if (/^[^.]*,\d\d\d\D*$/.test(t)) out.dec = '';
    return out;
  };
  // The dates in texts of one kind, such as a column: a list of objects whose n is a number (20261227) that can be compared. A text
  // that is no date gives nothing, after bad(i, why, hint). All texts together settle whether 03/04/2026 starts with the day.
  // form: the order, when the step gives it; all.dec is the one used. A time after the date is left out, with its zone. The zones are
  // listed, because 10:30 sent is no time
  var tableDates = function (texts, form, bad) {
    var all = texts.map(function (t) {
      var s = norm(t).toLowerCase().replace(/[ ,at]+\d\d?:\d\d[\d:.]*( ?([ap]\.?m\.?|z|utc|msk|([abceh-kmp]|a[cekw]|nz)[sd]t|([cemp]|[ce]es?|gm|hk|sg)t|[+-]\d[\d:]*(?!-)))*$/, '').replace(/^([a-z]+\.?) (\d\d?),? (\d+)$/, '$2 $1 $3'), m = /^(\d\d\d\d)([-/.])(\d\d?)\2(\d\d?)$/.exec(s);
      if (m) return [m[1], m[3], m[4]];
      m = /^(\d\d?)([-/. ])([a-z][a-z][a-z]+|\d\d?)\.?\2(\d\d\d\d)$/.exec(s);
      if (!m || m[3] > 0) return m && [m[4], m[1], m[3], 1];
      var at = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[3].slice(0, 3));
      return at % 3 ? null : [m[4], at / 3 + 1, m[1]];
    });
    all.some(function (x) { return form || (x && x[3] && (form = x[1] > 12 ? 'DD/MM/YYYY' : x[2] > 12 ? 'MM/DD/YYYY' : '')); });
    var out = all.map(function (x, i) {
      if (!x) return bad(i, 'is not a date');
      var either = x[3], m = +x[1], d = +x[2];
      if (either && !form && m !== d) return bad(i, 'can be read two ways', "; add {date: 'DD/MM/YYYY'} or {date: 'MM/DD/YYYY'}");
      if (either && /^d/i.test(form)) { m = d; d = +x[1]; }
      if (m < 1 || m > 12 || d < 1 || d > (Date.UTC(x[0], m) - Date.UTC(x[0], m - 1)) / 864e5) return bad(i, 'is not a real date' + (either && form ? ' as ' + form : ''));
      return { n: x[0] * 10000 + m * 100 + d };
    });
    out.dec = form;
    return out;
  };
  // what all texts of a column settle: the order of its dates (order: the one the step gives), or for numbers its decimal sign.
  // norm stands for a function that does nothing
  var tableDec = function (texts, dates, order, nums) {
    var dec = dates ? tableDates(texts, order, norm).dec : ap.cx.fam.decimal;
    if (nums) texts.some(function (t) { return dec || (dec = tableNum(t).dec); });
    return dec;
  };
  // a rule: 'Status=Open|Paid', or ['Status', '=', 'a=b', 'c|d'], whose texts can hold any sign. null when it is not clear
  var tableRule = function (r) {
    var m = r;
    if (Array.isArray(r)) m = [0, r[0], r[1], r.slice(2)];
    else if ((m = /^([^=<>]*?)(!=|[<>]=?|=)([^=<>]+)$/.exec(r))) { m[1] = /^\s*\d+\s*$/.test(m[1]) ? +m[1] : norm(m[1]); m[3] = m[3].split('|'); }
    var vals = m ? m[3].map(function (v) { return norm(String(v)); }) : [];
    return vals.length && vals.every(Boolean) && /^(!?=|[<>]=?)$/.test(m[2]) && (m[1] || m[1] === 0) ? { col: m[1], op: m[2], vals: vals } : null;
  };
  // a sum: 'Qty * Price = Amount' as a list of {op, col, num}, the result last, with op =. Square brackets hold a heading with a sign
  // in it or a column number: [Sub-total], [3]. A number without them is a plain number (num). null when it is not clear
  var tableSum = function (s) {
    var parts = (String(s).match(/(\[[^\]]*]|[^-+*\/=[])+|[^]/g) || []).map(norm), out = [], last = parts.length - 1;
    var ok = last > 1 && last % 2 === 0 && parts.every(function (p, i) {
      if (i % 2) return i === last - 1 ? p === '=' : /^[-+*\/]$/.test(p);
      var t = { op: i ? parts[i - 1] : '+' }, m = /^\[ ?(.*?) ?]$/.exec(p);
      if (!m && /^\d+(\.\d+)? ?%?$/.test(p)) t.num = p; else t.col = m ? (/^\d+$/.test(m[1]) ? +m[1] : m[1]) : p;
      out.push(t);
      // a half bracket belongs to a sum in brackets
      return t.num ? i < last && !(t.op === '/' && !parseFloat(p)) : t.col !== '' && (m || (!/^[-+*\/=[]$/.test(p) && p.split('(').length === p.split(')').length));
    });
    return ok && out.some(function (t) { return !t.num && t.op !== '='; }) ? out : null;
  };
  // ---- end table

  var tableOpts = function () {
    // gridTypeSearchOrder is accepted and ignored: tables are searched in document order
    var f = ap.cx.fam || {}, cols = f.cols ? (Array.isArray(f.cols) ? f.cols : String(f.cols).split(',').map(function (x) { return norm(x); })) : [], out = { css: f.css || '', cols: cols, highlight: ap.cx.all.highlightElements !== false, ignore: f.ignore || 'a,button', lines: f.lines || '' };
    return out;
  };
  // ---- the table reader. tableRead gives one shape for every kind of table: headers, and rows whose cells sit under their
  // heading, so a merged cell is in every place it covers. It throws when it can't tell which cell belongs where.
  var ANYGRID = '[role=grid],[role=table],[role=treegrid]', TABLES = 'table,' + ANYGRID, TCELL = 'td,th,[role=gridcell],[role=cell],[role=columnheader],[role=rowheader]';
  var list = function (a) { return [].slice.call(a); }, inAll = function (e) { return [e].concat(list(e.querySelectorAll('*'))); };
  var num = function (e, attr) { var v = e.getAttribute(attr); return v === null || v === '' ? NaN : Number(v); };
  // the grid a row belongs to. A plain table that only lays out a grid (heading and rows apart) is not a table of its own
  var tableOwner = function (e) {
    var g = e.parentElement.closest(TABLES), up;
    while (g && !g.matches(ANYGRID) && (up = g.parentElement && g.parentElement.closest(TABLES + ',' + TCELL)) && up.matches(ANYGRID)) g = up;
    return g;
  };
  // the cells of plain table rows by column: a cell with rowspan or colspan is in every place it covers
  var tablePlaces = function (trs) {
    var g = trs.map(function () { return []; });
    trs.forEach(function (tr, r) {
      var c = 0;
      list(tr.cells).forEach(function (cell) {
        while (g[r][c]) c++;
        for (var i = r; i < Math.min(trs.length, r + (cell.rowSpan || trs.length)); i++) for (var j = c; j < c + cell.colSpan; j++) g[i][j] = g[i][j] || cell;
        c += cell.colSpan;
      });
    });
    return g;
  };
  var tableHtml = function (t) {
    var head = t.tHead ? list(t.tHead.rows) : [], rows = [], foot = [], notes = [], hrow = null, top = null;
    var add = function (trs, out) { tablePlaces(trs).forEach(function (cells, i) { out.push({ el: trs[i], els: [trs[i]], cells: cells, at: num(trs[i], 'aria-rowindex') }); }); };
    // one cell across the whole table, or one tall blank cell, is a note or filler, not data
    var wide = function (r) {
      var c = r.el.cells, w = (top && top.length) || 2;
      return c.length === 1 && r.cells[0] === c[0] && w > 1 && (c[0].colSpan > 1 ? r.cells.length >= w : !ownText(c[0]) && r.el.getBoundingClientRect().height > 60);
    };
    list(t.tBodies).forEach(function (b) { add(list(b.rows), rows); });
    if (t.tFoot) add(list(t.tFoot.rows), foot);
    // headings: the last thead row, and above a blank cell there the heading of that one column. Without a thead the leading
    // rows of th are the thead; else the first body row
    if (!head.length) {
      for (var k = 0; k < rows.length && list(rows[k].el.cells).every(function (c) { return c.tagName === 'TH'; });) k++;
      if (k < rows.length) head = rows.slice(0, k).map(function (r) { return r.el; });
    }
    if (head.length) {
      var g = tablePlaces(head);
      top = g[g.length - 1].map(function (c, i) {
        for (var r = g.length - 1; r >= 0; r--) if (g[r][i] && g[r][i].colSpan === 1 && ownText(g[r][i])) return g[r][i];
        return c;
      });
    } else {
      hrow = rows.filter(function (r) { return !wide(r); })[0];
      top = hrow ? hrow.cells : [];
    }
    var all = rows.filter(function (r) { return r !== hrow && head.indexOf(r.el) < 0 && !r.el.querySelector(':scope > [role=columnheader]'); });
    return { top: top, h: head.length || (hrow ? 1 : 0), hel: head.length ? head : hrow ? [hrow.el] : [], all: all.filter(function (r) { return !wide(r); }), foot: foot, footIn: foot.length, notes: all.filter(wide) };
  };
  var SPLIT = 'its rows are split and have no row and column numbers';
  // text of its own, not only in the elements inside it
  var hasText = function (e) { return list(e.childNodes).some(function (k) { return k.nodeType === 3 && norm(k.data); }); };
  var tableAria = function (t) {
    var groups = [], keys = {}, err = null, bad = function (why) { err = err || new Error('cannot read this grid: ' + why); };
    list(t.querySelectorAll('[role=row],tr')).forEach(function (r) {
      // a row of a plain table inside a row is part of what that row holds
      if (tableOwner(r) !== t || (r.tagName === 'TR' && r.parentElement.closest('[role=row]') && !r.querySelector('[role]') && !r.matches('[role]'))) return;
      var cells = list(r.querySelectorAll(TCELL)).filter(function (c) { return c.parentElement.closest('tr,[role=row],' + TCELL) === r; });
      var at = num(r, 'aria-rowindex'), ri = r.getAttribute('row-index') || '', key = ri || at ? ri + '/' + at : '', cols = cells.map(function (c) { return num(c, 'aria-colindex'); });
      // pinned columns: one row is drawn as several, with the same row number and other columns
      // (a cell without a column number, NaN, is never found, so its row is not joined)
      var same = key ? keys[key] = keys[key] || [] : [], to = same.filter(function (g) { return !g.cols.concat(cols).some(function (c, i, a) { return a.indexOf(c) < i; }); })[0];
      if (to) { to.els.push(r); to.list = to.list.concat(cells); to.cols = to.cols.concat(cols); return; }
      to = { el: r, els: [r], list: cells, cols: cols, at: at, key: key, pin: /^[tb]-/.test(ri), foot: r.closest('tfoot'), top: !!r.closest('.ag-header,thead') || cells.some(function (c) { return c.matches('[role=columnheader]'); }) };
      groups.push(to); same.push(to);
    });
    var body = groups.filter(function (g) { return !g.top; }), head = groups.filter(function (g) { return g.top; });
    // rows side by side that are not joined by now: halves of one row, or different rows, and nothing says which. Two rows
    // with the same number at the same height are one row drawn twice
    groups.filter(function (g) { return g.list.length; }).map(function (g) { return { k: g.key, r: g.el.getBoundingClientRect() }; }).sort(function (a, b) { return a.r.top - b.r.top; }).some(function (a, i, all) {
      for (var b; (b = all[++i]) && b.r.top < a.r.top + a.r.height / 2;) if ((!a.k || !b.k || a.k === b.k) && (b.r.left >= a.r.right - 1 || b.r.right <= a.r.left + 1 || (a.k && a.r.top === b.r.top))) { bad(SPLIT); return true; }
    });
    // no rows, but something that can be rows: cells, text, a line with one text per heading, a shadow root, a filled slot
    var many = head.length && head[head.length - 1].list.length;
    // two parts at the same height; without level also side by side
    var beside = function (a, b, level) { a = a.getBoundingClientRect(); b = b.getBoundingClientRect(); return a.top < b.bottom && b.top < a.bottom && (level || a.right <= b.left + 1 || b.right <= a.left + 1); };
    var isNo = /^(no|nothing) \w/i;
    var rest = body.length ? [] : inAll(t).filter(function (e) { return !e.closest('[role=row],tr,caption'); });
    // an empty grid that holds its pager: a message with nothing beside it, and all other text level with two buttons that are off
    var off = t.querySelector('button:disabled+button:disabled'), paged = off && rest.some(function (e) {
      return isNo.test(ownText(e)) && rest.every(function (o) { return o === e || !shown(o) || (!beside(o, e) && (!hasText(o) || beside(o, off, 1))); });
    });
    if (rest.some(function (e) {
      if (e.shadowRoot || (e.assignedNodes && e.assignedNodes().length)) return true;
      // a message such as No rows, with its parts below each other, is not a row, nor is a toolbar above the headings
      if (isNo.test(inAll(e).filter(function (d) { return !d.children.length && ownText(d); }).map(ownText)[0]) && !list(e.children).filter(ownText).some(function (c, i, a) { return i && beside(a[i - 1], c); })) return false;
      return (many ? !paged && many > 1 && e.children.length >= many && !e.querySelector('[role=row]') && list(e.children).filter(ownText).length > 1 && head[0].el.compareDocumentPosition(e) & 4 : e !== t ? e.matches(TCELL) : t.tagName !== 'TABLE' && ownText(t));
    })) bad('it has cells but no rows');
    // headings: the last row of column headers above the data that is not a row of filters; else the first row
    var names = head.filter(function (g) {
      return (!body.length || g.el.compareDocumentPosition(body[0].el) & 4) && !/filterrow/i.test(g.el.className) && g.list.some(function (c) { return c.matches('[role=columnheader],th'); });
    }).pop(), first = names || body.shift();
    var spans = function (c) { return num(c, 'aria-rowspan') > 1 || num(c, 'aria-colspan') > 1 || c.rowSpan > 1 || c.colSpan > 1; };
    var loose = function (g) { return g.cols.some(isNaN); }, sorted = first && !loose(first) ? first.cols.slice().sort(function (a, b) { return a - b; }) : null;
    [first].concat(body).forEach(function (g) {
      if (!g) return;
      if (g.list.some(spans) || (g !== first && loose(g) && head.length > 1 && (g.list.length !== first.list.length || head.some(function (h) { return h.list.some(spans); })))) err = err || new Error('table does not support rowspan or colspan; use a table without spanning cells');
      if (!g.key && sorted && g.list.length && !loose(g) && !g.cols.some(function (c) { return first.cols.indexOf(c) >= 0; })) bad(SPLIT);
      g.cells = [];
      g.list.forEach(function (c, i) { var at = sorted && !loose(g) ? sorted.indexOf(g.cols[i]) : i; if (at >= 0) g.cells[at] = c; });
    });
    var all = body.filter(function (g) { return !g.pin && !g.foot; });
    // numbers that start again in each group give no order
    if (all.every(function (g) { return g.at && keys[g.key].length < 2; })) all.sort(function (a, b) { return a.at - b.at; });
    return { err: err, top: first ? first.cells : [], h: head.length || (first ? 1 : 0), hel: head.length ? head.reduce(function (a, g) { return a.concat(g.els); }, []) : first ? first.els : [], all: all, foot: body.filter(function (g) { return g.pin || g.foot; }), footIn: body.filter(function (g) { return g.foot; }).length, notes: [] };
  };
  // why x can't be the whole table: 'only 2 of 57 rows here', or '' when no sign says that rows are missing
  var tablePart = function (t, x) {
    var n = x.all.length, rc = num(t, 'aria-rowcount'), at = x.all.map(function (r) { return r.at; }).filter(Boolean).sort(function (a, b) { return a - b; });
    // a heading without a number is not always counted: then the first data row is number 1
    var h = at.length && at[0] <= x.h && !x.hel.some(function (e) { return num(e, 'aria-rowindex'); }) ? at[0] - 1 : x.h;
    if (rc - h - x.footIn > n) return 'only ' + n + ' of ' + (rc - h - x.footIn) + ' rows here';
    var some = 'only part of the rows here (' + n + ')', tall = function (e) { return e.getBoundingClientRect().height; };
    if (rc < 0 || (at.length && at[0] > h + 1) || at.some(function (v, i) { return i && v - at[i - 1] > 1; })) return some;
    if (x.notes.some(function (r) { var s = ownText(r.el); return s ? /\b(load|show|view|see)\b.*\bmore\b/i.test(s) : tall(r.el) > 60; })) return some;
    if (!x.rows.length) return '';
    // blank space above or below the rows, in the area that scrolls them: rows that are not drawn
    var w = win(t), doc = t.ownerDocument, sc = x.rows[0].el.parentElement;
    while (sc && sc !== doc.body && sc !== doc.documentElement && !(sc.scrollHeight > sc.clientHeight + 1 && /auto|scroll|overlay/.test(w.getComputedStyle(sc).overflowY))) sc = sc.parentElement;
    var page = !sc || sc === doc.body || sc === doc.documentElement, inside = !page && t.contains(sc), box = (page ? t : sc).getBoundingClientRect(), css = function (e, side) { return parseFloat(w.getComputedStyle(e)['padding' + side]) || 0; };
    var from = page ? box.top : box.top + sc.clientTop - sc.scrollTop + css(sc, 'Top'), to = page ? box.bottom : from - css(sc, 'Top') + sc.scrollHeight - css(sc, 'Bottom');
    // an area around the table can hold blank space of its own: only what the table and its wrappers take up counts there
    if (!page && !inside) {
      from = Infinity; to = -Infinity;
      for (var a = x.rows[0].el.parentElement; a !== sc; a = a.parentElement) { var q = a.getBoundingClientRect(); from = Math.min(from, q.top + css(a, 'Top')); to = Math.max(to, q.bottom - css(a, 'Bottom')); }
    }
    var rects = x.rows.map(function (r) { return r.el.getBoundingClientRect(); }), high = Math.min.apply(null, rects.map(function (r) { return r.top; })), low = Math.max.apply(null, rects.map(function (r) { return r.bottom; }));
    var least = page ? w.innerHeight : Math.max(60, 1.5 * (rects.reduce(function (a, r) { return a + r.height; }, 0) / rects.length)), ours = x.hel.concat(x.foot.map(function (r) { return r.el; }));
    var blank = function (a, b) {
      if (b - a <= least) return false;
      var used = 0;
      return !list((page ? t : sc).querySelectorAll('*')).some(function (e) {
        var r = e.getBoundingClientRect();
        if (!r.height || r.bottom <= a + 1 || r.top >= b - 1) return false;
        if (ours.indexOf(e) >= 0) { used += r.height; return b - a - used <= least; }
        return !ours.some(function (o) { return o.contains(e); }) && (/^(img|svg|canvas|video|input|button|select|textarea|iframe)$/i.test(e.tagName) || hasText(e));
      });
    };
    // a grid that draws only what is in view fills the view: blank space in view is the page's own
    var mid = box.top + box.height / 2, fills = page || inside;
    return ((fills || high < mid) && blank(from, high)) || ((fills || low >= box.top + sc.clientHeight - 1) && blank(low, to)) ? some : '';
  };
  // a cell that only says that it is loading
  var WAITS = /^(loading|please wait)[.\u2026\s]*$/i;
  var tableRead = function (t) {
    var x = t.tagName === 'TABLE' && t.rows.length ? tableHtml(t) : tableAria(t), heads = [];
    for (var i = 0; i < x.top.length; i++) heads.push(x.top[i] ? ownText(x.top[i]) : '');
    // the heading without the text of its icons (an icon font writes its icon as a word)
    heads.alt = heads.map(function (h, k) {
      var icons = 'svg,i,[aria-hidden=true],[class*=icon]';
      if (h && x.top[k]) list(x.top[k].querySelectorAll(icons)).forEach(function (e) {
        var s = ownText(e), p = s ? h.lastIndexOf(s) : -1;
        if (p >= 0 && norm(h) !== s && !e.parentElement.closest(icons)) h = h.slice(0, p) + ' \u25b2 ' + h.slice(p + s.length);
      });
      return tablePlain(h);
    });
    heads.merged = x.h > 1 || x.top.some(function (c) { return c && c.colSpan > 1; });
    var drawn = function (r) { return r.els.some(shown) || (!r.el.getClientRects().length && r.cells.some(function (c) { return r.el.contains(c) && shown(c); })); };
    x.rows = x.all.filter(drawn); x.foot = x.foot.filter(drawn);
    x.notes = x.notes.filter(drawn);
    var f = { t: t, err: x.err, headers: heads, n: x.rows.length, rows: x.rows.concat(x.foot).map(function (r) { return r.cells; }), part: tablePart(t, x) };
    // blank rows and rows that are still loading don't prove how many rows there are
    var wait = f.part && x.rows.filter(function (r) {
      var s = r.cells.map(ownText);
      return !r.els.map(ownText).join('') || s.some(function (c) { return WAITS.test(c); }) || r.el.closest('[aria-busy=true]') || r.el.querySelector('[class*=keleton]');
    }).length;
    f.sure = f.n - wait;
    if (wait) f.part += ', ' + wait + ' of them blank or loading';
    // only headings: the rows can be in another table. own: the headings are marked as such, not just the first row
    f.bare = x.h && !x.all.length && !x.notes.length;
    f.own = x.top.every(function (c) { return !ownText(c) || c.matches('thead *,th,[role=columnheader]'); }) && heads.join('');
    x.notes = x.notes.map(function (r) { return ownText(r.el); }).filter(Boolean);
    f.notes = x.notes;
    f.note = x.notes.join(' ');
    // no rows yet is not the same as no rows
    f.busy = /(\bnot|n.t|unable to|failed to|error) (be )?(load|fetch|retriev)/i.test(f.note) || (!f.n && /^(?!no(thing)? ).*(\berror\b|went wrong|try again)/i.test(f.note)) ? 'the table did not load: ' + f.note
      : /\b(loading|please wait|fetching)/i.test(f.note) || (!f.n && inAll(t).some(function (e) { return e.matches('[aria-busy=true],[role=progressbar],[class*=oading],[class*=keleton]') && shown(e); })) ? 'the table is still loading' + (f.note ? ': ' + f.note : '')
      : !f.n && (x.notes.length > 1 || /\([1-9][\d.,]*\)/.test(f.note)) ? 'only wide rows here: ' + f.note + '; open them first' : '';
    return f;
  };
  var APART = new Error('cannot read this table: its headings are in a table of their own; use a plain step');
  // every visible table with these columns, outermost only. One that can't be read keeps its error in err
  var tableFind = function (cols, opts) {
    var found = [], visible = [], all = [];
    roots().forEach(function (z) { list(z.root.querySelectorAll(TABLES)).filter(shown).forEach(function (t) { all.push(tableRead(t)); }); });
    // a table with only headings is not empty when another table has as many columns and no headings of its own: its rows can
    // be there. Right under it they are, so that table can't be read either
    all.forEach(function (f) {
      if (f.bare) all.forEach(function (o) {
        if (o === f || o.own || o.headers.length !== f.headers.length || o.t.contains(f.t) || o.t.matches(ANYGRID.replace(/]/g, '] *'))) return;
        f.err = APART;
        if (Math.abs(f.t.getBoundingClientRect().bottom - o.t.getBoundingClientRect().top) < 9) o.err = APART;
      });
    });
    all.forEach(function (f) {
      var t = f.t, gone;
      if (opts.css && !t.closest(opts.css)) return;
      if (f.err && !f.headers.length) { f.headers = null; found.push(f); visible.push('[not readable]'); return; }
      gone = num(t, 'aria-colcount') - f.headers.length;
      visible.push('[' + f.headers.join(', ') + (gone > 0 ? ', and ' + gone + ' columns not here' : '') + ']');
      if (cols.every(function (c) { return tableCol(f.headers, c) >= 0; })) found.push(f);
    });
    // a table that can't be read counts too: another one must not answer for it. When not even its headings are known, it
    // counts when it shows all these words, or when no table can be read; a table inside it comes first
    var blind = found.every(function (f) { return !f.headers; }) && found.length === visible.length;
    found = found.filter(function (f) {
      return f.headers || (!found.some(function (o) { return o.headers && f.t.contains(o.t); }) && (blind || cols.every(function (c) { return ownText(f.t).toLowerCase().indexOf(String(c).toLowerCase()) >= 0; })));
    });
    found = found.filter(function (f) { return !found.some(function (o) { return o !== f && o.t.contains(f.t); }); });
    // the heading of a scrolling table can be a table of its own, without a body: never an answer
    var whole = found.filter(function (f) { return f.err || !f.bare || !f.t.tBodies || f.t.tBodies.length; });
    if (whole.length) found = whole; else found.forEach(function (f) { f.err = APART; });
    if (!found.length) throw new Error(visible.length ? safe('table not found with columns ' + cols.join(', ') + '; visible tables: ' + visible.join(' '), 190) : 'no table found' + (opts.css ? ' in ' + opts.css : ' on this page'));
    return found;
  };
  // the one table to use. Several are fine only when same(f) is equal for all of them
  var tableOne = function (found, cols, same) {
    var f = found[0];
    if (found.length > 1 && !(same && found.every(function (o) { return !o.err && same(o) === same(f); }))) {
      throw new Error(safe(found.length + ' tables match ' + (cols.length ? cols.join(', ') + ' ' : '') + 'equally well: ' + found.slice(0, 2).map(function (o) {
        return (o.t.id ? '#' + o.t.id : '[' + safe((o.headers || []).filter(Boolean).join(', '), 30) + ']') + (o.err ? ' (not readable)' : ' (' + o.n + (o.n === 1 ? ' row)' : ' rows)'));
      }).join(' and ') + (found.length > 2 ? ' and more' : '') + '; add ' + (cols.length ? '' : 'cols=... or ') + 'css=... to choose one', 190));
    }
    if (f.err) throw f.err;
    cols.forEach(function (c) {
      var hits = tableHits(f.headers, c);
      if (hits.length > 1 && (f.headers.merged || norm(f.headers[hits[0]]).toLowerCase() !== norm(c).toLowerCase())) throw new Error(hits.length + ' columns are headed ' + c + '; give the column number, from 0');
    });
    return f;
  };
  var tableCols = function (rowSelector, columnSelector) { var s = tableSel(rowSelector), c = s.keys.map(function (k) { return k.col; }); c.push(columnSelector); return c; };
  // the heading of a column for a message: as the page writes it when the step does too, else without its sort arrow
  var tableHead = function (headers, column) {
    var i = tableCol(headers, column), raw = headers[i];
    return typeof column === 'number' || norm(raw).toLowerCase() === norm(column).toLowerCase() ? raw : headers.alt[i];
  };
  // the cell of a row and a column: in the only table that has the row, or in the first of several with the same row (read).
  // Footer rows are looked at after the body rows, by name only, and are numbered after them
  var tablePick = function (rowSelector, columnSelector, matchType, read) {
    var cols = tableCols(rowSelector, columnSelector), found = tableFind(cols, tableOpts()), has = found.filter(function (f) {
      if (f.err) return true;
      f.vals = f.rows.map(function (r) { var v = []; for (var i = 0; i < Math.max(r.length, f.headers.length); i++) v.push(r[i] ? ownText(r[i]) : ''); return v; });
      f.ri = tableRow(f.vals.slice(0, f.n), f.headers, rowSelector, matchType, read);
      if (f.ri < 0 && tableSel(rowSelector).index === null) f.ri = tableRow(f.vals, f.headers, rowSelector, matchType, read);
      return f.ri >= 0;
    }), more = function (f) {
      return (f.part ? '; ' + f.part : '') + (has.length && has.length < found.length ? '; in table ' + (f.t.id ? '#' + f.t.id : found.indexOf(f) + 1 + ' of ' + found.length) : '');
    };
    // a row number does not say which table is meant
    if (has.length && tableSel(rowSelector).index !== null) has = found;
    if (!has.length) {
      var s = tableSel(rowSelector);
      throw new Error(safe('row not found: ' + (s.index !== null ? s.index : s.keys.map(function (k) { return k.col + '=' + k.val; }).join(', ')), 120) + more(tableOne(found.slice(0, 1), cols)));
    }
    var f = tableOne(has, cols, read && function (o) { return (o.vals[o.ri] || []).join('\n'); }), ci = tableCol(f.headers, columnSelector);
    var head = tableHead(f.headers, columnSelector), name = safe(f.vals[f.ri].filter(Boolean)[0], 30);
    var out = { cell: f.rows[f.ri][ci], at: 'row ' + f.ri + ' col ' + head, who: 'row ' + f.ri + (name ? ' (' + name + ')' : '') + ', col ' + head + ': ', more: more(f) };
    if (!out.cell) throw new Error(out.who + 'no cell here' + out.more);
    return out;
  };
  // the message of a failed table step starts with the name of the action. An error of the browser's own keeps its type
  var tableTry = function (name, fn) {
    try { return fn(); } catch (e) { throw e.constructor === Error ? new Error(name + ': ' + e.message) : e; }
  };
  ap.table_cell_get = function (rowSelector, columnSelector, matchType, options) {
    var p = tableTry('table_cell_get', function () { return tablePick(rowSelector, columnSelector, matchType, true); });
    if (ap.cx.all.highlightElements) lightUp(p.cell, '#ff00ff');
    return safe('cell=' + ownText(p.cell) + '; ' + p.at, 400 - p.more.length) + p.more;
  };
  var tableLines = function (cell) {
    var lineText = function (e) {
      var copy = e.cloneNode(true);
      [].slice.call(copy.querySelectorAll((ap.cx.fam.ignore || 'a,button'))).forEach(function (x) { x.remove(); });
      return norm(ownText(copy));
    };
    var children = function (e) { return [].slice.call(e.children || []).filter(function (x) {
      var tag = (x.tagName || '').toLowerCase();
      return tag !== 'a' && tag !== 'button' && lineText(x);
    }); };
    // Lines are alike when there are two or more and each has the same tag and the same tags of its own
    // text-bearing children (one template rendered per line); a member list beside an action block is not.
    var shape = function (e) { return e.tagName + '(' + children(e).map(function (x) { return x.tagName; }).join() + ')'; };
    var alike = function (els) { return els.length > 1 && els.every(function (x) { return shape(x) === shape(els[0]); }); };
    var best = function (root) {
      // each child's best is worked out once and reused below, so a deep cell is walked once per level
      var here = children(root), subs = here.map(function (e) { return best(e); }), found = { n: here.length, els: here, alike: alike(here) };
      here.forEach(function (e, i) {
        var nested = subs[i];
        // more lines win; on a tie, alike lines nested inside beat an outer level that is not alike
        // (two members next to a two-child action block), while alike outer lines stay whole
        if (nested.n > found.n) found = nested;
        else if (nested.n === found.n && nested.alike && !found.alike) {
          // the outer parts beside them that hold no alike lines of their own stay lines too: a member
          // list of one line next to a two-child action block is still read (cj, cj in a nested group)
          found = { n: nested.n, alike: true, els: here.reduce(function (a, o, j) { return a.concat(o === e ? nested.els : subs[j].alike ? [] : [o]); }, []) };
        }
      });
      return found;
    };
    // Descend through single-child wrappers and choose the repeated line
    // structure, rather than relying on a framework-specific class name.
    var elements = ap.cx.fam.lines ? [].slice.call(cell.querySelectorAll(ap.cx.fam.lines)) : best(cell).els;
    if (!elements.length && !ap.cx.fam.lines && lineText(cell)) elements = [cell];
    return elements.map(function (e) { return { el: e, text: lineText(e) }; });
  };
  ap.table_cell_validate = function (rowSelector, columnSelector, expected, mode, matchType, options) {
    var p = tableTry('table_cell_validate', function () { return tablePick(rowSelector, columnSelector, matchType, true); });
    var cell = p.cell, m = (mode || 'contains').toLowerCase(), want = norm(expected), lines = tableLines(cell), texts = lines.map(function (x) { return x.text; }), ok;
    if (ap.cx.fam.lines && !lines.length) throw new Error('table_cell_validate: 0 ' + ap.cx.fam.lines + ' in cell');
    // has: the whole cell, a line, or a run of text directly in the cell or a line (cj, cj before an inline badge)
    // matches. contains is has and excludes is its exact negation, so an excludes can never pass where contains would.
    var runs = [cell].concat(lines.map(function (x) { return x.el; })).reduce(function (a, e) {
      return a.concat([].filter.call(e.childNodes, function (n) { return n.nodeType === 3; }).map(function (n) { return norm(n.nodeValue); }));
    }, []).filter(Boolean);
    var has = [ownText(cell)].concat(texts, runs).some(function (x) { return tableMatch(x, want, matchType); });
    // the text of a drop-down list is all its choices
    if (cell.querySelector('select')) throw new Error('table_cell_validate: ' + p.who + 'the cell holds a drop-down list; use a plain step');
    // what the cell shows beside its text: the value of a box, the words of a picture, the text of a web component. In a
    // link or a button they only matter when they are the text that must be gone
    var other = [], links = [], dig = function (e) {
      if (shown(e) && !e.matches('[type=checkbox],[type=radio]')) (e.closest('a,button') ? links : other).push(e.matches('input,textarea') ? e.value : e.alt);
      if (e.shadowRoot) list(e.shadowRoot.childNodes).forEach(function (n) {
        if (n.nodeType === 3) other.push(n.nodeValue);
        else if (n.nodeType === 1 && !n.matches('style')) { other.push(ownText(n)); dig(n); }
      });
      list(e.children).forEach(dig);
    };
    dig(cell);
    other = other.map(norm).filter(Boolean); links = other.concat(links.map(norm).filter(Boolean));
    if ((other.length && !ownText(cell)) || (m === 'excludes' && !has && links.some(function (x) { return tableMatch(x, want, matchType); }))) throw new Error(safe('table_cell_validate: ' + p.who + 'the cell holds more than text: ' + links.join(', ') + '; use a plain step', 190));
    if (m === 'equals') ok = tableMatch(ownText(cell), want, 'exact');
    else ok = m === 'excludes' ? !has : has;
    if (!ok) throw new Error(safe('table_cell_validate: ' + p.who + m + ' ' + want + ' failed; ' + (texts.length ? 'cell has: ' + texts.join(', ') : 'cell is empty'), 190));
    if (ap.cx.all.highlightElements) lightUp(cell, '#ff00ff');
    return safe('ok ' + m + ' ' + want + '; ' + p.at, 400 - p.more.length) + p.more;
  };
  ap.table_row_count = function (expected, compare, options) {
    var o = tableOpts(), f = tableTry('table_row_count', function () {
      return tableOne(tableFind(o.cols, o), o.cols, function (x) { return x.n + x.part + x.note + x.busy; });
    }), n = f.n, c = compare || '==', none = expected === undefined || expected === null, no = function (m) { throw new Error('table_row_count: ' + m); };
    if (f.busy) no(safe(f.busy, 150));
    if (expected === 'shown') {
      if (c !== '==') no("'shown' only counts; leave out " + c);
      return 'rows=' + n + ' shown' + (/^only [0-9]/.test(f.part) ? f.part.replace(/^only \d+| rows here.*/g, '') : f.part ? '; there are more' : '');
    }
    if (f.part && c.charAt(0) === '>') n = f.sure;
    var exp = typeof expected === 'string' && /^\d+(?:\.\d+)?$/.test(expected.trim()) ? Number(expected) : expected, ok = c === '==' ? n === exp : c === '!=' ? n !== exp : c === '>' ? n > exp : c === '>=' ? n >= exp : c === '<' ? n < exp : c === '<=' ? n <= exp : false;
    // rows that are not here can only add to the count: at least so many is proved by the rows that are
    if (f.part && !(ok && c.charAt(0) === '>')) no((none ? '' : 'expected ' + c + ' ' + expected + ', found ') + f.part + "; show all rows, or count these with table_row_count('shown')");
    if (!none && !ok) no('rows=' + n + ', expected ' + c + ' ' + expected);
    return 'rows=' + f.n + (f.part ? '; ' + f.part : '') + (f.note ? '; the table says: ' + safe(f.note, 100) : '');
  };
  // a sign on the page, near the table, that the table has more rows: 1 to 10 of 57, page 1 of 6, page numbers, an active Next
  // or Load more. '' when there is none. n: how many rows are here. A pager can be in the table's own footer or in a row across the whole table
  // pageRow is no pager, and neither is a box that is only named paginated-table
  var PAGER = '[class*=pagi i]:not([class~=paginated-table i]),[class*=pager],[class*=Pager],[class*=PAGER],[aria-label*=pagi i],[aria-label*=pager i]', HEADS = 'h1,h2,h3,h4,h5,h6,[role=heading]';
  // switched off. A class such as disabled:opacity-50 only says how it would look
  var OFF = ':disabled,[aria-disabled=true],.disabled,[class$=-disabled],[class*="-disabled "]';
  var tablePaged = function (t, n) {
    var area = t, up, out = '', past = null, before = [], after = [];
    var isTable = function (e) { return [e].concat(list(e.querySelectorAll(TABLES))).some(function (o) { return o.matches(TABLES) && !t.contains(o) && shown(o); }); };
    while ((up = area.parentElement) && !list(up.querySelectorAll(TABLES)).some(function (o) { return !t.contains(o) && shown(o); })) area = up;
    // another table in the same box: what stands after this table is about it up to the next table, and what stands before it
    // from its heading on. Without a heading that is about the table before it
    if (up) {
      var rest = list(up.querySelectorAll('*')).filter(function (e) { return !area.contains(e) && !e.contains(t); }), follows = function (e) { return t.compareDocumentPosition(e) & 4; };
      rest.filter(follows).some(function (e) { return isTable(e) || !after.push(e); });
      rest.filter(function (e) { return !follows(e); }).reverse().some(function (e) {
        if (isTable(e)) { before = []; return true; }
        before.push(e);
        return e.matches(HEADS);
      });
    }
    // rows that are one cell across the whole table, without a table of their own in it
    var wide = list(t.rows || []).filter(function (r) { return r.cells.length === 1 && r.cells[0].colSpan > 1 && (r.matches(PAGER) || !r.querySelector(TABLES)); });
    before.concat(inAll(area), after).some(function (e) {
      var around = e.contains(t);
      if ((!around && (e.textContent || '').length > 200) || !shown(e)) return false;
      // under the next heading, showing 3 of 12 is about something else unless 3 rows are here, and so is view more. A
      // heading with a number is a line of text such as Page total: $145.00, and one inside a link or a button is its label
      var next = !around && !t.contains(e) && t.compareDocumentPosition(e) & 4, beyond = next && ((past && !past.contains(e)) || (!e.matches(HEADS + ',a,button,[role=button]') && e.querySelector(HEADS)));
      if (next && !past && e.matches(HEADS) && !/\d/.test(ownText(e))) past = e;
      // what the rows themselves say is data
      var row = !around && (e.closest('tbody,[role=row]') || e.querySelector('[role=row]'));
      if (row && t.contains(row) && !wide.some(function (r) { return r.contains(e); })) return false;
      // of a box around the table only its own words
      var s = around ? norm(list(e.childNodes).map(function (k) { return k.nodeType === 3 ? k.data : ' '; }).join('')) : ownText(e), pager = e.closest(PAGER);
      var m = /(page|showing|(\d+) ?(?:-|\u2013|to)) ?(\d+) of (\d+)/i.exec(s.replace(/(\d)[,.](?=\d)/g, '$1')), page = /^(?:page )?(\d+)(?: \(current\))?$/i.exec(s);
      if (m) {
        // rows here: from 1 to 10, or showing 10. Of pages, one is here
        var showing = /showing/i.test(m[1]), here = m[2] ? m[3] - m[2] + 1 : showing ? +m[3] : 1;
        if (m[4] > here && !(beyond && showing && here !== n && here !== n - 1)) out = m[2] ? 'only ' + m[0] + ' here' : "only part of the rows here (the page says '" + m[0] + "')";
      } else if (around) {
        return false;
        // a button that opens a list, such as the rows per page of an older MUI, is no page number
      } else if (page && page[1] > 1 && pager && !e.matches('[aria-haspopup]:not([aria-haspopup=false])') && e.matches('a,button,li,[role=button],[aria-current],.current,.active')) {
        out = 'only one page of the rows here (there is a page ' + page[1] + ')';
      } else if (e.matches('a,button,li,[role=button]')) {
        var label = [e.getAttribute('aria-label') || s, s, e.title], off = e.closest(OFF) || e.querySelector(OFF), is = function (re) { return label.some(function (x) { return re.test(x); }); };
        if ((!off || off.contains(t)) && (is(beyond ? /^load more/i : /^(load|show|view) more/i) || (is(/^(go to )?next/i) && (pager || e.closest('nav'))))) {
          out = "only part of the rows here (there is a '" + safe(s || label[0] || e.title, 20) + "' button)";
        }
      }
      return out;
    });
    return out;
  };
  // the text of a cell, or another element (what), that holds one value; bad(why) must throw. 5 above 600 reads as 5 600, so all digits must stand in one
  // piece of text. Pieces side by side with no element between them, such as 5 and .00, are one
  var tableValue = function (e, bad, what) {
    var pieces = 0;
    if (!e) bad('no cell here');
    inAll(e).filter(shown).forEach(function (x) {
      var going = false;
      if (x.shadowRoot || x.alt || x.matches('input,select,textarea')) bad('the ' + (what || 'cell') + ' holds more than text');
      list(x.childNodes).forEach(function (k) {
        if (k.nodeType === 1) going = false;
        else if (k.nodeType === 3 && /\d/.test(k.data) && !going) { going = true; pieces++; }
      });
    });
    // a line break that the page draws inside one text stands between two values too
    if (pieces > 1 || /\d[^]*\n[^]*\d/.test(e.innerText)) bad('the ' + (what || 'cell') + ' holds more than one value: ' + safe(ownText(e), 40));
    return ownText(e);
  };
  // the text of a cell that can hold any text, or with strict one value. Text beside a checkbox or a picture is the value
  // icons: a cell with only a picture is not blank
  var tableText = function (c, strict, bad, icons) {
    var t = strict || !c ? tableValue(c, bad) : ownText(c);
    if (inAll(c).some(function (e) { return e.matches('input:not([type=checkbox],[type=radio]),select,textarea') || (!t && (e.shadowRoot || e.alt || e.matches('input'))); }) || (icons && !t && tableDrawn(c))) bad('the cell holds more than text');
    return t;
  };
  // a picture, a checkbox or a button that can be seen
  var tableDrawn = function (c) { return list(c.querySelectorAll('img,svg,input,label,a,i,[role=checkbox],' + roleCss.button)).some(shown); };
  // hint is ours and keeps its curly brackets; what comes from the page is cut and cleaned
  var tableNo = function (m, hint) { throw new Error(safe(m, 166 - (hint || '').length) + (hint || '')); };
  // total: the sum of a column has no dates, so a date option set for the whole site is not its business
  var tableDecimal = function (total) {
    var fam = ap.cx.fam;
    if (!total && fam.date && !/^(DD[-/.]MM|MM[-/.]DD)[-/.]YYYY$/i.test(fam.date)) tableNo('date must be DD/MM/YYYY or MM/DD/YYYY');
    if (fam.decimal && !/^[.,]$/.test(fam.decimal)) tableNo('decimal must be a point or a comma');
  };
  // a column by heading or number: its place ci and its heading for a message
  var tableColumn = function (f, col) {
    var hits = tableHits(f.headers, col);
    if (hits.length > 1) tableNo(hits.length + ' columns are headed ' + col + '; give the column number, from 0');
    var head = hits.length ? safe(tableHead(f.headers, col), 30) : 'any';
    // at: the words before a message about row d
    return { ci: hits[0], head: head, at: function (d) { return f.who(d) + ', col ' + head + ': '; } };
  };
  // The table that a check of all rows uses, found by cols, of which the first is the one to check (ci, head). data: the rows that
  // hold data; once: a merged cell counts once. why: the words that make a row a total row. who: a row by number and name.
  // It refuses a table that is loading, has no headings, or, with a hint, shows only part of its rows. sum: so many of cols are
  // the columns of a sum, and all of them count; '' for the check that looks for blanks
  var tableAll = function (cols, once, hint, sum) {
    var no = tableNo, fam = ap.cx.fam, o = tableOpts(), all = cols.concat(o.cols), found = tableFind(all, o);
    found.forEach(function (g) { g.part = g.part || tablePaged(g.t, g.n); });
    var f = tableOne(found, all, function (g) { return g.part + g.busy + ownText(g.t); });
    var ci = f.ci = cols.length ? tableCol(f.headers, cols[0]) : -1, use = cols.slice(0, sum || 1).map(function (c) { return tableCol(f.headers, c); }), text = f.text = function (c) { return c ? ownText(c) : ''; }, why = f.why = {};
    f.head = cols.length ? tableHead(f.headers, cols[0]) : '';
    if (f.busy) no(f.busy);
    if (f.t.closest('[aria-busy=true]') || inAll(f.t).some(function (e) { return e.matches('[aria-busy=true],[class*=keleton]') && shown(e); })) no('the table is still loading');
    if (f.part && !fam.part && hint !== undefined) no(f.part + '; show them all', hint);
    // the texts of a whole column: they settle its decimal sign or the order of its dates
    f.col = function (c) { return f.data.map(function (d) { return text(f.rows[d][c]); }); };
    f.who = function (i) { var name = safe(f.rows[i].map(text).filter(Boolean)[0], 30); return 'row ' + i + (name ? ' (' + name + (why[i] && why[i] !== f.rows[i].map(text).filter(Boolean)[0] ? ': ' + safe(why[i], 30) : '') + ')' : ''); };
    // a total row has the word total in its first cell with text, or a later cell that starts or ends with it. Only Total loss
    // there is an insurance claim; other words after total can't be told from a subtotal (North, Total sales)
    f.data = [];
    f.rows.forEach(function (r, i) {
      var up = f.rows[i - 1] || [], total = why[i] = r.map(text).filter(Boolean).filter(function (s, k, all) {
        return s !== all[0] ? /^(?!total loss$)((sub|grand)[- ]?)?totals?\b|\b(sub)?totals?\b ?([:(]|$)/i.test(s) : /\b(sub)?totals?\b/i.test(s);
      })[0];
      // the cells of the row itself, without a merged label from above
      var own = r.filter(function (c, k) { return c && c !== up[k]; });
      var lead = text(own.find(text)) !== total, more = total && /[^ -@\u00a3\u2000-\u2bff]/.test(total.replace(/^((sub|grand)[- ]?)?totals?\b|\(\w\w\w\)|\d items?\b/gi, ''));
      // For a rule, a body row with more words than a total is data (Total Gym, not Total (USD) or Total 2 items) when another cell
      // holds text without a digit, when the column of the rule holds text that is no number, or when no cell is blank or merged. A
      // cell with a picture, a checkbox or a button that can be seen is not blank
      if (i < f.n && (once ? !total && !(r[ci] && r[ci] === up[ci]) : !total || ((lead || more) && (
        // to find blanks (sum is ''), a blank in the row proves nothing: more words behind another text, or beside a date or a code, are a name
        own.some(function (c) { var t = text(c); return t !== total && (/^\D+$/.test(t) || (sum === '' && more && (lead || tableNum(t).why))); }) ||
        // for a sum, a merged Total due says nothing in the columns it covers, and a row with a value in every column can be checked
        use.some(function (k) { var t = text(r[k]); return own.indexOf(r[k]) >= 0 && !(sum && t === total) && tableNum(t).why; }) ||
        (sum && use.every(function (k) { var t = text(r[k]); return t !== total && !tableBlank(t); })) ||
        r.every(function (c, k) { return own.indexOf(c) === k && (text(c) || tableDrawn(c)); }))))) {
        why[i] = '';
        f.data.push(i);
      }
    });
    // a footer that says Loading: more rows are to come, and the ones that are here prove nothing. Loading dock 2 is a place. Then
    // a row without an amount yet, or a progress bar, unless that shows how far something is, in a cell of its own or beside
    // the amount
    if (f.rows.slice(f.n).some(function (r) { return /^(loading|please wait)( more|\b.*(\.\.|\u2026))?\W*$/i.test(text(r[0])); }) || f.data.some(function (d) { return !/\d/.test(text(f.rows[d][ci])) && f.rows[d].some(function (c) { return WAITS.test(text(c)); }); }) ||
      list(f.t.querySelectorAll('[role=progressbar]')).some(function (e) {
        return shown(e) && !(e.hasAttribute('aria-valuenow') && f.rows.some(function (r) { return r.some(function (c, k) { return c && c.contains(e) && (k !== ci || /\d/.test(text(c))); }); }));
      })) no('the table is still loading');
    if (!f.own && /\d/.test(f.head)) no('the table has no headings, and its first row would be left out');
    return f;
  };
  ap.table_total_validate = function (column, expected, options) {
    return tableTry(TOTAL, function () {
      var fam = ap.cx.fam, css = fam.totalCss, given = expected !== undefined, own = !given && !css, no = tableNo;
      if (column === undefined || column === null || column === '') no("give the column to add up, such as table_total_validate('Amount')");
      if (given && css) no('give a value or totalCss, not both');
      tableDecimal(1);
      if (own && fam.part) no('a total row speaks for all rows', '; leave out {part: true}, or give the value');

      var f = tableAll([column], 1, own ? '' : ', or add {part: true}'), ci = f.ci, head = f.head, n = f.n, data = f.data, who = f.who, text = f.text;
      // in the footer any row with something in this column is a total row, but not a repeated heading or a pager across the
      // whole table
      var totals = Object.keys(f.why).map(Number).filter(function (i) {
        var r = f.rows[i], c = r[ci];
        return i < n ? f.why[i] : text(c) && text(c) !== f.headers[ci] && (f.why[i] || r.length < 2 || r.some(function (d) { return d !== c; }));
      });
      // the group North above its own rows: both hold the same amounts
      var level = function (d) { var r = f.rows[d][ci].closest('tr,[role=row]'); return (r && num(r, 'aria-level')) || 1; }, full = data.filter(function (d) { return /\d/.test(text(f.rows[d][ci])); });
      var odd = full.filter(function (d) { return level(d) !== level(full[0]); })[0];
      if (odd) no(who(full[0]) + ' and ' + who(odd) + ' are on different levels, so an amount can count twice; use a plain step');
      if (!data.length) no('the table has no rows to add up' + (f.note ? '; it says: ' + f.note : ''));

      var name = css || 'the value you gave', cell = null, last = given ? String(expected) : '';
      if (css) {
        var hits;
        try { document.querySelector(css); } catch (e) { no('totalCss is not a valid selector: ' + css); }
        hits = roots().reduce(function (a, z) { return a.concat(list(z.root.querySelectorAll(css)).filter(shown)); }, []);
        if (hits.length !== 1) no(hits.length + ' visible elements match ' + css + '; totalCss must match one');
        cell = hits[0];
      } else if (own) {
        if (!totals.length) no('no total row found', '; give the value, or {totalCss: ...}');
        if (totals.length > 1) no(totals.length + ' total rows: ' + totals.map(who).join(', ') + '; give the value to check');
        if (totals[0] < n - 1) no(who(totals[0]) + ' is not the last row; give the value to check');
        name = who(totals[0]);
        cell = f.rows[totals[0]][ci];
      }
      // data rows first, then the total
      var at = function (i) { return (i < data.length ? who(data[i]) : name) + ', col ' + head + ': '; };
      var texts = data.map(function (d, i) { return tableValue(f.rows[d][ci], function (why) { no(at(i) + why); }); });
      if (!given) last = tableValue(cell, function (why) { no(at(data.length) + why); }, css && 'element');
      // a label can stand before the total: Total: $5.00
      last = norm(last).replace(/^([^\d:]*:|[a-z -]*total) ?(?=.*\d)/i, '');
      var nums = tableNums(texts.concat(last), fam.decimal, function (i, why, hint) { no(at(i) + safe(i < data.length ? texts[i] : last, 40) + ' ' + why, hint); });
      var want = nums.pop(), used = nums.filter(Boolean), blank = nums.length - used.length, sum = BigInt(0);
      if (!used.length) no('col ' + head + ': nothing to add up, ' + blank + (blank > 1 ? ' blank rows' : ' blank row'));
      if (!want) no(at(data.length) + 'the total is blank');
      used.forEach(function (x) { sum += x.n; });

      var rows = used.length + (used.length > 1 ? ' rows' : ' row') + (blank ? ', ' + blank + ' blank' : '');
      var sumText = nums.write(sum, want.unit ? want : used.filter(function (x) { return x.unit; })[0] || want);
      var left = !own && totals.length ? '; without ' + totals.map(who).join(', ') : '';
      // a row that is one wide cell is not added. Say so when it holds a number
      if (/\d/.test(f.note)) left += '; without the note ' + safe(f.note, 60);
      if (cell && ap.cx.all.highlightElements) lightUp(cell, '#ff00ff');
      if (!(Math.abs(Number(sum - want.n)) / Math.pow(10, nums.max) <= fam.within)) {
        no((given ? 'col ' + head + ', ' + (f.part ? '' : 'all ') + rows + ': expected ' + last + ', found ' + sumText : at(data.length) + 'expected ' + sumText + ' from ' + rows + ', found ' + last) + left);
      }
      return safe((f.part ? 'part ok: ' + f.part + '; ' : 'ok ') + head + ' adds up to ' + sumText + (sum === want.n ? '' : ', within ' + fam.within + ' of ' + last) + '; ' + rows + left, 400);
    });
  };
  // How rows of the table f follow a rule: for each one {d, ok, text, blank, why}; why says that the value can't be read
  var tableTest = function (f, rule, rows, match) {
    var no = tableNo, op = rule.op, column = tableColumn(f, rule.col), ci = column.ci, any = ci === undefined, loose = match !== 'exact';
    var head = column.head, words = [], days = [], nums = [];
    var fits = function (t) { return (!any ? words : rule.vals).some(function (v) { return tableMatch(t, v, match); }); };
    var at = rule.at = function (x) { return column.at(x.d); };
    rule.says = head + (loose ? (op === '=' ? ' ' : ' not ') + match + ' ' : op) + rule.vals.join('|');
    if (any) {
      if (op !== '=') no('any works only with =');
      return rows.map(function (d) {
        // a drop-down list shows all its choices
        var ts = f.rows[d].filter(function (c) { return c && !c.querySelector('select'); }).map(f.text).filter(Boolean);
        return { d: d, ok: ts.some(fits), text: ts.join(', ') };
      });
    }
    rule.vals.forEach(function (v) {
      var day = 1;
      tableDates([v], 'D', function (i, why) { day = /real/.test(why); });
      if (day && !loose && /:/.test(v)) no('give ' + v + ' without its time');
      (loose || tableBlank(v) ? words : day ? days : tableNum(v).why ? words : nums).push(v);
    });
    if (/[<>]/.test(op) && (words.length || rule.vals.length > 1)) no(op + ' needs one number or date, without match');
    var wants = days.length ? days : nums, read = days.length ? tableDates : tableNums;
    var out = rows.map(function (d) {
      var c = f.rows[d][ci], x = { d: d }, bad = function (why) { no(at(x) + why); };
      // the time of a date can stand on a line of its own
      x.text = tableText(c, nums.length || (days.length && !/:/.test(f.text(c))), bad);
      x.hit = fits(x.text);
      x.blank = !x.hit && tableBlank(x.text);
      return x;
    });
    // the whole column settles the decimal sign or the order of a date, also in rows that the rule is not about. The values in
    // the step never do: they are read the way the column is
    if (wants.length) {
      var all = f.data.map(function (d) { return f.text(f.rows[d][ci]); }), dec = tableDec(all, days.length, ap.cx.fam.date, nums.length);
      var open = out.filter(function (x) {
        if (x.hit || x.blank) return false;
        if (nums.length) x.why = tableNum(x.text).why;
        else tableDates([x.text], dec, function (i, why, hint) { x.why = !hint && why; });
        return !x.why;
      }), texts = open.map(function (x) { return x.text; }), bad = function (i, why, hint) { no((open[i] ? at(open[i]) + texts[i] : 'the value you gave: ' + wants[i - texts.length]) + ' ' + why, hint); };
      dec = read(texts, dec, bad).dec;
      wants = read(texts.concat(wants), dec, bad).map(function (x) { return x.n; });
      open.forEach(function (x) { x.n = wants.shift(); });
    }
    out.forEach(function (x) {
      var n = x.n, w = wants[0], hit = x.hit || wants.indexOf(n) >= 0;
      x.ok = !x.blank && !x.why && (op === '!=' ? !hit : (hit && /=/.test(op)) || (/</.test(op) ? n < w : />/.test(op) && n > w));
    });
    return out;
  };
  var tableRuled = function (r) {
    return tableRule(r) || tableNo(safe(String(r), 50) + ' is not a clear rule', "; write 'Status=Open|Paid', or ['Status', '=', 'a=b'] for a text with = < > or |");
  };
  // the second part of a check: its rule, if any, and all columns the table must have
  var tableWhere = function (where) { return where === undefined ? 0 : tableRuled(where); };
  var tableWith = function (cols, b) { return b && !/^any$/i.test(b.col) ? cols.concat(b.col) : cols; };
  // A check of each row by itself. cols: its columns, b: the rule that says which rows count, if any. test(f, rows) gives says (what
  // was checked), wrong (how many rows, or of what) and first(room), the message about the first wrong one
  var tableEach = function (cols, b, sum, test) {
    var no = tableNo, f = tableAll(cols, 0, undefined, sum), rows = f.data, seen = rows.length, blank = 0;
    var count = function (n) { return n + (n === 1 ? ' row' : ' rows'); };
    if (!f.own && !cols.concat(tableOpts().cols).some(isNaN)) no('the table has no headings, and its first row would be left out', '; name a column');
    if (!seen) no('the table has no rows to check' + (f.note ? '; it says: ' + f.note : ''));
    if (b) rows = tableTest(f, b, rows, 'exact').filter(function (x) {
      var order = /[<>]/.test(b.op);
      // text without a digit is surely not this number or date
      if (x.why && (order || /\d/.test(x.text))) no(b.at(x) + x.text + ' ' + x.why);
      if (x.blank && b.op !== '!=') blank++;
      return x.ok || (b.op === '!=' && (x.blank || x.why));
    }).map(function (x) { return x.d; });
    var n = rows.length, t = test(f, rows), hint = '; ' + t.wrong + ' of ' + (t.of || count(n)) + ' wrong';
    if (!n) no('no row where ' + b.says + '; ' + count(seen) + ' seen');
    if (t.wrong) no(t.first(166 - hint.length), hint);
    if (f.part && !ap.cx.fam.part) no(f.part + '; show them all', ', or add {part: true}');
    var left = function (names, what) { return names.length ? '; left out ' + names.length + what + safe(names.join(', '), 100) : ''; };
    return safe((f.part ? 'part ok: ' + f.part + '; ' : 'ok ') + t.says + ' in ' + count(n) + (t.near || '') + (b ? ' where ' + b.says + '; ' + count(seen) + ' seen' : '') + (blank ? '; left out ' + count(blank) + ' where it is blank' : '') +
      left(f.rows.map(function (r, i) { return f.data.indexOf(i) < 0 && r.some(f.text) && f.who(i); }).filter(Boolean), ' total or footer: ') + left(f.notes, ' across the table: '), 400);
  };
  // Does every row follow a rule? where: only in the rows that follow this one
  ap.table_rows_validate = function (rule, where, options) {
    return tableTry(ROWS, function () {
      var match = ap.cx.fam.match.toLowerCase(), rules = (where === undefined ? [rule] : [rule, where]).map(tableRuled), a = rules[0];
      if (!/^(exact|includes|startswith|endswith)$/.test(match)) tableNo('match must be exact, includes, startswith or endswith');
      tableDecimal();
      return tableEach(rules.map(function (r) { return r.col; }).filter(function (c) { return !/^any$/i.test(c); }), rules[1], 0, function (f, rows) {
        var wrong = tableTest(f, a, rows, match).filter(function (x) { return !x.ok; }), x = wrong[0];
        return { says: a.says, wrong: wrong.length, first: function () {
          return a.at(x) + 'expected ' + safe((a.op === '=' ? '' : a.op === '!=' ? 'not ' : a.op + ' ') + (match === 'exact' ? '' : match + ' ') + a.vals.join(' or '), 40) +
            ', found ' + (safe(x.text, 40) || 'a blank cell') + (x.why ? ', which ' + x.why : '');
        } };
      });
    });
  };
  // a text without the characters that have no width and can't be seen
  var tableSeen = function (t) { return t.replace(/[\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069]/g, ''); };
  var tableCut = function (t, room) { return safe(t, Math.max(9, Math.min(40, room))); };
  var tableNear = function (blank, merged) { return (blank ? ', ' + blank + ' of them blank' : '') + (merged ? ', ' + merged + ' merged with the row above' : ''); };
  // the text of the cell e of row r, which must be a cell of its own
  var tableOwn = function (r, e, strict, bad) {
    var t = tableText(e, strict, bad, 1);
    if (r.indexOf(e) !== r.lastIndexOf(e)) bad('the cell is merged with another column');
    return tableSeen(t);
  };
  // a check that leaves out what it was asked proves less than its answer says
  var tableAsked = function (column, how, options) {
    if (column !== 0 && !norm(column)) tableNo('give the column' + how);
    if (ap.cx.odd || (options && options.constructor !== Object && !/^\w+=/.test(options))) tableNo('unknown or wrong option');
  };
  // Is a column clean? rules: words with commas between them, and a pattern as the last one. where: only in the rows that follow
  // this rule. A format word leaves blank cells out and counts them
  ap.table_column_validate = function (column, rules, where, options) {
    return tableTry(COLUMN, function () {
      var no = tableNo, b = tableWhere(where), filled, unique, kind = '', form, order, pattern;
      tableAsked(column, " and its rules, as in ('Due', 'filled')", options);
      norm(rules).replace(/(^|,) ?(\/(.+)\/(i?))$/, function (all, comma, p, inner, flag) {
        try { pattern = { says: p, re: new RegExp('^(?:' + inner + ')$', flag) }; } catch (e) { no('the pattern ' + safe(p, 40) + ' is not valid'); }
        return '';
      }).split(/,(?! ?y)/i).forEach(function (w) {
        var word = norm(w).toLowerCase(), day = /^date (.+)/.exec(word), ok = word ? word === 'filled' ? filled = 1 : word === 'unique' && (unique = 1) : pattern;
        if (!kind && (day || /^(number|money|percent|email|date)$/.test(word))) {
          ok = 1;
          kind = day ? norm(w) : word;
          if (day) {
            // the form is known when a sample date in it reads as that date. norm stands for a function that does nothing
            var sample = tableDates([day[1].replace(/[a-z]+/g, function (t) { return { yyyy: 2026, mm: 12, m: 12, mmm: 'dec', dd: 27, d: 27 }[t] || t; })], '', norm);
            order = sample.dec;
            ok = sample[0] && sample[0].n === 20261227;
            form = new RegExp('^' + day[1].replace(/\./g, '[.]').replace(/[a-z]+/g, function (t) { return t.replace(/./g, t === 'mmm' ? '[a-z]' : '[0-9]') + (t[1] ? '' : '?[0-9]'); }) + '$', 'i');
          }
        }
        if (!ok) no((safe(w, 40) || 'nothing') + ' is not a rule here', '; write filled, unique, one of number, money, percent, email, date, date YYYY-MM-DD, last a /pattern/');
      });
      var dates = /^date/i.test(kind), nums = /^[nmp]/.test(kind);
      tableDecimal(!b && !dates);
      return tableEach(tableWith([column], b), b, '', function (f, rows) {
        var c = tableColumn(f, column), ci = c.ci, seen = {}, blank = 0, merged = 0, wrong = 0, unit = '', first, dec = order || ap.cx.fam.date;
        dec = tableDec(f.col(ci), dates, dec, nums);
        rows.forEach(function (d) {
          var e = f.rows[d][ci], at = c.at(d), bad = function (m, hint) { no(at + m, hint); }, why = '', fail = '', more = '', hint, x;
          var t = tableOwn(f.rows[d], e, nums || (dates && !/:/.test(f.text(e))), bad), key = t.normalize().toLowerCase();
          if (tableBlank(t)) { blank++; if (filled) fail = 'filled'; } else {
            // a value that can be read two ways has the right form both ways. Only to compare it must be clear
            var note = function (i, m, h) { if (!h || unique) { why = m; hint = h; } };
            if (nums) {
              try { why = tableNum(t).why; x = !why && tableNums([t], dec || (unique ? '' : '.'), function (i, m, h) { note(i, m, h); throw 0; })[0]; } catch (z) { /* why says it */ }
              if (x) {
                key = (x.n < 0 ? '-' : '') + BigInt(x.parts[0]) + '.' + x.parts[1].replace(/0+$/, '');
                if (kind === 'number' ? x.unit : kind === 'percent' ? x.unit !== '%' : !x.unit || x.unit === '%') fail = kind;
                else if (x.unit !== (unit = unit || x.unit)) why = 'is mixed with ' + unit;
              }
            }
            if (dates) {
              x = tableDates([t], dec, note)[0];
              // times are compared as they are written
              if (x) key = x.n + ' ' + (/\d?\d:.*/.exec(key) || '');
              if (form && !form.test(t)) fail = kind;
              if (/[^:](2[4-9]|[3-9]\d):|:[6-9]/.test(t)) why = why || 'is not a real time';
            }
            if (hint) bad(safe(t, 40) + ' ' + why, hint);
            if (why || (kind === 'email' && !/^(?!\.|.*\.[.@])[^\s@,;:<>()[\]]+@([a-z\d]+(-+[a-z\d]+)*\.)+[a-z][a-z]+$/i.test(t))) fail = kind;
            if (!fail && pattern && !pattern.re.test(t)) fail = pattern.says;
            if (!fail && unique) {
              // the _ keeps a text such as constructor from being found in every object
              x = seen[key = '_' + key];
              if (x === undefined) seen[key] = d;
              // one cell over two rows is one value
              else if (f.rows[x][ci] === e) merged++;
              else { fail = 'unique'; more = f.text(f.rows[x][ci]); more = ', also ' + (more.toLowerCase() === t.toLowerCase() ? '' : safe(more, 20) + ' ') + 'in ' + f.who(x); }
            }
          }
          if (fail && !wrong++) first = function (room) {
            var a = at + 'expected ' + safe(fail, 40) + ', found ', z = more || (why && ', which ' + why);
            return a + (t ? tableCut(t, room - a.length - z.length) : 'a blank cell') + z;
          };
        });
        if (blank && blank === rows.length && !wrong) no('col ' + c.head + ': nothing to check, every cell is blank');
        return { says: c.head + ' ' + safe(rules, 60), wrong: wrong, first: first, near: tableNear(blank, merged) };
      });
    });
  };
  // Is a column sorted? order: ascending (when it is left out) or descending. where: only the rows that follow this rule. The
  // values are compared, never the arrow in the heading or aria-sort
  ap.table_sort_validate = function (column, order = 'asc', where, options) {
    return tableTry(SORT, function () {
      var no = tableNo, fam = ap.cx.fam, as = fam.as, b = tableWhere(where), way = norm(order), down = /^d/i.test(way);
      tableAsked(column, ", as in ('Due')", options);
      if (!/^(a|de)sc(ending)?$/i.test(way)) no((safe(order, 40) || 'nothing') + ' is not an order here; write ascending or descending');
      if (as && as !== 'text') no('as can only be text');
      tableDecimal();
      return tableEach(tableWith([column], b), b, '', function (f, rows) {
        var c = tableColumn(f, column), ci = c.ci, kind = '', nums, merged = 0, wrong = 0, first, same = 1, all = [], full = [], at = c.at;
        // a date, also one that does not exist or can be read two ways
        var day = function (s) { return tableDates([s], 'D', function (j, why) { return /real/.test(why) && {}; })[0]; };
        rows.forEach(function (d, i) {
          var e = f.rows[d][ci], bad = function (m, hint) { no(at(d) + m, hint); }, t = tableSeen(f.text(e)), is = 'text';
          // a time after a date: its hours, minutes, seconds, a or p, and the rest, its zone
          var m = /(\d\d?):(\d\d):?(\d\d(?:\.\d+)?)? ?(?:([ap])\.?m)?\.?(.*)/i.exec(t), x = { d: d, m: m };
          // one cell over two rows is one value
          if (i && e === f.rows[rows[i - 1]][ci]) return merged++;
          x.blank = tableBlank(t);
          if (!as && !x.blank) {
            if (!tableNum(t).why) is = 'number';
            // dates with a time and dates without one, or from two time zones, are two kinds. A time that does not exist makes no date
            else if (!m || (m[1] < 24 && m[2] < 60)) day(t) && (is = 'date' + (m ? ' with time ' + m[5] : ''));
          }
          x.t = tableOwn(f.rows[d], e, is !== 'text' && !m, bad);
          all.push(x);
          if (x.blank) return;
          full.push(x);
          kind = kind || is;
          // 1.2M, 10 days, Rs 1,000, Dec 27, Today 1 PM and Fri 25/12/2026 are numbers, times and dates to a person, but can't be read
          // as such. Sorted as text they would be in another order
          if (is !== kind || (!as && is === 'text' && (/^[^a-z#\u00c0-\u1fff\u2c00-\uffff]*\d|\d[.,]\d|\b\d\d?([/]\d\d?[/]\d|:\d\d| ?[ap]\.?m\b)|^(?=.*\d).*\b(jan|feb|ma[ry]|apr|ju[nl]|aug|sep|oct|nov|dec)([a-z]*\W*\d|$)/i.test(t) || day(t.replace(/^\D+ /, ''))))) {
            bad('expected ' + (full[1] ? (kind === 'text' ? kind : 'a ' + kind) + ' like ' + safe(full[0].t, 15) : 'a number, a date or a word') + ', found ' + safe(t, 40), "; {as: 'text'} compares letter by letter");
          }
        });
        if (rows.length && full.length < 2) no('col ' + c.head + ': nothing to compare, ' + (full[0] ? 'only one value' : 'every cell is blank'));
        if (kind !== 'text') {
          // the whole column settles the decimal sign or the order of a date
          nums = kind === 'number';
          (nums ? tableNums : tableDates)(full.map(function (x) { return x.t; }), tableDec(f.col(ci).map(tableSeen), !nums, fam.date, nums), function (i, why, hint) { no(at(full[i].d) + safe(full[i].t, 40) + ' ' + why, hint); }).forEach(function (v, i) {
            var m = full[i].m;
            full[i].n = m ? v.n * 86400 + (m[1] % (m[4] ? 12 : 24) + /p/i.test(m[4]) * 12) * 3600 + m[2] * 60 + (+m[3] || 0) : v.n;
          });
        }
        all.forEach(function (x, i) {
          var p = all[i - 1], s;
          if (!p) return;
          // blanks stand together, all first or all last: which of the two, the first row says
          if (p.blank || x.blank) s = p.blank !== x.blank && p.blank !== all[0].blank;
          else {
            s = kind === 'text' ? p.t.localeCompare(x.t, 'en', { sensitivity: 'base', numeric: !as }) : (p.n > x.n) - (p.n < x.n);
            if (s) same = 0;
            s = down ? s < 0 : s > 0;
          }
          if (s && !wrong++) first = function (room) {
            var a = at(x.d) + 'expected ', z = ' after ' + f.who(p.d), more = ' or ' + (nums ? down ? 'less' : 'more' : down ? 'earlier' : 'later');
            // long names leave no room for the values, which matter more
            room -= a.length;
            if (room - z.length < 60) z = ' after row ' + p.d;
            var cut = function (y, more) { return y.blank ? 'a blank cell' : tableCut(y.t, (room - z.length - 19) >> 1) + more; };
            return a + cut(p, more) + ', found ' + cut(x, '') + z;
          };
        });
        var pairs = all.length - 1;
        return { says: c.head + (down ? ' de' : ' a') + 'scending as ' + (kind === 'text' ? kind : kind.split(' ')[0] + 's'), wrong: wrong, of: pairs + (pairs > 1 ? ' pairs' : ' pair'), first: first,
          near: (same ? ', all equal' : '') + tableNear(all.length - full.length, merged) };
      });
    });
  };
  // Is each row's own sum right? where: only in the rows that follow this rule. All values are exact fractions n / over
  ap.table_math_validate = function (sum, where, options) {
    return tableTry(MATH, function () {
      var no = tableNo, big = BigInt, zero = big(0), fam = ap.cx.fam, dec = fam.decimal;
      var terms = tableSum(sum) || no(safe(String(sum), 40) + ' is not a clear sum', "; write 'Qty * Price = Amount', no ( ); a heading with a sign as [Sub-total], 2026 as [2], its place from 0");
      var b = tableWhere(where), result = terms[terms.length - 1], bare = String(sum).replace(/\[[^\]]*]/g, '[]').replace(/\s/g, '').toLowerCase();
      tableDecimal();
      var cols = [result].concat(terms.slice(0, -1)).filter(function (t) { return !t.num; }).map(function (t) { return t.col; });
      return tableEach(tableWith(cols, b), b, cols.length, function (f, rows) {
        // Price/unit can be a heading and a sum, and 2026 a heading and a number. [2026] is column number 2026, so don't offer that
        f.headers.forEach(function (h, i) {
          h = tablePlain(h);
          var tight = h.replace(/\s/g, '').toLowerCase();
          if (/[^-+*/][-+*/][^-+*/]/.test(tight) ? bare.indexOf(tight) >= 0 : terms.some(function (t) { return t.num === h; })) no(safe(h, 40) + ' is a heading here', '; write [' + i + '] for it' + (/(^|[-+*/])\d+($|[-+*/])/.test(tight) ? '' : ', or put the headings beside the sign in [ ]'));
        });
        terms.forEach(function (t) {
          if (t.num) return;
          var c = tableColumn(f, t.col);
          t.ci = c.ci; t.head = c.head;
          // one page writes all its numbers the same way, so each column can settle the decimal sign for the others
          f.data.forEach(function (d) { var x = tableNum(f.text(f.rows[d][t.ci])); dec = dec || (!x.why && x.dec); });
        });
        if (terms.some(function (t) { return t !== result && t.ci === result.ci; })) no('col ' + result.head + ' stands on both sides of the =');
        var at = function (i, t) { return f.who(rows[i]) + ', col ' + t.head + ': '; }, unit = '', kinds = [], pct;
        terms.forEach(function (t) {
          t.texts = rows.map(function (d, i) { return t.num || tableValue(f.rows[d][t.ci], function (why) { no(at(i, t) + why); }); });
          t.nums = tableNums(t.texts.map(function (x) { return tableNum(x).why && !t.num ? '' : x; }), t.num ? '.' : dec || '', function (i, why, hint) { no(at(i, t) + t.texts[i] + ' ' + why, hint); });
          var u = t.nums.reduce(function (a, x) { return a || (x && x.unit); }, ''), p = u === '%';
          if (u && !p && unit && u !== unit) no('col ' + t.head + ': ' + u + ' is mixed with ' + unit);
          if (u && !p) unit = u;
          t.over = big('1'.padEnd(t.nums.max + (p ? 3 : 1), '0'));
          // what is added: percents (1), other values (2), or a plain number, which fits both (0)
          if (/[-+=]/.test(t.op)) kinds.push(0);
          kinds.push(Math.max(kinds.pop(), p ? 1 : t.num ? 0 : 2));
          if (p) pct = pct || t;
        });
        if (kinds.length > 2 && kinds.indexOf(1) >= 0 && kinds.indexOf(2) >= 0) no((pct.num || 'col ' + pct.head) + ': % is mixed with plain numbers', '; + and - need the same kind on both sides');
        var near = 0, wrong = rows.map(function (d, i) {
          var n = zero, over = big(1), all = zero, allOver = over, bad = '', add = function () { all = all * over + n * allOver; allOver *= over; };
          terms.forEach(function (t) {
            var x = t.nums[i], v = x && x.n, r = f.rows[d];
            // one merged cell in two columns of the sum is no value for either, and one result over two rows is no result for either,
            // unless the whole sum is merged over them: then it is one line
            var not = !x ? ',' : terms.some(function (u) { return u.ci !== t.ci && r[u.ci] === r[t.ci]; }) ||
              (t === result && f.rows.some(function (q) { return q[t.ci] === r[t.ci] && terms.some(function (u) { return q[u.ci] !== r[u.ci]; }); })) ? ' of its own,' : t.op === '/' && v === zero ? ' other than 0,' : '';
            if (!bad && not) bad = at(i, t) + 'expected a number' + not + ' found ' + (safe(t.texts[i], 40) || 'a blank cell');
            if (bad || t === result) return;
            if (t.op === '*') { n *= v; over *= t.over; }
            else if (t.op === '/') { n *= t.over; over *= v; }
            else { add(); n = t.op === '-' ? -v : v; over = t.over; }
          });
          if (bad) return function () { return bad; };
          add();
          // rounded to the decimals of the result column, a half away from zero: / cuts off the rest
          var x = result.nums[i];
          all *= result.over;
          n = (all + all + ((all < zero) === (allOver < zero) ? allOver : -allOver)) / (allOver + allOver);
          if (n === x.n) return 0;
          if (Math.abs(Number(n - x.n)) / Math.pow(10, result.nums.max) <= fam.within) { near++; return 0; }
          return function (room) {
            var a = at(i, result) + 'expected ' + result.nums.write(n, x), z = ', found ' + safe(result.texts[i], 40);
            return a + ' (' + safe(terms.slice(0, -1).map(function (t, k) { return (k ? t.op + ' ' : '') + t.texts[i]; }).join(' '), Math.max(9, room - a.length - z.length - 3)) + ')' + z;
          };
        }).filter(Boolean);
        return { says: terms.map(function (t, k) { return (k ? t.op + ' ' : '') + (t.num || t.head); }).join(' '), wrong: wrong.length, first: wrong[0], near: near && ', ' + near + ' of them only within ' + fam.within };
      });
    });
  };
  ap.table_cell_click = function (rowSelector, columnSelector, target, targetCss, matchType, options) {
    var p = tableTry('table_cell_click', function () { return tablePick(rowSelector, columnSelector, matchType); }), cell = p.cell;
    var chosen = cell, lineText = '';
    if (target !== undefined && target !== null && target !== '') {
      var lines = tableLines(cell), lineMatches = lines.filter(function (x) { return tableMatch(x.text, target, matchType); });
      if (lineMatches.length > 1) throw new Error('table_cell_click: ambiguous line ' + norm(target) + '; found ' + lineMatches.length + ' matches');
      var line = lineMatches[0];
      if (!line) throw new Error(safe('table_cell_click: no line ' + norm(target) + '; cell has: ' + lines.map(function (x) { return x.text; }).join(', '), 190));
      lineText = line.text;
      if (targetCss) {
        var cur = line.el, hit = null;
        while (cur && cur !== cell && cell.contains(cur)) {
          var found = [].slice.call(cur.querySelectorAll(targetCss));
          if (found.length === 1 && !lines.some(function (other) { return other.el !== line.el && other.el.contains(found[0]); })) { hit = found[0]; break; }
          if (found.length > 1) throw new Error(safe('table_cell_click: ' + found.length + ' ' + targetCss + ' near ' + norm(target) + ', need 1', 190));
          cur = cur.parentElement;
        }
        if (!hit) throw new Error(safe('table_cell_click: 0 ' + targetCss + ' near ' + norm(target) + ', need 1', 190));
        chosen = hit;
      } else chosen = line.el;
    }
    if (ap.cx.all.highlightElements) lightUp(chosen, '#ff00ff');
    var detail = press(chosen, 'click');
    return safe(detail + '; ' + p.at + (lineText ? ' line ' + lineText : ''), 400 - p.more.length) + p.more;
  };
  var sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  ap.util = {
    norm: norm,
    safe: safe,
    roots: roots,
    shown: shown,
    lightUp: lightUp,
    press: function (el, how) {
      var prior = ap.last;
      how = how || 'click';
      var out = press(el, how);
      if (el && el.hasAttribute && el.hasAttribute('data-auto-probe-style')) {
        var old = el.getAttribute('data-auto-probe-style');
        if (old) el.setAttribute('style', old); else el.removeAttribute('style');
        el.removeAttribute('data-auto-probe-style');
      }
      ap.last = prior;
      return out;
    },
    sleep: sleep,
    treePath: treePath
  };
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
    sel = sel || (ap.cx.fam && ap.cx.fam.css || '');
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
    sel = sel || (ap.cx.fam && ap.cx.fam.css || '');
    secs = secs == null ? (ap.cx.fam && ap.cx.fam.secs) : secs;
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
  // ---- link checker (lib v31, sign-out names v32, other websites and HEAD only v34)
  // link_checker(options): find the broken links (a[href]) and images (img[src]) of the top page, mark them red, write
  // one console error for each and return 'ok 0 broken of 12' or 'broken 1 of 12: 404 https://...'. Every request is a
  // HEAD, never GET or anything else, also when a server refuses HEAD: such a link is not confirmed. A link to another
  // website is broken only when the page may read its 404 or 410. A page cannot tell a dead website from a live one that
  // keeps its answers from other sites (Cross-Origin-Resource-Policy), so no answer from there is not confirmed either.
  // Links were found but none got a clear answer: 'not sure: 0 of 3 confirmed', never ok.
  // An image from another site is judged by whether it drew. On a clean page nothing is added to the page at all.
  // The rules, the marks and the console words are a copy of another checker's: change them there and here together.
  var LINK_SKIP = /^(mailto|tel|javascript|data|blob|about|sms|ftp):/i;
  // a sign-out link, by its address or by any of its names: requesting one would end the session. Whole words only
  var LINK_OUT_URL = [
    /(?:^|[^a-z])(?:log|sign)(?:[-_+]|%20)?(?:out|off)(?![a-z])/i,
    // joined to other words (userlogoff): "blogoutlet" is left out too, which costs nothing
    /(?:log|sign)(?:out|off)/i,
    /end[-_]?session/i
  ];
  // the words anywhere in a name: "Log me out", "Sign out of all devices", "End my session". "Sign outdoors" and
  // "Catalog out of stock" are not
  var LINK_OUT_TEXT = [
    /(?:^|[^a-z])(?:log|sign)(?:ging|ing)?[\s_-]*(?:(?:me|us|you|yourself|everyone|(?:all|other|this)\s\w+)\s)?(?:out|off)(?![a-z])/i,
    // an icon's title runs into the text after it: ExitLog out
    /(?:Log|Sign)[\s_-]?(?:[Oo]ut|[Oo]ff)(?![a-z])/,
    /(?:^|[^a-z])end\s(?:(?:my|this|the)\s)?session(?![a-z])/i
  ];
  // links that may act when opened, here or on another website, by address or by name: a server may run the same code for
  // HEAD as for GET. Also joined to other words (deleteaccount). Leaving out a harmless link is better than calling one
  // that acts, so only the plain "deleted", "removed", "cancelled" and "cancellation" are let through
  var LINK_ACT = [
    /delet(?:e(?!d(?![a-z]))|ing)|remove(?!d(?![a-z]))|cancel(?!l?(?:ed|ations?)(?![a-z]))|deactivate/i,
    /destroy|revoke|terminate|purge|erase|(?:de|un)-?register|unsub(?!t|st)|un[\s_-]subscribe|opt[\s_-]?out/i,
    /clos(?:e|ing)[\s_-]*(?:(?:my|your|this|the|our)[\s_-]*)?account|account[\s_/-]*clos(?:e|ure)(?![a-z])/i,
    // a weaker word with a one-time key somewhere after it: confirm?token=..., verify/9f8a7b6c5d4e3f2a
    /(?:confirm|accept|invit|activat|verif|approv|declin|reject|reset|disabl|withdraw|cancell|delet|remov).*(?:[?&;](?:t|key|code|sig|signature|hash|otp|ticket|[\w-]*token)=|[/=](?=[^/?&]*\d)[\w-]{16,})/i
  ];
  // %64elete is delete. An address with a wrong escape in it is decoded as far as it goes
  var linkPlain = function (t) { return t.replace(/%[0-7][0-9a-f]/gi, function (h) { return String.fromCharCode(parseInt(h.slice(1), 16)); }); };
  var linkAny = function (list, t) { return list.some(function (re) { return re.test(t); }); };
  var LINK_DOT = ' ' + String.fromCharCode(183) + ' ';
  // zero-width characters and private-use icon-font glyphs are taken out: an icon must not hide the words beside it
  var linkNorm = function (s) { return norm(String(s || '').replace(/[\u200B-\u200D\u2060\uFEFF\uE000-\uF8FF]/g, '')); };
  // the text without what is hidden from screen readers: a ligature icon font draws its icon from a plain word
  // (<i aria-hidden="true">logout</i> Sign out), which no character filter can take out. Empty when nothing is hidden
  var linkShown = function (e) {
    if (!e.querySelector('[aria-hidden="true"]')) return '';
    var c = e.cloneNode(true);
    c.querySelectorAll('[aria-hidden="true"]').forEach(function (h) { h.remove(); });
    return linkNorm(c.textContent);
  };
  // every name a link can carry: its text, aria-label, the text aria-labelledby points to, title, then an img alt,
  // aria-label, title or svg title inside it, then its text without the hidden parts. The first is the name in the
  // report; ANY of them can make it a sign-out link
  var linkNames = function (e) {
    if (e.tagName === 'IMG') return [linkNorm(e.alt)].filter(Boolean);
    var ids = (e.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean);
    var names = [linkNorm(e.textContent), linkNorm(e.getAttribute('aria-label')),
      linkNorm(ids.map(function (id) { var l = document.getElementById(id); return l ? l.textContent : ''; }).join(' ')),
      linkNorm(e.getAttribute('title'))];
    e.querySelectorAll('img[alt], [aria-label], [title], svg title').forEach(function (d) {
      var own = [d.getAttribute('alt'), d.getAttribute('aria-label'), d.getAttribute('title')].filter(Boolean);
      (own.length || d.tagName === 'IMG' ? own : [d.textContent]).forEach(function (t) { names.push(linkNorm(t)); });
    });
    names.push(linkShown(e));
    return names.filter(Boolean);
  };
  var linkText = function (e) { return (linkNames(e)[0] || '').slice(0, 80); };
  var linkOut = function (e) { return linkNames(e).some(function (n) { return linkAny(LINK_OUT_TEXT, n); }); };
  // an image made 0 or 1 pixel big counts visits. Such a pixel often answers without a picture, so one that did not draw
  // is not broken
  var linkPixel = function (i) {
    return ['width', 'height'].every(function (k) { return parseFloat(i.style[k] || i.getAttribute(k)) <= 1; });
  };
  var linkWorks = function (s) { return s > 0 && s < 400; };
  // the only place that sends a request, and it only sends HEAD. Its status, 300 for a redirect that was not followed,
  // -1 for an answer the page may not read, 0 for none, -2 for none in time, -3 when the page's own service worker made the
  // answer up: only an answer of type cors comes from another website. It ends in time whatever fetch does
  var linkHead = function (url, timeout, how) {
    var ctl = new AbortController();
    return linkInTime(fetch(url, Object.assign({ method: 'HEAD', cache: 'no-store', signal: ctl.signal }, how)).then(function (r) {
      if (r.type === 'opaqueredirect') return 300;
      if (r.type === 'opaque') return -1;
      return how.mode && r.type !== 'cors' ? -3 : r.status;
    }), timeout, function () { ctl.abort(); });
  };
  // what p gives, 0 when it fails, -2 when it takes longer than ms
  var linkInTime = function (p, ms, stop) {
    return new Promise(function (done) {
      var timer = setTimeout(function () { done(-2); if (stop) stop(); }, ms);
      var end = function (s) { clearTimeout(timer); done(s); };
      p.then(end, function () { end(0); });
    });
  };
  // this site. The page cannot follow a link that redirects to another site, and that looks like no answer, so it is
  // asked again without following: a redirect is an answer. Not after a timeout. No answer takes two in a row, and so
  // does a server error. One of each settles nothing: -4
  var linkStatus = async function (url, timeout) {
    var ask = async function () {
      var s = await linkHead(url, timeout, { credentials: 'same-origin', referrerPolicy: 'same-origin', redirect: 'follow' });
      return s === 0 ? linkHead(url, timeout, { credentials: 'same-origin', referrerPolicy: 'same-origin', redirect: 'manual' }) : s;
    };
    var fails = function (s) { return s <= 0 || (s >= 500 && s !== 501); };
    var one = await ask();
    if (!fails(one)) return one;
    // a page behind the browser's own login box gives no answer while the box waits. Without credentials there is no box,
    // so a 401 then says that the page is there. Asked together with the second try, so it takes no extra time
    var bare = one === -2 ? linkHead(url, timeout, { credentials: 'omit', referrerPolicy: 'same-origin', redirect: 'follow' }) : 0;
    var two = await ask();
    if (two === -2 && await bare === 401) return 401;
    return fails(two) && (one > 0) !== (two > 0) ? -4 : two;
  };
  // another website: a readable answer when it allows one, else no-cors, which only shows that it was reached. left()
  // is what remains of the time all other websites share
  var linkFar = async function (url, timeout, left) {
    var s = await linkHead(url, Math.min(timeout, left()), { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (s !== 0) return s;
    return left() > 0 ? linkHead(url, Math.min(timeout, left()), { mode: 'no-cors', credentials: 'omit', referrerPolicy: 'no-referrer' }) : -2;
  };
  var linkStyle = function () {
    if (document.getElementById('lc-style')) return;
    var rule = function (sel, body) { return sel + String.fromCharCode(123) + body + String.fromCharCode(125); };
    var s = document.createElement('style');
    s.id = 'lc-style';
    s.textContent = [
      // outline, not border: it takes no space
      rule('[data-broken-link]', 'outline:3px solid #d0021b!important;outline-offset:2px!important'),
      rule('[data-lc-rel]', 'position:relative!important'),
      rule('[data-lc-badge]', 'position:absolute!important;left:-5px;bottom:calc(100% + 6px);top:auto;margin:0!important;' +
        'z-index:2147483647;background:#d0021b!important;color:#fff!important;' +
        'font:700 11px/1.4 system-ui,-apple-system,Segoe UI,Roboto,sans-serif!important;letter-spacing:0!important;' +
        'text-transform:none!important;text-decoration:none!important;white-space:nowrap;padding:1px 6px!important;' +
        'border-radius:3px;pointer-events:none;box-shadow:0 1px 2px rgba(0,0,0,.3)')
    ].join(String.fromCharCode(10));
    document.head.appendChild(s);
  };
  // the badge is an element with text, not ::after: the Dynamic match level passes an outline or an ::after badge. A
  // link's badge sits in the link, an image's in the image's offset parent; placed absolutely, it moves nothing
  var linkMark = function (e, label) {
    var b = document.createElement('span');
    b.setAttribute('data-lc-badge', '');
    b.setAttribute('aria-hidden', 'true');
    b.textContent = label;
    e.setAttribute('data-broken-link', label);
    if (e.tagName !== 'IMG') {
      if (getComputedStyle(e).position === 'static') e.setAttribute('data-lc-rel', '');
      e.appendChild(b);
      return;
    }
    b.style.left = e.offsetLeft + 'px';
    b.style.top = e.offsetTop + 'px';
    b.style.bottom = 'auto';
    (e.offsetParent || document.body).appendChild(b);
  };
  var linkUnmark = function () {
    var marked = document.querySelectorAll('[data-broken-link]'), s = document.getElementById('lc-style');
    document.querySelectorAll('[data-lc-badge]').forEach(function (b) { b.remove(); });
    marked.forEach(function (e) { e.removeAttribute('data-broken-link'); e.removeAttribute('data-lc-rel'); });
    if (s) s.remove();
    return marked.length;
  };
  // link_checker_clear(): take the marks off again
  ap.link_checker_clear = function () { return 'cleared ' + linkUnmark() + ' link mark(s)'; };
  ap.link_checker = async function () {
    // read so that a missing key means its default
    var o = ap.cx.fam || {}, marks = o.mark !== false && ap.cx.all.highlightElements;
    var timeout = o.timeout > 0 ? o.timeout : 5000, lanes = o.concurrency >= 1 ? Math.floor(o.concurrency) : 6;
    var skip = (Array.isArray(o.skip) ? o.skip : [o.skip]).filter(Boolean);
    // a step that times out must not leave an earlier ok as the js result
    ap.ret = 'link_checker running';
    linkUnmark();
    var targets = new Map(), external = new Set(), found = new Set(), out = new Map(), skipped = 0;
    var budget = o.externalTime > 0 ? o.externalTime : 8000;
    var add = function (e, raw, href, kind) {
      var u = null;
      raw = norm(raw);
      if (raw && raw.charAt(0) !== '#' && !LINK_SKIP.test(raw)) try { u = new URL(href); } catch (x) { u = null; }
      if (!u || !/^https?:$/.test(u.protocol)) { skipped++; return; }
      u.hash = '';
      var url = u.href, far = u.origin !== location.origin, path = linkPlain(u.pathname + u.search);
      found.add(url);
      if (skip.some(function (s) { return s instanceof RegExp ? url.search(s) >= 0 : url.indexOf(s) >= 0; })) { skipped++; return; }
      // an image from another site is judged on its own, not with a link to the same address
      var key = (far && kind === 'image' ? 'image ' : '') + url;
      if (kind === 'link') {
        if (far) external.add(url);
        if (far && o.external === false) return;
        // skipActions: false is for this site only
        if (o.skipSignOut !== false && (linkOut(e) || linkAny(LINK_OUT_URL, path))) out.set(key, 'sign-out');
        else if ((far || o.skipActions !== false) && !out.has(key) && (linkAny(LINK_ACT, (far ? u.hostname : '') + path) ||
          linkNames(e).some(function (n) { return linkAny(LINK_ACT, n); }))) out.set(key, 'may act');
      }
      if (targets.has(key)) targets.get(key).els.push(e);
      else targets.set(key, { url: url, els: [e], kind: kind, text: linkText(e), far: far });
    };
    document.querySelectorAll('a[href]').forEach(function (a) { add(a, a.getAttribute('href'), a.href, 'link'); });
    if (o.images !== false) document.querySelectorAll('img[src]').forEach(function (i) { add(i, i.getAttribute('src'), i.currentSrc || i.src, 'image'); });
    // dropped after the loop: a page can link to one sign-out address twice, once with other text
    var notAsked = [];
    out.forEach(function (why, key) {
      var t = targets.get(key);
      skipped += t.els.length;
      notAsked.push({ url: t.url, why: why, text: t.text });
      targets.delete(key);
    });

    var isFar = function (t) { return t.far && t.kind === 'link'; };
    var max = o.externalMax >= 0 ? Math.floor(o.externalMax) : 50, list = [], over = [], asked = 0;
    targets.forEach(function (t) { if (isFar(t) && ++asked > max) over.push(t.url); else list.push(t); });
    // a request the page's own security policy blocks looks like no answer, but the page is told about it
    var blocked = new Set(), onBlock = function (e) { if (e.disposition === 'enforce') blocked.add(e.blockedURI); };
    // a coded test can send the HEAD requests itself and read every status: see link_checker_head in the reference
    var outside = typeof window.link_checker_head === 'function' ? async function (url, left) {
      // -2: the answer didn't come back in time, which on a busy machine says nothing about the link
      for (var i = 0, s = 0; i < 2 && (s === 0 || s === -2) && left() > 0; i++) {
        var ms = Math.min(timeout, left());
        s = await linkInTime(Promise.resolve(window.link_checker_head(url, ms)), Math.min(ms + 1000, left() + 100));
      }
      // -5: the time was up after one try
      return i < 2 && (s === 0 || s === -2) ? -5 : Number(s);
    } : null;
    var ask = async function (t, left) {
      if (!isFar(t)) t.s = t.far ? 200 : await linkStatus(t.url, timeout);
      else if (!outside && location.protocol === 'https:' && t.url.indexOf('http:') === 0) t.unsure = 'http link on an https page';
      // 20: a browser's timer can end a moment early
      else if (left() <= 20) t.unsure = 'out of time';
      else {
        // a request that got less than its own timeout was cut off by the shared limit
        var cut = Date.now() + timeout;
        t.s = outside ? await outside(t.url, left) : await linkFar(t.url, timeout, left);
        if (t.s === -5 || (t.s <= 0 && t.s !== -1 && t.s !== -3 && left() <= 20 && Date.now() < cut)) t.unsure = 'out of time';
      }
      if (t.s <= 0 && t.s !== -1 && !navigator.onLine) t.unsure = 'offline';
    };
    var askAll = async function (ts, left) {
      var next = 0, lane = async function () { while (next < ts.length) await ask(ts[next++], left); };
      await Promise.all(Array.from({ length: Math.min(lanes, ts.length) }, lane));
      // some browsers send the policy event only after the request has failed
      if (ts.some(function (t) { return t.s === 0; })) await sleep(50);
    };
    // the verdict: why (broken), unsure (not confirmed), or neither (works). Then the console errors and the marks
    var online = false, judge = function (ts) {
      ts.forEach(function (t) {
        var s = t.s, imgs = t.els.filter(function (e) { return e.tagName === 'IMG'; });
        if (!t.unsure && !linkWorks(s)) {
          if (s === -1) t.unsure = 'status hidden';
          else if (s === -3) t.unsure = 'answered by this page itself';
          else if (s === -4) t.unsure = 'answered with an error once';
          else if (s <= 0 && blocked.has(t.url)) t.unsure = 'blocked by this page';
          else if (s === 404 || s === 410) t.why = String(s);
          // any other error may only be about HEAD, except a server error on this site, which came twice
          else if (s > 0 && (isFar(t) || s < 500 || s === 501)) t.unsure = 'answered ' + s;
          else if (s > 0) t.why = String(s);
          else if (isFar(t) && !online) t.unsure = 'no answer';
          else t.why = 'no answer';
        }
        // an image: what the browser drew decides, unless this site says that it is gone
        if (!imgs.length || s === 404 || s === 410) return;
        if (imgs.some(function (i) { return i.complete && i.naturalWidth > 0; }) && !t.far) t.why = t.unsure = '';
        else if ((t.far || t.unsure) && imgs.some(function (i) { return i.complete && i.naturalWidth === 0; })) {
          if (imgs.every(linkPixel)) t.unsure = t.unsure || 'invisible image';
          else { t.why = 'did not load'; t.unsure = ''; }
        }
        // a lazy image far down, or one still on its way: nothing has shown yet if it is there
        else if (t.far && !imgs.some(function (i) { return i.complete; })) t.unsure = 'image not loaded yet';
      });
      ts.filter(function (t) { return t.why; }).forEach(function (t) {
        console.error('[link-check] Broken ' + t.kind + LINK_DOT + t.why + ': ' + t.url + ' ' + DQ + t.text + DQ + ' on ' + location.href);
        if (marks) { linkStyle(); t.els.forEach(function (e) { linkMark(e, 'Broken link' + LINK_DOT + t.why); }); }
      });
    };
    var entry = function (t) { return { url: t.url, why: t.why || t.unsure, kind: t.kind, text: t.text, count: t.els.length, external: isFar(t) }; };
    var broken, unsure, sure;
    // the whole list, for code that can read the page: the js result is cut to 400 characters
    var tally = function (ts) {
      broken = ts.filter(function (t) { return t.why; });
      unsure = ts.filter(function (t) { return t.unsure; });
      sure = ts.filter(function (t) { return !t.unsure; }).map(function (t) { return t.url; });
      ap.link_report = { checked: sure, skipped: skipped, notAsked: notAsked, external: Array.from(external), overLimit: over, broken: broken.map(entry), unsure: unsure.map(entry) };
    };
    var line = function (tail) {
      if (!broken.length) return (sure.length || !found.size ? 'ok 0 broken of ' + sure.length : 'not sure: 0 of ' + found.size + ' confirmed') + tail;
      var words = broken.map(function (t) { return t.why + ' ' + t.url; }).join(', ');
      return safe('broken ' + broken.length + ' of ' + sure.length + ': ' + words, 400 - tail.length) + tail;
    };

    // this site first, with its marks and errors. Only then other websites, which share one time limit
    var near = list.filter(function (t) { return !isFar(t); }), farLinks = list.filter(isFar);
    document.addEventListener('securitypolicyviolation', onBlock);
    await askAll(near);
    judge(near);
    tally(near);
    if (farLinks.length) {
      ap.ret = safe('link_checker running, this site: ' + line(''), 400);
      var end = Date.now() + budget;
      await askAll(farLinks, function () { return end - Date.now(); });
      // no other website answered the test program at all: its machine may have no way out
      online = outside && farLinks.some(function (t) { return t.s > 0 || t.s === -1; });
      judge(farLinks);
      tally(list);
    }
    document.removeEventListener('securitypolicyviolation', onBlock);

    // '3 not confirmed: 2 status hidden, 1 no answer'
    var reasons = function (ts) {
      var n = new Map();
      ts.forEach(function (t) { var w = /^answered (?!by)/.test(t.unsure) ? 'answered with an error' : t.unsure; n.set(w, (n.get(w) || 0) + 1); });
      return ts.length ? ': ' + Array.from(n).map(function (x) { return x[1] + ' ' + x[0]; }).join(', ') : '';
    };
    var notes = [], here = unsure.filter(function (t) { return !isFar(t); }), there = unsure.filter(isFar), fars = farLinks.length;
    var acting = notAsked.filter(function (t) { return t.why === 'may act'; }).length;
    if (here.length) notes.push(here.length + ' links here not confirmed' + reasons(here));
    if (acting) notes.push(acting + ' links that may act skipped');
    // on most pages one sign-out link is skipped: only the console says so, unless nothing at all was confirmed
    if (notAsked.length > acting && !sure.length) notes.push((notAsked.length - acting) + ' sign-out links skipped');
    if (fars || over.length) {
      notes.push('external links: ' + fars + ' checked, ' + (over.length ? over.length + ' over the limit left out, ' : '') +
        broken.filter(isFar).length + ' broken, ' + there.length + ' not confirmed' + reasons(there));
    }
    if (notes.length || notAsked.length) {
      console.info(['[link-check] ' + (notes.join('; ') || notAsked.length + ' sign-out links skipped')].concat(unsure.map(function (t) {
        return 'not confirmed' + LINK_DOT + t.unsure + ': ' + t.url + ' ' + DQ + t.text + DQ;
      }), notAsked.map(function (t) { return 'skipped' + LINK_DOT + t.why + ': ' + t.url + ' ' + DQ + t.text + DQ; })).join(String.fromCharCode(10)));
    }
    if (o.external === false && external.size) notes.push(external.size + ' external links not checked');
    var tail = notes.length ? ' (' + notes.join('; ') + ')' : '';
    return line(tail);
  };
  // ---- end link checker
  // _raw: the bare functions, for the library itself. _wrapped: with their options and ap.ret, as __ap.<name>.
  // builtins: with their options, for an overlay's actions; a replacement in ap.<name> never changes them
  ap.builtins = {};
  ap._raw = {};
  ap._wrapped = {};
  // the actions that get a plain name, see below. extensions is an action without one
  ap.names = ['find_element', 'click_element', 'right_click_element', 'double_click_element', 'hover_element',
    'clear_highlights', 'block_next_click', 'what_was_clicked', 'wording_report', 'watch_hover', 'what_was_hovered',
    'results_table', 'rescue_failed_step', 'readout_piece', 'check_candidate', 'best_wording', 'close_table',
    'open_tree_node', 'wait_for_text', 'highlight_element', 'table_cell_get', 'table_cell_click', 'table_cell_validate', 'table_row_count', 'table_total_validate', 'table_rows_validate', 'table_math_validate', 'table_column_validate', 'table_sort_validate',
    'link_checker', 'link_checker_clear'];
  var ACTIONS = ap.names.concat('extensions');
  ACTIONS.forEach(function (k) { ap._raw[k] = ap[k]; });
  var resultsTableOriginal = ap.results_table;
  ACTIONS.forEach(function (k) {
    var f = ap._raw[k];
    var call = function (argv, built) {
      if (!cxDepth) cxBase = ap.cx || defaultCx;
      var split = splitOpts(k, argv), resolved = optResolve(k, split.perCall, ap.site || {}), oldCx;
      if (ap._actionContext && ap._actionContext.all) Object.keys(ap._actionContext.all).forEach(function (x) { if (!Object.prototype.hasOwnProperty.call(split.perCall, x)) resolved.all[x] = ap._actionContext.all[x]; });
      // a replacement that calls an original of its own group: the options of its own call still count, and what that
      // call ignored is told once, by the replacement
      var outer = built && ap._actionContext;
      if (outer && outer.of && outer.of === OPT_FN[k]) {
        Object.keys(outer.fam).forEach(function (x) { if (!Object.prototype.hasOwnProperty.call(split.perCall, x)) resolved.fam[x] = outer.fam[x]; });
        resolved.ignored = resolved.ignored.filter(function (x) { return outer.ignored.indexOf(x) < 0; });
      }
      // only a call through ap.<name> leaves its answer in ap.ret
      var tell = function (x) { if (!built) ap.ret = x; return x; };
      cxDepth++;
      oldCx = ap.cx;
      var myCx = ap.cx = { all: resolved.all, fam: resolved.fam, odd: resolved.ignored[0] };
      var ignored = resolved.ignored.map(function (x) { return String(x).replace(/\s+/g, ' '); });
      var noteText = ignored.length ? 'ignored: ' + ignored.join(', ') : '', note = noteText ? '; ' + noteText : '';
      if (note.length > 400) note = '; ' + noteText.slice(0, 395) + '...';
      // a nested call hands back the outer call's context; the last call to settle restores the base
      var settle = function () { cxDepth--; if (!cxDepth) ap.cx = cxBase; else if (ap.cx === myCx) ap.cx = oldCx; };
      var finish = function (x) { if (!note) return x; var s = String(x); if (k === 'results_table') return s + '\n' + note.slice(2); var room = 400 - note.length; if (s.length > room) s = room > 3 ? s.slice(0, room - 3) + '...' : ''; return s + note; };
      // with no note the error goes on untouched and ap.ret stays as it was, as before v28
      var fail = function (e) {
        settle();
        if (!note) throw e;
        var m = tell(finish(e && e.message || e));
        if (e instanceof Error || (e && typeof e === 'object' && 'message' in e)) {
          // a DOMException's message is a getter: give the instance its own message
          try { Object.defineProperty(e, 'message', { value: m, configurable: true, writable: true }); } catch (x) { /* frozen */ }
          if (e.message === m) throw e;
        }
        throw new Error(m);
      };
      var r;
      try { r = f.apply(ap, split.args); } catch (e) { return fail(e); }
      if (!r || typeof r.then !== 'function') { settle(); return tell(finish(r)); }
      // a promise (what_was_clicked waits for its flash): ap.ret gets the line, not the promise
      return r.then(function (x) { settle(); return tell(finish(x)); }, fail);
    };
    ap[k] = ap._wrapped[k] = function () { return call(arguments); };
    ap.builtins[k] = function () { return call(arguments, true); };
  });
  // the names before v9, kept so tests saved with them still run
  var OLD = { probe: 'find_element', clear: 'clear_highlights', arm: 'block_next_click', read: 'what_was_clicked',
    watch: 'watch_hover', seen: 'what_was_hovered', table: 'results_table', rescue: 'rescue_failed_step', chunk: 'readout_piece',
    proof: 'check_candidate', verdict: 'best_wording' };
  Object.keys(OLD).forEach(function (k) { ap[k] = ap[OLD[k]]; });
  // plain names: a step can say open_tree_node(...) instead of __ap.open_tree_node(...). Each one calls the
  // library loaded at call time. A name the page already uses for something else is left alone (ap.taken lists
  // it; call it as __ap.<name> there), so the library never breaks the app.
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
  var queued = window.__ap_ext || {};
  Object.keys(queued).forEach(function (n) {
    try { ap.extend(queued[n]); } catch (e) { var msg = e.message || String(e); if (!ap._ext[n]) ap._refused[n] = msg; ap.ret += '; overlay ' + n + ' refused: ' + msg; }
  });
  takeUp();
  return ap.ret;
})()
