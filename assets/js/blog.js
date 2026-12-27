/* Permedis blog: čita objavljene članke iz Sanityja.
   Nema tajnih ključeva: dataset je javan i samo za čitanje. */
(function () {
  'use strict';
  var PROJECT = 'xmkineh4', DATASET = 'production', API = 'v2025-02-19';
  var EN = document.documentElement.lang === 'en';
  var T = EN ? {
    read: 'Read article', back: 'All articles', empty: 'The first articles are coming soon.',
    error: 'Articles could not be loaded. Please try again later.',
    missing: 'This article does not exist or is not available in English.', loading: 'Loading…'
  } : {
    read: 'Pročitajte članak', back: 'Svi članci', empty: 'Prvi članci stižu uskoro.',
    error: 'Članke trenutačno nije moguće učitati. Pokušajte ponovno kasnije.',
    missing: 'Ovaj članak ne postoji ili je uklonjen.', loading: 'Učitavanje…'
  };
  var L = EN ? 'En' : '';
  var IMG = '"url":asset->url,"dim":asset->metadata.dimensions,crop,hotspot,alt';
  var FILTER = '_type=="post"&&defined(slug.current)&&publishedAt<=now()' +
    (EN ? '&&defined(titleEn)&&count(bodyEn)>0' : '');
  var CARD = '"slug":slug.current,publishedAt,"title":title' + L + ',"excerpt":excerpt' + L + ',"image":coverImage{' + IMG + '}';

  function query(q, params) {
    var u = 'https://' + PROJECT + '.apicdn.sanity.io/' + API + '/data/query/' + DATASET +
      '?perspective=published&query=' + encodeURIComponent(q);
    Object.keys(params || {}).forEach(function (k) {
      u += '&' + encodeURIComponent('$' + k) + '=' + encodeURIComponent(JSON.stringify(params[k]));
    });
    return fetch(u).then(function (r) {
      if (!r.ok) throw new Error('Sanity ' + r.status);
      return r.json();
    }).then(function (j) { return j.result; });
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function date(iso) {
    var n = el('time', 'blog-date', new Intl.DateTimeFormat(EN ? 'en-GB' : 'hr-HR',
      { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Zagreb' }).format(new Date(iso)));
    n.dateTime = iso;
    return n;
  }
  /* Poštuje izrez i fokus postavljen u Sanityju. */
  function src(i, w, h) {
    var p = ['auto=format', 'w=' + w], d = i.dim, c = i.crop || { left: 0, right: 0, top: 0, bottom: 0 };
    if (d && i.crop) p.push('rect=' + [c.left * d.width, c.top * d.height,
      (1 - c.left - c.right) * d.width, (1 - c.top - c.bottom) * d.height].map(Math.round).join(','));
    if (h) {
      p.push('h=' + h, 'fit=crop');
      if (i.hotspot) p.push('crop=focalpoint',
        'fp-x=' + Math.min(1, Math.max(0, (i.hotspot.x - c.left) / (1 - c.left - c.right))).toFixed(3),
        'fp-y=' + Math.min(1, Math.max(0, (i.hotspot.y - c.top) / (1 - c.top - c.bottom))).toFixed(3));
    } else p.push('fit=max');
    return i.url + '?' + p.join('&');
  }
  function image(i, w, h, lazy) {
    var n = el('img');
    n.alt = i.alt || '';
    if (lazy) n.loading = 'lazy';
    n.decoding = 'async';
    if (h) { n.width = w; n.height = h; }
    n.src = src(i, w, h);
    return n;
  }
  function card(p, base) {
    var a = el('a', 'blog-card'), m = el('div', 'blog-media');
    a.href = base + '?clanak=' + encodeURIComponent(p.slug);
    if (p.image && p.image.url) { var im = image(p.image, 800, 533, true); im.alt = ''; m.appendChild(im); }
    a.appendChild(m);
    a.appendChild(date(p.publishedAt));
    a.appendChild(el('h3', '', p.title));
    if (p.excerpt) a.appendChild(el('p', '', p.excerpt));
    a.appendChild(el('span', 'blog-more', T.read));
    return a;
  }
  function grid(posts, base) {
    var g = el('div', 'blog-grid');
    posts.forEach(function (p) { g.appendChild(card(p, base)); });
    return g;
  }

  /* Tekst članka (Portable Text) */
  var TAG = { strong: 'strong', em: 'em', underline: 'u', 'strike-through': 's', code: 'code' };
  function spans(b, to) {
    var defs = {};
    (b.markDefs || []).forEach(function (d) { defs[d._key] = d; });
    (b.children || []).forEach(function (s) {
      var n = document.createDocumentFragment();
      String(s.text || '').split('\n').forEach(function (t, i) {
        if (i) n.appendChild(el('br'));
        n.appendChild(document.createTextNode(t));
      });
      (s.marks || []).forEach(function (m) {
        var w, d = defs[m];
        if (TAG[m]) w = el(TAG[m]);
        else if (d && d._type === 'link' && /^(https?:|mailto:|tel:|\/|#)/i.test(d.href || '')) {
          w = el('a'); w.href = d.href;
          if (/^https?:/i.test(d.href) && new URL(d.href).host !== location.host) { w.target = '_blank'; w.rel = 'noopener'; }
        }
        if (w) { w.appendChild(n); n = w; }
      });
      to.appendChild(n);
    });
    return to;
  }
  function body(blocks) {
    var out = el('div', 'blog-body'), stack = [];
    (blocks || []).forEach(function (b) {
      if (b._type === 'block' && b.listItem) {
        var lvl = b.level || 1, tag = b.listItem === 'number' ? 'ol' : 'ul';
        while (stack.length > lvl || (stack.length === lvl && stack[lvl - 1].localName !== tag)) stack.pop();
        while (stack.length < lvl) {
          var list = el(tag), up = stack[stack.length - 1];
          (up ? (up.lastElementChild || up.appendChild(el('li'))) : out).appendChild(list);
          stack.push(list);
        }
        stack[stack.length - 1].appendChild(spans(b, el('li')));
        return;
      }
      stack = [];
      if (b._type === 'block') out.appendChild(spans(b, el(/^(h2|h3|blockquote)$/.test(b.style) ? b.style : 'p')));
      else if (b._type === 'image' && b.url) {
        var f = el('figure');
        f.appendChild(image(b, 1440, 0, true));
        if (b.caption) f.appendChild(el('figcaption', '', b.caption));
        out.appendChild(f);
      }
    });
    return out;
  }
  function meta(sel, attr, v) { var n = document.head.querySelector(sel); if (n) n.setAttribute(attr, v); }

  function article(root, p) {
    var site = 'https://permedis.com', path = (EN ? '/en' : '') + '/blog/?clanak=' + encodeURIComponent(p.slug);
    var desc = p.excerpt || '', title = p.title + ' | Permedis';
    document.title = title;
    meta('meta[name="description"]', 'content', desc);
    meta('link[rel="canonical"]', 'href', site + path);
    meta('meta[property="og:type"]', 'content', 'article');
    meta('meta[property="og:url"]', 'content', site + path);
    ['meta[property="og:title"]', 'meta[name="twitter:title"]'].forEach(function (s) { meta(s, 'content', title); });
    ['meta[property="og:description"]', 'meta[name="twitter:description"]'].forEach(function (s) { meta(s, 'content', desc); });
    var hero = p.image && p.image.url;
    if (hero) ['meta[property="og:image"]', 'meta[name="twitter:image"]'].forEach(function (s) { meta(s, 'content', src(p.image, 1200, 630)); });
    var q = '?clanak=' + encodeURIComponent(p.slug);
    document.head.querySelectorAll('link[hreflang]').forEach(function (n) {
      if (n.hreflang === 'en' && !p.hasEn) n.remove(); else n.href += q;
    });
    document.querySelectorAll('[data-lang]').forEach(function (n) {
      if (n.dataset.lang === 'hr' || p.hasEn) n.href = n.getAttribute('href') + q;
    });
    var ld = el('script'); ld.type = 'application/ld+json';
    ld.textContent = JSON.stringify({
      '@context': 'https://schema.org', '@type': 'BlogPosting', headline: p.title, description: desc,
      datePublished: p.publishedAt, dateModified: p._updatedAt, inLanguage: EN ? 'en' : 'hr', mainEntityOfPage: site + path,
      image: hero ? src(p.image, 1200, 630) : undefined, publisher: { '@id': site + '/#org' }
    });
    document.head.appendChild(ld);

    var a = el('article', 'blog-article'), back = el('a', 'blog-back', '← ' + T.back);
    back.href = './';
    a.appendChild(back);
    a.appendChild(date(p.publishedAt));
    a.appendChild(el('h1', '', p.title));
    if (desc) a.appendChild(el('p', 'blog-lead', desc));
    if (hero) { var m = el('div', 'blog-hero'); m.appendChild(image(p.image, 1600, 900, false)); a.appendChild(m); }
    a.appendChild(body(p.body));
    root.replaceChildren(a);
  }
  function note(root, text, back) {
    root.replaceChildren(el('p', 'blog-note', text));
    if (back) { var a = el('a', 'blog-back', '← ' + T.back); a.href = './'; root.prepend(a); }
  }

  /* Početna: tri najnovija članka. Dok članaka nema, sekcija ostaje skrivena. */
  var home = document.querySelector('[data-blog-latest]');
  if (home) query('*[' + FILTER + ']|order(publishedAt desc)[0...3]{' + CARD + '}').then(function (posts) {
    if (!posts.length) return;
    home.querySelector('[data-blog-cards]').replaceChildren(grid(posts, './blog/'));
    home.hidden = false;
  }).catch(function (e) { console.error(e); });

  /* Stranica bloga: popis ili jedan članak (?clanak=adresa). */
  var page = document.querySelector('[data-blog-page]');
  if (page) {
    var slug = new URLSearchParams(location.search).get('clanak');
    var intro = document.querySelector('[data-blog-intro]');
    if (slug) intro.hidden = true;
    note(page, T.loading);
    (slug
      ? query('*[' + FILTER + '&&slug.current==$slug][0]{' + CARD + ',_updatedAt,"hasEn":defined(titleEn)&&count(bodyEn)>0,"body":body' + L +
          '[]{...,_type=="image"=>{' + IMG + '}}}', { slug: slug }).then(function (p) {
          if (p) return article(page, p);
          meta('meta[name="robots"]', 'content', 'noindex, follow');
          note(page, T.missing, true);
        })
      : query('*[' + FILTER + ']|order(publishedAt desc)[0...100]{' + CARD + '}').then(function (posts) {
          if (posts.length) page.replaceChildren(grid(posts, './')); else note(page, T.empty);
        })
    ).catch(function (e) { console.error(e); note(page, T.error, !!slug); });
  }
})();
