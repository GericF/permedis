/* Permedis: gradi stranicu s blogom iz Sanityja.
   Pokretanje:  node scripts/build.mjs            (povlači članke iz Sanityja)
                node scripts/build.mjs --mock x.json  (probni podaci, za test)
   Rezultat je u mapi _site/, koju GitHub Actions objavi na GitHub Pages.

   Što radi:
   - kopira cijelu stranicu u _site/
   - za svaki članak napravi pravu stranicu: blog/<adresa>/ i en/blog/<adresa>/
   - na blog/ i en/blog/ upiše popis članaka u HTML
   - na početnoj (HR i EN) upiše 3 najnovija članka
   - napravi sitemap.xml
   Bez dodatnih paketa, samo Node 20+. */

import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const OUT = path.join(ROOT, '_site')
const SITE = 'https://permedis.com'
const PROJECT = 'xmkineh4', DATASET = 'production', API = 'v2025-02-19'
const SKIP = new Set(['.git', '.github', 'node_modules', 'scripts', 'studio', '_site', '.gitattributes', '.gitignore'])

/* ---------- podaci ---------- */
const IMG = '"url":asset->url,"dim":asset->metadata.dimensions,crop,hotspot,alt'
const BODY_IMG = `_type=="image"=>{${IMG},caption}`
const QUERY = `*[_type=="post"&&defined(slug.current)&&publishedAt<=now()]|order(publishedAt desc){
  "slug":slug.current,publishedAt,_updatedAt,title,titleEn,excerpt,excerptEn,
  "image":coverImage{${IMG}},
  "body":body[]{...,${BODY_IMG}},
  "bodyEn":bodyEn[]{...,${BODY_IMG}}
}`

async function loadPosts() {
  const i = process.argv.indexOf('--mock')
  if (i > -1) return JSON.parse(fs.readFileSync(process.argv[i + 1], 'utf8'))
  // api (ne apicdn): odmah nakon objave vraća najnoviju verziju
  const url = `https://${PROJECT}.api.sanity.io/${API}/data/query/${DATASET}?perspective=published&query=${encodeURIComponent(QUERY)}`
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Sanity ${res.status}: ${await res.text()}`)
  return (await res.json()).result
}

/* ---------- pomoćne ---------- */
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8')
const write = (p, s) => { const f = path.join(OUT, p); fs.mkdirSync(path.dirname(f), {recursive: true}); fs.writeFileSync(f, s) }

function copyDir(from, to) {
  fs.mkdirSync(to, {recursive: true})
  for (const e of fs.readdirSync(from, {withFileTypes: true})) {
    if (SKIP.has(e.name)) continue
    const a = path.join(from, e.name), b = path.join(to, e.name)
    e.isDirectory() ? copyDir(a, b) : fs.copyFileSync(a, b)
  }
}

function fmtDate(iso, en) {
  return new Intl.DateTimeFormat(en ? 'en-GB' : 'hr-HR', {day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Zagreb'}).format(new Date(iso))
}
const time = (iso, en) => `<time class="blog-date" datetime="${esc(iso)}">${esc(fmtDate(iso, en))}</time>`

/* Sanity slika s poštivanjem izreza i fokusa (isto kao prije u blog.js) */
function src(i, w, h) {
  const p = ['auto=format', 'w=' + w], d = i.dim, c = i.crop || {left: 0, right: 0, top: 0, bottom: 0}
  if (d && i.crop) p.push('rect=' + [c.left * d.width, c.top * d.height,
    (1 - c.left - c.right) * d.width, (1 - c.top - c.bottom) * d.height].map(Math.round).join(','))
  if (h) {
    p.push('h=' + h, 'fit=crop')
    if (i.hotspot) p.push('crop=focalpoint',
      'fp-x=' + Math.min(1, Math.max(0, (i.hotspot.x - c.left) / (1 - c.left - c.right))).toFixed(3),
      'fp-y=' + Math.min(1, Math.max(0, (i.hotspot.y - c.top) / (1 - c.top - c.bottom))).toFixed(3))
  } else p.push('fit=max')
  return i.url + '?' + p.join('&')
}
function img(i, w, h, {lazy = true, alt = i.alt || ''} = {}) {
  const size = h ? ` width="${w}" height="${h}"` :
    (i.dim ? ` width="${Math.min(w, i.dim.width)}" height="${Math.round(Math.min(w, i.dim.width) / i.dim.aspectRatio)}"` : '')
  return `<img src="${esc(src(i, w, h))}" alt="${esc(alt)}"${size}${lazy ? ' loading="lazy"' : ''} decoding="async">`
}

/* ---------- jezik ---------- */
function lang(p, en) {
  if (!en) return {title: p.title, excerpt: p.excerpt, body: p.body}
  if (!p.titleEn || !(p.bodyEn || []).length) return null
  return {title: p.titleEn, excerpt: p.excerptEn, body: p.bodyEn}
}
const T = {
  hr: {read: 'Pročitajte članak', back: 'Svi članci', empty: 'Prvi članci stižu uskoro.'},
  en: {read: 'Read article', back: 'All articles', empty: 'The first articles are coming soon.'}
}

/* ---------- kartice ---------- */
function card(p, L, href, en) {
  const media = p.image?.url ? img(p.image, 800, 533, {alt: ''}) : ''
  return `<a class="blog-card" href="${esc(href)}"><div class="blog-media">${media}</div>${time(p.publishedAt, en)}` +
    `<h3>${esc(L.title)}</h3>${L.excerpt ? `<p>${esc(L.excerpt)}</p>` : ''}<span class="blog-more">${(en ? T.en : T.hr).read}</span></a>`
}
function grid(posts, en, base) {
  return '<div class="blog-grid">' + posts.map(p => {
    const L = lang(p, en)
    return L ? card(p, L, `${base}${p.slug}/`, en) : ''
  }).join('') + '</div>'
}

/* ---------- tekst članka (Portable Text -> HTML) ---------- */
const MARK = {strong: 'strong', em: 'em', underline: 'u', 'strike-through': 's', code: 'code'}
function spans(b) {
  const defs = Object.fromEntries((b.markDefs || []).map(d => [d._key, d]))
  return (b.children || []).map(s => {
    let h = esc(s.text || '').replace(/\n/g, '<br>')
    for (const m of s.marks || []) {
      const d = defs[m]
      if (MARK[m]) h = `<${MARK[m]}>${h}</${MARK[m]}>`
      else if (d?._type === 'link' && /^(https?:|mailto:|tel:|\/|#)/i.test(d.href || '')) {
        const ext = /^https?:/i.test(d.href) && !d.href.includes('permedis.com')
        h = `<a href="${esc(d.href)}"${ext ? ' target="_blank" rel="noopener"' : ''}>${h}</a>`
      }
    }
    return h
  }).join('')
}
function body(blocks) {
  let out = '', stack = [] // otvorene liste: [{tag}]
  const close = n => { while (stack.length > n) out += `</li></${stack.pop()}>` }
  for (const b of blocks || []) {
    if (b._type === 'block' && b.listItem) {
      const lvl = b.level || 1, tag = b.listItem === 'number' ? 'ol' : 'ul'
      if (stack.length > lvl) close(lvl)
      if (stack.length === lvl && stack[lvl - 1] !== tag) close(lvl - 1)
      if (stack.length === lvl) out += '</li>'
      while (stack.length < lvl) { out += `<${tag}>`; stack.push(tag) }
      out += `<li>${spans(b)}`
      continue
    }
    close(0)
    if (b._type === 'block') {
      const t = /^(h2|h3|blockquote)$/.test(b.style) ? b.style : 'p'
      out += `<${t}>${spans(b)}</${t}>`
    } else if (b._type === 'image' && b.url) {
      out += `<figure>${img(b, 1440, 0)}${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ''}</figure>`
    }
  }
  close(0)
  return `<div class="blog-body">${out}</div>`
}

/* ---------- uređivanje HTML-a ---------- */
const setMeta = (html, sel, attr, value) => html.replace(new RegExp(`(<${sel}[^>]*?${attr}=")[^"]*(")`), (_, a, b) => a + esc(value) + b)
function setHead(html, {title, desc, url, image, type, alternates}) {
  html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>`)
  html = setMeta(html, 'meta name="description"', 'content', desc)
  html = setMeta(html, 'link rel="canonical"', 'href', url)
  html = setMeta(html, 'meta property="og:type"', 'content', type)
  html = setMeta(html, 'meta property="og:url"', 'content', url)
  html = setMeta(html, 'meta property="og:title"', 'content', title)
  html = setMeta(html, 'meta name="twitter:title"', 'content', title)
  html = setMeta(html, 'meta property="og:description"', 'content', desc)
  html = setMeta(html, 'meta name="twitter:description"', 'content', desc)
  if (image) {
    html = setMeta(html, 'meta property="og:image"', 'content', image)
    html = setMeta(html, 'meta name="twitter:image"', 'content', image)
  }
  html = html.replace(/<link rel="alternate" hreflang="[^"]*" href="[^"]*">\n?/g, '')
  const alt = Object.entries(alternates).map(([l, u]) => `<link rel="alternate" hreflang="${l}" href="${esc(u)}">`).join('\n')
  return html.replace(/(<link rel="canonical"[^>]*>)/, m => `${m}\n${alt}`)
}
/* relativne putanje za jednu razinu dublje */
const deeper = html => html.replace(/\b(href|src)="(?!https?:|mailto:|tel:|#|\/|data:|javascript:)([^"]*)"/g, '$1="../$2"')
const setLangLinks = (html, hr, en) => html
  .replace(/href="[^"]*"( data-lang="hr")/, `href="${hr}"$1`)
  .replace(/href="[^"]*"( data-lang="en")/, `href="${en}"$1`)
const fillDiv = (html, attr, inner) => html.replace(new RegExp(`(<div ${attr}[^>]*>)[\\s\\S]*?(</div>)`), (_, a, b) => a + inner + b)

/* ---------- stranice ---------- */
function listPage(posts, en) {
  const file = en ? 'en/blog/index.html' : 'blog/index.html'
  let html = read(file)
  const shown = posts.filter(p => lang(p, en))
  const inner = shown.length ? grid(shown, en, './') : `<p class="blog-note">${(en ? T.en : T.hr).empty}</p>`
  html = fillDiv(html, 'data-blog-page', inner)
  html = html.replace(/\s*<noscript>[\s\S]*?<\/noscript>/, '')
  write(file, html)
}

function articlePage(p, posts, en) {
  const L = lang(p, en)
  if (!L) return
  const hasEn = !!lang(p, true)
  let html = read(en ? 'en/blog/index.html' : 'blog/index.html')
  const pathHr = `/blog/${p.slug}/`, pathEn = `/en/blog/${p.slug}/`
  const url = SITE + (en ? pathEn : pathHr)
  const title = `${L.title} | Permedis`, desc = L.excerpt || ''
  const hero = p.image?.url ? src(p.image, 1200, 630) : null

  html = setHead(html, {
    title, desc, url, image: hero, type: 'article',
    alternates: hasEn ? {hr: SITE + pathHr, en: SITE + pathEn, 'x-default': SITE + pathHr} : {hr: SITE + pathHr, 'x-default': SITE + pathHr}
  })
  const ld = {
    '@context': 'https://schema.org', '@type': 'BlogPosting', headline: L.title, description: desc,
    datePublished: p.publishedAt, dateModified: p._updatedAt, inLanguage: en ? 'en' : 'hr',
    mainEntityOfPage: url, image: hero || undefined, author: {'@id': SITE + '/#org'}, publisher: {'@id': SITE + '/#org'}
  }
  html = html.replace('</head>', () => `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>\n</head>`)

  // jezični prekidač vodi na isti članak na drugom jeziku (ako postoji)
  html = en
    ? setLangLinks(html, `../../blog/${p.slug}/`, `../../en/blog/${p.slug}/`)
    : setLangLinks(html, `../blog/${p.slug}/`, hasEn ? `../en/blog/${p.slug}/` : '../en/blog/')
  html = html.replace(/\s*<script src="[^"]*blog\.js"[^>]*><\/script>/, '')
  html = html.replace(/\s*<section data-blog-intro[\s\S]*?<\/section>/, '')
  html = html.replace(/\s*<noscript>[\s\S]*?<\/noscript>/, '')
  html = deeper(html)

  const tx = en ? T.en : T.hr
  const article = `<article class="blog-article"><a class="blog-back" href="../">← ${tx.back}</a>${time(p.publishedAt, en)}` +
    `<h1>${esc(L.title)}</h1>${desc ? `<p class="blog-lead">${esc(desc)}</p>` : ''}` +
    (p.image?.url ? `<div class="blog-hero">${img(p.image, 1600, 900, {lazy: false})}</div>` : '') +
    body(L.body) + '</article>'
  // članak ima vlastiti razmak od vrha (nema uvodnog naslova bloga)
  html = html.replace(/(<section class="sec" style="[^"]*?padding: )72px( 24px 128px;)/, '$1112px$2')
  html = fillDiv(html, 'data-blog-page', article)
  write(`${en ? 'en/' : ''}blog/${p.slug}/index.html`, html)
}

function homePage(posts, en) {
  const file = en ? 'en/index.html' : 'index.html'
  let html = read(file)
  const shown = posts.filter(p => lang(p, en)).slice(0, 3)
  if (!shown.length) return write(file, html) // sekcija ostaje skrivena
  html = fillDiv(html, 'data-blog-cards', grid(shown, en, './blog/'))
  html = html.replace(/(<section id="blog"[^>]*?data-blog-latest) hidden/, '$1')
  write(file, html)
}

function sitemap(posts) {
  const urls = []
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, {withFileTypes: true})) {
      if (e.isDirectory()) walk(path.join(dir, e.name), rel + e.name + '/')
      else if (e.name === 'index.html') urls.push(rel)
    }
  }
  walk(OUT, '/')
  const mod = {}
  for (const p of posts) mod[`/blog/${p.slug}/`] = mod[`/en/blog/${p.slug}/`] = p._updatedAt.slice(0, 10)
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.sort().map(u => `  <url><loc>${SITE}${u}</loc>${mod[u] ? `<lastmod>${mod[u]}</lastmod>` : ''}</url>`).join('\n') + '\n</urlset>\n'
  write('sitemap.xml', xml)
}

/* ---------- pokretanje ---------- */
const posts = await loadPosts()
fs.rmSync(OUT, {recursive: true, force: true})
copyDir(ROOT, OUT)
for (const en of [false, true]) {
  listPage(posts, en)
  homePage(posts, en)
  for (const p of posts) articlePage(p, posts, en)
}
sitemap(posts)
console.log(`Gotovo: ${posts.length} članak/a. Stranica je u _site/`)
