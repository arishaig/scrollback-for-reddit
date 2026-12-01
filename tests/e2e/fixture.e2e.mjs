// End-to-end checks (run via tests/e2e/run.sh) of the unified overlay on the SYNTHETIC fixture page.
import { writeFileSync } from "node:fs";
import { connect } from "./cdp.mjs";
const [port, outDir] = process.argv.slice(2);
const c = await connect(Number(port), "8765");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (name) => { const r = await c.send("Page.captureScreenshot", { format: "png" }); writeFileSync(`${outDir}/${name}.png`, Buffer.from(r.result.data, "base64")); };
const results = [];
const check = (name, ok, info) => { results.push({ name, ok: !!ok, info }); };
for (let i = 0; i < 80 && !(await c.ev(`!!document.getElementById('ready').dataset.loaded`)); i++) await sleep(250);
await sleep(1500);
const O = `BRC.overlay`;
const roomSr = `document.querySelector('rs-app').shadowRoot.querySelector('rs-room').shadowRoot`;

// 1. mount + alignment
let r = await c.ev(`(() => { const o = ${O}, tl = ${roomSr}.querySelector('rs-timeline'), a = tl.getBoundingClientRect(), b = o.box.getBoundingClientRect();
  return { ok: o.state.ok, boxShown: !o.box.hidden, aligned: [a.x,a.y,a.width,a.height].join() === [b.x,b.y,b.width,b.height].join(), nativeVis: tl.shadowRoot.querySelector('rs-virtual-scroll-dynamic').style.visibility, timelineVis: tl.style.visibility }; })()`);
check("overlay mounted over rs-timeline, native list hidden (timeline itself visible for dialogs)", r.ok && r.boxShown && r.aligned && r.nativeVis === "hidden" && r.timelineVis === "", r);

// 1b. auto history download: cache has 400, server has 3000; reading position must not move
r = await c.ev(`(async () => { const t = ${O}.timeline; const initial = t.items.length;
  const i = Math.min(120, t.items.length - 1); t.list.scrollToIndex(i, { flash: false }); await new Promise(r => setTimeout(r, 300));
  const node = () => t.list.scroller.querySelector('.msg[data-i="' + t.byId.get(id) + '"]'); const id = t.items[i].eventId;
  const off0 = node().getBoundingClientRect().top - t.list.scroller.getBoundingClientRect().top;
  let room; for (let k = 0; k < 150; k++) { await new Promise(r => setTimeout(r, 200)); room = await BRC.overlay.app.roomInfo(t.roomId); if (room.reachedStart && !BRC.overlay.backfillJob) break; }
  await new Promise(r => setTimeout(r, 400));
  const off1 = node() ? node().getBoundingClientRect().top - t.list.scroller.getBoundingClientRect().top : null;
  return { initial, final: t.items.length, complete: room.reachedStart, offsetBefore: Math.round(off0), offsetAfter: off1 === null ? null : Math.round(off1), status: BRC.overlay.historyText.textContent }; })()`);
check("opening a chat downloads its full history automatically, keeping the reading position", r.initial < 3000 && r.final === 3000 && r.complete && r.offsetAfter !== null && Math.abs(r.offsetAfter - r.offsetBefore) <= 2, r);
await c.ev(`${O}.timeline.scrollToLatest(); 1`);
await sleep(300);

// 1c. native upgrade: rows near the viewport become Reddit's element (fake here); its events reach rs-timeline
r = await c.ev(`(async () => { const o = ${O}; await new Promise(r => setTimeout(r, 1500)); const sr = o.host.shadowRoot;
  const done = sr.querySelectorAll('brc-native[data-state=done]'); const rows = [...done].map(s => s.querySelector('rs-timeline-event'));
  const last = rows.at(-1); const body = last && last.shadowRoot.querySelector('span').textContent; const expect = o.timeline.items.at(-1).body;
  last.shadowRoot.querySelector('.del').click(); await new Promise(r => setTimeout(r, 100));
  return { native: o.host.dataset.native, upgraded: done.length, queue: o.timeline.nativeQueue.size, lastMatches: body === expect, forwarded: window.__forwarded.at(-1) }; })()`);
r.lightLeaks = await c.ev(`[...${O}.host.shadowRoot.querySelectorAll('.msg')].filter(m => m.querySelector(':scope > brc-native[data-state=done]')).flatMap(m => [...m.children].filter(x => x.tagName !== 'BRC-NATIVE' && getComputedStyle(x).display !== 'none')).length`);
check("native upgrade: visible rows render Reddit's element; its action events are forwarded to rs-timeline", r.native === "ready" && r.upgraded >= 5 && r.lastMatches && r.lightLeaks === 0 && r.forwarded && r.forwarded[0] === "open-delete-message-modal-event", r);

// 1d. jump-to-latest pill: appears when scrolled up, returns to the newest message
r = await c.ev(`(async () => { const t = ${O}.timeline; t.scrollToLatest(); await new Promise(r => setTimeout(r, 400)); const atStart = t.newPill.hidden;
  t.scroller.scrollTop -= 2000; await new Promise(r => setTimeout(r, 300)); const shown = !t.newPill.hidden, text = t.newPill.textContent;
  t.newPill.click(); await new Promise(r => setTimeout(r, 400)); return { atStart, shown, text, backAtBottom: t.list.atBottom, hiddenAgain: t.newPill.hidden }; })()`);
check("jump-to-latest pill shows when scrolled up and returns to the newest message", r.atStart && r.shown && r.text === "Jump to latest" && r.backAtBottom && r.hiddenAgain, r);

// 1e. Reddit's image preview (fixed, full viewport, inside the message element) isn't confined by our list
r = await c.ev(`(async () => { const t = ${O}.timeline; const sr = ${O}.host.shadowRoot;
  const i = t.items.map((m, k) => [m, k]).reverse().find(([m]) => m.msgtype === 'm.image')[1]; t.list.scrollToIndex(i, { flash: false });
  let row = null; for (let k = 0; k < 40 && !row; k++) { await new Promise(r => setTimeout(r, 100)); row = [...sr.querySelectorAll('brc-native[data-state=done] rs-timeline-event')].find(e => e.shadowRoot.querySelector('.pic')); }
  if (!row) return { noNativeImage: true };
  row.shadowRoot.querySelector('.pic').click(); const p = row.shadowRoot.querySelector('.preview').getBoundingClientRect(); row.shadowRoot.querySelector('.preview').click();
  return { preview: [p.x, p.y, p.width, p.height].map(Math.round), viewport: [innerWidth, innerHeight] }; })()`);
check("Reddit's image preview opens full-viewport from a native row", r.preview && r.preview[0] === 0 && r.preview[1] === 0 && r.preview[2] === r.viewport[0] && r.preview[3] === r.viewport[1], r);
await c.ev(`${O}.timeline.scrollToLatest(); 1`);

// 1f. jumps settle without drift: the target keeps its place while blocks render and rows go native
// (the automatic history download, threads included, merges into the list when it ends and shifts indexes: let it finish)
r = await c.ev(`(async () => { const t = ${O}.timeline; for (let k = 0; k < 100 && ${O}.backfillJob; k++) await new Promise(r => setTimeout(r, 100)); const sc = t.list.scroller; const out = [];
  for (const i of [700, 1500, 2200]) {
    t.list.setItems(t.items); await new Promise(r => setTimeout(r, 300)); // fresh, unmeasured blocks like after loading
    t.list.scrollToIndex(i); const node = () => sc.querySelector('.msg[data-i="' + i + '"]');
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    const tops = []; const t0 = performance.now();
    while (performance.now() - t0 < 1800) { await new Promise(r => requestAnimationFrame(r)); const n = node(); if (n) tops.push(n.getBoundingClientRect().top - sc.getBoundingClientRect().top); }
    out.push({ i,  first: Math.round(tops[0]), maxDrift: Math.round(Math.max(...tops.map(v => Math.abs(v - tops[0])))), upgraded: !!(node() && node().querySelector('brc-native[data-state=done]')) });
  }
  return out; })()`);
check("jumps settle without drift (target stays put while the view renders)", r.every((x) => x.maxDrift <= 2 && x.upgraded), r);
await c.ev(`${O}.timeline.scrollToLatest(); 1`);
await sleep(500);

// 1g. Reddit icons loaded at runtime (mocked background), sanitized, with originals as fallback
r = await c.ev(`(async () => { await new Promise(r => setTimeout(r, 300)); const sr = ${O}.host.shadowRoot;
  const req = window.__iconRequests[0]; const search = sr.querySelector('svg[data-icon=search]'); const dl = sr.querySelector('svg[data-icon=download]');
  const close = BRC.ui.icon('close'); const date = sr.querySelector('svg[data-icon=calendar]'); const reply = BRC.ui.icon('reply');
  return { asked: !!req && req.urls.length === 1 && req.names.includes('upload') && !req.names.includes('download'),
    searchFromReddit: !!search && search.innerHTML.includes('M2 2h16v16H2z'), downloadFlipped: !!dl && dl.getAttribute('transform') === 'scale(1,-1)',
    closeClean: !/script|onload|javascript|evil|<a/i.test(close.innerHTML) && close.querySelectorAll('path').length >= 3,
    clipIdUnique: (() => { const g = close.querySelector('g[clip-path]'); const id = close.querySelector('clipPath') && close.querySelector('clipPath').id; return !!g && id !== 'a' && g.getAttribute('clip-path') === 'url(#' + id + ')'; })(),
    fallbackStill: reply.getAttribute('stroke') === 'currentColor', calendarOriginal: !!date && date.getAttribute('fill') === 'currentColor',
    cached: !!JSON.parse(localStorage.getItem('brc:reddit-icons:v1') || 'null') }; })()`);
check("icons: Reddit's set loaded at runtime and sanitized; originals where missing; cached", Object.values(r).every(Boolean), r);

// 2. items + blocked filter + media
r = await c.ev(`(() => { const t = ${O}.timeline; const sr = ${O}.host.shadowRoot;
  return { items: t.items.length, gone: t.items.filter(m => BRC.overlay.app.isBlocked(m.sender)).length, spamVisible: [...sr.querySelectorAll('.msg:not(.gone) .who')].some(w => w.textContent === 't2_spam'),
    mediaImgs: sr.querySelectorAll('.media img').length, mediaSrcOk: [...sr.querySelectorAll('.media img')].every(i => i.src.includes('/mock/_matrix/media/v3/thumbnail/')), chips: sr.querySelectorAll('.chip').length, threadBtns: sr.querySelectorAll('.thread-btn').length }; })()`);
check("timeline loaded, blocked user hidden, media/reactions/threads rendered", r.items >= 3000 && r.gone > 0 && !r.spamVisible && r.mediaImgs > 0 && r.mediaSrcOk && r.chips > 0 && r.threadBtns >= 0, r);
await shot("e2e-1-mounted");

// 3. react via quick action on a visible message, then live reconcile
r = await c.ev(`(async () => { const t = ${O}.timeline; const i = t.items.length - 2; const m = t.items[i];
  const before = (m.reactions || []).find(x => x.key === BRC.snoomoji.QUICK[0].key);
  await t.toggleReaction(m, BRC.snoomoji.QUICK[0].key);
  const call = window.__apiCalls.at(-1);
  await new Promise(r => setTimeout(r, 2500));
  const after = (t.items[i].reactions || []).find(x => x.key === BRC.snoomoji.QUICK[0].key);
  return { call: call && [call.method, call.path.replace(/\\/[^/]+$/, '/<txn>'), call.body && call.body['m.relates_to'].key === BRC.snoomoji.QUICK[0].key, call.auth && call.auth.startsWith('Bearer ')],
    before: before ? before.count : 0, after: after ? after.count : 0, mineAfter: !!(after && after.mine && after.mine !== 'pending') }; })()`);
check("react: PUT m.reaction sent, live redelivery reconciles with server id", r.call && r.call[0] === "PUT" && r.call[2] && r.call[3] && r.after === r.before + 1 && r.mineAfter, r);

// 4. un-react redacts the reaction event
r = await c.ev(`(async () => { const t = ${O}.timeline; const i = t.items.length - 2; const m = t.items[i]; const k = BRC.snoomoji.QUICK[0].key;
  const mine = m.reactions.find(x => x.key === k).mine; await t.toggleReaction(m, k); const call = window.__apiCalls.at(-1);
  await new Promise(r => setTimeout(r, 2500)); const after = (t.items[i].reactions || []).find(x => x.key === k);
  return { redactedReaction: call.path.includes('/redact/' + encodeURIComponent(mine)), after: after ? after.count : 0 }; })()`);
check("un-react: redacts current_user_annotation_event_id, count drops", r.redactedReaction && r.after === 0, r);

// 5. composer send appears live (sync simulated at +300 ms)
const t0 = Date.now();
await c.ev(`(() => { const ta = ${roomSr}.querySelector('rs-message-composer').shadowRoot.querySelector('textarea'); ta.focus(); return 1; })()`);
await c.send("Input.insertText", { text: "hello from the fixture composer" });
for (const type of ["keyDown", "keyUp"]) await c.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
let echoAt = null, seenAt = null, echoGone = false;
for (let i = 0; i < 80 && (echoAt === null || seenAt === null || !echoGone); i++) {
  await sleep(25);
  const st = await c.ev(`(() => { const sr = ${O}.host.shadowRoot; const p = [...sr.querySelectorAll('.msg.pending .body')].some(b => b.textContent === 'hello from the fixture composer'); return { p, real: ${O}.timeline.items.at(-1).body === 'hello from the fixture composer' }; })()`);
  if (st.p && echoAt === null) echoAt = Date.now() - t0;
  if (st.real && seenAt === null) seenAt = Date.now() - t0;
  echoGone = seenAt !== null && !st.p;
}
check("local echo: own message shows instantly, then is replaced by the real one", echoAt !== null && echoAt < 250 && seenAt !== null && echoGone, { echoAt, seenAt, echoGone });
r = await c.ev(`(() => { const s = ${O}.timeline.list.scroller; return { atBottom: s.scrollHeight - s.scrollTop - s.clientHeight < 48 }; })()`);
check("own message from native composer shows live and scrolls to it", seenAt !== null && seenAt < 2000 && r.atBottom, { seenAt, ...r });
await shot("e2e-2-sent");

// 6. delete own message
r = await c.ev(`(async () => { window.confirm = () => true; const t = ${O}.timeline; const m = t.items.at(-1);
  await t.deleteMessage(m); const call = window.__apiCalls.at(-1); await new Promise(r => setTimeout(r, 2500));
  return { call: call.path.includes('/redact/' + encodeURIComponent(m.eventId)), deletedLocal: !!t.items.at(-1).deleted, gone: (await BRC.overlay.app.timeline(t.roomId)).every(x => x.eventId !== m.eventId) }; })()`);
check("delete own: redact sent, message removed from view and index", r.call && r.deletedLocal && r.gone, r);

// 7. thread hand-off to Reddit's native thread view, then back
r = await c.ev(`(async () => { const sr = ${O}.host.shadowRoot; const btn = sr.querySelector('.thread-btn'); if (!btn) return { none: true }; btn.click();
  await new Promise(r => setTimeout(r, 800)); const nav = (window.__navs || []).at(-1); const hiddenDuring = ${O}.box.hidden; const threadShown = !!${roomSr}.querySelector('rs-thread');
  ${roomSr}.querySelector('rs-thread').shadowRoot.getElementById('back').click(); await new Promise(r => setTimeout(r, 800));
  return { nav, hiddenDuring, threadShown, backShown: !${O}.box.hidden }; })()`);
check("thread button opens native thread route; overlay steps aside and returns", r.nav && /\/event\/[^/]+\/thread$/.test(r.nav) && r.hiddenDuring && r.threadShown && r.backShown, r);

// 8. search drawer via Ctrl+Shift+F, pick result in same room
await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: "F", code: "KeyF", modifiers: 10, windowsVirtualKeyCode: 70 });
await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "F", code: "KeyF", modifiers: 10, windowsVirtualKeyCode: 70 });
await sleep(1500);
r = await c.ev(`(async () => { const o = ${O}; const open = !o.drawer.hidden && o.drawerKind === 'search';
  o.search.input.value = 'message #1234:'; o.search.run(); const doc = o.search.lastSearch.results[0]; o.pick(doc);
  await new Promise(r => setTimeout(r, 900)); const f = o.host.shadowRoot.querySelector('.msg.flash');
  return { open, total: o.search.lastSearch.total, flashed: f && f.querySelector('.body').textContent.startsWith('Synthetic message #1234:') }; })()`);
check("Ctrl+Shift+F opens search; same-room result scrolls our timeline", r.open && r.total === 1 && r.flashed, r);
await shot("e2e-3-search-jump");

// 9. cross-room result navigates via Reddit's router, overlay re-enters and focuses
r = await c.ev(`(async () => { const o = ${O}; await o.openDrawer('search'); o.search.setScope(true); o.search.input.value = 'message #12:'; o.search.run();
  const doc = o.search.lastSearch.results.find(d => d.roomId === '!other:reddit.com'); const trace = [o.state.ok, o.roomId, o.state.roomId, location.pathname.slice(-24)].join('|'); o.pick(doc);
  let flashedBody = null; const log = []; for (let k = 0; k < 40 && !flashedBody; k++) { await new Promise(r => setTimeout(r, 100)); if (k % 5 === 0) log.push([o.state.ok, o.roomId, o.state.roomId, location.pathname.slice(-24)].join('|')); const f = o.roomId === doc.roomId && o.timeline.roomId === doc.roomId && o.host.shadowRoot.querySelector('.msg.flash'); if (f) flashedBody = f.querySelector('.body').textContent; }
  return { nav: (window.__navs || []).at(-1), room: o.roomId, items: o.timeline.items.length, flashed: flashedBody === doc.body }; })()`);
check("cross-room result: router navigation, overlay switches room and focuses", r.room === "!other:reddit.com" && r.items === 50 && r.flashed && r.nav === "/room/!other%3Areddit.com", r);
await c.ev(`document.querySelector('rs-history').navigate('/room/' + encodeURIComponent('!fixture:reddit.com')); 1`);
await sleep(2000);

// 9b. "Download all chats" completes every room
r = await c.ev(`(async () => { const o = ${O}; await o.runBackfill({ all: true }); const other = await o.app.roomInfo('!other:reddit.com');
  const here = await o.app.roomInfo(o.roomId); return { other: other.reachedStart, here: here.reachedStart, text: o.historyText.textContent }; })()`);
check("Download all chats completes history for every chat", r.other && r.here, r);

// 9b2. the download also fetched thread replies (fixture threads: every 31st message)
r = await c.ev(`(async () => { const o = ${O}; const all = await o.app.roomMessages(o.roomId); const replies = all.filter(m => m.threadRoot);
  const room = await o.app.roomInfo(o.roomId); return { replies: replies.length, roots: Object.keys(room.threadSync || {}).length }; })()`);
check("history download fetched thread replies for every thread", r.replies > 0 && r.roots > 0, r);

// 9c. Links & media: "Photos + Videos from Not me" shows a grid of only those, none from me
r = await c.ev(`(async () => { const o = ${O}; await o.openDrawer('media'); const mv = o.media; const self = o.app.selfUserId();
  const chip = (label) => [...mv.chips.querySelectorAll('.chip-toggle')].find(b => b.textContent.startsWith(label));
  const labels = [...mv.chips.querySelectorAll('.chip-toggle')].map(b => b.textContent);
  chip('Photos').click(); chip('Videos').click(); mv.fromSelect.value = 'others'; mv.fromSelect.dispatchEvent(new Event('change'));
  await new Promise(r => setTimeout(r, 300));
  const shown = mv.list.items.flatMap(row => row.grid || [row.entry]);
  const kinds = [...new Set(shown.map(a => a.kind))]; const fromMe = shown.filter(a => mv.items[a.index].sender === self).length;
  const expected = mv.entries.filter(a => (a.kind === 'photo' || a.kind === 'video') && mv.items[a.index].sender !== self).length;
  const tiles = mv.scroller.querySelectorAll('.tile').length;
  o.closeDrawer(); return { labels, grid: mv.grid, kinds, fromMe, shown: shown.length, expected, tiles }; })()`);
check("Links & media: Photos + Videos from 'Not me' → grid of only those kinds, none of mine", r.grid && r.kinds.every(k => k === "photo" || k === "video") && r.kinds.length === 2 && r.fromMe === 0 && r.shown === r.expected && r.shown > 0 && r.tiles > 0, r);

// 9d. Links & media: Reddit links vs other links
r = await c.ev(`(async () => { const o = ${O}; await o.openDrawer('media'); const mv = o.media; mv.kinds.clear(); mv.fromSelect.value = 'any'; mv.fromSelect.dispatchEvent(new Event('change'));
  const chip = (label) => [...mv.chips.querySelectorAll('.chip-toggle')].find(b => b.textContent.startsWith(label));
  const pick = async (label) => { mv.kinds.clear(); chip(label).click(); await new Promise(r => setTimeout(r, 200)); return mv.list.items.map(row => row.entry); };
  const reddit = await pick('Reddit links'), other = await pick('Other links');
  const hosts = (es) => [...new Set(es.map(a => a.host))].sort();
  const firstSub = mv.scroller.querySelector('.att .host') && mv.scroller.querySelector('.att .host').textContent;
  mv.kinds.clear(); chip('Reddit links').click(); await new Promise(r => setTimeout(r, 200)); const shownSub = mv.scroller.querySelector('.att .host').textContent;
  mv.kinds.clear(); o.closeDrawer(); return { reddit: reddit.length, other: other.length, redditHosts: hosts(reddit), otherHosts: hosts(other), shownSub }; })()`);
check("Links & media: Reddit links and other links filter apart; Reddit links show their subreddit", r.reddit > 0 && r.other > 0 && r.redditHosts.every(h => /(^|\.)(reddit\.com|redd\.it)$/.test(h)) && r.otherHosts.every(h => !/(reddit\.com|redd\.it)$/.test(h)) && /^r\//.test(r.shownSub), r);

// 10. native toggle
await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: "R", code: "KeyR", modifiers: 9, windowsVirtualKeyCode: 82 });
await sleep(400);
r = await c.ev(`({ boxHidden: ${O}.box.hidden, pill: !${O}.nativePill.hidden, nativeVis: ${roomSr}.querySelector('rs-timeline').shadowRoot.querySelector('rs-virtual-scroll-dynamic').style.visibility })`);
await c.ev(`${O}.setMode('enhanced'); 1`);
await sleep(300);
const back = await c.ev(`({ boxShown: !${O}.box.hidden, nativeVis: ${roomSr}.querySelector('rs-timeline').shadowRoot.querySelector('rs-virtual-scroll-dynamic').style.visibility })`);
check("Reddit view toggle (Alt+Shift+R) shows native list and back", r.boxHidden && r.pill && r.nativeVis === "" && back.boxShown && back.nativeVis === "hidden", { r, back });

// 11. Reddit's popups above the overlay (fixture GIF dropdown has z-index 10)
r = await c.ev(`(() => { const comp = ${roomSr}.querySelector('rs-message-composer'); comp.shadowRoot.getElementById('gif').click();
  const sr = ${roomSr}; const tl = sr.querySelector('rs-timeline').getBoundingClientRect();
  const dd = comp.shadowRoot.querySelector('.dd').getBoundingClientRect(); const hit = sr.elementFromPoint(dd.x + dd.width / 2, dd.y + dd.height / 2);
  const mid = sr.elementFromPoint(tl.x + tl.width * 0.75, tl.y + tl.height / 2);
  comp.shadowRoot.getElementById('gif').click(); return { hitTag: hit && hit.tagName.toLowerCase(), mid: mid && mid.id }; })()`);
check("overlay covers the list; Reddit dropdowns render above it", r.hitTag === "rs-message-composer" && r.mid === "better-reddit-chat-overlay", r);

// 13. shortcuts: each opens its panel; a second Ctrl+F in the search box goes to the browser
const key = async (code, k, modifiers, vk) => {
  await c.ev(`window.__lastKey = null; 1`);
  await c.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, modifiers, windowsVirtualKeyCode: vk });
  await c.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, modifiers, windowsVirtualKeyCode: vk });
  await sleep(500);
};
await c.ev(`window.addEventListener('keydown', (e) => { window.__lastKey = { code: e.code, prevented: e.defaultPrevented }; }); ${O}.closePanels(); 1`);
const CTRL = 2, CTRL_SHIFT = 10;
const state = () => c.ev(`(() => { const o = ${O}; return { drawer: o.drawer.hidden ? null : o.drawerKind, date: !o.timeline.calendar.hidden, history: !o.historyPop.hidden,
  analytics: !o.analyticsPanel.hidden, help: !o.shortcutList.hidden, last: window.__lastKey }; })()`);
const sc = {};
await key("KeyF", "f", CTRL, 70); sc.search = await state();
await key("KeyF", "f", CTRL, 70); sc.searchAgain = await state();
await key("KeyD", "D", CTRL_SHIFT, 68); sc.date = await state();
await key("KeyM", "M", CTRL_SHIFT, 77); sc.media = await state();
await key("KeyX", "X", CTRL_SHIFT, 88); sc.history = await state();
await key("KeyX", "X", CTRL_SHIFT, 88); sc.historyOff = await state();
await key("Slash", "/", CTRL, 191); sc.help = await state();
await key("KeyA", "A", CTRL_SHIFT, 65); sc.analytics = await state();
sc.tips = await c.ev(`[...${O}.box.querySelectorAll('.toolbar .tool[data-keys]:not([data-keys=""])')].map(b => [b.dataset.keys, b.getAttribute('aria-keyshortcuts')])`);
check("shortcuts open their panels (one at a time); a second Ctrl+F in the search box reaches the browser",
  sc.search.drawer === "search" && sc.search.last === null && sc.searchAgain.drawer === "search" && sc.searchAgain.last && sc.searchAgain.last.prevented === false &&
  sc.date.date && !sc.date.drawer && sc.media.drawer === "media" && !sc.media.date && sc.history.history && !sc.history.drawer && !sc.historyOff.history &&
  sc.help.help && sc.analytics.analytics && !sc.analytics.help && sc.tips.length === 7 && sc.tips.every(([k, a]) => k && a), sc);

// 13b. settings + notifications: only new messages from others, only while unfocused, text only with preview on
r = await c.ev(`(async () => { const o = ${O}; const calls = []; const RealN = window.Notification; const hasFocus = document.hasFocus;
  window.Notification = class { constructor(t, opt) { calls.push([t, opt.body]); } close() {} }; window.Notification.permission = 'granted';
  localStorage.setItem('brc:notify', 'on'); const mk = (id, extra = {}) => ({ eventId: id, roomId: o.roomId, sender: '@t2_zed:reddit.com', ts: Date.now(), body: 'hello ' + id, msgtype: 'm.text', ...extra });
  document.hasFocus = () => true; o.notifyNew([mk('$n0')]); const focused = calls.length;
  document.hasFocus = () => false; o.notifyNew([mk('$n1'), mk('$n2', { sender: o.app.selfUserId() }), mk('$n3', { ts: 5 })]); const unfocused = calls.length - focused;
  o.notifyNew([mk('$n1')]); const dup = calls.length - focused - unfocused;
  o.notifyPreview = false; o.notifyNew([mk('$n4')]); const hidden = calls.at(-1);
  o.toggleSettings(); const open = !o.settingsPop.hidden; o.toggleSettings();
  window.Notification = RealN; document.hasFocus = hasFocus; localStorage.removeItem('brc:notify'); localStorage.removeItem('brc:notify-preview');
  return { focused, unfocused, dup, first: calls[0], hidden, open, shut: o.settingsPop.hidden }; })()`);
check("notifications: new messages from others only, only when unfocused; text hidden with preview off; settings popover opens",
  r.focused === 0 && r.unfocused === 1 && r.dup === 0 && /hello \$n1/.test(r.first[1]) && r.hidden[1] === "New message" && r.open && r.shut, r);

// 14. analytics: four charts with data; clicking a bucket jumps the timeline there
await sleep(500);
r = await c.ev(`(async () => { const o = ${O}, an = o.analytics; const sections = an.body.querySelectorAll('.an-card').length;
  const svgs = an.body.querySelectorAll('svg'); const bars = svgs[0].querySelectorAll('path, rect:not(.hit)').length; const cells = an.body.querySelectorAll('rect.cell').length;
  const people = an.body.querySelectorAll('.an-card:nth-child(2) .an-track').length;
  const subs = [...an.body.querySelectorAll('.an-card')].find(c => c.querySelector('h3').textContent === 'Subreddits').querySelectorAll('.an-track').length;
  const hits = [...svgs[0].querySelectorAll('rect.hit')].filter(h => !/: 0 items/.test(h.getAttribute('aria-label'))); const hit = hits[Math.floor(hits.length / 2)];
  const orig = an.opts.onPickTime; let got = null; an.opts.onPickTime = (ts) => { got = ts; orig(ts); };
  hit.dispatchEvent(new MouseEvent('click', { bubbles: true })); an.opts.onPickTime = orig;
  await new Promise(r => setTimeout(r, 800)); const t = o.timeline, i = BRC.firstIndexAtOrAfter(t.items, got);
  const node = t.list.scroller.querySelector('.msg[data-i="' + i + '"]'); const sr = t.list.scroller.getBoundingClientRect(); const nr = node && node.getBoundingClientRect();
  return { sections, bars, cells, people, subs, hidden: o.analyticsPanel.hidden, picked: !!got, inView: !!nr && nr.bottom > sr.top && nr.top < sr.bottom }; })()`);
check("analytics: eight charts with data; clicking a bucket closes it and scrolls the timeline there", r.sections === 8 && r.subs === 4 && r.bars > 10 && r.cells === 168 && r.people >= 2 && r.hidden && r.picked && r.inView, r);

// 14b. daylight: sunrise/sunset windows above the heatmap; a manual location moves them
r = await c.ev(`(async () => { const o = ${O}, an = o.analytics; o.toggleAnalytics(); await new Promise(r => setTimeout(r, 500));
  const xs = () => [...an.body.querySelectorAll('.sunwin')].map(g => Math.round(g.querySelector('rect').getBBox().x));
  const grid = [...an.body.querySelectorAll('rect.cell')]; const gx0 = Math.min(...grid.map(c => +c.getAttribute('x'))), gx1 = Math.max(...grid.map(c => +c.getAttribute('x') + +c.getAttribute('width')));
  const before = xs(); an.saveLocation('35.68,139.69'); await new Promise(r => setTimeout(r, 300)); const after = xs(); const line = an.body.querySelector('.an-loc').parentElement.textContent;
  an.saveLocation(null); const reset = xs(); o.closeAnalytics();
  return { before, after, reset, inGrid: before.every(x => x >= gx0 - 1 && x <= gx1), line }; })()`);
check("daylight: two windows over the heatmap grid; a manual location moves them, reset restores", r.before.length === 2 && r.inGrid && r.after.join() !== r.before.join() && r.reset.join() === r.before.join() && /35\.68, 139\.69/.test(r.line), r);

// 14c. precise location (Settings) feeds the daylight windows and Analytics still renders
r = await c.ev(`(async () => { const o = ${O}, an = o.analytics; const xs = () => [...an.body.querySelectorAll('.sunwin')].map(g => Math.round(g.querySelector('rect').getBBox().x));
  const before = xs(); localStorage.setItem('brc:precise', 'on'); localStorage.setItem('brc:precise-loc', '35.68,139.69');
  o.toggleAnalytics(); await new Promise(r => setTimeout(r, 500)); const after = xs(); const note = an.body.textContent; const tip = an.body.querySelector('.sunwin') ? an.body.querySelector('.sunwin').textContent : '';
  const on = o.preciseOn; localStorage.removeItem('brc:precise'); localStorage.removeItem('brc:precise-loc'); o.closeAnalytics();
  return { before, after, on, shown: /precise location 35\.68, 139\.69/.test(note) }; })()`);
check("precise location: Analytics still renders, uses it for the daylight windows", r.on && r.shown && r.after.length === 2 && r.after.join() !== r.before.join(), r);

// 14d. word cloud: a Words card with non-overlapping words; the common-words toggle changes the count
r = await c.ev(`(async () => { const o = ${O}, an = o.analytics; const card = () => [...an.body.querySelectorAll('.an-card')].find(c => c.querySelector('h3').textContent === 'Words');
  const n = () => card() ? card().querySelectorAll('text.word').length : -1; const a = n(); const box = [...card().querySelectorAll('text.word')].map(t => t.getBBox());
  let overlap = 0; for (let i = 0; i < box.length; i++) for (let j = i + 1; j < box.length; j++) { const p = box[i], q = box[j]; if (p.x < q.x + q.width && q.x < p.x + p.width && p.y < q.y + q.height && q.y < p.y + p.height) overlap++; }
  const cb = card().querySelector('input[type=checkbox]'); cb.checked = true; cb.dispatchEvent(new Event('change')); const b = n(); cb.checked = false; cb.dispatchEvent(new Event('change'));
  const sizes = [...card().querySelectorAll('text.word')].map(t => parseFloat(getComputedStyle(t).fontSize)); const counts = [...card().querySelectorAll('text.word')].map(t => +/: (\\d+)/.exec(t.getAttribute('aria-label'))[1]);
  const big = counts.indexOf(Math.max(...counts)), small = counts.indexOf(Math.min(...counts));
  return { a, b, overlap, bigSize: sizes[big], smallSize: sizes[small] }; })()`);
check("words: cloud draws without overlaps; common-words toggle re-renders", r.a > 3 && r.overlap === 0 && r.b >= r.a && r.bigSize > r.smallSize + 10, r);

// 14e. conversations and length cards: bars drawn; the From filter doesn't change conversations
r = await c.ev(`(async () => { const o = ${O}, an = o.analytics; const card = (t) => [...an.body.querySelectorAll('.an-card')].find(c => c.querySelector('h3').textContent === t);
  const conv = () => card('Conversations'); const sub = () => conv().querySelector('.an-sub').textContent;
  const bars = (c) => c ? c.querySelectorAll('.an-track').length : -1; const before = sub().replace(/ · ignores.*/, '');
  const opt = [...an.fromSelect.options].find(x => x.value !== 'any'); an.from = opt.value; an.render(); const after = sub().replace(/ · ignores.*/, ''); const note = /ignores the From/.test(sub()); an.from = 'any'; an.render();
  return { conv: bars(conv()), len: bars(card('Message length & emoji')), before, after, note }; })()`);
check("conversations & length: cards draw bars; From filter is ignored for conversations", r.conv > 0 && r.len > 0 && r.before === r.after && r.note, r);

// 14f. section navigation: one pill per card; clicking scrolls that card to the top and marks it
r = await c.ev(`(async () => { const o = ${O}, an = o.analytics; o.toggleAnalytics(); await new Promise(r => setTimeout(r, 500)); const pills = [...an.nav.querySelectorAll('button')]; const cards = an.body.querySelectorAll('.an-card');
  const pill = pills.find(b => b.dataset.title === 'Words'); pill.click(); await new Promise(r => setTimeout(r, 900));
  const card = [...cards].find(c => c.querySelector('h3').textContent === 'Words'); const d = Math.abs(card.getBoundingClientRect().top - an.body.getBoundingClientRect().top);
  const cur = [...an.nav.querySelectorAll('[aria-current=true]')].map(b => b.dataset.title); an.body.scrollTop = 0; await new Promise(r => setTimeout(r, 300));
  const first = an.nav.querySelector('[aria-current=true]').dataset.title;
  const scrollable = an.body.scrollHeight > an.body.clientHeight; o.toggleAnalytics(); return { pills: pills.length, cards: cards.length, shown: !an.nav.hidden, d, cur, first, scrollable }; })()`);
check("analytics: section pills jump to their card and follow the scroll", r.shown && r.scrollable && r.pills === r.cards && r.d < 24 && r.cur.length === 1 && r.cur[0] === 'Words' && r.first === 'Activity over time', r);

// 14g. clicking a word, subreddit or reaction bar opens Search in this chat with that query
r = await c.ev(`(async () => { const o = ${O}, an = o.analytics, w = (ms) => new Promise(r => setTimeout(r, ms)); const out = {};
  const card = (t) => [...an.body.querySelectorAll('.an-card')].find(c => c.querySelector('h3').textContent === t);
  const state = () => ({ q: o.search.input.value, drawer: !o.drawer.hidden && o.drawerKind === 'search', analyticsClosed: o.analyticsPanel.hidden, here: !o.search.allRooms, results: o.search.results.querySelectorAll('.result').length });
  const run = async (name, fire) => { o.toggleAnalytics(); await w(400); o.search.setScope(true); if (!fire()) { out[name] = null; o.closeAnalytics(); return; } await w(500); out[name] = state(); o.closeDrawer(); };
  await run('word', () => { const t = card('Words').querySelector('svg text.word'); if (!t) return false; out.wordText = t.textContent; t.dispatchEvent(new MouseEvent('click', { bubbles: true })); return true; });
  await run('reaction', () => { const row = card('Reactions').querySelector('.an-name.pick'); if (!row) return false; row.click(); return true; });
  await run('subreddit', () => { const row = card('Subreddits') && card('Subreddits').querySelector('.an-name.pick'); if (!row) return false; row.click(); return true; });
  return out; })()`);
check("analytics: word, reaction and subreddit clicks search this chat", r.word && r.word.q === `"${r.wordText}"` && r.word.drawer && r.word.analyticsClosed && r.word.here && r.word.results > 0
  && r.reaction && /^reaction:/.test(r.reaction.q) && r.reaction.drawer && r.reaction.here && r.reaction.results > 0
  && (r.subreddit === null || (/^"r\//.test(r.subreddit.q) && r.subreddit.drawer && r.subreddit.results > 0)), r);

// 14h. the other charts search too: people, conversation bars, heatmap cells and labels, length buckets, emoji
r = await c.ev(`(async () => { const o = ${O}, an = o.analytics, w = (ms) => new Promise(r => setTimeout(r, ms)); const out = {};
  const card = (t) => [...an.body.querySelectorAll('.an-card')].find(c => c.querySelector('h3').textContent === t);
  const run = async (name, find) => { o.toggleAnalytics(); await w(400); o.search.setScope(true); const n = find(); if (!n) { out[name] = null; o.closeAnalytics(); return; }
    n.dispatchEvent(new MouseEvent('click', { bubbles: true })); await w(500); out[name] = { q: o.search.input.value, drawer: !o.drawer.hidden, results: o.search.results.querySelectorAll('.result').length }; o.closeDrawer(); };
  await run('person', () => card('Per person').querySelector('.an-name.pick'));
  await run('segment', () => card('Per person').querySelector('.an-track i.pick'));
  await run('started', () => card('Conversations').querySelector('.an-name.pick'));
  await run('cell', () => card('When people write').querySelector('rect.cell.pick'));
  await run('dayLabel', () => card('When people write').querySelector('text.pick'));
  const col = (h) => [...card('Message length & emoji').querySelectorAll('.an-two > div')].find(d => d.querySelector('h4').textContent === h);
  await run('length', () => { const c = col('Message length (words)'); const vals = [...c.querySelectorAll('.an-val')].map(v => +v.textContent.replace(/,/g, '')); const i = vals.indexOf(Math.max(...vals)); return c.querySelectorAll('.an-name.pick')[i]; });
  await run('emoji', () => { const c = col('Most used emoji'); return c && c.querySelector('.an-name.pick'); });
  return out; })()`);
const ok = (x, re) => x && re.test(x.q) && x.drawer && x.results > 0;
check("analytics: people, conversations, heatmap, length and emoji bars search", ok(r.person, /^from:/) && ok(r.segment, /^from:/) && ok(r.started, /^from:/) && ok(r.cell, /^day:\w+ hour:\d+$/) && ok(r.dayLabel, /^day:/) && ok(r.length, /^words:/) && (r.emoji === null || ok(r.emoji, /\\S/)), r);

// 15. our reaction picker on the last row stays inside the list (flips above when needed)
r = await c.ev(`(async () => { const t = ${O}.timeline; t.scrollToLatest(); await new Promise(r => setTimeout(r, 400));
  const rows = [...t.list.scroller.querySelectorAll('.msg')]; const row = rows.at(-1); const m = t.items[+row.dataset.i];
  t.openPicker(m, row); const p = t.picker.getBoundingClientRect(), w = t.root.getBoundingClientRect(), a = row.getBoundingClientRect(); t.closePicker();
  return { inside: p.top >= w.top && p.bottom <= w.bottom + 0.5, above: p.bottom <= a.top + 1, h: Math.round(p.height) }; })()`);
check("reaction picker on the last row stays inside the list, above the row", r.inside && r.above && r.h > 100, r);

// 16. export: both buttons save a file with every stored message of this chat
{
  const { readdirSync, readFileSync } = await import("node:fs");
  await c.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: outDir });
  const before = new Set(readdirSync(outDir));
  const expected = await c.ev(`(async () => { const o = ${O}; o.toggleExportPopover();
    const all = await o.app.roomMessages(o.roomId); const n = all.filter(m => m.kind !== 'system' && !m.deleted && !o.app.isBlocked(m.sender, o.roomId)).length;
    const [json, csv] = [...o.historyPop.querySelectorAll('.export-row button')]; json.click(); await new Promise(r => setTimeout(r, 300)); csv.click(); return n; })()`);
  let files = [];
  for (let k = 0; k < 40 && files.length < 2; k++) { await sleep(250); files = readdirSync(outDir).filter((f) => !before.has(f) && /^scrollback_.*\.(json|csv)$/.test(f)); }
  const json = files.find((f) => f.endsWith(".json")), csv = files.find((f) => f.endsWith(".csv"));
  const j = json && JSON.parse(readFileSync(`${outDir}/${json}`, "utf8"));
  const rows = csv && readFileSync(`${outDir}/${csv}`, "utf8").split("\r\n").filter((l) => /^\d{4}-\d\d-\d\dT/.test(l)).length;
  const info = { files, expected, jsonCount: j && j.messageCount, jsonRoom: j && j.chat.id, complete: j && j.completeHistory, csvRows: rows,
    threadReplies: j && j.messages.filter((m) => m.threadRoot).length };
  await c.ev(`${O}.closePanels(); 1`);
  check("export: JSON and CSV files saved with every stored message of this chat",
    json && csv && j.messageCount === expected && expected > 2500 && j.chat.id === "!fixture:reddit.com" && j.completeHistory === true && rows === expected, info);
}

// 17. Reddit's element leaks listeners on connect; the bridge removes them once our rows drop it,
// after re-renders and after a host move alike. The stub holds one listener per connected element.
r = await c.ev(`(async () => { const o = ${O}, sr = o.host.shadowRoot, held = window.__leakHeld;
  const wait = (ms) => new Promise(r => setTimeout(r, ms)); await wait(800);
  const before = { held: held.size, connected: sr.querySelectorAll('rs-timeline-event').length };
  for (let k = 0; k < 20; k++) { for (const s of sr.querySelectorAll('brc-native[data-state=done]')) { const n = s.cloneNode(false); delete n.dataset.state; s.replaceWith(n); } await wait(20); }
  await wait(1200);
  const afterChurn = { held: held.size, connected: sr.querySelectorAll('rs-timeline-event').length };
  const tl = o.host.previousSibling;
  for (let k = 0; k < 5; k++) { const dummy = document.createElement('span'); tl.after(dummy); o.attach(tl); dummy.remove(); }
  const afterMoves = { held: held.size, connected: sr.querySelectorAll('rs-timeline-event').length, hostAfterTimeline: o.host.previousSibling === tl };
  o.timeline.scrollToLatest(); await wait(500); // the scroll test below starts from the bottom
  return { before, afterChurn, afterMoves }; })()`);
check("leaked listeners of Reddit's element are removed after re-renders and host moves",
  r.before.connected > 0 && r.afterChurn.held === r.afterChurn.connected && r.afterMoves.held === r.afterMoves.connected && r.afterMoves.hostAfterTimeline, r);

// 12. scroll performance in the overlay timeline
r = await c.ev(`(async () => { const sc = ${O}.timeline.scroller, lt = []; const po = new PerformanceObserver(l => { for (const e of l.getEntries()) lt.push(e.duration); }); po.observe({ type: 'longtask' });
  let frames = 0, worst = 0, last = performance.now(); const t0 = performance.now();
  await new Promise(done => { (function step() { const now = performance.now(); worst = Math.max(worst, now - last); last = now; frames++; sc.scrollTop -= 1200; if (sc.scrollTop > 0 && now - t0 < 4000) requestAnimationFrame(step); else done(); })(); });
  po.disconnect(); const secs = (performance.now() - t0) / 1000; return { fps: Math.round(frames / secs), worstFrameMs: Math.round(worst), longTasks: lt.length }; })()`);
check("overlay timeline scrolls smoothly", r.fps >= 50 && r.longTasks <= 2, r);

for (const x of results) console.log(`${x.ok ? "PASS" : "FAIL"}  ${x.name}  ${JSON.stringify(x.info)}`);
console.log(`${results.filter((x) => x.ok).length}/${results.length} passed`);
c.close();
