// Scenario engine for the audit: drives the organizer screens with real taps and keeps an independent
// ledger of everything the organizer did and saw. Nothing here reads the app's internal state to decide
// what "should" be shown; stored state is only read at the end for cross-checks.
import fs from 'node:fs';
import path from 'node:path';
import { OUT, advanceTo, pnow, tap, shot, toast, liveTab, hm, startCount, endCount } from './lib.mjs';

const okT = (t, re) => !!t && re.test(t.text);

export class Run {
  constructor(H, name) {
    this.H = H;
    this.p = H.page;
    this.name = name;
    this.sets = []; // ledger
    this.players = {}; // name -> { checkIn, status, readySince, intervals:[{from,to,kind}], leftAt }
    this.assignments = []; // fairness observations
    this.log = [];
    this.defects = [];
    this.running = {}; // court -> set
    this.scripted = [];
    this.durations = [34, 34, 29, 31, 27, 38, 24, 33, 28, 36, 30, 26, 35, 25, 32, 29, 37, 23, 31, 28, 34, 27, 30, 26, 33, 29, 31, 25, 36, 28];
    this.scores = [[6, 3], [4, 6], [7, 5], [6, 1], [6, 7], [2, 6], [6, 4], [7, 6], [0, 6], [6, 2], [5, 7], [6, 3], [3, 6], [6, 4], [6, 0], [4, 6], [7, 5], [1, 6]];
    this.hooks = { beforeReserve: [], afterFinish: [], onFinish: [] };
    this.noFill = false;
    this.specials = [];
    this.forceNext = null;
  }
  note(kind, data = {}) {
    const e = { kind, ...data };
    this.log.push(e);
    console.log(`[${data.at ? hm(data.at) : '--:--'}] ${kind} ${JSON.stringify(data).slice(0, 400)}`);
  }
  defect(id, severity, title, detail, screenshot) {
    this.defects.push({ id, severity, title, detail, screenshot });
    console.log(`!! DEFECT ${id} [${severity}] ${title} :: ${String(detail).slice(0, 300)}`);
  }
  async now() {
    return pnow(this.H);
  }
  pl(name) {
    return (this.players[name] ??= { name, status: 'absent', intervals: [], sets: 0, setsFinished: 0 });
  }
  /** Player state transitions in my own model. */
  setStatus(name, status, at) {
    const p = this.pl(name);
    if (p.cur) {
      p.cur.to = at;
      p.intervals.push(p.cur);
      p.cur = null;
    }
    p.status = status;
    if (status !== 'absent' && status !== 'left') p.cur = { kind: status, from: at };
    if (status === 'ready') p.readySince = at;
  }

  // ---------------------------------------------------------------- screen readers
  async readNow() {
    await liveTab(this.H, 'Now').click();
    await this.p.waitForTimeout(120);
    return this.p.evaluate(() => {
      const txt = (e) => (e ? e.innerText.trim() : '');
      const card = (c) => {
        const teams = [...c.querySelectorAll(':scope > .teams .team, :scope > .team')].map((t) => txt(t).split(/\s*&\s*|,\s*/).map((s) => s.trim()));
        const eyebrow = txt(c.querySelector('.eyebrow'));
        const court = +(eyebrow.match(/court (\d)/i) || [])[1] || null;
        const why = [...c.querySelectorAll('details ul.list li')].map((li) => txt(li).replace(/\n+/g, ' | '));
        const banners = [...c.querySelectorAll('.banner')].map(txt);
        const mutedNotes = [...c.querySelectorAll('details p.muted')].map(txt);
        const buttons = [...c.querySelectorAll('button')].map(txt);
        return { eyebrow, court, teams, summary: txt(c.querySelector('p.explain')), why, banners, mutedNotes, buttons };
      };
      const leadEl = document.querySelector('.card.lead');
      const out = { lead: null, reserved: null, none: null, others: [], playing: [], banners: [...document.querySelectorAll('.wrap > .banner, .split .banner[role=alert]')].map(txt), actionbar: txt(document.querySelector('.actionbar')) };
      if (leadEl) {
        const c = card(leadEl);
        if (/ready to start/i.test(c.eyebrow)) out.reserved = { ...c, text: txt(leadEl) };
        else if (/no match can start/i.test(txt(leadEl))) out.none = [...leadEl.querySelectorAll('li')].map(txt);
        else out.lead = c;
      }
      for (const d of document.querySelectorAll('details.card')) {
        if (/more courts? can start/i.test(txt(d.querySelector('summary')))) out.others = [...d.querySelectorAll(':scope > .card')].map(card);
      }
      out.playing = [...document.querySelectorAll('ul.list > li.card')].map((li) => ({ head: txt(li.querySelector('strong')), teams: txt(li.querySelector('small')), text: txt(li), court: +(txt(li).match(/court (\d)/i) || [])[1] }));
      return out;
    });
  }
  async readPlayers(group = 'Waiting') {
    await liveTab(this.H, 'Players').click();
    await this.p.locator('.tiles').getByRole('tab', { name: new RegExp(`^${group}`) }).click();
    await this.p.waitForTimeout(80);
    return this.p.evaluate(() => ({
      tiles: Object.fromEntries([...document.querySelectorAll('.tiles .tile')].map((t) => [t.querySelector('.l').innerText.trim(), +t.querySelector('.v').innerText])),
      rows: [...document.querySelectorAll('ul.list.queue li')].map((li) => ({ name: li.querySelector('.who strong').innerText.trim(), info: li.querySelector('.who small').innerText.trim() })),
    }));
  }
  async readCourts() {
    await liveTab(this.H, 'Courts').click();
    await this.p.waitForTimeout(80);
    return this.p.evaluate(() => [...document.querySelectorAll('.grid > .card')].map((c) => ({ court: +(c.querySelector('.court-no').innerText.match(/\d/) || [])[0], pill: c.querySelector('.pill').innerText.trim(), text: c.innerText.trim() })));
  }

  // ---------------------------------------------------------------- my own fairness view
  myReady(at) {
    return Object.values(this.players)
      .filter((p) => p.status === 'ready')
      .map((p) => ({ name: p.name, sets: p.sets, waitMin: Math.round(((at - p.readySince) / 60000) * 10) / 10, lastResult: p.lastResult ?? null, lastPartner: p.lastPartner ?? null }));
  }
  fairnessCheck(four, at) {
    const ready = this.myReady(at);
    const sel = ready.filter((r) => four.includes(r.name));
    const rest = ready.filter((r) => !four.includes(r.name));
    const issues = [];
    for (const o of rest)
      for (const s of sel) {
        if (o.sets < s.sets) issues.push(`${o.name} (played ${o.sets}, waited ${o.waitMin}m) left out while ${s.name} (played ${s.sets}, waited ${s.waitMin}m) plays`);
        else if (o.sets === s.sets && o.waitMin > s.waitMin + 5) issues.push(`${o.name} (played ${o.sets}, waited ${o.waitMin}m) left out while ${s.name} (same sets, waited ${s.waitMin}m) plays`);
      }
    return { ready, selected: sel, leftOut: rest, issues };
  }
  partnerCheck(teams) {
    // Prior winning partners kept on the same side?
    const kept = [];
    const together = [];
    for (const t of teams) {
      const [a, b] = t;
      const pa = this.pl(a);
      if (pa.lastResult === 'W' && pa.lastPartner === b && this.pl(b).lastSetId === pa.lastSetId) kept.push(`${a} & ${b}`);
    }
    const all = teams.flat();
    for (const a of all) {
      const pa = this.pl(a);
      if (pa.lastResult === 'W' && all.includes(pa.lastPartner) && a < pa.lastPartner && this.pl(pa.lastPartner).lastSetId === pa.lastSetId) together.push(`${a} & ${pa.lastPartner}`);
    }
    return { keptTogether: kept, winnersInSameMatch: together };
  }

  // ---------------------------------------------------------------- organizer actions
  async checkIn(name, { count = false } = {}) {
    const H = this.H;
    await liveTab(H, 'Players').click();
    if (count) startCount(H, `checkin:${name}`);
    await tap(H, this.p.locator('.tiles').getByRole('tab', { name: /^Not here/ }));
    await tap(H, this.p.locator('ul.list.queue li', { hasText: name }).getByRole('button', { name: 'Check in', exact: true }));
    const t = await toast(H);
    const taps = count ? endCount(H) : null;
    const at = await this.now();
    if (okT(t, /checked in\.|is back\./)) {
      this.setStatus(name, 'ready', at);
      this.pl(name).checkIn ??= at;
    }
    this.note('checkIn', { at, name, toast: t, taps });
    return t;
  }
  async rest(name) {
    await liveTab(this.H, 'Players').click();
    await this.p.locator('.tiles').getByRole('tab', { name: /^Waiting/ }).click();
    await this.p.locator('ul.list.queue li', { hasText: name }).getByRole('button', { name: 'Rest', exact: true }).click();
    const t = await toast(this.H);
    const at = await this.now();
    if (okT(t, /is resting/)) this.setStatus(name, 'resting', at);
    this.note('rest', { at, name, toast: t });
  }
  async returnFromRest(name) {
    await liveTab(this.H, 'Players').click();
    await this.p.locator('.tiles').getByRole('tab', { name: /^Resting/ }).click();
    await this.p.locator('ul.list.queue li', { hasText: name }).getByRole('button', { name: 'Return', exact: true }).click();
    const t = await toast(this.H);
    const at = await this.now();
    if (okT(t, /is ready/)) this.setStatus(name, 'ready', at);
    this.note('return', { at, name, toast: t });
  }
  async openPlayerSheet(name, group) {
    await liveTab(this.H, 'Players').click();
    await this.p.locator('.tiles').getByRole('tab', { name: new RegExp(`^${group}`) }).click();
    await this.p.getByRole('button', { name: `More for ${name}` }).click();
    await this.p.locator('.sheet').waitFor();
  }
  async leave(name, group = 'Waiting') {
    await this.openPlayerSheet(name, group);
    const sheetText = await this.p.locator('.sheet').innerText();
    await this.p.locator('.sheet').getByRole('button', { name: 'Leaving', exact: true }).click();
    await this.p.locator('.sheet').getByRole('button', { name: new RegExp(`Tap to confirm ${name} left`) }).click();
    const t = await toast(this.H);
    const at = await this.now();
    if (okT(t, /has left/)) {
      this.setStatus(name, 'left', at);
      this.pl(name).leftAt = at;
    }
    this.note('leave', { at, name, toast: t, sheetText: sheetText.slice(0, 300) });
    await this.p.locator('.sheet').getByRole('button', { name: /Close/ }).click().catch(() => {});
    return t;
  }

  /** Approve the lead suggestion. opts: { count, pairs: index|'other', overrideSwap: fn, inline } */
  async approveLead(opts = {}) {
    const H = this.H;
    const now = await this.readNow();
    if (!now.lead) return { now, done: false };
    const lead = now.lead;
    const at = await this.now();
    const queue = await this.readPlayers('Waiting');
    await liveTab(H, 'Now').click();
    let teams = lead.teams;
    const four = teams.flat();
    const fair = this.fairnessCheck(four, at);
    const partner = this.partnerCheck(teams);
    const obs = { n: this.assignments.length + 1, at, time: hm(at), court: lead.court, suggested: teams, summary: lead.summary, why: lead.why, banners: lead.banners, engineNote: lead.mutedNotes, appQueue: queue.rows, tiles: queue.tiles, my: fair, partner, others: now.others.map((o) => ({ court: o.court, teams: o.teams })), mode: 'approved' };
    for (const h of this.hooks.beforeReserve) await h(obs, now);
    if (opts.count) startCount(H, opts.count);
    let teamsReason = null;
    if (opts.pairs !== undefined) {
      const card = this.p.locator('.card.lead');
      await tap(H, card.getByText('Change pairs'));
      const btns = card.locator('details', { hasText: 'Change pairs' }).locator('.seg button');
      const labels = await btns.allInnerTexts();
      let idx = labels.findIndex((l) => !/suggested/.test(l));
      if (typeof opts.pairs === 'function') idx = opts.pairs(labels);
      await tap(H, btns.nth(idx));
      const picked = labels[idx].replace(' · suggested', '');
      teams = picked.split(' vs ').map((s) => s.split(' & ').map((x) => x.trim()));
      obs.mode = 'pairs-changed';
      obs.pairOptions = labels;
      obs.chosenTeams = teams;
      if (opts.pairsReason) {
        await card.getByPlaceholder(/rematch/).fill(opts.pairsReason);
        teamsReason = opts.pairsReason;
      }
      if (opts.shot) await shot(H, opts.shot, true);
    }
    const bar = this.p.locator('.actionbar').getByRole('button', { name: /^Reserve Court \d/ });
    if (await bar.count()) await tap(H, bar);
    else {
      obs.inlineReserve = true;
      await tap(H, this.p.locator('.card.lead').getByRole('button', { name: /^Reserve Court \d/ }));
    }
    const t1 = await toast(H);
    obs.reserveToast = t1;
    if (!okT(t1, /reserved\. Start when/)) {
      if (opts.count) endCount(H);
      this.assignments.push(obs);
      this.note('reserve-failed', { at, court: lead.court, toast: t1 });
      return { now, done: false, toast: t1, obs };
    }
    const reservedAt = await this.now();
    const set = { id: this.sets.length + 1, court: lead.court, teamA: teams[0], teamB: teams[1], reservedAt, suggested: lead.teams, mode: obs.mode, teamsReason, status: 'reserved', history: [] };
    this.sets.push(set);
    for (const n of teams.flat()) this.setStatus(n, 'reserved', reservedAt);
    obs.setId = set.id;
    if (this.forceNext) set.forceMin = this.forceNext(set, reservedAt);
    this.assignments.push(obs);
    if (opts.afterReserve) await opts.afterReserve(set);
    if (opts.noStart) {
      if (opts.count) endCount(H);
      return { now, done: true, set, obs };
    }
    const r = await this.start(set);
    if (opts.count) obs.taps = endCount(H);
    return { now, done: r, set, obs };
  }
  async start(set) {
    const H = this.H;
    await liveTab(H, 'Now').click();
    await tap(H, this.p.locator('.actionbar').getByRole('button', { name: new RegExp(`^Start Court ${set.court}`) }));
    const t = await toast(H);
    const at = await this.now();
    if (!okT(t, /started\. Record the score/)) {
      this.note('start-failed', { at, set: set.id, toast: t });
      return false;
    }
    set.startedAt = at;
    set.status = 'in_progress';
    const d = this.durations[(set.id - 1) % this.durations.length];
    set.plannedMin = set.forceMin ?? d;
    set.endAt = Math.floor(at / 60000) * 60000 + set.plannedMin * 60000;
    this.running[set.court] = set;
    for (const n of [...set.teamA, ...set.teamB]) {
      this.setStatus(n, 'playing', at);
      this.pl(n).sets++;
    }
    this.note('start', { at, set: set.id, court: set.court, teams: `${set.teamA.join(' & ')} vs ${set.teamB.join(' & ')}`, plannedEnd: hm(set.endAt), toast: t.text });
    return true;
  }
  /** Reserve with "Choose other players": replace `out` by `inn` (names) on the lead suggestion. */
  async overrideLead({ pick, reason, shotName, count }) {
    const H = this.H;
    const now = await this.readNow();
    if (!now.lead) return { done: false, now };
    const at = await this.now();
    const queue = await this.readPlayers('Waiting');
    await liveTab(H, 'Now').click();
    const lead = now.lead;
    const suggested = lead.teams.flat();
    const { out, inn } = pick(suggested, queue.rows.map((r) => r.name));
    if (!out || !inn) return { done: false, now, why: 'no alternative player waiting' };
    if (count) startCount(H, count);
    await tap(H, this.p.locator('.card.lead').getByRole('button', { name: 'Choose other players' }));
    const sheet = this.p.locator('.sheet');
    await sheet.waitFor();
    const before = await sheet.innerText();
    await tap(H, sheet.locator('li', { hasText: out }).locator('input[type=checkbox]'));
    await tap(H, sheet.locator('li', { hasText: inn }).locator('input[type=checkbox]'));
    // no reason yet: button must be disabled
    const btn = sheet.getByRole('button', { name: /Reserve with override/ });
    const disabledNoReason = await btn.isDisabled();
    await sheet.getByPlaceholder(/Players asked/).fill(reason);
    if (shotName) await shot(H, shotName, true);
    await tap(H, btn);
    const t = await toast(H);
    const taps = count ? endCount(H) : null;
    const four = suggested.filter((n) => n !== out).concat(inn);
    const obs = { n: this.assignments.length + 1, at, time: hm(at), court: lead.court, suggested: lead.teams, summary: lead.summary, appQueue: queue.rows, my: this.fairnessCheck(four, at), mode: 'override', override: { out, inn, reason, disabledNoReason, toast: t, sheetBefore: before.slice(0, 600) }, taps };
    this.assignments.push(obs);
    if (!okT(t, /Reserved with override/)) return { done: false, toast: t, obs };
    const reservedAt = await this.now();
    // The app picks the teams for an override; read them from the reserved card.
    const after = await this.readNow();
    const teams = after.reserved?.teams ?? [];
    const set = { id: this.sets.length + 1, court: lead.court, teamA: teams[0] ?? four.slice(0, 2), teamB: teams[1] ?? four.slice(2), reservedAt, suggested: lead.teams, mode: 'override', status: 'reserved', history: [], overrideReason: reason };
    this.sets.push(set);
    for (const n of four) this.setStatus(n, 'reserved', reservedAt);
    obs.setId = set.id;
    obs.reservedCardText = after.reserved?.text;
    await this.start(set);
    return { done: true, set, obs, toast: t };
  }

  async openResult(set) {
    await liveTab(this.H, 'Now').click();
    const li = this.p.locator('ul.list > li.card', { hasText: `Court ${set.court} ·` });
    const btn = li.getByRole('button').first();
    const label = (await btn.innerText()).trim();
    await tap(this.H, btn);
    await this.p.locator('.sheet').waitFor();
    return label;
  }
  async pickScore(a, b) {
    const sheet = this.p.locator('.sheet');
    const heads = await sheet.locator('h3').allInnerTexts();
    const grid = sheet.locator('.score-grid').nth(a > b ? 0 : 1);
    await tap(this.H, grid.getByRole('button', { name: `${Math.max(a, b)}–${Math.min(a, b)}`, exact: true }));
    return heads;
  }
  /** Finish a running set with a score through the result sheet. */
  async finish(set, { score, count, later = false, lateTime = null, shotName } = {}) {
    const H = this.H;
    const [a, b] = score ?? this.scores[(set.id - 1) % this.scores.length];
    if (count) startCount(H, count);
    const label = await this.openResult(set);
    const sheet = this.p.locator('.sheet');
    let heads = [];
    if (!later) heads = await this.pickScore(a, b);
    if (lateTime) {
      await sheet.locator('label.check input').check();
      await sheet.locator('input[type=time]').fill(lateTime);
    }
    if (shotName) await shot(H, shotName, true);
    const banner = await sheet.locator('.banner').allInnerTexts();
    await tap(H, sheet.getByRole('button', { name: later ? 'Finished, score later' : 'Confirm result' }));
    const t = await toast(H);
    const taps = count ? endCount(H) : null;
    const at = await this.now();
    if (!okT(t, /Set recorded\.|Result recorded\./)) {
      this.note('finish-failed', { at, set: set.id, toast: t, label });
      return { ok: false, toast: t };
    }
    const endedAt = lateTime ? null : at;
    this.closeSet(set, later ? 'pending' : 'completed', endedAt ?? at, later ? null : [a, b]);
    // cross-check: the sheet's team headings against my ledger
    if (!later) {
      const A = set.teamA.join(' & ') + ' won';
      if (heads[0] && heads[0].trim() !== A) this.note('team-heading-mismatch', { at, set: set.id, heads, ledgerA: A });
    }
    this.note('finish', { at, set: set.id, court: set.court, score: later ? 'pending' : `${a}-${b}`, taps, toast: t.text, banner, label });
    return { ok: true, toast: t, taps };
  }
  closeSet(set, status, at, score) {
    set.status = status;
    set.endedAt = at;
    set.score = score;
    delete this.running[set.court];
    const names = [...set.teamA, ...set.teamB];
    for (const n of names) {
      this.setStatus(n, 'ready', at);
      const pl = this.pl(n);
      pl.lastSetId = set.id;
      const mine = set.teamA.includes(n) ? set.teamA : set.teamB;
      pl.lastPartner = mine.find((x) => x !== n);
      if (score) {
        const wonA = score[0] > score[1];
        pl.lastResult = set.teamA.includes(n) === wonA ? 'W' : 'L';
      } else pl.lastResult = null;
    }
  }
  async interrupt(set, reason, { shotName } = {}) {
    const H = this.H;
    await liveTab(H, 'Courts').click();
    const card = this.p.locator('.grid > .card', { hasText: `Court ${set.court}` }).first();
    await card.getByRole('button', { name: 'Stop', exact: true }).click();
    const sheet = this.p.locator('.sheet');
    await sheet.waitFor();
    const text = await sheet.innerText();
    const disabledNoReason = await sheet.getByRole('button', { name: 'Record interruption' }).isDisabled();
    await sheet.getByPlaceholder(/Private booking/).fill(reason);
    if (shotName) await shot(H, shotName, true);
    await sheet.getByRole('button', { name: 'Record interruption' }).click();
    const t = await toast(H);
    const at = await this.now();
    if (okT(t, /Recorded as interrupted/)) {
      this.closeSet(set, 'interrupted', at, null);
      set.interruptReason = reason;
    }
    this.note('interrupt', { at, set: set.id, toast: t, disabledNoReason, text: text.slice(0, 200) });
    return t;
  }

  /** Fill every court that has a suggestion. */
  async fill(max = 5) {
    if (this.noFill) return;
    for (let i = 0; i < max; i++) {
      const now = await this.readNow();
      if (now.reserved) {
        const set = this.sets.find((s) => s.status === 'reserved' && s.court === now.reserved.court);
        if (set) {
          await this.start(set);
          continue;
        }
        this.note('unexpected-reservation', { at: await this.now(), text: now.reserved.text });
        break;
      }
      if (!now.lead) {
        const at = await this.now();
        const ready = this.myReady(at);
        this.note('no-suggestion', { at, reasons: now.none, myReady: ready.length, actionbar: now.actionbar });
        this.idleLog ??= [];
        this.idleLog.push({ at, time: hm(at), reasons: now.none, readyCount: ready.length, ready });
        break;
      }
      const at = await this.now();
      const sp = this.specials.find((x) => at >= x.after && x.cond(now, at));
      let r;
      if (sp) {
        this.specials = this.specials.filter((x) => x !== sp);
        this.note('special', { at, name: sp.name });
        r = await sp.run(now);
      } else r = await this.approveLead();
      if (!r?.done) break;
    }
  }

  at(time, name, fn) {
    this.scripted.push({ at: time, name, fn });
    this.scripted.sort((x, y) => x.at - y.at);
  }
  /** Main loop until `until`: next set end or next scripted step, whichever is first. */
  async loop(until) {
    for (;;) {
      const ends = Object.values(this.running).map((s) => s.endAt);
      const nextEnd = ends.length ? Math.min(...ends) : Infinity;
      const nextEv = this.scripted[0]?.at ?? Infinity;
      const next = Math.min(nextEnd, nextEv);
      if (next > until) break;
      await advanceTo(this.H, next);
      if (nextEv <= nextEnd) {
        const ev = this.scripted.shift();
        try {
          this.note('step', { at: await this.now(), name: ev.name });
          await ev.fn();
        } catch (e) {
          const f = await shot(this.H, `FAILED-${ev.name.replace(/\W+/g, '-')}`, true).catch(() => null);
          this.note('step-error', { at: await this.now(), name: ev.name, error: String(e).slice(0, 600), screenshot: f });
          await this.recover();
        }
      } else {
        const due = Object.values(this.running).filter((s) => s.endAt <= next).sort((x, y) => x.court - y.court);
        if (due.length > 1) this.note('simultaneous-finish', { at: next, courts: due.map((s) => s.court) });
        for (const s of due) {
          const custom = this.hooks.onFinish.find((h) => h.match(s));
          try {
            if (custom) {
              this.hooks.onFinish = this.hooks.onFinish.filter((h) => h !== custom);
              await custom.run(s);
            } else {
              const r = await this.finish(s);
              if (!r.ok) {
                s.retries = (s.retries ?? 0) + 1;
                s.endAt = (await this.now()) + 2 * 60000;
              }
            }
          } catch (e) {
            const f = await shot(this.H, `FAILED-finish-${s.id}`, true).catch(() => null);
            this.note('finish-error', { at: await this.now(), set: s.id, error: String(e).slice(0, 600), screenshot: f });
            await this.recover();
            if (this.running[s.court] === s) s.endAt += 2 * 60000;
          }
        }
        for (const h of [...this.hooks.afterFinish]) {
          if (!h.when(due)) continue;
          this.hooks.afterFinish = this.hooks.afterFinish.filter((x) => x !== h);
          try {
            await h.run(due);
          } catch (e) {
            const f = await shot(this.H, `FAILED-${h.name}`, true).catch(() => null);
            this.note('step-error', { at: await this.now(), name: h.name, error: String(e).slice(0, 600), screenshot: f });
            await this.recover();
          }
        }
      }
      try {
        await this.fill();
      } catch (e) {
        const f = await shot(this.H, 'FAILED-fill', true).catch(() => null);
        this.note('fill-error', { at: await this.now(), error: String(e).slice(0, 600), screenshot: f });
        await this.recover();
      }
    }
    await advanceTo(this.H, until);
  }
  async recover() {
    const close = this.p.locator('.sheet').getByRole('button', { name: /Close/ });
    if (await close.count()) await close.first().click().catch(() => {});
    await toast(this.H, 200);
  }
  save() {
    fs.writeFileSync(path.join(OUT, `ledger-${this.name}.json`), JSON.stringify({ sets: this.sets, players: this.players, assignments: this.assignments, idle: this.idleLog ?? [], taps: this.H.taps, defects: this.defects }, null, 1));
    fs.writeFileSync(path.join(OUT, `runlog-${this.name}.json`), JSON.stringify(this.log, null, 1));
    const esc = (x) => (/[",\n]/.test(String(x ?? '')) ? `"${String(x).replaceAll('"', '""')}"` : String(x ?? ''));
    const rows = [['set', 'court', 'team_a', 'team_b', 'reserved', 'started', 'ended', 'status', 'score', 'mode', 'notes']];
    for (const s of this.sets) rows.push([s.id, s.court, s.teamA.join(' & '), s.teamB.join(' & '), s.reservedAt ? hm(s.reservedAt) : '', s.startedAt ? hm(s.startedAt) : '', s.endedAt ? hm(s.endedAt) : '', s.status, s.score ? s.score.join('-') : '', s.mode, s.history.join('; ')]);
    fs.writeFileSync(path.join(OUT, `ledger-${this.name}.csv`), rows.map((r) => r.map(esc).join(',')).join('\n') + '\n');
  }
}
