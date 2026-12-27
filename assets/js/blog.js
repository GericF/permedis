/* Permedis blog: članci su sada prave stranice (blog/<adresa>/) koje gradi scripts/build.mjs.
   Ovo samo preusmjerava stare poveznice oblika blog/?clanak=<adresa> na nove. */
(function () {
  if (!document.querySelector('[data-blog-page]')) return;
  var slug = new URLSearchParams(location.search).get('clanak');
  if (slug && /^[a-z0-9-]+$/i.test(slug)) location.replace('./' + slug + '/');
})();
