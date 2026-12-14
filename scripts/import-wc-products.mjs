import fs from 'fs';
import readline from 'readline';

const DUMP = process.argv[2];
if (!DUMP) { console.log('Use: node scripts\\import-wc-products.mjs "<dump.sql>"'); process.exit(1); }

function parseRow(line) {
  let s = line.trim();
  if (!s.startsWith('(')) return null;
  s = s.slice(1);
  const out = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === "'") {
      let v = '';
      i++;
      while (i < s.length) {
        const c = s[i];
        if (c === '\\') {
          const n = s[i + 1];
          v += n === 'n' ? '\n' : n === 'r' ? '\r' : n === 't' ? '\t' : n === '0' ? '\0' : n;
          i += 2;
        } else if (c === "'" && s[i + 1] === "'") { v += "'"; i += 2; }
        else if (c === "'") { i++; break; }
        else { v += c; i++; }
      }
      out.push(v);
    } else if (ch === ',' || ch === ' ') { i++; }
    else if (ch === ')') { break; }
    else {
      let j = i;
      while (j < s.length && s[j] !== ',' && s[j] !== ')') j++;
      const t = s.slice(i, j).trim();
      out.push(t === 'NULL' ? null : Number(t));
      i = j;
    }
  }
  return out;
}

const decode = (t) => t.replace(/&amp;/g, '&').replace(/&#039;/g, "'").replace(/&quot;/g, '"');

const terms = new Map();
const taxRows = [];
let table = null;
const rl = readline.createInterface({ input: fs.createReadStream(DUMP, { encoding: 'utf8' }), crlfDelay: Infinity });
for await (const line of rl) {
  if (line.startsWith('INSERT INTO `')) {
    const m = line.match(/^INSERT INTO `(\w+)`/);
    table = m ? m[1] : null;
    continue;
  }
  if (!line.startsWith('(')) { if (line.trim() !== '' && !line.startsWith('--')) table = null; continue; }
  if (table === 'wp_terms') {
    const r = parseRow(line);
    if (r) terms.set(r[0], { name: decode(r[1]), slug: r[2] });
  } else if (table === 'wp_term_taxonomy') {
    const r = parseRow(line);
    if (r && r[2] === 'product_cat') taxRows.push({ id: r[1], parent: r[4], count: r[5] });
  }
}

const byId = new Map(taxRows.map((t) => [t.id, t]));
function pathOf(id) {
  const parts = [];
  let cur = id, guard = 0;
  while (cur && guard++ < 10) {
    const t = terms.get(cur);
    if (!t) break;
    parts.unshift(t.slug);
    cur = byId.get(cur)?.parent || 0;
  }
  return parts.join('/');
}

const cats = taxRows.map((t) => ({ id: t.id, parent: t.parent, count: t.count, name: terms.get(t.id)?.name, slug: terms.get(t.id)?.slug, path: pathOf(t.id) }));
cats.sort((a, b) => a.path.localeCompare(b.path));
for (const c of cats) console.log(String(c.id).padStart(4), 'p=' + String(c.parent).padEnd(4), 'n=' + String(c.count).padEnd(4), c.path);

const slugs = new Map();
for (const c of cats) slugs.set(c.slug, (slugs.get(c.slug) || 0) + 1);
const dups = [...slugs].filter(([, n]) => n > 1);
console.log('\nTotal categories:', cats.length, '| duplicate slugs:', dups.length ? dups.map(d => d[0]).join(', ') : 'none');
{
const posts = new Map(), meta = new Map(), attached = new Map(), rels = new Map(), lookup = new Map(), tax = new Map();
const KEYS = new Set(['_sku', '_regular_price', '_sale_price', '_stock', '_thumbnail_id', '_product_image_gallery']);
let t2 = null;
const rl2 = readline.createInterface({ input: fs.createReadStream(DUMP, { encoding: 'utf8' }), crlfDelay: Infinity });
for await (const line of rl2) {
  if (line.startsWith('INSERT INTO `')) { const m = line.match(/^INSERT INTO `(\w+)`/); t2 = m ? m[1] : null; continue; }
  if (!line.startsWith('(')) { if (line.trim() !== '' && !line.startsWith('--')) t2 = null; continue; }
  if (t2 === 'wp_posts') {
    const r = parseRow(line);
    if (r && (r[20] === 'product' || r[20] === 'product_variation')) posts.set(r[0], { content: r[4], excerpt: r[6], title: r[5], status: r[7], slug: r[11], parent: r[17], type: r[20] });
  } else if (t2 === 'wp_postmeta') {
    const r = parseRow(line);
    if (!r) continue;
    const key = r[2];
    if (key === '_wp_attached_file') attached.set(r[1], r[3]);
    else if (KEYS.has(key) || (typeof key === 'string' && key.startsWith('attribute_'))) {
      if (!meta.has(r[1])) meta.set(r[1], {});
      meta.get(r[1])[key] = r[3];
    }
  } else if (t2 === 'wp_term_relationships') {
    const r = parseRow(line);
    if (r) { if (!rels.has(r[0])) rels.set(r[0], []); rels.get(r[0]).push(r[1]); }
  } else if (t2 === 'wp_term_taxonomy') {
    const r = parseRow(line);
    if (r) tax.set(r[0], { term: r[1], taxonomy: r[2] });
  } else if (t2 === 'wp_wc_product_meta_lookup') {
    const r = parseRow(line);
    if (r) lookup.set(r[0], { sku: r[1], min: r[4], stock: r[7], status: r[8], tax: r[13] });
  }
}
console.log('\n=== PRODUCTS DRY RUN ===');
const pub = [...posts].filter(([, p]) => p.status === 'publish');
const typeOf = (id) => { for (const tt of rels.get(id) || []) { const x = tax.get(tt); if (x && x.taxonomy === 'product_type') return terms.get(x.term)?.slug; } return '?'; };
const prods = pub.filter(([, p]) => p.type === 'product');
const vars = pub.filter(([, p]) => p.type === 'product_variation');
const cnt = {};
for (const [id] of prods) { const k = typeOf(id); cnt[k] = (cnt[k] || 0) + 1; }
console.log('Published products:', prods.length, JSON.stringify(cnt), '| published variations:', vars.length);
const orphan = vars.filter(([, p]) => !posts.get(p.parent) || posts.get(p.parent).status !== 'publish');
console.log('Variations without published parent:', orphan.length);
const varCount = new Map();
for (const [, p] of vars) varCount.set(p.parent, (varCount.get(p.parent) || 0) + 1);
const varNoKids = prods.filter(([id]) => typeOf(id) === 'variable' && !varCount.has(id));
console.log('Variable products with 0 variations:', varNoKids.length, varNoKids.map(([id]) => id).join(','));
const skuOf = (id) => (meta.get(id)?._sku || lookup.get(id)?.sku || '').trim();
console.log('Products without SKU:', prods.filter(([id]) => !skuOf(id)).length, '| variations without SKU:', vars.filter(([id]) => !skuOf(id)).length);
const skuSeen = new Map();
for (const [id] of [...prods, ...vars]) { const s = skuOf(id); if (s) skuSeen.set(s, (skuSeen.get(s) || 0) + 1); }
console.log('Duplicate SKUs:', [...skuSeen].filter(([, n]) => n > 1).map(([s, n]) => s + 'x' + n).join(', ') || 'none');
const slugSeen = new Map();
for (const [, p] of prods) slugSeen.set(p.slug, (slugSeen.get(p.slug) || 0) + 1);
console.log('Duplicate product slugs:', [...slugSeen].filter(([, n]) => n > 1).map(([s]) => s).join(', ') || 'none');
const emptyTax = [...prods, ...vars].filter(([id]) => lookup.get(id)?.tax === '');
console.log('Empty tax_class rows:', emptyTax.length);
for (const [id, p] of emptyTax.slice(0, 60)) console.log('  ', id, p.type === 'product' ? 'P' : 'V', p.title);
const noLookup = prods.filter(([id]) => !lookup.has(id) || lookup.get(id).min === null);
console.log('Products with missing/NULL lookup price:', noLookup.length, noLookup.slice(0, 20).map(([id]) => id).join(','));
const okImg = (p) => typeof p === 'string' && /^\d{4}\/\d{2}\/[^\/]+\.(jpg|jpeg|png|webp|gif|avif)$/i.test(p);
let noThumb = 0, badThumb = 0, gal = 0, badGal = 0;
for (const [id] of prods) {
  const m = meta.get(id) || {};
  if (!m._thumbnail_id) noThumb++; else if (!okImg(attached.get(String(m._thumbnail_id)) ?? attached.get(Number(m._thumbnail_id)))) badThumb++;
  if (m._product_image_gallery) for (const g of String(m._product_image_gallery).split(',').filter(Boolean)) { gal++; if (!okImg(attached.get(g) ?? attached.get(Number(g)))) badGal++; }
}
console.log('Products with no thumbnail:', noThumb, '| thumbnail not a valid image:', badThumb, '| gallery ids:', gal, '| bad gallery ids:', badGal);
const depth = new Map(cats.map((c) => [c.id, c.path.split('/').length]));
let shown = 0;
for (const [id, p] of prods) {
  if (shown++ >= 5) break;
  const ids = (rels.get(id) || []).filter((tt) => tax.get(tt)?.taxonomy === 'product_cat');
  ids.sort((a, b) => (depth.get(b) || 0) - (depth.get(a) || 0));
  console.log('Sample', id, p.slug, '| primary:', cats.find((c) => c.id === ids[0])?.path, '| cats:', ids.length);
}

console.log('VARCHK --- orphan variations');
for (const [id, p] of orphan) {
  const par = posts.get(p.parent);
  console.log('VARCHK orphan', id, 'parent=' + p.parent, 'parentStatus=' + (par ? par.status : 'missing'), '|', par ? par.title : '');
}
const vk = new Map();
for (const [id] of vars) {
  const m = meta.get(id) || {};
  for (const k of Object.keys(m)) if (k.startsWith('attribute_')) vk.set(k, (vk.get(k) || 0) + 1);
}
console.log('VARCHK attribute keys:', JSON.stringify([...vk]));
let nn = 0;
for (const [id, p] of vars) {
  if (nn++ >= 4) break;
  console.log('VARCHK sample', id, 'parent=' + p.parent, JSON.stringify(meta.get(id) || {}), JSON.stringify(lookup.get(id) || null));
}

console.log('BUILD --- objects');
const catById = new Map(cats.map((c) => [c.id, c]));
const nameBySlug = new Map([...terms.values()].map((t) => [t.slug, t.name]));
const img1 = (aid) => { const p = attached.get(Number(aid)); return okImg(p) ? '/wp-content/uploads/' + p : null; };
const rate = (id, parent) => { let t = lookup.get(id)?.tax; if (t === 'parent') t = lookup.get(parent)?.tax; const m2 = /gst-(\d+)/.exec(t || ''); return m2 ? Number(m2[1]) : 5; };
const built = [];
const prodSlugs = new Set(prods.map(([, p]) => p.slug));
for (const [id, p] of prods) {
  const m = meta.get(id) || {}, lk = lookup.get(id) || {};
  const kids = vars.filter(([vid, v]) => v.parent === id);
  const images = [];
  if (m._thumbnail_id) images.push(img1(m._thumbnail_id));
  for (const g of String(m._product_image_gallery || '').split(',').filter(Boolean)) images.push(img1(g));
  const imgs = [...new Set(images.filter(Boolean))];
  const reg = Math.round(Number(m._regular_price) || 0), sale = Math.round(Number(m._sale_price) || 0);
  const kidRegs = kids.map(([vid]) => Math.round(Number(meta.get(vid)?._regular_price) || 0));
  const price = Math.round(Number(lk.min) || sale || reg || 0);
  const mrp = Math.max(reg, ...kidRegs, 0) || null;
  const cids = (rels.get(id) || []).filter((tt) => tax.get(tt)?.taxonomy === 'product_cat').sort((a, b) => (depth.get(b) || 0) - (depth.get(a) || 0));
  const variants = kids.map(([vid, v]) => {
    const vm = meta.get(vid) || {}, cs = vm.attribute_pa_color || 'default';
    return { woo_id: vid, color: nameBySlug.get(cs) || cs, slug: p.slug + '-' + cs, sku: (skuOf(vid) || null), price_override: Math.round(Number(lk.min) === Number(lookup.get(vid)?.min) ? 0 : (lookup.get(vid)?.min || 0)) || null, own_price: Math.round(Number(lookup.get(vid)?.min) || 0), images: [img1(vm._thumbnail_id)].filter(Boolean), stock: Number(vm._stock ?? lookup.get(vid)?.stock ?? 0) || 0 };
  });
  built.push({ woo_id: id, name: p.title, slug: p.slug, type: kids.length ? 'variable' : 'simple', sku: skuOf(id) || null, price, mrp, gst_rate: rate(id, p.parent), images: imgs, category_id: catById.get(cids[0])?.id, category_name: catById.get(cids[0])?.name, category_names: cids.map((c) => catById.get(c)?.name).filter(Boolean), stock: Number(m._stock ?? lk.stock ?? 0) || 0, in_stock: lk.status === 'instock', fabric: attrNames(id, 'pa_saree-fabric')[0] || null, origin: attrNames(id, 'pa_country-of-origin')[0] || null, colors: attrNames(id, 'pa_color'), desc_len: (p.content || '').length, variants });
}
function attrNames(id, taxo) { return (rels.get(id) || []).map((tt) => tax.get(tt)).filter((x) => x && x.taxonomy === taxo).map((x) => terms.get(x.term)?.name).filter(Boolean); }
const allVs = built.flatMap((b) => b.variants);
const vslugSeen = new Map();
for (const v of allVs) vslugSeen.set(v.slug, (vslugSeen.get(v.slug) || 0) + 1);
console.log('BUILD products:', built.length, '| variants:', allVs.length);
console.log('BUILD variant slug dup:', [...vslugSeen].filter(([, n]) => n > 1).map(([s]) => s).join(', ') || 'none', '| clash with product slug:', allVs.filter((v) => prodSlugs.has(v.slug)).map((v) => v.slug).join(', ') || 'none');
console.log('BUILD price 0:', built.filter((b) => !b.price).length, '| mrp < price:', built.filter((b) => b.mrp && b.mrp < b.price).length, '| no category:', built.filter((b) => !b.category_id).length, '| no images:', built.filter((b) => !b.images.length).length, '| empty description:', built.filter((b) => !b.desc_len).length);
console.log('BUILD in_stock false:', built.filter((b) => !b.in_stock).length, '| title has Sutisaree:', built.filter((b) => /suti/i.test(b.name)).length);
const sv = built.find((b) => b.type === 'variable');
console.log('BUILD sample simple:', JSON.stringify(built.find((b) => b.type === 'simple')).slice(0, 900));
console.log('BUILD sample variable:', JSON.stringify({ ...sv, variants: sv.variants.slice(0, 2), images: sv.images.slice(0, 2) }).slice(0, 1400));

console.log('PWRITE --- products write plan');
(async () => {
  const WRITE = process.argv.includes('--write');
  const limArg = process.argv.find((a) => a.startsWith('--limit='));
  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const LIMIT = limArg ? Number(limArg.split('=')[1]) : 0;
  const ONLY = onlyArg ? String(onlyArg.split('=')[1]) : '';
  const BATCH = 25;
  const BAD = new Set(['newly-added-sarees', 'uncategorized']);
  const { createClient } = await import('@supabase/supabase-js');
  const sb = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
  console.log('PWRITE host:', new URL(process.env.SUPABASE_URL).host, '| mode:', WRITE ? 'WRITE' : 'DRY RUN', '| limit:', LIMIT || 'none', '| only:', ONLY || 'none');

  const dec = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&#039;/g, "'").replace(/&quot;/g, '"').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(Number(n)));

  async function fetchAll(table, cols) {
    const out = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(table).select(cols).order('id').range(from, from + 999);
      if (error) throw new Error(table + ' read: ' + error.message);
      out.push(...data);
      if (data.length < 1000) break;
    }
    return out;
  }

  const catRows = await fetchAll('categories', 'id,slug');
  const uuidBySlug = new Map(catRows.map((r) => [r.slug, r.id]));
  const exProd = await fetchAll('products', 'id,slug,sku');
  const exVar = await fetchAll('product_variants', 'id,slug,sku');
  const exSlug = new Set(exProd.map((r) => r.slug));
  const exSku = new Set(exProd.map((r) => r.sku).filter(Boolean));
  const exVSlug = new Set(exVar.map((r) => r.slug));
  const exVSku = new Set(exVar.map((r) => r.sku).filter(Boolean));
  console.log('PWRITE supabase now: categories', catRows.length, '| products', exProd.length, '| variants', exVar.length);

  const pById = new Map(prods.map(([id, p]) => [String(id), p]));

  function pickCats(wooId) {
    const tts = (rels.get(wooId) || []).filter((tt) => tax.get(tt)?.taxonomy === 'product_cat');
    const list = tts.map((tt) => ({ c: catById.get(tt), d: depth.get(tt) || 0 })).filter((x) => x.c);
    const bad = (x) => (BAD.has(x.c.slug) ? 1 : 0);
    list.sort((a, b) => (b.d - a.d) || (bad(a) - bad(b)));
    const names = list.filter((x) => !(x.c.slug === 'uncategorized' && list.length > 1)).map((x) => dec(x.c.name));
    return { primary: list[0] ? list[0].c : null, names };
  }

  function stockOf(b) {
    const vSum = b.variants.reduce((s, v) => s + v.stock, 0);
    return b.type === 'variable' && !b.stock ? vSum : b.stock;
  }

  function mkRow(b) {
    const p = pById.get(String(b.woo_id)) || {};
    const pc = pickCats(b.woo_id);
    const uuid = pc.primary ? (uuidBySlug.get(pc.primary.slug) || null) : null;
    const stock = stockOf(b);
    return {
      missingCat: !uuid,
      row: {
        name: dec(b.name),
        slug: b.slug,
        description: p.content || p.excerpt || null,
        price: b.price,
        mrp: b.mrp && b.mrp >= b.price ? b.mrp : null,
        category_id: uuid,
        category_name: pc.primary ? dec(pc.primary.name) : null,
        category_names: pc.names,
        fabric: b.fabric,
        origin: b.origin,
        colors: b.colors,
        images: b.images,
        stock_quantity: stock,
        available_quantity: stock,
        in_stock: b.in_stock,
        gst_rate: b.gst_rate,
        brand: 'Misha Boutique',
        sku: b.sku,
        final_price: b.price,
      },
    };
  }

  function mkVariants(b, productId) {
    return b.variants.map((v, i) => ({
      product_id: productId,
      color: String(v.color).toLowerCase() === 'default' ? 'Default' : v.color,
      slug: v.slug,
      images: v.images,
      price_override: v.price_override,
      is_default: i === 0,
      sku: v.sku,
    }));
  }

  let cand = built.filter((b) => !ONLY || String(b.woo_id) === ONLY);
  const already = [], conflicts = [], todoAll = [];
  for (const b of cand) {
    if (exSlug.has(b.slug)) { already.push(b); continue; }
    let why = '';
    if (b.sku && exSku.has(b.sku)) why = 'sku exists ' + b.sku;
    for (const v of b.variants) {
      if (exVSlug.has(v.slug) || exSlug.has(v.slug) || prodSlugs.has(v.slug)) why = why || 'variant slug clash ' + v.slug;
      if (v.sku && exVSku.has(v.sku)) why = why || 'variant sku exists ' + v.sku;
    }
    if (why) conflicts.push({ woo_id: b.woo_id, slug: b.slug, why }); else todoAll.push(b);
  }
  const todo = LIMIT ? todoAll.slice(0, LIMIT) : todoAll;
  const nVar = todo.reduce((s, b) => s + b.variants.length, 0);
  const rowsPreview = todo.map(mkRow);
  console.log('PWRITE candidates:', cand.length, '| already in db (skip):', already.length, '| conflicts (skip):', conflicts.length, '| to insert:', todo.length);
  console.log('PWRITE plan: products', todo.length, '| variants', nVar, '| sizes', nVar, '| batches', Math.ceil(todo.length / BATCH));
  console.log('PWRITE missing category uuid:', rowsPreview.filter((r) => r.missingCat).length, '| in_stock false:', rowsPreview.filter((r) => !r.row.in_stock).length, '| stock 0:', rowsPreview.filter((r) => !r.row.stock_quantity).length);
  for (const c of conflicts.slice(0, 20)) console.log('PWRITE CONFLICT', c.woo_id, c.slug, c.why);
  if (rowsPreview[0]) console.log('PWRITE sample row:', JSON.stringify(rowsPreview[0].row).slice(0, 900));
  const sv = todo.find((b) => b.variants.length);
  if (sv) console.log('PWRITE sample variants:', JSON.stringify(mkVariants(sv, 'PRODUCT_UUID').slice(0, 2)).slice(0, 700));
  if (!WRITE) { console.log('PWRITE dry run: kuch likha nahi'); return; }
  if (rowsPreview.some((r) => r.missingCat)) { console.log('PWRITE ROK: kuch products ki category uuid nahi mili, pehle dry run dekho'); return; }

  let doneP = 0, doneV = 0;
  for (let i = 0; i < todo.length; i += BATCH) {
    const chunk = todo.slice(i, i + BATCH);
    const prodIds = [], varIds = [];
    try {
      const { data: pd, error: e1 } = await sb.from('products').insert(chunk.map((b) => mkRow(b).row)).select('id,slug');
      if (e1) throw new Error('products insert: ' + e1.message);
      pd.forEach((r) => prodIds.push(r.id));
      const pidBySlug = new Map(pd.map((r) => [r.slug, r.id]));
      const varRows = chunk.flatMap((b) => mkVariants(b, pidBySlug.get(b.slug)));
      if (varRows.length) {
        const { data: vd, error: e2 } = await sb.from('product_variants').insert(varRows).select('id,slug');
        if (e2) throw new Error('variants insert: ' + e2.message);
        vd.forEach((r) => varIds.push(r.id));
        const vidBySlug = new Map(vd.map((r) => [r.slug, r.id]));
        const sizeRows = chunk.flatMap((b) => b.variants.map((v) => ({ variant_id: vidBySlug.get(v.slug), size: 'Free Size', stock_quantity: v.stock })));
        const { error: e3 } = await sb.from('product_variant_sizes').insert(sizeRows);
        if (e3) throw new Error('sizes insert: ' + e3.message);
        doneV += varRows.length;
      }
      doneP += chunk.length;
      console.log('PWRITE batch ok', (i / BATCH) + 1, '| products so far', doneP, '| variants so far', doneV);
    } catch (e) {
      console.log('PWRITE ERROR:', e.message);
      console.log('PWRITE rollback: is batch ki abhi bani rows hata raha hoon');
      if (varIds.length) { const r1 = await sb.from('product_variant_sizes').delete().in('variant_id', varIds); if (r1.error) console.log('PWRITE rollback sizes:', r1.error.message); const r2 = await sb.from('product_variants').delete().in('id', varIds); if (r2.error) console.log('PWRITE rollback variants:', r2.error.message); }
      if (prodIds.length) { const r3 = await sb.from('products').delete().in('id', prodIds); if (r3.error) console.log('PWRITE rollback products:', r3.error.message); }
      console.log('PWRITE ruk gaya. Upar ke batches (agar ho) bache hain, re-run safe hai.');
      return;
    }
  }
  const cP = (await sb.from('products').select('*', { count: 'exact', head: true })).count;
  const cV = (await sb.from('product_variants').select('*', { count: 'exact', head: true })).count;
  const cS = (await sb.from('product_variant_sizes').select('*', { count: 'exact', head: true })).count;
  console.log('PWRITE done. db now: products', cP, '| variants', cV, '| sizes', cS);
})().catch((e) => { console.log('PWRITE FAIL', e.message); });
}