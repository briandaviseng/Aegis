/* summarize.js — Aegis commentary summarizer (v4).
   No network, no key, no AI. Four selectable extractive strategies, optional plain-voice rendering,
   structured output for the knight cards. Back-compatible: summarize/clean/sentences/version.

   Strategies
     beacon — lead + verse relevance, redundancy-aware MMR (the steady default)
     loom   — TextRank centrality over the whole note (good for Henry's interlocking prose)
     lens   — verse-focused: the words of the passage being read dominate selection
     chisel — compressed clauses: connectives, signposts and cross-ref tails cut away

   API
     AegisSummarize.summarize(text, opts) -> string
     AegisSummarize.explain(text, opts)   -> {summary, points[{s,orig,i,score}], terms, quality, total, kept, chars, raw, strategy}
     AegisSummarize.clean(text) / .sentences(text) / .terms(text, focus, n)
     AegisSummarize.strategies            -> [{id,name,desc}]
     AegisSummarize.version               -> '4' (busts caches)
   opts: {sentences, maxChars, focus, strategy, modernize}
   No regex look-behind; ES5-style so older Safari runs it. */
(function (root) {
'use strict';
var VERSION = '4';

var STRATS = [
  { id: 'beacon', name: 'Beacon', desc: 'Lead + verse relevance, redundancy-aware' },
  { id: 'loom',   name: 'Loom',   desc: 'TextRank centrality over the whole note' },
  { id: 'lens',   name: 'Lens',   desc: 'Verse-focused: the passage’s own words lead' },
  { id: 'chisel', name: 'Chisel', desc: 'Compressed clauses, scaffolding cut away' }
];

var STOP = {};
('a about above after again against all also am an and any are as at be because been before being below between both but by ' +
'can could did do does doing down during each few for from further had has have having he her here hers herself him himself his ' +
'how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out ' +
'over own same shall she should so some such than that the their theirs them themselves then there these they this those through ' +
'to too under until up very was we were what when where which while who whom why will with would you your yours yourself us ' +
'thee thou thy thine ye hath doth unto shalt wilt art hast dost said saith upon whose whereof therefore thus yet may might must ' +
'one two let ver verse chap amid amidst ere oft nay yea lo oh o').split(' ').forEach(function (w) { STOP[w] = 1; });
var LOW = {};
('thing things way ways man men people person many much great good little long well say says speak spoken word words text ' +
'verse verses chapter passage see seems seem appear appeared called make made take taken give given put set come came go went ' +
'know known think thought find found hand hands day days time times year years').split(' ').forEach(function (w) { LOW[w] = 1; });

var ABBR = /^(?:mr|mrs|ms|dr|st|prof|rev|hon|sr|jr|vs|cf|viz|ibid|etc|eg|ie|qv|ver|vers|vv|v|ch|chap|chaps|cap|vol|vols|p|pp|sec|sect|no|nos|ad|bc|am|pm|ps|psa|gen|ex|exod|lev|num|deut|josh|judg|rut|sam|kgs|chr|ezr|neh|esth|job|prov|eccl|eccles|cant|song|isa|jer|lam|ezek|dan|hos|joel|amo|obad|jon|mic|nah|hab|zeph|hag|zech|mal|matt|mt|mk|mrk|lk|luk|jn|jhn|jno|act|rom|cor|gal|eph|phil|php|col|thess|tim|tit|philem|phlm|heb|jas|pet|pt|jud|rev)$/i;
function isAbbr(w) { return ABBR.test(String(w || '').replace(/\./g, '').toLowerCase()); }

var CONN = /^(?:and|but|yet|for|or|nor|so|now|then|thus|hence)\b/i;
var LEAN = /^(?:and|but|yet|now|then|so|thus|hence|for|nor|or|also|moreover|furthermore|likewise|again|that|which|whereby|whereas|because|therefore)\b/i;
var META = /\b(?:in the contents|the scheme mentioned|we may observe here|in the foregoing|in the following (?:verses|chapter|section)|as (?:was|we have) (?:said|seen|observed) (?:before|above)|see the (?:contents|notes))\b/i;
var REFERENTIAL = /^(?:it|this|that|these|those|he|she|they|such|here|thus|thereby|hence|therein|the (?:former|latter|same|one|other))\b/i;
var EXPLAIN = /\b(?:that is|in other words|means|refers to|signifies|implies|denotes|because|so that)\b|\bthe (?:point|sense|meaning|reason)\b/i;
var LEM_AHEAD = /^[a-z][^.!?;:]{2,80}?(?:--|—)/;

var ENT = { nbsp:' ', amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", lsquo:'\u2018', rsquo:'\u2019', ldquo:'\u201C', rdquo:'\u201D',
  mdash:'\u2014', ndash:'\u2013', hellip:'\u2026', times:'\u00D7', sect:'\u00A7', para:'\u00B6', deg:'\u00B0', middot:'\u00B7',
  bull:'\u2022', dagger:'\u2020', eacute:'\u00E9', egrave:'\u00E8', agrave:'\u00E0', ccedil:'\u00E7', uuml:'\u00FC', ouml:'\u00F6',
  auml:'\u00E4', ntilde:'\u00F1', ocirc:'\u00F4', icirc:'\u00EE', acirc:'\u00E2', ecirc:'\u00EA', ucirc:'\u00FB', copy:'\u00A9', reg:'\u00AE', frac12:'\u00BD' };
function decode(s) {
  s = s.replace(/&#x([0-9a-f]+);/gi, function (m, n) { var c = parseInt(n, 16); return c ? String.fromCharCode(c) : ' '; });
  s = s.replace(/&#(\d+);/g, function (m, n) { var c = +n; return c ? String.fromCharCode(c) : ' '; });
  s = s.replace(/&([a-z]+);/gi, function (m, n) { var v = ENT[n.toLowerCase()]; return v == null ? m : v; });
  return s;
}
function dropRefs(s) {
  return s.replace(/\(([^()]{1,120})\)/g, function (m, inner) {
    var w = inner.trim().split(/\s+/);
    if (w.length > 12 || !/\d/.test(inner) || !/^[\s\dA-Za-z.:;,–—&-]+$/.test(inner)) return m;
    var fw = /^[A-Za-z.]+$/.test(w[0]) ? w[0] : (w[1] || '');
    var refLike = /\d+\s*[:.]\s*\d+/.test(inner) || /\b[ivxlc]+\.\s*\d+/i.test(inner) ||
                  /\b(?:ch|chap|vv?|ver|vs?)\./i.test(inner) || (fw && isAbbr(fw));
    return refLike ? '' : m;
  });
}
function dropMarks(s) {
  s = s.replace(/(^|[.!?]\s+|[\s(,;:])([IVX]{1,5}|\d{1,3})[.)]\s+(?=[A-Z“"‘'(])/g, function (m, pre, num, off, str) {
    var before = str.slice(Math.max(0, off - 10), off + pre.length);
    return /\b(?:vers?|vv?|verses?|chaps?|ch|cap|no|vol|ps|pp?)\.?\s$/i.test(before) ? m : pre;
  });
  s = s.replace(/(^|\s)\((?:[a-z]|[ivx]{1,4}|\d{1,3})\)\s+/g, '$1');
  s = s.replace(/(^|[.!?]\s+)[a-z][.)]\s+(?=[A-Z])/g, '$1');
  return s;
}
function clean(text) {
  if (text == null) return '';
  var s = String(text);
  s = s.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  s = s.replace(/<[^>]*>/g, ' ');
  s = decode(s);
  s = s.replace(/\[\d{1,3}\]|\{\d{1,3}\}/g, ' ');
  s = s.replace(/[\u00B9\u00B2\u00B3\u2070-\u2079†‡]/g, '');
  s = s.replace(/\[([^\]]*)\]\((?:https?|ftp)[^)]*\)/g, '$1');
  s = s.replace(/[*_`#]+/g, '');
  s = s.replace(/^\s*>+\s?/gm, ' ');
  s = dropRefs(s);
  s = s.replace(/\s+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim();   /* a dropped reference or footnote mark must not leave "up ;" behind */
  s = s.replace(/^(?:verses?|vers?|vv?|vs?)\.?\s*\d+(?:\s*[-–—,]\s*\d+)*\s*[.:—–-]\s*/i, '');
  s = s.replace(/^\d{1,3}\s*[.:)]\s+(?=[A-Z“"'‘])/, '');
  s = dropMarks(s);
  return s.replace(/\s+/g, ' ').trim();
}
function split(text) {
  var t = String(text || ''), out = [], start = 0, re = /[.!?…]+["'”’)\]]*(?:\s+|$)/g, m;
  while ((m = re.exec(t))) {
    var end = m.index + m[0].length, nx = t.charAt(end), boundary = false;
    if (!nx) boundary = true;
    else if (/[A-Z“"‘'([]/.test(nx)) boundary = true;
    else if (/[a-z]/.test(nx) && LEM_AHEAD.test(t.slice(end, end + 100))) boundary = true;
    if (!boundary) continue;
    if (m[0].charAt(0) === '.' && m[0].replace(/[^.!?…]/g, '').length === 1) {
      var seg = t.slice(start, m.index), w = (seg.match(/([A-Za-z.]+)$/) || [])[1] || '';
      if (isAbbr(w) || /^[A-Z]\.?$/.test(w)) continue;
      if (/\d/.test(t.charAt(m.index - 1)) && /\d/.test(nx)) continue;
    }
    var piece = t.slice(start, end).trim();
    if (piece) out.push(piece);
    start = end;
  }
  var rest = t.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}
function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
function low(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
function tidy(s) {
  var lemma = '';
  s = s.trim();
  var letters = s.replace(/[^A-Za-z]/g, '');
  if (letters.length >= 6 && letters.replace(/[^A-Z]/g, '').length / letters.length > 0.75) return null;
  s = s.replace(/^(?:[A-Z][A-Z'’-]+[\s,;:.]+){3,}/, '');
  var m = s.match(/^([^.!?;:]{3,90}?)(?:\s*--\s*|\s*—\s*|:\s+)([\s\S]+)$/);
  if (m && m[1].split(/\s+/).length <= 12 && m[2].length >= 20) {
    var lem = m[1].trim(), rem = m[2].trim();
    lemma = lem;
    var standalone = /^[A-Z“"'‘]/.test(rem) && !CONN.test(rem) && !REFERENTIAL.test(rem) && rem.split(/\s+/).length >= 5;
    if (standalone) s = rem;
    else s = cap(lem) + '—' + (CONN.test(rem) ? low(rem) : rem);
  }
  s = s.replace(/\s*--\s*/g, '—');
  s = s.replace(/^(?:note|observe|learn|mark)\s*,\s+(?:that\s+)?/i, '');
  s = s.replace(/^(?:here we (?:have|see)|we may observe|let us (?:note|observe))\s*,?\s+(?:that\s+)?/i, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s ? { s: cap(s), lem: lemma } : null;
}
function clauses(x) {
  if (x.s.split(/\s+/).length <= 55 || x.s.indexOf('; ') < 0) return [x];
  var parts = x.s.split(/;\s+/), acc = [], cur = '';
  parts.forEach(function (p) {
    cur = cur ? cur + '; ' + p : p;
    if (cur.split(/\s+/).length >= 10) { acc.push(cur); cur = ''; }
  });
  if (cur) { if (acc.length) acc[acc.length - 1] += '; ' + cur; else acc.push(cur); }
  if (acc.length < 2) return [x];
  return acc.map(function (p, j) { return { s: cap(p.replace(/[;,]\s*$/, '')), lem: j === 0 ? x.lem : '', cl: j > 0 }; });
}
function stem(w) {
  if (w.length < 4) return w;
  var t = w;
  if (/(?:eth|est)$/.test(t)) t = t.slice(0, -3);
  else if (/ies$/.test(t)) t = t.slice(0, -3) + 'y';
  else if (/(?:ing|edly|ed|ly)$/.test(t)) t = t.replace(/(?:ing|edly|ed|ly)$/, '');
  else if (/(?:es|s)$/.test(t) && !/ss$/.test(t)) t = t.replace(/(?:es|s)$/, '');
  if (t.length > 3 && /e$/.test(t)) t = t.slice(0, -1);
  if (t.length > 4 && /(.)\1$/.test(t)) t = t.slice(0, -1);
  return t;
}
function words(s) {
  return (s.toLowerCase().match(/[a-z’']{3,}/g) || [])
    .map(function (w) { return w.replace(/[’']s$/, '').replace(/[’']/g, ''); })
    .filter(function (w) { return w.length > 2 && !STOP[w]; });
}
function refCount(s) {
  return (s.match(/\b\d+\s*:\s*\d+\b|\b(?:[1-3]\s?)?[A-Z][a-z]{1,7}[1-3]?\.\s?\d+(?::\d+)?\b/g) || []).length;
}
function overlap(a, b) {
  var A = {}, B = {}, n = 0, u = 0, k;
  a.forEach(function (w) { A[w] = 1; }); b.forEach(function (w) { B[w] = 1; });
  for (k in A) { u++; if (B[k]) n++; }
  for (k in B) { if (!A[k]) u++; }
  return u ? n / u : 0;
}
function cut(s, max) {
  if (s.length <= max) return s;
  var c = s.slice(0, max - 1), i = c.lastIndexOf(' ');
  c = (i > max * 0.6 ? c.slice(0, i) : c).replace(/[\s,;:—–-]+$/, '');
  return c + '…';
}
function finish(s) {
  s = s.replace(/[\s,;:—–-]+$/, '');
  return /[.!?”"’')…]$/.test(s) ? s : s + '.';
}
function buildS(all) {
  var S = [];
  all.forEach(function (x, i) {
    var w = words(x.s), raw = x.s.split(/\s+/).length;
    if (w.length >= 2 && raw >= 4)
      S.push({ s: x.s, lem: x.lem, cl: x.cl, i: i, w: w, st: w.map(stem), hw: words(x.s + ' ' + x.lem).map(stem), raw: raw });
  });
  return S;
}
function freqs(S) {
  var tf = {}, df = {};
  S.forEach(function (o) {
    o.w.forEach(function (w) { tf[w] = (tf[w] || 0) + 1; });
    var seen = {};
    o.st.forEach(function (w) { if (!seen[w]) { seen[w] = 1; df[w] = (df[w] || 0) + 1; } });
  });
  return { tf: tf, df: df };
}
function termsFrom(S, tf, df, fset, hf, nT) {
  var N = S.length, best = {};
  S.forEach(function (o) {
    o.w.forEach(function (w) {
      var st = stem(w);
      var sc = tf[st] * Math.log(1 + N / (df[st] || 1)) * (hf && fset[st] ? 1.9 : 1) * (LOW[w] ? 0.3 : 1);
      if (!best[st] || sc > best[st].sc) best[st] = { sc: sc, w: w };
    });
  });
  return Object.keys(best).map(function (k) { return best[k]; })
    .sort(function (a, b) { return b.sc - a.sc; }).slice(0, nT || 6).map(function (x) { return x.w; });
}

/* ---- TextRank (loom): cosine over idf-weighted stem vectors, power-iterated ---- */
function loomScores(S, df) {
  var n = Math.min(S.length, 60), N = S.length, d = 0.85;
  function idf(w) { return Math.log(1 + N / (df[w] || 1)); }
  var vec = S.slice(0, n).map(function (o) {
    var m = {};
    o.st.forEach(function (w) { m[w] = (m[w] || 0) + idf(w); });
    return m;
  });
  function cos(a, b) {
    var dot = 0, na = 0, nb = 0, k;
    for (k in a) { na += a[k] * a[k]; if (b[k]) dot += a[k] * b[k]; }
    for (k in b) nb += b[k] * b[k];
    return na && nb ? dot / Math.sqrt(na * nb) : 0;
  }
  var sim = [], row = [], i, j;
  for (i = 0; i < n; i++) { sim[i] = []; row[i] = 0;
    for (j = 0; j < n; j++) { var v = i === j ? 0 : cos(vec[i], vec[j]); sim[i][j] = v; row[i] += v; } }
  var pr = [], nx = [];
  for (i = 0; i < n; i++) pr[i] = 1 / n;
  for (var it = 0; it < 28; it++) {
    for (i = 0; i < n; i++) {
      var s = 0;
      for (j = 0; j < n; j++) if (row[j] > 0) s += (sim[j][i] / row[j]) * pr[j];
      nx[i] = (1 - d) / n + d * s;
    }
    pr = nx.slice();
  }
  var mx = 0; for (i = 0; i < n; i++) if (pr[i] > mx) mx = pr[i];
  return S.map(function (o, k) { return k < n && mx ? pr[k] / mx : 0.15; });
}

/* ---- chisel: cut scaffolding from a chosen sentence ---- */
function compress(s) {
  var t = s;
  t = t.replace(/^(?:and|but|yet|so|now|then|thus|hence|for|nor|or|also|moreover|furthermore|likewise|again|therefore)\b[\s,]*/i, '');
  t = t.replace(/^(?:it is (?:to be )?(?:observed|noted|remembered) that|we may (?:note|observe) that|I would observe that|let it be noted that|mark this,? that)\s*/i, '');
  t = t.replace(/,\s*(?:my brethren|brethren|beloved|my friends)\s*,/gi, ',');
  t = t.replace(/[,;]\s*(?:see|comp\.?|compare|cf\.?)\s+[^,;]{3,60}$/i, '');
  t = t.replace(/\s{2,}/g, ' ').trim();
  return cap(t);
}

/* ---- plain voice: light, honest modernization of archaic forms ---- */
var ARCH = { thee:'you', thou:'you', thy:'your', thine:'your', ye:'you', hath:'has', hast:'have', doth:'does',
  dost:'do', saith:'says', shalt:'shall', wilt:'will', art:'are', wast:'were', unto:'to', hearken:'listen',
  behold:'look', verily:'truly', whosoever:'whoever', whomsoever:'whomever', peradventure:'perhaps',
  lovest:'love', canst:'can', mayest:'may', hadst:'had', wouldst:'would', couldst:'could', shouldst:'should',
  goest:'go', doest:'do', sayest:'say', seest:'see', knowest:'know' };
var ETH_IRR = { lov:'loves', giv:'gives', mak:'makes', hav:'has', liv:'lives', com:'comes', becom:'becomes',
  mov:'moves', prov:'proves', serv:'serves', abid:'abides', tak:'takes', pleas:'pleases', chas:'chases' };
var ETH_GUARD = { nazareth:1, elizabeth:1 };
function modernWord(w) {
  var l = w.toLowerCase(), out = null;
  if (ARCH[l]) out = ARCH[l];
  else if (/eth$/.test(l) && !ETH_GUARD[l] && w.charAt(0) === w.charAt(0).toLowerCase()) {
    var b = l.slice(0, -3);
    out = ETH_IRR[b] || (b.charAt(b.length - 1) === 'i' ? b + 'es' : b + 's');
  } else if (/est$/.test(l) && w.charAt(0) === w.charAt(0).toLowerCase()) {
    var b2 = l.slice(0, -3);
    out = /[vu]$/.test(b2) ? b2 + 'e' : b2;
  }
  if (out == null) return w;
  return w.charAt(0) === w.charAt(0).toUpperCase() ? cap(out) : out;
}
function modernize(s) { return s.replace(/[A-Za-z’']+/g, modernWord); }

function explain(text, opt) {
  opt = opt || {};
  var strat = opt.strategy || 'beacon';
  if (!STRATS.some(function (s) { return s.id === strat; })) strat = 'beacon';
  var n = Math.max(1, Math.min(8, opt.sentences || 3)), max = Math.max(80, opt.maxChars || 420);
  var t = clean(text == null ? '' : String(text).slice(0, 30000));
  var empty = { summary: '', points: [], terms: [], quality: 0, total: 0, kept: 0, chars: 0, raw: t, strategy: strat };
  if (!t) return empty;

  var all = [];
  split(t).forEach(function (rs) { var x = tidy(rs); if (x) clauses(x).forEach(function (c) { all.push(c); }); });
  if (!all.length) return empty;
  var joined = all.map(function (x) { return x.s; }).join(' ');
  var S = buildS(all);
  if (!S.length) {
    var s0 = finish(cut(joined, max));
    return { summary: s0, points: all.map(function (x, i) { return { s: finish(x.s), orig: x.s, i: i }; }),
             terms: [], quality: 0.5, total: all.length, kept: all.length, chars: s0.length, raw: t, strategy: strat };
  }
  var fset = {}, hf = false;
  if (opt.focus) words(String(opt.focus)).forEach(function (w) { fset[stem(w)] = 1; hf = true; });
  var F = freqs(S), tf = F.tf, df = F.df, N = S.length;
  function isf(w) { return Math.log(1 + N / (df[w] || 1)); }
  var terms = termsFrom(S, tf, df, fset, hf, 6);

  if (joined.length <= max && all.length <= n) {
    var sAll = finish(joined);
    if (opt.modernize) sAll = modernize(sAll);
    return { summary: sAll, points: all.map(function (x, i) { return { s: finish(x.s), orig: x.s, i: i }; }),
             terms: terms, quality: 0.9, total: all.length, kept: all.length, chars: sAll.length, raw: t, strategy: strat };
  }

  var loom = strat === 'loom' ? loomScores(S, df) : null;
  S.forEach(function (o, idx) {
    var seen = {}, sum = 0, hit = 0, hs = {};
    o.w.forEach(function (w) { if (!seen[w]) { seen[w] = 1; sum += isf(stem(w)) * (LOW[w] ? 0.35 : 1); } });
    if (hf) o.hw.forEach(function (w) { if (fset[w] && !hs[w]) { hs[w] = 1; hit += Math.min(1.6, 0.5 + isf(w)); } });
    o.hit = hit;
    var sc = sum / Math.pow(Math.max(o.w.length, 6), 0.65);
    if (strat === 'loom') sc = 0.35 * sc + 6.5 * loom[idx];
    if (hf) sc *= 1 + (strat === 'lens' ? 0.9 : 0.45) * Math.min(3, hit);
    if (strat === 'lens' && hf && hit === 0) sc *= 0.35;
    if (o.i === 0) sc *= strat === 'chisel' ? 1.15 : 1.5;
    else if (o.i === 1) sc *= 1.2; else if (o.i === 2) sc *= 1.05;
    if (strat === 'chisel') { if (o.raw >= 8 && o.raw <= 26) sc *= 1.25; else if (o.raw > 40) sc *= 0.5; }
    else { if (o.raw < 7) sc *= 0.5; else if (o.raw > 55) sc *= 0.45; else if (o.raw > 40) sc *= 0.7;
           else if (o.raw >= 10 && o.raw <= 34) sc *= 1.15; }
    var rc = refCount(o.s);
    if (rc >= 2) sc *= 0.55; else if (rc === 1) sc *= 0.85;
    if (rc >= 1 && o.raw < 20 && /^(?:so|see|compare|comp|cf|hence)\b/i.test(o.s)) sc *= 0.2;
    if (LEAN.test(o.s)) sc *= strat === 'chisel' ? 0.95 : 0.8;
    if (o.cl) sc *= 0.85;
    if (/:$/.test(o.s)) sc *= 0.7;
    if (META.test(o.s)) sc *= 0.35;
    if (/\?$/.test(o.s)) sc *= 0.55;
    if (EXPLAIN.test(o.s)) sc *= 1.2;
    if (/^["“]/.test(o.s) && /["”][.!]?$/.test(o.s)) sc *= 0.5;
    o.score = sc;
  });

  var lead = S[0], pick = [];
  var leadOK = lead.i === 0 && lead.raw >= 7 && lead.raw <= 50 && !refCount(lead.s) && !LEAN.test(lead.s) &&
    !META.test(lead.s) && !/:$/.test(lead.s) && !/\?$/.test(lead.s) && (!hf || lead.hit > 0 || S.length <= 5);
  if (n >= 2 && strat !== 'chisel' && leadOK) { lead.keep = true; pick.push(lead); }
  var cand = S.filter(function (o) { return !(o === lead && lead.keep); });
  while (pick.length < n && cand.length) {
    var bi = 0, bv = -Infinity;
    for (var k = 0; k < cand.length; k++) {
      var c = cand[k], sim = 0;
      for (var j = 0; j < pick.length; j++) { var ov = overlap(pick[j].st, c.st); if (ov > sim) sim = ov; }
      var v = c.score * (1 - 0.6 * Math.min(1, sim));
      if (sim > 0.8) v *= 0.15;
      if (v > bv) { bv = v; bi = k; }
    }
    pick.push(cand.splice(bi, 1)[0]);
  }
  pick.sort(function (a, b) { return a.i - b.i; });

  var rendered = pick.map(function (p) {
    var s = p.s;
    if (strat === 'chisel') s = compress(s);
    if (opt.modernize) s = modernize(s);
    return finish(s);
  });
  var out = rendered.join(' ');
  while (out.length > max && pick.length > 1) {
    var weakest = -1;
    pick.forEach(function (p, j) { if (!p.keep && (weakest < 0 || p.score < pick[weakest].score)) weakest = j; });
    if (weakest < 0) break;
    pick.splice(weakest, 1); rendered.splice(weakest, 1);
    out = rendered.join(' ');
  }
  var summary = out.length > max ? finish(cut(out, max)) : out;

  var top = 0, avg = 0, mh = 0;
  pick.forEach(function (p) { if (p.score > top) top = p.score; avg += p.raw; if ((p.hit || 0) > mh) mh = p.hit || 0; });
  avg /= pick.length || 1;
  var q = hf ? 0.2 + 0.3 * Math.min(1, mh / 1.5) + 0.25 * Math.min(1, pick.length / n) + 0.25 * Math.min(1, avg / 16)
             : 0.35 + 0.3 * Math.min(1, top / 6) + 0.2 * Math.min(1, pick.length / n) + 0.15 * Math.min(1, avg / 16);
  q = Math.max(0.05, Math.min(1, q));

  return { summary: summary,
    points: pick.map(function (p, j) { return { s: rendered[j], orig: p.s, i: p.i, score: +p.score.toFixed(3) }; }),
    terms: terms, quality: +q.toFixed(2), total: all.length, kept: pick.length, chars: summary.length, raw: t, strategy: strat };
}

var api = {
  version: VERSION, strategies: STRATS,
  summarize: function (t, o) { return explain(t, o).summary; },
  explain: explain, clean: clean, sentences: split, modernize: modernize,
  terms: function (text, focus, n) {
    var all = [];
    split(clean(text)).forEach(function (rs) { var x = tidy(rs); if (x) all.push(x); });
    var S = buildS(all);
    if (!S.length) return [];
    var fset = {}, hf = false;
    if (focus) words(String(focus)).forEach(function (w) { fset[stem(w)] = 1; hf = true; });
    var F = freqs(S);
    return termsFrom(S, F.tf, F.df, fset, hf, n || 6);
  }
};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
root.AegisSummarize = api;
})(typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : this));