/* aegis-commentary.js — Aegis paired-knight explanation engine (v4).
   consultPair(bk, ch, v, e, focus, opts) -> {aether, frost, hoss, trace, ms}
     • Sir Aether and Sir Frost ALWAYS come from different commentary sources (enforced; the offline
       library carries two distinct public-domain voices per seeded verse so the pair survives offline).
     • Sir Hoss returns book + timeline context: era, date, author, audience, setting, canonical and
       chapter position, a Tyndale book-introduction line, the covering note's section, and company.
   Raw notes are cached (strategy-agnostic); summaries are shaped at read time, so switching strategy
   or length never refetches. Uses host Store/Cache when both exist, else localStorage.
   Sources: bible.helloao.org (Tyndale CC BY-SA 4.0, JFB, Henry) + bible-api.com (KJV verse text). */
const CMT = (() => {
'use strict';
const VERSION = '4';
const BASE = 'https://bible.helloao.org/api/', VERSE_API = 'https://bible-api.com/';
const TIMEOUT = 9000, DEADLINE = 15000, MISS = 1728e5, MAXN = 5;
const TY = 'tyndale', JFB = 'jamieson-fausset-brown', MH = 'matthew-henry';
const NAME = { tyndale: 'Tyndale Open Study Notes', 'matthew-henry': 'Matthew Henry', 'jamieson-fausset-brown': 'Jamieson-Fausset-Brown' };
const SRC_ORDER = [TY, JFB, MH];
const CONF = { sentences: 0, maxChars: 0, focus: true, modernize: false, offline: false,
  sources: { tyndale: true, 'matthew-henry': true, 'jamieson-fausset-brown': true, seed: true },
  aetherSrc: TY, frostSrc: MH, aetherStrategy: 'loom', frostStrategy: 'beacon' };

const BNAME = { GEN:'Genesis', EXO:'Exodus', LEV:'Leviticus', NUM:'Numbers', DEU:'Deuteronomy', JOS:'Joshua',
  JDG:'Judges', RUT:'Ruth', '1SA':'1 Samuel', '2SA':'2 Samuel', '1KI':'1 Kings', '2KI':'2 Kings',
  '1CH':'1 Chronicles', '2CH':'2 Chronicles', EZR:'Ezra', NEH:'Nehemiah', EST:'Esther', JOB:'Job',
  PSA:'Psalms', PRO:'Proverbs', ECC:'Ecclesiastes', SNG:'Song of Solomon', ISA:'Isaiah', JER:'Jeremiah',
  LAM:'Lamentations', EZK:'Ezekiel', DAN:'Daniel', HOS:'Hosea', JOL:'Joel', AMO:'Amos', OBA:'Obadiah',
  JON:'Jonah', MIC:'Micah', NAM:'Nahum', HAB:'Habakkuk', ZEP:'Zephaniah', HAG:'Haggai', ZEC:'Zechariah',
  MAL:'Malachi', MAT:'Matthew', MRK:'Mark', LUK:'Luke', JHN:'John', ACT:'Acts', ROM:'Romans',
  '1CO':'1 Corinthians', '2CO':'2 Corinthians', GAL:'Galatians', EPH:'Ephesians', PHP:'Philippians',
  COL:'Colossians', '1TH':'1 Thessalonians', '2TH':'2 Thessalonians', '1TI':'1 Timothy', '2TI':'2 Timothy',
  TIT:'Titus', PHM:'Philemon', HEB:'Hebrews', JAS:'James', '1PE':'1 Peter', '2PE':'2 Peter',
  '1JN':'1 John', '2JN':'2 John', '3JN':'3 John', JUD:'Jude', REV:'Revelation' };
const CANON = Object.keys(BNAME);

/* Sir Hoss's timeline: eras + per-book [eraIdx, date, author, audience, setting, chapters] */
const ERAS = [
  { name: 'Primeval', span: 'before c. 2100 BC' },
  { name: 'Patriarchs', span: 'c. 2100–1800 BC' },
  { name: 'Exodus & Law', span: 'c. 1446–1406 BC' },
  { name: 'Conquest', span: 'c. 1406–1380 BC' },
  { name: 'Judges', span: 'c. 1380–1050 BC' },
  { name: 'United Kingdom', span: 'c. 1050–930 BC' },
  { name: 'Divided Kingdom', span: 'c. 930–586 BC' },
  { name: 'Exile', span: 'c. 605–538 BC' },
  { name: 'Return', span: 'c. 538–430 BC' },
  { name: 'The Messiah', span: 'c. 4 BC–AD 30' },
  { name: 'The Church', span: 'c. AD 30–95' }
];
const BOOKCTX = {
 GEN:[1,'c. 2100–1800 BC · events','Moses (trad.)','Israel in the wilderness','Beginnings: creation, fall, flood, then Abraham’s family carried down to Egypt.',50],
 EXO:[2,'c. 1446 BC','Moses (trad.)','Israel at Sinai','Deliverance from Egypt, covenant at Sinai, and the tabernacle.',40],
 LEV:[2,'c. 1445 BC','Moses (trad.)','Israel at Sinai','How a holy God dwells among his people: sacrifice, priesthood, purity.',27],
 NUM:[2,'c. 1445–1406 BC','Moses (trad.)','Israel in the wilderness','Forty years of wandering between Sinai and the plains of Moab.',36],
 DEU:[2,'c. 1406 BC','Moses (trad.)','The new generation on Moab','Moses’ farewell sermons renewing the covenant before the crossing.',34],
 JOS:[3,'c. 1406–1380 BC','Joshua (trad.)','Israel in Canaan','The land is taken and divided under Joshua’s leadership.',24],
 JDG:[4,'c. 1380–1050 BC','Samuel (trad.)','Israel in Canaan','Cycles of rebellion, oppression, and rescue through the judges.',21],
 RUT:[4,'c. 1100 BC','Samuel (trad.)','Israel in the judges’ days','A Moabite widow is gathered into the line of David.',4],
 '1SA':[5,'c. 1100–1010 BC','Samuel, Nathan, Gad (trad.)','Israel','Samuel’s ministry, Saul’s rise and fall, David’s anointing.',31],
 '2SA':[5,'c. 1010–970 BC','Nathan, Gad (trad.)','Israel','David’s reign: covenant, sin, and a preserved kingdom.',24],
 '1KI':[6,'c. 970–560 BC','Jeremiah (trad.)','Judah in exile','Solomon’s glory, the divided kingdom, and the slide toward exile.',22],
 '2KI':[6,'c. 853–560 BC','Jeremiah (trad.)','Judah in exile','The two kingdoms fall: Israel to Assyria, Judah to Babylon.',25],
 '1CH':[5,'c. 1000–970 BC · retold','Ezra (trad.)','Returned exiles','Adam to David, retold to steady the restored community.',29],
 '2CH':[6,'c. 970–538 BC · retold','Ezra (trad.)','Returned exiles','Solomon to the decree of Cyrus, read through temple and reform.',36],
 EZR:[8,'c. 538–457 BC','Ezra (trad.)','The returned remnant','Two returns: the temple rebuilt, then the people reformed.',10],
 NEH:[8,'c. 445–430 BC','Nehemiah','Jerusalem’s builders','The wall rises in fifty-two days amid opposition.',13],
 EST:[8,'c. 483–473 BC','Unknown','Jews in Persia','A hidden providence preserves the Jews in the Persian court.',10],
 JOB:[1,'Patriarchal setting','Unknown','The suffering righteous','A blameless man loses all and wrestles with God’s justice.',42],
 PSA:[5,'c. 1400–450 BC · collection','David and others','Israel at worship','The hymnbook of the covenant people: praise, lament, and trust.',150],
 PRO:[5,'c. 950 BC · core','Solomon and others','The young','Wisdom for daily life under the fear of the Lord.',31],
 ECC:[5,'c. 935 BC','Solomon (trad.)','The wise','Everything under the sun is vapor; fear God and keep his commands.',12],
 SNG:[5,'c. 960 BC','Solomon','Israel','A love song celebrating covenant delight.',8],
 ISA:[6,'c. 740–680 BC','Isaiah','Judah under Assyria','Judgment and comfort: the Holy One of Israel saves and restores.',66],
 JER:[7,'c. 627–580 BC','Jeremiah','Judah at the fall','The weeping prophet warns of Babylon and promises a new covenant.',52],
 LAM:[7,'c. 586 BC','Jeremiah (trad.)','Jerusalem in ruins','Five laments over the fallen city, with hope at the center.',5],
 EZK:[7,'c. 593–571 BC','Ezekiel','Exiles by the Chebar','Visions of glory departed and glory returned.',48],
 DAN:[7,'c. 605–536 BC','Daniel','Exiles in Babylon','Faithful in a foreign court; kingdoms fall, God’s kingdom stands.',12],
 HOS:[6,'c. 755–715 BC','Hosea','The northern kingdom','A broken marriage mirrors Israel’s unfaithfulness and God’s loyal love.',14],
 JOL:[8,'Uncertain; often post-exilic','Joel','Judah','Locusts and the Day of the Lord; the Spirit promised to all flesh.',3],
 AMO:[6,'c. 760 BC','Amos','The northern kingdom','A herdsman preaches justice against a prosperous, careless Israel.',9],
 OBA:[7,'c. 586 BC','Obadiah','Edom and Judah','Edom’s pride judged for gloating over Jerusalem’s fall.',1],
 JON:[6,'c. 780–750 BC','Jonah (trad.)','Nineveh','A reluctant prophet and a merciful God of the nations.',4],
 MIC:[6,'c. 735–700 BC','Micah','Judah and Samaria','Justice, mercy, and humility; a ruler from Bethlehem.',7],
 NAM:[6,'c. 660–612 BC','Nahum','Nineveh','The fall of Assyria’s cruel capital announced.',3],
 HAB:[6,'c. 610–605 BC','Habakkuk','Judah before Babylon','A dialogue with God: the righteous shall live by faith.',3],
 ZEP:[6,'c. 640–621 BC','Zephaniah','Judah before the fall','The Day of the Lord, and a singing God over his remnant.',3],
 HAG:[8,'c. 520 BC','Haggai','Returned builders','Rebuild the temple; the glory will be greater.',2],
 ZEC:[8,'c. 520–480 BC','Zechariah','Returned exiles','Night visions and a coming king, humble and riding a donkey.',14],
 MAL:[8,'c. 430 BC','Malachi','A careless restored people','Covenant love questioned; the messenger and the sun of righteousness.',4],
 MAT:[9,'c. AD 50–70 · written','Matthew','Jewish readers','Jesus the promised King: fulfilled Scripture, kingdom, and commission.',28],
 MRK:[9,'c. AD 55–70 · written','Mark','Roman readers','The Servant-Son acts with authority, straightway, to the cross.',16],
 LUK:[9,'c. AD 60–62 · written','Luke','Theophilus; Gentile readers','The careful historian’s account of the Savior for all peoples.',24],
 JHN:[9,'c. AD 85–95 · written','John','All who would believe','Signs and discourses so that you may believe and have life.',21],
 ACT:[10,'c. AD 30–62 · events','Luke','Theophilus','The risen Christ builds his church from Jerusalem to Rome.',28],
 ROM:[10,'c. AD 57','Paul','The church in Rome','The gospel of righteousness by faith, Jew and Gentile together.',16],
 '1CO':[10,'c. AD 55','Paul','Corinth','A gifted, divided church corrected: love above all.',16],
 '2CO':[10,'c. AD 56','Paul','Corinth','Power made perfect in weakness; the ministry of reconciliation.',13],
 GAL:[10,'c. AD 49–55','Paul','Galatian churches','Freedom in Christ against a counterfeit of works.',6],
 EPH:[10,'c. AD 60–62','Paul','Ephesus and beyond','One new people in Christ, seated in the heavens, walking in love.',6],
 PHP:[10,'c. AD 61','Paul','Philippi','Joy from prison: the mind of Christ and the peace of God.',4],
 COL:[10,'c. AD 60–62','Paul','Colossae','Christ supreme over all: no supplement needed.',4],
 '1TH':[10,'c. AD 51','Paul','Thessalonica','Hope of the Lord’s return steadying a young church.',5],
 '2TH':[10,'c. AD 51–52','Paul','Thessalonica','Stand firm; work quietly; the Day has not come.',3],
 '1TI':[10,'c. AD 62–64','Paul','Timothy in Ephesus','Order for God’s household and a charge to guard the deposit.',6],
 '2TI':[10,'c. AD 66–67','Paul','Timothy','Paul’s last charge: preach the word, finish the race.',4],
 TIT:[10,'c. AD 62–64','Paul','Titus in Crete','Sound doctrine producing good works in a rough island.',3],
 PHM:[10,'c. AD 60–62','Paul','Philemon','A runaway slave received back as a brother.',1],
 HEB:[10,'c. AD 60–70','Unknown','Jewish Christians under pressure','Christ better than angels, Moses, and the old sacrifices.',13],
 JAS:[10,'c. AD 45–50','James','Scattered Jewish believers','Faith that works: wisdom, speech, and patience.',5],
 '1PE':[10,'c. AD 62–64','Peter','Exiles of the dispersion','Hope and holiness under fire.',5],
 '2PE':[10,'c. AD 65–68','Peter','The same churches','Grow in grace; beware false teachers; the Day will come.',3],
 '1JN':[10,'c. AD 85–95','John','Churches in Asia','Tests of true fellowship: light, love, and belief.',5],
 '2JN':[10,'c. AD 85–95','John','The elect lady','Walk in truth and love; refuse deceivers.',1],
 '3JN':[10,'c. AD 85–95','John','Gaius','Hospitality and humility in the traveling church.',1],
 JUD:[10,'c. AD 65–80','Jude','The whole church','Contend for the faith against slip-in teachers.',1],
 REV:[10,'c. AD 95','John','Seven churches under pressure','The slain Lamb reigns; Babylon falls; all things made new.',22]
};

/* Offline library: two distinct public-domain voices per seeded verse (Henry + JFB abridgments). */
const SEEDS = {
 'JHN:3:16': { h:'God so loved the world, that he gave his only-begotten Son. The love of God is the cause of our redemption: he loved us first, and freely, and gave what was dearest to him to save what was lost. Whosoever believeth in him shall not perish; the door of mercy stands open to every soul that will come in by faith. Everlasting life is the gift: not wages earned, but a gift given, and it begins in the believing soul even now.',
   j:'For God so loved the world — the whole fallen race, not the Jews only. Gave his only-begotten Son: the gift is the measure of the love. Believeth: the condition is trust, not mere assent. Should not perish but have everlasting life: the two outcomes are set side by side, and the life is present as well as future.' },
 'GEN:1:1': { h:'In the beginning God created the heaven and the earth. The work of creation is attributed to God, to prove that the world was not eternal, and that he who made all things may do what he will with his own. The heavens and the earth, the upper and the lower world, were the work of his hands. By faith we understand that the worlds were framed by the word of God.',
   j:'In the beginning — not of God, who is eternal, but of the created order. God: the Hebrew Elohim is plural in form, singular in sense. Created: the verb bara is used of divine production; the heavens and the earth denote the totality of the universe.' },
 'PSA:23:1': { h:'The Lord is my shepherd; I shall not want. He gives me rest in green pastures and leads me beside still waters; he restores my soul when it is faint. The relation is personal: because the Lord is my shepherd, no good thing shall be wanting to me. His rod and his staff are my comfort in the darkest valley.',
   j:'The Lord is my shepherd: Jehovah, the covenant God, sustains and guides his own as a shepherd his flock. I shall not want: the negative is absolute — no real good shall be lacking. The imagery is drawn from David’s own shepherd life.' },
 'ROM:8:28': { h:'All things work together for good to them that love God. Not every thing is good in itself, but God makes them all work together for good, as ingredients in a medicine work together for the patient’s health. The good intended is spiritual good, conformity to God, and at length eternal glory. Those who love God are the called according to his purpose.',
   j:'All things work together: the afflictions of vv. 18–27 are included, not excluded. For good: not present ease, but final conformity to Christ (v. 29). To them that love God: the character of the called, whose calling is according to his purpose.' },
 'PHP:4:13': { h:'I can do all things through Christ which strengtheneth me. The strength is not in Paul but in Christ; he can bear want or abundance, do or suffer, as the Lord appoints. Contentment is learned, not natural: in every state the apostle is instructed. Christ infuses strength into the believer as the head supplies the members.',
   j:'I can do all things: whatever the lot appointed, want or abundance (v. 12). Through Christ which strengtheneth me: the strength is infused, not innate; the present tense marks a continual supply.' },
 'PRO:3:5': { h:'Trust in the Lord with all thine heart, and lean not unto thine own understanding. We must not lean upon our own understanding, as a man leans on a staff that will break under him. In all thy ways acknowledge him, take him along with thee, and ask his counsel in every case. He shall direct thy paths: he will make thy way plain.',
   j:'Trust in the Lord with all thine heart: the seat of trust is the whole inner man. Lean not unto thine own understanding: the metaphor is of a staff that breaks. He shall direct thy paths: or, make straight — the way is cleared by providence, not by cleverness.' },
 'JER:29:11': { h:'For I know the thoughts that I think toward you, saith the Lord, thoughts of peace. God’s thoughts toward his people are thoughts of peace and not of evil; he designs them a good end, though the way may lie through trouble. The promise was spoken to the captives in Babylon, that they might not despair in the long exile. To give you an expected end: a latter end according to their hope.',
   j:'The thoughts that I think toward you: God’s purposes are settled while the exile is not yet ended. Thoughts of peace: the seventy years (v. 10) are a discipline, not a destruction. An expected end: literally, an end and expectation — the latter end answers the hope.' },
 'MAT:6:33': { h:'But seek ye first the kingdom of God, and his righteousness. The great care of a disciple must be for the kingdom of grace here and the kingdom of glory hereafter; this must be sought first, above and before all other things. His righteousness is the righteousness of Christ imputed, and of a renewed heart. All these things shall be added: food and raiment come in as overplus.',
   j:'Seek ye first: the kingdom takes precedence of the food and raiment of vv. 25–32. The kingdom of God and his righteousness: the reign and the character it requires (cf. Mt 5:6, 20). All these things shall be added: the earthly necessities follow the heavenly pursuit.' },
 'ISA:40:31': { h:'They that wait upon the Lord shall renew their strength. Waiting on God is the condition: patient trust and expectation in him, in the use of his appointed means. They shall mount up with wings as eagles: the soul is borne above its troubles. They shall run and not be weary, walk and not faint: strength is given for the length of the way.',
   j:'They that wait upon the Lord: expectation is the condition of renewal. Renew their strength: literally, change strength — the exhausted strength is exchanged for his. Mount up with wings as eagles: the pinion is renewed; running and walking are the common road after the soaring.' },
 'JOS:1:9': { h:'Be strong and of a good courage; be not afraid, neither be thou dismayed. The charge rests on the promise: for the Lord thy God is with thee whithersoever thou goest. Courage is commanded, not because danger is absent, but because the presence of God is sure. Joshua’s strength for the work lies in the assurance that God goes with him.',
   j:'Be strong and of a good courage: the charge is repeated from vv. 6–7 because the work is great. The Lord thy God is with thee: the presence, not the arm, is the ground of courage. Whithersoever thou goest: the promise is as wide as the commission.' },
 'EPH:2:8': { h:'For by grace are ye saved through faith. Salvation is of grace, from first to last; faith is the hand that receives it, not the price that purchases it. And that not of yourselves: even the faith itself is of God’s working, so that no flesh should glory. It is the gift of God, not of works, lest any man should boast.',
   j:'By grace are ye saved: the source is grace, the channel faith. And that not of yourselves: the whole salvation, faith included, is the gift. Not of works: boasting is excluded because merit is excluded (v. 9).' },
 'MAT:11:28': { h:'Come unto me, all ye that labour and are heavy laden, and I will give you rest. The invitation is to those wearied with the burden of sin and of the ceremonial yoke; Christ offers rest for their souls. Take my yoke upon you, and learn of me: his commands are a yoke, but easy, and his heart is meek and lowly. Rest is found, not in having no yoke, but in wearing his.',
   j:'Come unto me: the invitation is to the person, not first to a system. All ye that labour and are heavy laden: the toilers under the legal yoke (cf. Ac 15:10) and under sin. I will give you rest: the gift is his own rest (v. 29), found in learning of the meek and lowly One.' }
};

/* ---- storage ---- */
const HOST = (typeof Store !== 'undefined' && Store && typeof Store.get === 'function' &&
              typeof Cache !== 'undefined' && Cache && typeof Cache.put === 'function');
const TTL = (HOST && Cache.ttl) || 7 * 864e5;
const S = {
  get(k) { if (HOST) { try { return Store.get(k); } catch (e) {} }
    try { const r = localStorage.getItem('aegis:' + k); return r ? JSON.parse(r) : null; } catch (e) { return null; } },
  put(ns, k, v) { if (HOST) { try { Cache.put(ns, k, v); return; } catch (e) {} }
    try { localStorage.setItem('aegis:' + k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem('aegis:' + k); } catch (e) {} },
  keys() { const out = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
    if (k && k.indexOf('aegis:ch:cm:') === 0) out.push(k.slice(6)); } } catch (e) {} return out; }
};

/* ---- network ---- */
const mem = new Map(), HEALTH = {};
const healthy = id => { const h = HEALTH[id]; return !h || !h.until || Date.now() > h.until; };
const noteFail = id => { const h = HEALTH[id] || (HEALTH[id] = { fails: 0, until: 0 }); h.fails++; if (h.fails >= 3) h.until = Date.now() + 60000; };
const noteOk = id => { HEALTH[id] = { fails: 0, until: 0 }; };
const alive = () => !CONF.offline && (typeof navigator === 'undefined' || navigator.onLine !== false);
async function fetchJSON(url, timeout) {
  const ac = typeof AbortController === 'function' ? new AbortController() : null;
  const to = setTimeout(() => { if (ac) ac.abort(); }, timeout || TIMEOUT);
  try {
    const r = await fetch(url, ac ? { signal: ac.signal } : undefined);
    if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { http: r.status });
    return await r.json();
  } finally { clearTimeout(to); }
}
function getJSON(path) {
  const url = BASE + path;
  if (mem.has(url)) return mem.get(url);
  const p = (async () => {
    try { return await fetchJSON(url); }
    catch (e) { if (e && e.http) throw e; await new Promise(r => setTimeout(r, 350)); return await fetchJSON(url); }
  })();
  mem.set(url, p);
  if (mem.size > 24) mem.delete(mem.keys().next().value);
  p.catch(e => { if (!(e && e.http) && mem.get(url) === p) mem.delete(url); });
  return p;
}
const chapter = (id, bid, ch) => getJSON('c/' + id + '/' + bid + '/' + ch + '.json');
function flat(c) {
  if (c == null) return '';
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(flat).filter(Boolean).join(' ');
  if (typeof c === 'object') { if ('text' in c) return flat(c.text); if ('content' in c) return flat(c.content); if ('note' in c) return flat(c.note); }
  return '';
}
const helper = () => (typeof window !== 'undefined' && window.AegisSummarize) || null;
const ver = () => { const h = helper(); return VERSION + ':' + (h && h.version ? h.version : '0'); };
function lite(t, mx) {
  mx = mx || 420;
  const x = String(t || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const a = x.match(/[^.!?]+[.!?]+(?:\s+|$)/g) || [x];
  let o = ''; for (const q0 of a) { const q = q0.trim(); if ((o + ' ' + q).length > mx) break; o += (o ? ' ' : '') + q; }
  return o || x.slice(0, mx);
}
const vr = (bk, ch, v, e) => bk.n + ' ' + ch + ':' + v + (e > v ? '–' + e : '');
const rng = (bk, ch, n) => bk.n + ' ' + ch + ':' + n.s + (n.sp >= 999 ? '–' + n.ec + ':' + n.e : n.e > n.s ? '–' + n.e : '');
const nameOf = (d, id) => NAME[id] || (d && d.commentary && (d.commentary.englishName || d.commentary.name)) || id;
function credit(r) {
  if (!r || !r.f) return '';
  if (r.f === 'tyndale') return 'Tyndale Open Study Notes · CC BY-SA 4.0' + (r.off ? ' · offline' : '');
  if (r.off) return NAME[r.f] + ' (abridged) · public domain · offline library';
  return NAME[r.f] + ' · public domain';
}

/* ---- older commentaries ---- */
function pick(d, v, e) {
  const ch = (d && d.chapter) || {}, map = {};
  (Array.isArray(ch.content) ? ch.content : []).forEach(x => {
    if (x && (x.type === 'verse' || x.type == null) && x.number != null) {
      const t = flat(x.content != null ? x.content : x.text).trim();
      if (t) map[x.number] = (map[x.number] ? map[x.number] + ' ' : '') + t;
    }
  });
  (Array.isArray(d && d.entries) ? d.entries : []).forEach(x => {
    const a = x && x.verse_start; if (a != null && x.text && !map[a]) map[a] = String(x.text);
  });
  if (e > v) { const parts = []; for (let k = v; k <= e && parts.length < MAXN; k++) if (map[k]) parts.push({ t: map[k], v: k });
    if (parts.length > 1) return { parts, v: parts[0].v }; if (parts.length) return { t: parts[0].t, v: parts[0].v }; }
  if (map[v]) return { t: map[v], v };
  for (let k = v - 1; k >= Math.max(1, v - 6); k--) if (map[k]) return { t: map[k], v: k };
  const intro = flat(ch.introduction).trim();
  return intro ? { t: intro, v: 0 } : null;
}
/* ---- Tyndale notes ---- */
const TREF = /^\s*(\d{1,3})\s*:\s*(\d{1,3})[a-z]?(?:\s*[–—-]\s*(?:(\d{1,3})\s*:\s*)?(\d{1,3})[a-z]?)?(?:\s*,\s*\d{1,3}[a-z]?)*\s*/;
function notes(d, ch) {
  const out = [], c = (d && d.chapter) || {};
  (Array.isArray(c.content) ? c.content : []).forEach(x => {
    if (!x || x.type !== 'verse' || x.number == null) return;
    (Array.isArray(x.content) ? x.content : [x.content]).forEach(p => {
      const raw = flat(p).replace(/\s+/g, ' ').trim(); if (!raw) return;
      const m = TREF.exec(raw), s = +x.number; let e = s, ec = ch, body = raw;
      if (m) { body = raw.slice(m[0].length); if (+m[1] === ch && +m[2] === s && m[4]) { ec = m[3] ? +m[3] : ch; e = +m[4]; } }
      if (body.replace(/\s/g, '').length < 12) return;
      out.push({ s, e, ec, sp: ec > ch ? 999 : Math.max(0, e - s), body, i: out.length });
    });
  });
  return out;
}
function plan(d, ch, v, e) {
  e = e > v ? e : v;
  const ns = notes(d, ch), len = n => n.sp >= 999 ? 999 : n.e - n.s + 1,
    ovl = n => Math.min(e, n.sp >= 999 ? e : n.e) - Math.max(v, n.s) + 1;
  const cov = ns.filter(n => n.s <= v && (n.sp >= 999 || e <= n.e)).sort((a, b) => len(a) - len(b) || b.s - a.s || a.i - b.i),
    ins = ns.filter(n => n.sp < 999 && n.s >= v && n.e <= e),
    par = ns.filter(n => n.s <= e && (n.sp >= 999 || n.e >= v) && cov.indexOf(n) < 0 && ins.indexOf(n) < 0);
  let used = [], near = false;
  if (cov[0] && len(cov[0]) <= e - v + 4) used = [cov[0]];
  else if (ins.length) used = ins.slice().sort((a, b) => a.s - b.s || a.i - b.i).slice(0, MAXN);
  else if (cov[0]) used = [cov[0]];
  else if (par.length) used = par.slice().sort((a, b) => ovl(b) - ovl(a) || a.s - b.s || a.i - b.i).slice(0, 3).sort((a, b) => a.s - b.s || a.i - b.i);
  else { const n = ns.filter(n => n.s < v && v - n.s <= 6).sort((a, b) => b.s - a.s || a.sp - b.sp || a.i - b.i)[0]; if (n) { used = [n]; near = true; } }
  const passage = cov.concat(par).filter(n => used.indexOf(n) < 0).sort((a, b) => len(b) - len(a) || a.i - b.i)[0] || null;
  return { verse: used[0] || null, used, passage, near, count: ns.length };
}
function tynBody(b) {
  const m = /^([^.!?;:]{3,90}?):\s+(\S[\s\S]*)$/.exec(b);
  return m && m[1].split(/\s+/).length <= 14 && m[2].length >= 20 ? m[1].trim() + '-- ' + m[2] : b;
}

/* ---- raw acquisition (cached, strategy-agnostic) ---- */
const cleanRaw = t => { const h = helper(); return h && h.clean ? h.clean(t) : String(t || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); };
async function rawTyndale(bk, ch, v, e) {
  const d = await chapter(TY, bk.id, ch), p = plan(d, ch, v, e), nm = nameOf(d, TY);
  if (!p.used.length) return null;
  const bodies = p.used.map(n => tynBody(n.body));
  const raw = cleanRaw(bodies.join(' '));
  if (raw.replace(/\s/g, '').length < 40) return null;
  const n = p.used[0];
  const label = p.used.length > 1 ? vr(bk, ch, v, e) + ' (' + p.used.length + ' notes)'
    : rng(bk, ch, n) + ' (' + (p.near ? 'nearby note' : 'verse note') + ')';
  const section = p.passage ? rng(bk, ch, p.passage) : (n.e > n.s ? rng(bk, ch, n) : null);
  return { raw, c: nm + ' on ' + label, f: TY, src: TY, section };
}
async function rawOld(id, bk, ch, v, e) {
  const d = await chapter(id, bk.id, ch), p = pick(d, v, e);
  if (!p) return null;
  const src = p.parts ? p.parts.map(x => x.t).join(' ') : p.t;
  const raw = cleanRaw(src);
  if (raw.replace(/\s/g, '').length < 40) return null;
  const label = p.parts ? vr(bk, ch, v, e) + ' (' + p.parts.length + ' notes)'
    : bk.n + ' ' + ch + (p.v ? ':' + p.v : v === 1 ? ' (opening notes)' : ' (chapter overview)');
  return { raw, c: nameOf(d, id) + ' on ' + label, f: id, src: id };
}
function seedFor(bk, ch, v, e) {
  e = e > v ? e : v;
  for (let k = v; k <= e; k++) { const s = SEEDS[bk.id + ':' + ch + ':' + k]; if (s) return { s, v: k }; }
  return null;
}
function rawSeed(bk, ch, v, e, voice) {
  const f = seedFor(bk, ch, v, e); if (!f) return null;
  const txt = voice === 'j' ? f.s.j : f.s.h;
  const src = voice === 'j' ? JFB : MH;
  return { raw: cleanRaw(txt), c: NAME[src] + ' (abridged) on ' + bk.n + ' ' + ch + ':' + f.v + ' · offline library',
           f: src, src, off: true };
}

/* ---- shaping ---- */
function shape(rawObj, strategy, focus, bud) {
  if (!rawObj) return null;
  const h = helper();
  const o = { sentences: bud.sentences, maxChars: bud.maxChars, focus: CONF.focus ? (focus || '') : '',
              strategy, modernize: CONF.modernize };
  let ex;
  if (h && h.explain) ex = h.explain(rawObj.raw, o);
  else ex = { summary: lite(rawObj.raw, o.maxChars), points: [], terms: [], quality: 0.4 };
  if (!ex.summary || ex.summary.length < 20) return null;
  return Object.assign({}, rawObj, { t: ex.summary, points: ex.points || [], terms: ex.terms || [],
    q: ex.quality || 0.5, strategy, total: ex.total || 0, kept: ex.kept || 0 });
}
function budget(v, e) {
  const k = e - v + 1;
  const b = k >= 5 ? { sentences: 5, maxChars: 700 } : k >= 2 ? { sentences: 4, maxChars: 560 } : { sentences: 3, maxChars: 420 };
  if (CONF.sentences) b.sentences = CONF.sentences;
  if (CONF.maxChars) b.maxChars = CONF.maxChars;
  return b;
}

/* ---- Sir Hoss: book + timeline context ---- */
async function bookIntro(bk) {
  const key = 'bookintro:' + bk.id, hit = S.get('ch:cm:' + key);
  if (hit && hit.t && Date.now() - hit.ts < TTL) return hit.t;
  if (!alive()) return '';
  try {
    const d = await getJSON('c/' + TY + '/books.json');
    const b = ((d && d.books) || []).find(x => x && x.id === bk.id);
    const raw = cleanRaw(flat(b && (b.introductionSummary || b.introduction)));
    if (raw.length > 40) { S.put('cm', key, { t: raw, ts: Date.now() }); return raw; }
  } catch (e) {}
  return '';
}
async function hossContext(bk, ch, v, e, focus, section, noCompany) {
  const ctx = BOOKCTX[bk.id] || [10, '—', 'Unknown', '—', '—', 1];
  const era = ERAS[ctx[0]];
  const canon = CANON.indexOf(bk.id) + 1;
  const introRaw = await bookIntro(bk);
  const h = helper();
  let intro = '';
  if (introRaw && h && h.explain) intro = h.explain(introRaw, { sentences: 2, maxChars: 300, focus: focus || '', strategy: 'beacon' }).summary;
  else if (introRaw) intro = lite(introRaw, 300);
  if (!intro) intro = ctx[4];
  let company = [];
  if (!noCompany) try { const hf = await hossFind(bk, ch, v, focus || '', e); if (hf && hf.list) company = hf.list.slice(0, 6).map(x => ({ id: x.p.id, name: x.p.s, how: x.how })); } catch (err) {}   /* opts.company === false skips the people lookup (two extra fetches) */
  return { book: { id: bk.id, name: bk.n, author: ctx[2], date: ctx[1], audience: ctx[3], setting: ctx[4], chapters: ctx[5] },
    era, eraIndex: ctx[0], canon, chapter: ch, verse: v, endVerse: e, intro, section: section || null, company };
}

/* ---- people & places (company) ---- */
const GEN = { jesus: 1, christ: 1, god: 1, lord: 1, spirit: 1, 'holy spirit': 1, israel: 1, israelites: 1 };
function norm(s) { s = String(s == null ? '' : s); try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
  return s.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
const seq = (hay, nd) => (' ' + hay + ' ').indexOf(' ' + nd + ' ') >= 0;
async function pindex() {
  const key = 'tyndale-profiles', hit = S.get('ch:cm:' + key);
  if (hit && hit.t && Date.now() - hit.ts < TTL) { try { const a = JSON.parse(hit.t); if (Array.isArray(a) && a.length) return a; } catch (e) {} }
  const d = await getJSON('c/' + TY + '/profiles.json');
  const a = ((d && d.profiles) || []).filter(p => p && p.id && p.subject)
    .map(p => ({ id: String(p.id), s: String(p.subject), b: (p.reference && p.reference.book) || '', c: (p.reference && p.reference.chapter) || 0 }));
  if (a.length) S.put('cm', key, { t: JSON.stringify(a), ts: Date.now() });
  return a;
}
async function entities(bk, ch) {
  const key = 'ent:' + bk.id + '.' + ch, hit = S.get('ch:cm:' + key);
  if (hit && hit.t && Date.now() - hit.ts < TTL) { try { return JSON.parse(hit.t); } catch (e) {} }
  let d; try { d = await getJSON('d/theographic/' + bk.id + '/' + ch + '.json'); }
  catch (err) { if (err && err.http === 404) d = {}; else throw err; }
  const c = (d && d.chapter) || d || {};
  const vs = a => (Array.isArray(a) ? a : []).map(x => +(x && typeof x === 'object' ? x.verse : x)).filter(n => n > 0);
  const mk = a => (Array.isArray(a) ? a : []).filter(p => p && p.name).map(p => ({ n: String(p.name), v: vs(p.verses) }));
  const r = { people: mk(c.people), places: mk(c.places) };
  S.put('cm', key, { t: JSON.stringify(r), ts: Date.now() });
  return r;
}
function match(idx, ent, bk, ch, v, tx, e) {
  e = e > v ? e : v; const out = new Map(), ntx = norm(tx);
  const add = (p, sc, how) => { const o = out.get(p.id); if (!o || sc > o.sc) out.set(p.id, { p, sc, how }); };
  const ref = p => (p.b === bk.id ? 12 : 0) + (p.b === bk.id && Math.abs(p.c - ch) <= 2 ? 6 : 0);
  const pen = p => GEN[norm(p.s)] ? -50 : 0;
  ((ent && ent.people) || []).concat((ent && ent.places) || []).forEach(en => {
    const cnt = en.v.filter(x => x >= v && x <= e).length, inV = cnt > 0, near = !inV && en.v.some(x => x >= v - 2 && x <= e + 2);
    if (!inV && !near) return;
    const nn = norm(en.n); if (nn.length < 3) return;
    idx.forEach(p => { const ns = norm(p.s); if (ns.length < 3) return;
      let sc = 0;
      if (nn === ns) sc = 100; else if (p.b === bk.id && Math.abs(p.c - ch) <= 2 && ns.indexOf(nn + ' ') === 0) sc = 75; else return;
      add(p, sc + (inV ? 30 + (e > v ? Math.min(cnt, 6) * 3 : 0) : 8) + ref(p) + pen(p), 'entity'); });
  });
  idx.forEach(p => { const ns = norm(p.s); if (ns.length < 4) return;
    const forms = [ns, ns + 's', ns + 'es']; if (/s$/.test(ns)) forms.push(ns.slice(0, -1));
    if (forms.some(f => seq(ntx, f))) add(p, 115 + ref(p) + pen(p), 'text'); });
  return Array.from(out.values()).filter(o => o.sc >= 60).sort((a, b) => b.sc - a.sc).slice(0, 10);
}
async function hossFind(bk, ch, v, tx, e) {
  if (!alive()) return { why: 'offline', list: [] };
  const ok = r => ({ ok: 1, r }), bad = err => ({ e: err });
  const [ix, en] = await Promise.all([pindex().then(ok, bad), entities(bk, ch).then(ok, bad)]);
  if (!ix.ok) return { why: ix.e && ix.e.http ? 'none' : 'offline', list: [] };
  return { list: match(ix.r, en.ok ? en.r : null, bk, ch, v, tx, e) };
}
function profText(raw, subject) {
  let t = String(raw || ''); const i = t.search(/\n\s*Passages for Further Study/i); if (i >= 0) t = t.slice(0, i);
  const a = t.split(/\n{2,}/).map(x => x.trim()).filter(Boolean);
  if (a.length > 1 && a[0].length <= Math.max(60, String(subject).length + 24) && !/[.!?]$/.test(a[0])) a.shift();
  return a.join(' ').slice(0, 6000);
}
async function profileFor(p, focus) {
  const key = 'prof:' + p.id, hit = S.get('ch:cm:' + key);
  let raw = hit && hit.t && Date.now() - hit.ts < TTL ? hit.t : '';
  if (!raw) {
    const d = await getJSON('c/' + TY + '/profiles/' + encodeURIComponent(p.id) + '.json');
    raw = profText(Array.isArray(d && d.content) ? d.content.join('\n\n') : flat(d && d.content), p.s || p.name);
    if (raw.length < 20) throw Object.assign(new Error('empty'), { http: 204 });
    S.put('cm', key, { t: raw, c: p.s || p.name, ts: Date.now() });
  }
  const h = helper();
  const text = h && h.explain ? h.explain(raw, { sentences: 2, maxChars: 300, focus: (focus || '') + ' ' + (p.s || p.name), strategy: 'beacon' }).summary : lite(raw, 300);
  return { name: p.s || p.name, text };
}

/* ---- verse text (bible-api.com, KJV) ---- */
async function verseText(bk, ch, v, e) {
  e = e > v ? e : v;
  const key = 'vtx:' + bk.id + '.' + ch + '.' + v + '-' + e, hit = S.get('ch:cm:' + key);
  if (hit && hit.t && Date.now() - hit.ts < 30 * 864e5) return hit.t;
  if (!alive()) return '';
  const name = BNAME[bk.id] || bk.n || bk.id;
  const ref = encodeURIComponent(name + ' ' + ch + ':' + v + (e > v ? '-' + e : ''));
  try { const d = await fetchJSON(VERSE_API + ref + '?translation=kjv', 6000);
    const t = (d && d.text ? String(d.text) : '').replace(/\s+/g, ' ').trim();
    if (t) S.put('cm', key, { t, ts: Date.now() }); return t; } catch (err) { return ''; }
}

/* ---- the paired consultation ---- */
async function consultPair(bk, ch, v, e, focus, opts) {
  opts = opts || {};
  e = e > v ? e : v;
  const t0 = Date.now(), trace = [];
  const enabled = opts.sources || CONF.sources;
  const bud = budget(v, e);
  const aetherSrc = opts.aetherSrc || CONF.aetherSrc;
  let frostSrc = opts.frostSrc || CONF.frostSrc;
  const aStrat = opts.aetherStrategy || CONF.aetherStrategy;
  const fStrat = opts.frostStrategy || CONF.frostStrategy;
  const vk = e > v ? v + '-' + e : String(v);
  const step = o => { trace.push(o); try { if (opts.onStep) opts.onStep(o); } catch (err) {} };

  async function acquire(src, knight) {
    if (enabled[src] === false) { step({ for: knight, src, status: 'off', ms: 0 }); return null; }
    const isSeed = src === 'seed-h' || src === 'seed-j';
    if (!isSeed && !alive()) { step({ for: knight, src, status: 'offline', ms: 0 }); return null; }
    if (!isSeed && !healthy(src)) { step({ for: knight, src, status: 'cooldown', ms: 0 }); return null; }
    const key = (isSeed ? src : src) + ':' + bk.id + '.' + ch + '.' + vk;
    const ck = 'ch:cm:' + key, hit = S.get(ck), t1 = Date.now();
    if (hit && hit.s === ver()) {
      if (hit.m) { if (Date.now() - hit.ts < MISS) { step({ for: knight, src, status: 'miss', ms: Date.now() - t1 }); return null; } }
      else if (hit.raw) { step({ for: knight, src, status: Date.now() - hit.ts < TTL ? 'cache' : 'stale', ms: Date.now() - t1 }); return hit; }
    }
    try {
      const r0 = src === TY ? await rawTyndale(bk, ch, v, e)
        : src === JFB || src === MH ? await rawOld(src, bk, ch, v, e)
        : src === 'seed-h' ? rawSeed(bk, ch, v, e, 'h') : rawSeed(bk, ch, v, e, 'j');
      if (!r0) { S.put('cm', key, { m: 1, ts: Date.now(), s: ver() }); step({ for: knight, src, status: 'empty', ms: Date.now() - t1 }); return null; }
      if (!isSeed) noteOk(src);
      const r = Object.assign({ ts: Date.now(), s: ver() }, r0);
      S.put('cm', key, r);
      step({ for: knight, src, status: isSeed ? 'seed' : 'hit', ms: Date.now() - t1 });
      return r;
    } catch (err) {
      if (!isSeed) noteFail(src);
      if (err && err.http && (err.http === 404 || err.http === 403)) S.put('cm', key, { m: 1, ts: Date.now(), s: ver() });
      step({ for: knight, src, status: err && err.http ? 'http ' + err.http : 'network', ms: Date.now() - t1 });
      return null;
    }
  }
  async function firstOf(chain, knight) {
    for (const src of chain) { if (Date.now() - t0 > DEADLINE) break; const r = await acquire(src, knight); if (r) return r; }
    return null;
  }

  const aChain = [aetherSrc, ...SRC_ORDER, 'seed-j', 'seed-h'].filter((s, i, a) => a.indexOf(s) === i);
  const aetherRaw = await firstOf(aChain, 'aether');
  const aIdentity = aetherRaw ? aetherRaw.f : null;

  let fChain = [frostSrc, ...SRC_ORDER, 'seed-h', 'seed-j'].filter((s, i, a) => a.indexOf(s) === i)
    .filter(s => { const id = s === 'seed-h' ? MH : s === 'seed-j' ? JFB : s; return id !== aIdentity; });
  let frostRaw = await firstOf(fChain, 'frost');
  if (frostRaw && aetherRaw && frostRaw.f === aetherRaw.f) frostRaw = null;
  if (!frostRaw && aIdentity !== MH) frostRaw = await acquire('seed-h', 'frost');
  if (!frostRaw && aIdentity !== JFB) frostRaw = await acquire('seed-j', 'frost');

  const aether = shape(aetherRaw, aStrat, focus, bud);
  const frost = shape(frostRaw, fStrat, focus, bud);
  const section = (aetherRaw && aetherRaw.section) || (frostRaw && frostRaw.section) || null;
  const hoss = await hossContext(bk, ch, v, e, focus, section, opts.company === false);
  return { aether, frost, hoss, trace, ms: Date.now() - t0,
           distinct: !!(aether && frost && aether.f !== frost.f) };
}
/* back-compat single consult */
async function consult(k, bk, ch, v, focus, e) {
  const r = await consultPair(bk, ch, v, e, focus, {});
  return r.aether || r.frost || { why: 'none' };
}

/* ---- config / cache / exports ---- */
function configure(o) {
  o = o || {};
  ['sentences', 'maxChars'].forEach(k => { if (o[k] != null) CONF[k] = o[k] | 0; });
  ['focus', 'modernize', 'offline'].forEach(k => { if (o[k] != null) CONF[k] = !!o[k]; });
  ['aetherSrc', 'frostSrc', 'aetherStrategy', 'frostStrategy'].forEach(k => { if (o[k]) CONF[k] = o[k]; });
  if (o.sources) Object.keys(o.sources).forEach(k => { CONF.sources[k] = !!o.sources[k]; });
  return Object.assign({}, CONF, { sources: Object.assign({}, CONF.sources) });
}
function cacheEntries() { return S.keys().map(k => { const v = S.get(k) || {}; return { k, f: v.f || '', m: !!v.m, ts: v.ts || 0, n: (v.raw || v.t || '').length }; }).sort((a, b) => b.ts - a.ts); }
function delEntry(k) { const v = S.get(k); S.del(k); return { key: k, val: v }; }
function clearCache() { const snap = S.keys().map(k => ({ key: k, val: S.get(k) })); snap.forEach(x => S.del(x.key)); mem.clear(); Object.keys(HEALTH).forEach(k => delete HEALTH[k]); return snap; }
function restoreCache(snap) { (snap || []).forEach(x => { if (x && x.key && x.val) S.put('cm', x.key.replace(/^ch:cm:/, ''), x.val); }); }
function stats() { return { cache: S.keys().length, online: alive(), host: HOST, version: ver() }; }
function bookId(name) {
  const n = norm(name).replace(/\s+/g, '');
  for (const id in BNAME) if (norm(BNAME[id]).replace(/\s+/g, '') === n) return id;
  const AL = { psalm: 'PSA', psalms: 'PSA', songofsongs: 'SNG', songofsolomon: 'SNG', phil: 'PHP', phlm: 'PHM', james: 'JAS' };
  return AL[n] || null;
}
const bookName = id => BNAME[id] || id;
const bookCtx = id => BOOKCTX[id] || null;
const eras = () => ERAS.slice();
const hasSeed = (bk, ch, v, e) => !!seedFor(bk, ch, v, e);

return { version: VERSION, consultPair, consult, hossContext, profileFor, hossFind, verseText, configure, stats,
  cacheEntries, delEntry, clearCache, restoreCache, bookId, bookName, bookCtx, eras, hasSeed, credit, shape, budget, lite };
})();
if (typeof window !== 'undefined') window.CMT = CMT;
if (typeof module !== 'undefined' && module.exports) module.exports = CMT;