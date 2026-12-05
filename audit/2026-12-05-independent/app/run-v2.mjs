// Full four-hour social with the V2 rotation switched on, driven through the phone screens.
//   node run-v2.mjs            (after `npm run build:pages`)
import fs from 'node:fs';
import path from 'node:path';
import { serve, launch, MANILA, advance, advanceTo, pnow, tap, shot, toast, liveTab, appTab, stored, bodyText, hm, startCount, endCount, smallTargets, fitsWidth, pageHeight, OUT } from './lib.mjs';
import { Run } from './session.mjs';

const STOP_AT = process.env.STOP_AT ?? '15:00';
const { srv, url } = serve(8932);
const H = await launch({ url, startAt: MANILA('09:30'), prefix: 'v2-' });
const p = H.page;
const R = new Run(H, 'v2');
const T = (n) => `Tester ${String(n).padStart(2, '0')}`;
const tests = {}; // named results of the invalid-action and robustness checks
const small = {};
const sweep = async (where) => {
  const s = await smallTargets(H);
  if (s.length) small[where] = s;
  if (!(await fitsWidth(H))) R.defect(`W-${where}`, 'low', `Page scrolls sideways on ${where}`, '', await shot(H, `sideways-${where}`));
};
const step = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    const f = await shot(H, `FAILED-${name.replace(/\W+/g, '-')}`, true).catch(() => null);
    R.note('step-error', { at: await pnow(H), name, error: String(e).slice(0, 700), screenshot: f });
    await R.recover();
  }
};
let sessionReached = 'setup';

try {
  // ------------------------------------------------------------ league, players, V2 switch, session
  await p.goto(url);
  await p.getByRole('button', { name: 'Start my league' }).waitFor();
  await shot(H, 'welcome', true);
  await p.getByRole('button', { name: 'Start my league' }).click();
  await p.getByText('No active session').waitFor({ timeout: 20000 });
  R.note('clock', { at: await pnow(H), note: 'page clock installed with page.clock.install at 09:30 Manila, Monday 7 Dec 2026' });
  await shot(H, 'home-empty', true);
  await appTab(H, 'Players').click();
  await p.getByText('Add several at once').click();
  await p.locator('#bulk-names').fill(Array.from({ length: 16 }, (_, i) => T(i + 1)).join('\n'));
  await p.getByRole('button', { name: /^Add \d+ players?$/ }).click();
  await p.getByText(T(16), { exact: true }).waitFor();
  await toast(H);
  await shot(H, 'players-list', true);
  await sweep('players');
  await appTab(H, 'More').click();
  await p.getByRole('link', { name: /Rules/ }).click();
  await p.getByRole('heading', { name: 'League rules' }).waitFor();
  await p.getByRole('button', { name: 'Switch to V2 fair rotation (preview)' }).click();
  await p.getByRole('button', { name: 'Tap to switch on V2 from now on' }).click();
  tests.v2switch = await toast(H);
  await p.waitForTimeout(300);
  tests.rulesTextAfterV2 = await bodyText(H);
  await shot(H, 'rules-after-v2-switch', true);
  await sweep('rules');
  await appTab(H, 'Home').click();
  await p.getByRole('button', { name: 'Add a session date' }).click();
  await p.locator('#session-label').fill('Audit Monday');
  await p.locator('#session-date').fill('2026-12-07');
  await p.locator('#session-court-4').click();
  await shot(H, 'new-session-form', true);
  await p.getByRole('button', { name: 'Add session' }).click();
  await toast(H);
  await p.getByRole('link', { name: /Set up session|Review and go live/ }).click();
  await p.getByRole('heading', { name: 'Who is coming?' }).waitFor();
  // RSVP: 01..14 yes; 13 and 14 arrive late at 10:20; 15 and 16 not marked (walk-ups).
  for (let i = 1; i <= 14; i++) {
    await p.getByRole('group', { name: `Is ${T(i)} coming?` }).getByRole('button', { name: 'Yes' }).click();
    await p.waitForTimeout(60);
  }
  for (const i of [13, 14]) {
    const li = p.locator('li.card', { hasText: T(i) });
    await li.getByText('Arriving late or leaving early?').click();
    const inp = li.locator('input[type=time]').first();
    await inp.fill('10:20');
    await inp.blur();
    await p.waitForTimeout(150);
  }
  await toast(H, 300);
  await shot(H, 'setup-who-is-coming', true);
  await sweep('setup-who');
  await p.getByRole('button', { name: 'Continue' }).click();
  await p.getByRole('heading', { name: /Ready to go live|Almost ready/ }).waitFor();
  // Court windows: Court 4 only 10:30-13:00.
  await p.getByText('More options').click();
  await p.getByRole('button', { name: 'Court times' }).click();
  await p.getByRole('heading', { name: 'Which courts do you have?' }).waitFor();
  const c4 = p.locator('.card', { has: p.getByRole('heading', { name: 'Court 4' }) });
  await c4.locator('input[type=time]').nth(0).fill('10:30');
  await c4.locator('input[type=time]').nth(1).fill('13:00');
  await c4.getByRole('button', { name: 'Save Court 4' }).click();
  tests.court4window = await toast(H);
  await shot(H, 'setup-court-windows', true);
  await sweep('setup-courts');
  await p.getByRole('button', { name: 'Back' }).click();
  await p.getByRole('heading', { name: /Ready to go live/ }).waitFor();
  await p.waitForTimeout(1500);
  tests.forecastText = (await bodyText(H)).slice(0, 1500);
  await shot(H, 'setup-ready-to-go-live', true);
  await sweep('setup-golive');

  // ------------------------------------------------------------ 09:50 go live, check-ins
  await advanceTo(H, MANILA('09:50'));
  await p.getByRole('button', { name: 'Go live' }).click();
  await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor();
  tests.goLive = await toast(H);
  sessionReached = 'live';
  await shot(H, 'live-empty-before-checkin', true);
  await R.checkIn(T(1), { count: true });
  await R.checkIn(T(2), { count: true });
  await shot(H, 'players-not-here-with-check-in-all', true);
  await sweep('live-players');
  // "Check in all N" for the players who are due.
  {
    const bar = p.locator('.actionbar');
    const text = await bar.innerText();
    startCount(H, 'checkin-all');
    await tap(H, bar.getByRole('button', { name: /^Check in all/ }));
    const t = await toast(H, 4000);
    endCount(H);
    const at = await pnow(H);
    const absent = await R.readPlayers('Not here');
    const waiting = await R.readPlayers('Waiting');
    for (const r of waiting.rows) if (R.pl(r.name).status === 'absent') { R.setStatus(r.name, 'ready', at); R.pl(r.name).checkIn = at; }
    R.note('check-in-all', { at, bar: text, toast: t, waiting: waiting.rows.length, stillAbsent: absent.rows.map((r) => `${r.name}: ${r.info}`) });
    tests.checkInAll = { bar: text, toast: t, waiting: waiting.rows.map((r) => r.name), stillAbsent: absent.rows };
  }
  await shot(H, 'players-waiting-before-start', true);
  {
    const now = await R.readNow();
    tests.before10 = { at: hm(await pnow(H)), lead: now.lead, none: now.none, others: now.others.length };
    await shot(H, 'now-0955-before-court-windows-open', true);
    await sweep('live-now');
  }

  // ------------------------------------------------------------ 10:00 first three courts
  await advanceTo(H, MANILA('10:00') + 20000);
  await shot(H, 'now-first-suggestion', true);
  await p.locator('.card.lead').getByText('Why these players').click();
  await shot(H, 'now-first-suggestion-why', true);
  tests.firstWhy = await p.locator('.card.lead').innerText();
  await p.locator('.card.lead').getByText('Why these players').click();
  // Does a page reload change the suggestion while nothing else changed?
  {
    const a = (await R.readNow()).lead;
    await p.reload();
    await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor({ timeout: 15000 });
    await p.locator('.card.lead').waitFor();
    const b = (await R.readNow()).lead;
    tests.suggestionAfterReload = { before: a.teams, after: b.teams, same: JSON.stringify(a.teams) === JSON.stringify(b.teams), sameFour: [...a.teams.flat()].sort().join() === [...b.teams.flat()].sort().join(), sameCourt: a.court === b.court };
    R.note('suggestion-vs-reload', { at: await pnow(H), ...tests.suggestionAfterReload });
  }
  await R.approveLead({ count: 'approve-match' });
  // Second court: the players pick different pairs. Third: plain approve, with a double tap on Reserve.
  await R.approveLead({ pairs: 'other', shot: 'now-change-pairs-open' });
  {
    const before = R.sets.length;
    const now = await R.readNow();
    if (now.lead) {
      const at = await pnow(H);
      const btn = p.locator('.actionbar').getByRole('button', { name: /^Reserve Court \d/ });
      await btn.dblclick();
      const t = await toast(H);
      const after = await R.readNow();
      const courts = await R.readCourts();
      const reservedCourts = courts.filter((c) => /reserved/i.test(c.pill)).map((c) => c.court);
      tests.doubleTapReserve = { toast: t, reservedCourts, leadAfter: after.lead?.court ?? null };
      R.note('double-tap-reserve', { at, ...tests.doubleTapReserve });
      const startedByDoubleTap = !!t && /started\. Record the score/.test(t.text);
      if (startedByDoubleTap) {
        // The second tap landed on "Start Court N", which replaced Reserve in the same place.
        const li = after.playing.find((m) => m.court === now.lead.court);
        const teams = li.teams.split(' vs ').map((x) => x.split(' & ').map((y) => y.trim()));
        const set = { id: R.sets.length + 1, court: now.lead.court, teamA: teams[0], teamB: teams[1], reservedAt: at, startedAt: at, suggested: now.lead.teams, mode: 'approved', status: 'in_progress', history: ['Reserve was double-tapped: the second tap started the set'] };
        R.sets.push(set);
        set.plannedMin = R.durations[(set.id - 1) % R.durations.length];
        set.endAt = Math.floor(at / 60000) * 60000 + set.plannedMin * 60000;
        R.running[set.court] = set;
        for (const n of teams.flat()) { R.setStatus(n, 'playing', at); R.pl(n).sets++; }
        R.assignments.push({ n: R.assignments.length + 1, at, time: hm(at), court: set.court, suggested: now.lead.teams, summary: now.lead.summary, my: null, partner: R.partnerCheck(teams), mode: 'approved', setId: set.id });
        tests.doubleTapReserve.startedImmediately = true;
        await liveTab(H, 'Now').click();
        await shot(H, 'double-tap-reserve-started-the-set', true);
      } else if (after.reserved) {
        const teams = after.reserved.teams;
        const set = { id: R.sets.length + 1, court: after.reserved.court, teamA: teams[0], teamB: teams[1], reservedAt: at, suggested: now.lead.teams, mode: 'approved', status: 'reserved', history: ['Reserve was double-tapped'] };
        R.sets.push(set);
        for (const n of teams.flat()) R.setStatus(n, 'reserved', at);
        R.assignments.push({ n: R.assignments.length + 1, at, time: hm(at), court: set.court, suggested: now.lead.teams, summary: now.lead.summary, my: R.fairnessCheck(teams.flat(), at), partner: R.partnerCheck(teams), mode: 'approved', setId: set.id });
        // V2 says an approved match is held for 2 minutes: what does the screen say?
        tests.holdText = after.reserved.text;
        await shot(H, 'now-reserved-hold-text', true);
        await R.start(set);
      }
      void before;
    }
  }
  await R.fill();
  await shot(H, 'now-three-courts-playing', true);
  tests.courtsAt1001 = await R.readCourts();
  await shot(H, 'courts-tab-three-playing', true);
  await sweep('live-courts');
  R.save();

  // ------------------------------------------------------------ scripted steps of the day
  const firstReady = (not = []) => R.myReady(Date.now()).map((x) => x.name).find((n) => !not.includes(n));
  let rester = null;
  let leaver = null;

  R.at(MANILA('10:20'), 'late arrivals 13 and 14', async () => {
    await R.checkIn(T(13));
    await R.checkIn(T(14));
  });
  R.at(MANILA('10:24'), 'walk-up 15 checks in with a planned departure at 12:30', async () => {
    await R.openPlayerSheet(T(15), 'Not here');
    const sheet = p.locator('.sheet');
    await sheet.getByLabel('Plans to leave (optional)').fill('12:30');
    await shot(H, 'player-sheet-check-in-with-departure', true);
    await sheet.getByRole('button', { name: 'Check in', exact: true }).click();
    const t = await toast(H);
    const at = await pnow(H);
    if (t && /checked in/.test(t.text)) { R.setStatus(T(15), 'ready', at); R.pl(T(15)).checkIn = at; R.pl(T(15)).plannedDeparture = MANILA('12:30'); }
    R.note('checkIn-with-departure', { at, toast: t });
    await R.recover();
  });
  R.at(MANILA('10:30') + 30000, 'court 4 opens while only three players wait', async () => {
    const now = await R.readNow();
    const q = await R.readPlayers('Waiting');
    tests.court4opens = { at: hm(await pnow(H)), lead: now.lead, none: now.none, waiting: q.rows };
    await liveTab(H, 'Now').click();
    await shot(H, 'now-1030-court4-open-three-waiting', true);
    await shot(H, 'players-waiting-queue-v2', true).catch(() => {});
  });
  R.at(MANILA('10:31') + 30000, 'walk-up 16 checks in (fourth waiting player)', async () => {
    await R.checkIn(T(16));
  });
  // Two courts finish at 10:34 together.
  R.hooks.afterFinish.push({
    name: 'two-courts-free',
    when: (due) => due.length > 1,
    run: async (due) => {
      const now = await R.readNow();
      const at = await pnow(H);
      tests.twoCourtsFree = { at: hm(at), courts: due.map((s) => s.court), lead: now.lead && { court: now.lead.court, teams: now.lead.teams }, others: now.others.map((o) => ({ court: o.court, teams: o.teams })), ready: R.myReady(at) };
      await shot(H, 'now-two-courts-free-at-once', true);
      const more = p.locator('details.card > summary', { hasText: /more courts? can start/ });
      if (await more.count()) {
        await more.click();
        await shot(H, 'now-two-courts-free-second-suggestion-open', true);
        await more.click();
      }
      // one of the players who just finished takes a rest
      rester = due[0].teamA[0];
      await R.rest(rester);
      await shot(H, 'players-resting', true);
      R.at(MANILA('11:10'), `${rester} returns from rest`, async () => {
        await R.returnFromRest(rester);
      });
    },
  });
  R.at(MANILA('10:50'), 'reload the page mid-session', async () => {
    const snap = async () => ({ now: await R.readNow(), courts: (await R.readCourts()).map((c) => c.text.replace(/\d+ min played/, 'N min played')), players: Object.fromEntries(await Promise.all(['On court', 'Waiting', 'Resting', 'Not here', 'Left'].map(async (g) => [g, (await R.readPlayers(g)).rows.map((r) => r.name)]))) });
    const a = await snap();
    await liveTab(H, 'Courts').click();
    await p.reload();
    const landed = await p.locator('h1').first().innerText().catch(() => '?');
    await p.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 15000 });
    await p.waitForTimeout(500);
    await shot(H, 'after-reload-mid-session', true);
    const b = await snap();
    const strip = (x) => JSON.stringify({ c: x.courts, p: x.players, playing: x.now.playing.map((m) => m.teams) });
    tests.reload = { landedOn: landed, same: strip(a) === strip(b), before: strip(a).slice(0, 1500), after: strip(b).slice(0, 1500) };
    R.note('reload', { at: await pnow(H), same: tests.reload.same, landed });
  });
  // 11:00 manual override of a suggestion (one suggested player replaced by another waiting player).
  R.specials.push({
    name: 'manual override',
    after: MANILA('10:55'),
    cond: (now, at) => !!now.lead && R.myReady(at).length >= 5,
    run: async () =>
      R.overrideLead({
        count: 'override',
        reason: 'Tester asked to play with a friend',
        shotName: 'override-sheet-filled',
        pick: (suggested, waiting) => ({ out: suggested[3], inn: waiting.filter((n) => !suggested.includes(n)).at(-1) }),
      }),
  });
  R.at(MANILA('11:05'), 'add a brand-new player mid-session', async () => {
    await liveTab(H, 'Players').click();
    startCount(H, 'add-new-player');
    await tap(H, p.getByRole('button', { name: 'Add and check in player' }));
    await p.locator('#new-player-name').fill('tester 03');
    await p.waitForTimeout(150);
    tests.duplicateName = await p.locator('.sheet').innerText();
    await shot(H, 'add-player-duplicate-name-warning', true);
    await p.locator('#new-player-name').fill('Tester 17 New');
    await tap(H, p.getByRole('button', { name: 'Add and check in', exact: true }));
    const t = await toast(H);
    endCount(H);
    const at = await pnow(H);
    if (t && /added and checked in/.test(t.text)) { R.setStatus('Tester 17 New', 'ready', at); R.pl('Tester 17 New').checkIn = at; }
    R.note('new-player', { at, toast: t });
    const q = await R.readPlayers('Waiting');
    tests.newPlayerQueue = q.rows;
    await shot(H, 'players-waiting-after-new-player', true);
  });
  // Swap one player on a reserved court for someone waiting, before the set starts.
  R.specials.push({
    name: 'swap a player on a reserved court before start',
    after: MANILA('11:15'),
    cond: (now, at) => !!now.lead && R.myReady(at).length >= 5,
    run: async () =>
      R.approveLead({
        afterReserve: async (set) => {
          const at = await pnow(H);
          const out = set.teamA[1];
          const inn = R.myReady(at).map((x) => x.name)[0];
          await liveTab(H, 'Courts').click();
          const card = p.locator('.grid > .card', { hasText: `Court ${set.court}` }).first();
          await card.getByRole('button', { name: 'Swap a player' }).click();
          const sheet = p.locator('.sheet');
          await sheet.waitFor();
          const groups = sheet.locator('fieldset');
          tests.swapSheetOptions = { out: await groups.nth(0).getByRole('button').allInnerTexts(), in: await groups.nth(1).getByRole('button').allInnerTexts() };
          await groups.nth(0).getByRole('button', { name: out, exact: true }).click();
          await groups.nth(1).getByRole('button', { name: inn, exact: true }).click();
          await shot(H, 'swap-sheet-reserved-court', true);
          await sheet.getByRole('button', { name: 'Swap', exact: true }).click();
          const t = await toast(H);
          R.note('swap-reserved', { at, set: set.id, out, inn, toast: t });
          tests.swapReserved = { out, inn, toast: t };
          // V2 says an approved match is held for 2 minutes. Leave it unstarted for 3 minutes and look.
          const r0 = await R.readNow();
          await shot(H, 'now-reserved-hold-text', true);
          await advance(H, 3 * 60000);
          const r1 = await R.readNow();
          tests.hold = { textAtReserve: r0.reserved?.text ?? null, stillReservedAfter3Min: !!r1.reserved, textAfter3Min: r1.reserved?.text ?? null, leadAfter3Min: r1.lead?.court ?? null };
          R.note('hold-3-min', { at: await pnow(H), ...tests.hold });
          if (t && /Players swapped/.test(t.text)) {
            set.teamA = set.teamA.map((n) => (n === out ? inn : n));
            set.history.push(`before start: ${out} swapped out for ${inn}`);
            const rs = R.pl(out).intervals.at(-1)?.from ?? at;
            R.setStatus(out, 'ready', at);
            R.pl(out).readySince = rs;
            R.setStatus(inn, 'reserved', at);
          }
        },
      }),
  });
  R.at(MANILA('11:25'), 'two players trade places between two running courts', async () => {
    const run = Object.values(R.running);
    if (run.length < 2) return R.note('trade-skipped', { why: 'fewer than two running courts' });
    // A trade is only possible in the record if each player was free when the other court's set started.
    const freeAt = (name, t) => !R.sets.some((s) => s.startedAt && s.startedAt < t && (s.endedAt ?? Infinity) > t && [...s.teamA, ...s.teamB].includes(name) && s.status !== 'in_progress') && true;
    let x = run[0], y = run[1], out = x.teamA[0], inn = y.teamB[0], feasible = false;
    search: for (const a of run) for (const b of run) {
      if (a === b) continue;
      for (const o of [...a.teamA, ...a.teamB]) for (const i of [...b.teamA, ...b.teamB]) {
        const wasFree = (n, t) => R.pl(n).intervals.some((iv) => (iv.kind === 'ready' || iv.kind === 'reserved') && iv.from <= t && iv.to >= t);
        if (wasFree(o, b.startedAt) && wasFree(i, a.startedAt)) { x = a; y = b; out = o; inn = i; feasible = true; break search; }
      }
    }
    void freeAt;
    // First an impossible trade (if the first pick is one), to see the refusal; then a possible one.
    tests.tradeFeasibleFound = feasible;
    await liveTab(H, 'Courts').click();
    const card = p.locator('.grid > .card', { hasText: `Court ${x.court}` }).first();
    await card.getByRole('button', { name: 'Swap a player' }).click();
    const sheet = p.locator('.sheet');
    await sheet.waitFor();
    await sheet.locator('fieldset').nth(0).getByRole('button', { name: out, exact: true }).click();
    await sheet.locator('fieldset').nth(1).getByRole('button', { name: new RegExp(`^${inn}`) }).click();
    const explain = await sheet.locator('.explain').innerText();
    await shot(H, 'swap-sheet-trade-between-courts', true);
    await sheet.getByRole('button', { name: 'Swap', exact: true }).click();
    const t = await toast(H);
    const at = await pnow(H);
    R.note('trade', { at, x: x.id, y: y.id, out, inn, explain, toast: t });
    tests.trade = { out, inn, explain, toast: t };
    if (t && /Players swapped/.test(t.text)) {
      x.teamA = x.teamA.map((n) => (n === out ? inn : n));
      x.teamB = x.teamB.map((n) => (n === out ? inn : n));
      y.teamA = y.teamA.map((n) => (n === inn ? out : n));
      y.teamB = y.teamB.map((n) => (n === inn ? out : n));
      x.history.push(`running: ${out} traded with ${inn} (court ${y.court})`);
      y.history.push(`running: ${inn} traded with ${out} (court ${x.court})`);
      const now = await R.readNow();
      tests.trade.shownAfter = now.playing.map((m) => `${m.head}: ${m.teams}`);
    }
    await R.recover();
  });
  R.at(MANILA('11:30'), 'a waiting player leaves early', async () => {
    const at = await pnow(H);
    leaver = R.myReady(at).map((x) => x.name).find((n) => n !== 'Tester 17 New' && n !== T(15));
    if (!leaver) {
      R.at(at + 4 * 60000, 'a waiting player leaves early (retry)', R.scriptedLeave);
      return R.note('leave-postponed', { at });
    }
    await R.leave(leaver);
    await shot(H, 'players-left-tab', true).catch(() => {});
    // A departed and a resting player must not be offered anywhere.
    const now = await R.readNow();
    if (now.lead) {
      await p.locator('.card.lead').getByRole('button', { name: 'Choose other players' }).click();
      tests.overrideListAfterLeave = { leaver, list: await p.locator('.sheet li').allInnerTexts() };
      await R.recover();
    }
  });
  // An interrupted set, a set finished without a score (entered later, double-tapped), a counted score entry.
  R.hooks.onFinish.push({
    match: (s) => s.endAt >= MANILA('10:40'),
    run: async (s) => {
      const r = await R.finish(s, { count: 'enter-score', shotName: 'result-sheet-score-picked' });
      if (!r.ok) s.endAt = (await pnow(H)) + 120000;
    },
  });
  R.hooks.onFinish.push({
    match: (s) => s.endAt >= MANILA('11:35'),
    run: async (s) => {
      await R.interrupt(s, 'Player injury (audit)', { shotName: 'interrupt-sheet' });
    },
  });
  R.hooks.onFinish.push({
    match: (s) => s.endAt >= MANILA('11:42'),
    run: async (s) => {
      const r = await R.finish(s, { later: true });
      if (!r.ok) return;
      const at = await pnow(H);
      R.at(at + 3 * 60000, `enter the missing score of set ${s.id} with a double tap`, async () => {
        await liveTab(H, 'More').click();
        await shot(H, 'more-tab-finished-with-score-missing', true);
        const li = p.locator('.card ul.list li', { hasText: 'Score missing' }).first();
        tests.scoreMissingRow = await li.innerText();
        await li.getByRole('button', { name: 'Enter score' }).click();
        const [a, b] = [6, 2];
        const heads = await R.pickScore(a, b);
        await p.locator('.sheet').getByRole('button', { name: 'Confirm result' }).dblclick();
        const t = await toast(H);
        const at2 = await pnow(H);
        if (t && /Result recorded/.test(t.text)) {
          s.status = 'completed';
          s.score = heads[0].startsWith(s.teamA.join(' & ')) ? [a, b] : [b, a];
          s.history.push(`score entered late at ${hm(at2)} (Confirm double-tapped)`);
          for (const n of [...s.teamA, ...s.teamB]) if (R.pl(n).lastSetId === s.id) R.pl(n).lastResult = (s.teamA.includes(n) === s.score[0] > s.score[1]) ? 'W' : 'L';
        }
        tests.lateScoreDoubleTap = { toast: t, heads };
        R.note('late-score', { at: at2, set: s.id, toast: t });
        await R.recover();
      });
    },
  });
  // A double tap on "Confirm result" in the normal result sheet.
  R.hooks.onFinish.push({
    match: (s) => s.endAt >= MANILA('12:05'),
    run: async (s) => {
      const [a, b] = R.scores[(s.id - 1) % R.scores.length];
      await R.openResult(s);
      await R.pickScore(a, b);
      await p.locator('.sheet').getByRole('button', { name: 'Confirm result' }).dblclick();
      const t = await toast(H);
      const at = await pnow(H);
      tests.doubleTapConfirm = { toast: t };
      if (t && /Set recorded/.test(t.text)) R.closeSet(s, 'completed', at, [a, b]);
      else s.endAt = at + 120000;
      R.note('finish-double-tap', { at, set: s.id, toast: t });
      await R.recover();
    },
  });
  // A set recorded late with "finished earlier than now".
  R.hooks.onFinish.push({
    match: (s) => s.endAt >= MANILA('12:40'),
    run: async (s) => {
      const real = s.endAt;
      await advanceTo(H, real + 6 * 60000);
      const r = await R.finish(s, { lateTime: hm(real), realEnd: real, shotName: 'result-sheet-late-entry' });
      if (r.ok) { s.endedAt = real; s.history.push(`entered 6 min late with finish time ${hm(real)}`); for (const n of [...s.teamA, ...s.teamB]) { const pl = R.pl(n); pl.readySince = real; } }
    },
  });

  // 11:50 corrections while the session is live: impossible scores, same-winner fix, winner flip. Also delete-while-live.
  const toHistory = async (count) => {
    if (await liveTab(H, 'More').count()) {
      await tap(H, liveTab(H, 'More'));
      await tap(H, p.getByRole('link', { name: /Back to home/ }));
    }
    await tap(H, appTab(H, 'More'));
    await tap(H, p.getByRole('link', { name: /History and corrections/ }));
    await p.getByRole('heading', { name: 'History and corrections' }).waitFor();
    void count;
  };
  const toLive = async () => {
    await appTab(H, 'Home').click();
    await p.getByRole('link', { name: 'Open session' }).click();
    await p.getByRole('heading', { name: 'Next up', level: 1 }).waitFor();
  };
  const pickMatch = async (set) => {
    const sel = p.getByLabel('Match');
    const opts = await sel.locator('option').allInnerTexts();
    const want = `${set.teamA.join(' & ')} vs ${set.teamB.join(' & ')}`;
    const hit = opts.find((o) => o.includes(want));
    if (!hit) throw new Error(`match option not found for ${want}: ${opts.join(' || ')}`);
    await sel.selectOption({ label: hit });
    return { hit, opts };
  };
  const correct = async (set, [a, b], reason, { commit = true, shotName } = {}) => {
    const m = await pickMatch(set);
    await p.getByLabel('Games, first team').fill(String(a));
    await p.getByLabel('Games, second team').fill(String(b));
    await p.getByLabel('Reason (required)').fill(reason);
    await p.getByRole('button', { name: 'Preview impact' }).click();
    const t = await toast(H, 700);
    await p.waitForTimeout(150);
    const preview = (await p.getByText(/Standings that change/).count()) ? await p.locator('.card', { hasText: 'Make a correction' }).first().innerText() : null;
    if (shotName) await shot(H, shotName, true);
    let committed = null;
    if (commit && preview) {
      await p.getByRole('button', { name: 'Commit correction' }).click();
      committed = await toast(H, 3000);
    }
    return { option: m.hit, previewToast: t, preview: preview?.slice(preview.indexOf('Actual assignments')), committed };
  };
  R.at(MANILA('11:50'), 'corrections during the live session', async () => {
    const done = R.sets.filter((s) => s.status === 'completed' && s.score);
    const s1 = done[0];
    const s2 = done[1];
    startCount(H, 'correct-score');
    await toHistory();
    await shot(H, 'history-page-live', true);
    await sweep('history');
    // impossible scores (preview only)
    tests.impossibleScores = [];
    for (const sc of [[6, 6], [7, 7], [5, 3], [8, 6], [6, 5], [7, 4], [0, 0], [-1, 6], [6.5, 3], [7, 0]]) {
      const r = await correct(s1, sc, 'audit: impossible score', { commit: false });
      tests.impossibleScores.push({ score: sc.join('-'), refused: !r.preview, message: r.previewToast?.text ?? null });
      if (r.preview) R.defect(`IMPOSSIBLE-${sc.join('-')}`, 'high', `Impossible score ${sc.join('-')} passes the correction preview`, r.preview.slice(0, 300), await shot(H, `impossible-score-${sc.join('-')}-accepted`, true));
    }
    await shot(H, 'history-impossible-score-refused', true);
    // same winner, different games
    const same = s1.score[0] > s1.score[1] ? [6, 4] : [4, 6];
    H.taps['correct-score'] = 4; // navigation so far: More, Back to home, More, History
    const r1 = await correct(s1, same, 'audit: score was 6-4 not ' + s1.score.join('-'), { shotName: 'history-correction-preview-same-winner' });
    H.taps['correct-score'] += 2 + 2 + 1 + 1 + 1; // match select (open+choose), two number fields, reason field, preview, commit
    endCount(H);
    tests.correctionSameWinner = r1;
    if (r1.committed && /Correction saved/.test(r1.committed.text)) { s1.history.push(`corrected ${s1.score.join('-')} -> ${same.join('-')} at ${hm(await pnow(H))}`); s1.score = same; }
    // winner flip
    const flip = [s2.score[1], s2.score[0]];
    const r2 = await correct(s2, flip, 'audit: wrong team recorded as winner', { shotName: 'history-correction-preview-winner-flip' });
    tests.correctionFlip = r2;
    if (r2.committed && /Correction saved/.test(r2.committed.text)) {
      s2.history.push(`winner flipped ${s2.score.join('-')} -> ${flip.join('-')} at ${hm(await pnow(H))}`);
      s2.score = flip;
      for (const n of [...s2.teamA, ...s2.teamB]) if (R.pl(n).lastSetId === s2.id) R.pl(n).lastResult = (s2.teamA.includes(n) === flip[0] > flip[1]) ? 'W' : 'L';
    }
    // the same correction committed twice (double submission of a correction)
    // A second correction of the SAME set straight away (the organizer mistyped the first one).
    const again = flip[0] > flip[1] ? [7, 5] : [5, 7];
    const r3 = await correct(s2, again, 'audit: second correction of the same set', { shotName: 'history-second-correction-same-set' });
    tests.correctionRepeat = r3;
    if (r3.committed && /Correction saved/.test(r3.committed.text)) { s2.history.push(`corrected again -> ${again.join('-')}`); s2.score = again; }
    else {
      // work-around: pick another match, come back, try again
      await pickMatch(s1);
      const r4 = await correct(s2, again, 'audit: second correction of the same set (after re-selecting)', {});
      tests.correctionRepeatAfterReselect = r4;
      if (r4.committed && /Correction saved/.test(r4.committed.text)) { s2.history.push(`corrected again -> ${again.join('-')} (needed re-select)`); s2.score = again; }
    }
    R.note('corrections', { at: await pnow(H), r1: r1.committed, r2: r2.committed, r3: r3.committed ?? r3.previewToast });
    // delete the live session: must be refused while sets are on court
    await appTab(H, 'Home').click();
    await p.getByRole('button', { name: 'Delete a session' }).click();
    const opt = await p.locator('#delete-session option', { hasText: 'Audit Monday' }).getAttribute('value');
    await p.locator('#delete-session').selectOption(opt);
    const delBtn = p.getByRole('button', { name: 'Delete session', exact: true });
    const disabledNoReason = await delBtn.isDisabled();
    await p.locator('#delete-reason').fill('audit: try to delete a live session');
    await delBtn.click();
    await shot(H, 'delete-live-session-armed', true);
    await p.getByRole('button', { name: /Yes, delete Audit Monday for good/ }).click();
    const t = await toast(H, 3000);
    tests.deleteWhileLive = { disabledNoReason, toast: t, sessionsLeft: (await stored(H)).sessions.length };
    await shot(H, 'delete-live-session-refused', true);
    await p.getByRole('button', { name: 'Cancel' }).click().catch(() => {});
    await toLive();
  });

  // 12:00 the venue takes Court 3 back.
  R.at(MANILA('12:00'), 'court 3 becomes unavailable', async () => {
    await liveTab(H, 'Courts').click();
    const card = p.locator('.grid > .card', { hasText: 'Court 3' }).first();
    const before = await card.innerText();
    await card.getByRole('button', { name: 'The venue took this court back' }).click();
    const sheet = p.locator('.sheet');
    await sheet.waitFor();
    const sheetText = await sheet.innerText();
    await sheet.getByPlaceholder(/Private booking/).fill('Venue needs the court (audit)');
    await shot(H, 'court-withdraw-sheet', true);
    await sheet.getByRole('button', { name: 'Withdraw Court 3' }).click();
    const t = await toast(H);
    const at = await pnow(H);
    await p.waitForTimeout(300);
    await shot(H, 'courts-after-court3-withdrawn', true);
    const now = await R.readNow();
    await shot(H, 'now-court3-needs-you', true);
    tests.withdraw = { before: before.slice(0, 300), sheetText, toast: t, banners: now.banners, actionbar: now.actionbar, playing: now.playing.map((m) => m.text) };
    R.note('withdraw-court-3', { at, toast: t, actionbar: now.actionbar });
    R.withdrawn = { court: 3, at };
    const set = R.running[3];
    if (set) {
      // The players stop: record what happened.
      await p.locator('.actionbar').getByRole('button', { name: 'Record what happened' }).click();
      await sheet.waitFor();
      await shot(H, 'resolve-sheet-what-happened', true);
      tests.withdraw.resolveSheet = await sheet.innerText();
      // First look at "They moved to another court" (no free court expected), then choose "They stopped".
      await sheet.getByRole('button', { name: /They moved to another court/ }).click();
      await p.waitForTimeout(150);
      tests.withdraw.relocateSheet = await p.locator('.sheet').innerText();
      await shot(H, 'relocate-sheet', true);
      await R.recover();
      await liveTab(H, 'Now').click();
      await p.locator('.actionbar').getByRole('button', { name: 'Record what happened' }).click();
      await p.locator('.sheet').getByRole('button', { name: /They stopped/ }).click();
      await p.waitForTimeout(150);
      tests.withdraw.stopSheet = await p.locator('.sheet').innerText();
      await shot(H, 'stop-sheet-after-withdrawal', true);
      await p.locator('.sheet').getByRole('button', { name: 'Record interruption' }).click();
      const t2 = await toast(H);
      const at2 = await pnow(H);
      tests.withdraw.stopToast = t2;
      if (t2 && /Recorded as interrupted/.test(t2.text)) { R.closeSet(set, 'interrupted', at2, null); set.interruptReason = 'court withdrawn by venue'; set.history.push('stopped: court 3 withdrawn'); }
      R.note('withdraw-stop', { at: at2, set: set.id, toast: t2 });
    }
    tests.withdraw.courtsAfter = await R.readCourts();
  });
  R.at(MANILA('12:10'), 'what players see: player view and TV screen during play', async () => {
    await liveTab(H, 'More').click();
    await p.getByRole('link', { name: /Back to home/ }).click();
    await shot(H, 'home-during-live', true);
    tests.homeLive = await bodyText(H);
    await appTab(H, 'Standings').click();
    await p.waitForTimeout(400);
    await shot(H, 'standings-during-live', true);
    tests.standingsLive = await bodyText(H);
    await sweep('standings');
    await appTab(H, 'More').click();
    await p.getByRole('link', { name: /Player view/ }).click();
    await p.waitForTimeout(600);
    await shot(H, 'player-view-during-live', true);
    tests.playerViewLive = await bodyText(H);
    await sweep('player-view');
    for (const tabName of ['Rankings', 'Players', 'Results', 'Standings']) {
      const tb = p.getByRole('tab', { name: tabName });
      if (await tb.count()) { await tb.first().click(); await p.waitForTimeout(200); tests[`playerView_${tabName}`] = await bodyText(H); await shot(H, `player-view-${tabName.toLowerCase()}`, true); }
    }
    const tv = p.getByRole('link', { name: 'Open TV screen' });
    if (await tv.count()) {
      await tv.click();
      await p.waitForTimeout(600);
      await shot(H, 'tv-screen-during-live-phone', true);
      tests.tvLive = await bodyText(H);
      await p.getByRole('link', { name: 'Leave TV screen' }).click();
    }
    await p.getByRole('link', { name: 'Back to organizer screens' }).click();
    await p.getByRole('button', { name: 'Dark mode' }).click();
    await toLive();
    await shot(H, 'dark-live-now', true);
    await liveTab(H, 'Courts').click();
    await shot(H, 'dark-live-courts', true);
    await liveTab(H, 'Players').click();
    await shot(H, 'dark-live-players', true);
    const run1 = Object.values(R.running)[0];
    if (run1) { await R.openResult(run1); await shot(H, 'dark-result-sheet'); await R.recover(); }
    await liveTab(H, 'More').click();
    await p.getByRole('link', { name: /Back to home/ }).click();
    await appTab(H, 'More').click();
    await p.getByRole('button', { name: 'Light mode' }).click();
    await toLive();
  });
  R.at(MANILA('12:23'), 'start cutoff on court 4 (booked until 13:00)', async () => {
    const courts = await R.readCourts();
    const now = await R.readNow();
    tests.cutoffCourt4 = { at: hm(await pnow(H)), court4: courts.find((c) => c.court === 4)?.text, none: now.none, lead: now.lead?.court ?? null, ready: R.myReady(await pnow(H)).length };
    await liveTab(H, 'Courts').click();
    await shot(H, 'courts-1223-court4-cutoff', true);
  });
  R.at(MANILA('12:30'), 'offline for six minutes', async () => {
    const before = (await stored(H)).events;
    const evCount = () => stored(H).then((s) => Object.values(s.events).reduce((n, e) => n + e.length, 0));
    const n0 = await evCount();
    await H.ctx.setOffline(true);
    await advance(H, 9000);
    await liveTab(H, 'Now').click();
    tests.offline = { banner: (await bodyText(H)).match(/No connection[^\n]*/)?.[0] ?? null, onLine: await p.evaluate(() => navigator.onLine) };
    await shot(H, 'offline-now-tab', true);
    // try to rest a waiting player while offline
    const name = R.myReady(await pnow(H)).map((x) => x.name)[0];
    if (name) {
      await liveTab(H, 'Players').click();
      await p.locator('.tiles').getByRole('tab', { name: /^Waiting/ }).click();
      await p.locator('ul.list.queue li', { hasText: name }).getByRole('button', { name: 'Rest', exact: true }).click();
      tests.offline.restToast = await toast(H, 3000);
      await shot(H, 'offline-action-refused', true);
    }
    // try to record a result while offline
    const set = Object.values(R.running)[0];
    if (set) {
      await R.openResult(set);
      await R.pickScore(6, 3);
      await p.locator('.sheet').getByRole('button', { name: 'Confirm result' }).click();
      tests.offline.resultToast = await toast(H, 3000);
      await shot(H, 'offline-score-refused', true);
      await R.recover();
    }
    tests.offline.eventsWrittenOffline = (await evCount()) - n0;
    // reload while offline: does the installed app still open?
    try {
      await p.reload({ timeout: 15000 });
      await p.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 10000 });
      tests.offline.reloadWorks = true;
      tests.offline.afterReload = (await bodyText(H)).slice(0, 300);
    } catch (e) {
      tests.offline.reloadWorks = false;
      tests.offline.reloadError = String(e).slice(0, 200);
    }
    await shot(H, 'offline-after-reload', true);
    await advanceTo(H, MANILA('12:36'));
    await H.ctx.setOffline(false);
    if (!tests.offline.reloadWorks) { await p.goto(url); await p.getByRole('heading', { level: 1 }).first().waitFor({ timeout: 15000 }); }
    await advance(H, 9000);
    tests.offline.afterOnline = { onLine: await p.evaluate(() => navigator.onLine), banner: (await bodyText(H)).match(/No connection[^\n]*/)?.[0] ?? null, events: await evCount(), eventsBefore: n0 };
    R.note('offline', { at: await pnow(H), ...tests.offline });
    void before;
    // the planned 12:30 departure of Tester 15
    const pl = R.pl(T(15));
    if (pl.status === 'ready') await R.leave(T(15));
    else R.at((await pnow(H)) + 5 * 60000, 'Tester 15 leaves (planned 12:30)', async () => { if (R.pl(T(15)).status === 'ready') await R.leave(T(15)); else R.note('t15-still-busy', { status: R.pl(T(15)).status }); });
  });
  // After 13:05 one set is long (50 min) so that it is still running when the booking ends at 14:00.
  let forced = false;
  R.forceNext = (set, at) => {
    if (!forced && at > MANILA('13:05')) { forced = true; set.history.push('planned to overrun the 14:00 booking end'); return 55; }
    return undefined;
  };
  R.at(MANILA('13:23'), 'start cutoff on courts 1 and 2 (booked until 14:00)', async () => {
    const courts = await R.readCourts();
    const now = await R.readNow();
    const q = await R.readPlayers('Waiting');
    tests.cutoffEnd = { at: hm(await pnow(H)), courts: courts.map((c) => `${c.court}: ${c.pill}`), none: now.none, lead: now.lead?.court ?? null, waiting: q.rows };
    await liveTab(H, 'Now').click();
    await shot(H, 'now-1323-after-start-cutoff', true);
    await liveTab(H, 'Courts').click();
    await shot(H, 'courts-1323-after-start-cutoff', true);
  });
  R.at(MANILA('13:45'), 'try to close the session while a set is on court', async () => {
    await liveTab(H, 'More').click();
    await p.getByRole('button', { name: 'Close session' }).click();
    await p.getByRole('button', { name: 'Tap again to close the session' }).click();
    const t = await toast(H, 3000);
    tests.closeWhilePlaying = { running: Object.keys(R.running), toast: t, stillLive: (await p.getByRole('button', { name: 'Close session' }).count()) > 0 };
    await shot(H, 'close-refused-set-on-court', true);
    R.note('close-while-playing', { at: await pnow(H), ...tests.closeWhilePlaying });
  });

  R.save();
  await R.loop(MANILA(STOP_AT < '14:00' ? STOP_AT : '13:59') + 30000);
  R.save();
  if (STOP_AT < '14:00') throw new Error('STOP');

  // ------------------------------------------------------------ 14:00 the bookings end
  await advanceTo(H, MANILA('14:01'));
  {
    const now = await R.readNow();
    tests.boundary = { at: hm(await pnow(H)), banners: now.banners, actionbar: now.actionbar, playing: now.playing.map((m) => m.text) };
    await shot(H, 'now-1401-booking-ended-set-still-on-court', true);
    await liveTab(H, 'Courts').click();
    await shot(H, 'courts-1401-booking-ended', true);
    for (const set of Object.values(R.running)) {
      await liveTab(H, 'Now').click();
      const li = p.locator('ul.list > li.card', { hasText: `Court ${set.court} ·` });
      const label = await li.getByRole('button').first().innerText();
      await li.getByRole('button').first().click();
      const sheet = p.locator('.sheet');
      await sheet.waitFor();
      tests.boundary[`resolve${set.court}`] = { label, sheet: await sheet.innerText() };
      // First: what if the organizer says "the set finished" now (after the booking end)?
      await sheet.getByRole('button', { name: /The set finished/ }).click();
      await R.pickScore(6, 4);
      await p.waitForTimeout(100);
      tests.boundary[`finishAfterEnd${set.court}`] = await p.locator('.sheet').innerText();
      await shot(H, 'result-sheet-after-booking-end-overrun-warning', true);
      await R.recover();
      await liveTab(H, 'Now').click();
      await li.getByRole('button').first().click();
      await p.locator('.sheet').getByRole('button', { name: /They stopped/ }).click();
      await p.waitForTimeout(100);
      await shot(H, 'stop-sheet-at-booking-end', true);
      await p.locator('.sheet').getByRole('button', { name: 'Record interruption' }).click();
      const t = await toast(H);
      if (t && /Recorded as interrupted/.test(t.text)) { R.closeSet(set, 'interrupted', MANILA('14:00'), null); set.interruptReason = 'booking ended'; set.history.push('stopped at the 14:00 booking end'); }
      R.note('boundary-stop', { at: await pnow(H), set: set.id, toast: t });
    }
  }
  await advanceTo(H, MANILA('14:05'));
  {
    const q = {};
    for (const g of ['On court', 'Waiting', 'Resting', 'Not here', 'Left']) q[g] = (await R.readPlayers(g)).rows;
    tests.beforeClose = q;
    await liveTab(H, 'More').click();
    await shot(H, 'more-tab-before-close', true);
    tests.moreTabBeforeClose = await bodyText(H);
    await sweep('live-more');
    startCount(H, 'close-session');
    await tap(H, p.getByRole('button', { name: 'Close session' }));
    await tap(H, p.getByRole('button', { name: 'Tap again to close the session' }));
    const t = await toast(H, 4000);
    endCount(H);
    const at = await pnow(H);
    tests.close = { toast: t };
    R.closedAt = at;
    for (const pl of Object.values(R.players)) if (pl.cur) R.setStatus(pl.name, 'left', at);
    R.note('close', { at, toast: t });
    await p.waitForTimeout(400);
    await shot(H, 'live-screen-after-close', true);
    tests.afterCloseLive = await bodyText(H);
    sessionReached = 'closed';
  }
  R.save();


  // ------------------------------------------------------------ after the session
  const texts = {};
  const grab = async (name) => (texts[name] = await bodyText(H));
  const scrapeBoard = () =>
    p.evaluate(() => [...document.querySelectorAll('ol.list > li.card')].map((li) => ({ rank: li.querySelector('.big').innerText.trim(), name: li.querySelector('strong').innerText.trim(), detail: li.querySelector('small').innerText.trim(), points: li.querySelectorAll('.big')[1].innerText.trim() })));
  const scrapeStandings = async () => {
    await appTab(H, 'Standings').click();
    await p.getByRole('heading', { name: 'Standings', level: 1 }).waitFor();
    await p.waitForTimeout(300);
    const out = { lead: await p.locator('.card.lead').first().innerText() };
    out.session = await scrapeBoard();
    await p.getByRole('tab', { name: 'Season' }).click();
    out.season = await scrapeBoard();
    out.seasonText = await bodyText(H);
    await p.getByRole('tab', { name: 'This month' }).click();
    out.month = await scrapeBoard();
    await p.getByRole('tab', { name: 'Win rate' }).click();
    out.rateText = await bodyText(H);
    await p.getByRole('tab', { name: 'Session' }).click();
    await p.getByText('Full table').click();
    out.table = await p.evaluate(() => [...document.querySelectorAll('table tbody tr')].map((tr) => [...tr.children].map((td) => td.innerText.trim())));
    await p.getByText('How the standings work').click();
    out.check = (await bodyText(H)).match(/Check: [^\n]*/)?.[0];
    return out;
  };
  const leaveLive = async () => {
    if (await liveTab(H, 'More').count()) { await liveTab(H, 'More').click(); await p.getByRole('link', { name: /Back to home/ }).click(); }
  };
  const scraped = {};
  await leaveLive();
  await p.waitForTimeout(300);
  await shot(H, 'home-after-close', true);
  scraped.homeAfterClose = await grab('home-after-close');
  scraped.standingsAtClose = await scrapeStandings();
  await shot(H, 'standings-at-close', true);
  await grab('standings-at-close');

  // Reopen, flip a winner, try a second correction, close again.
  await step('reopen-and-correct', async () => {
    await appTab(H, 'More').click();
    await p.getByRole('link', { name: /History and corrections/ }).click();
    await p.getByRole('heading', { name: 'History and corrections' }).waitFor();
    await p.waitForTimeout(300);
    tests.closedCorrectionCard = await p.locator('.card', { hasText: 'Make a correction' }).first().innerText();
    await shot(H, 'history-closed-session-needs-reopen', true);
    const reopenBtn = p.getByRole('button', { name: 'Reopen for corrections' });
    tests.reopenDisabledWithoutReason = await reopenBtn.isDisabled();
    await p.getByLabel('Reopen reason').fill('audit: wrong winner found after closing');
    await reopenBtn.click();
    tests.reopenToast = await toast(H, 3000);
    await p.waitForTimeout(400);
    const target = R.sets.filter((x) => x.status === 'completed' && x.score).at(-2);
    const flip = [target.score[1], target.score[0]];
    const r = await correct(target, flip, 'audit: winner was the other pair', { shotName: 'history-reopened-correction-preview' });
    tests.reopenCorrection = r;
    if (r.committed && /Correction saved/.test(r.committed.text)) { target.history.push(`after close: winner flipped ${target.score.join('-')} -> ${flip.join('-')}`); target.score = flip; }
    // void a result (an interrupted-looking set that was scored by mistake)
    const voidTarget = R.sets.filter((x) => x.status === 'completed' && x.score).at(-4);
    await p.getByLabel('Correction').selectOption('voidResult');
    await pickMatch(voidTarget);
    await p.getByLabel('Reason (required)').fill('audit: this set was not finished, score entered by mistake');
    await p.getByRole('button', { name: 'Preview impact' }).click();
    await p.waitForTimeout(300);
    await shot(H, 'history-void-result-preview', true);
    await p.getByRole('button', { name: 'Commit correction' }).click();
    const tv = await toast(H, 3000);
    tests.voidResult = { toast: tv };
    if (tv && /Correction saved/.test(tv.text)) { voidTarget.history.push(`after close: result voided (was ${voidTarget.score.join('-')})`); voidTarget.status = 'voided'; voidTarget.voidedScore = voidTarget.score; voidTarget.score = null; }
    await p.getByRole('button', { name: 'Close again' }).click();
    tests.closeAgainToast = await toast(H, 3000);
    await p.waitForTimeout(400);
    await shot(H, 'history-after-reclose', true);
  });
  R.save();

  // Final numbers on every screen.
  scraped.standings = await scrapeStandings();
  await shot(H, 'standings-final-full-table', true);
  await grab('standings-final');
  await sweep('standings-final');
  // each player's history page
  scraped.players = {};
  await step('player-pages', async () => {
    for (const name of Object.keys(R.players).concat(['Tester 17 New']).filter((v, i, a) => a.indexOf(v) === i)) {
      // dispatchEvent: on a player page with a long correction text the tab bar is pushed out of the visible screen (defect D-03)
      await appTab(H, 'Standings').dispatchEvent('click');
      await p.getByRole('heading', { name: 'Standings', level: 1 }).waitFor();
      const link = p.locator('ol.list a', { hasText: name }).first();
      if (await link.count()) await link.click();
      else {
        await p.getByText('Full table').click();
        await p.locator('table tbody tr a', { hasText: name }).first().click({ force: true });
      }
      await p.getByRole('heading', { name, level: 1 }).waitFor();
      await p.waitForTimeout(150);
      scraped.players[name] = await p.evaluate(() => ({
        kpis: Object.fromEntries([...document.querySelectorAll('.kpi')].map((k) => [k.querySelector('.l').innerText.trim() + (k.closest('.card') ? '' : ' (top)'), k.querySelector('.v').innerText.trim()])),
        results: [...document.querySelectorAll('.card ul.list li')].map((li) => li.innerText.trim().replace(/\n+/g, ' | ')),
        text: document.body.innerText,
      }));
      texts[`player-${name}`] = scraped.players[name].text;
      const lay = await p.evaluate(() => ({ scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth, tabbarTop: document.querySelector('nav.tabbar')?.getBoundingClientRect().top, visibleH: visualViewport.height }));
      scraped.players[name].layout = lay;
      if (lay.scrollW > lay.clientW && !tests.playerPageOverflow) { tests.playerPageOverflow = { name, ...lay }; await shot(H, 'player-history-overflow-tab-bar-off-screen'); }
      if (name === 'Tester 01') await shot(H, 'player-history-page', true);
    }
    await appTab(H, 'Home').dispatchEvent('click');
    await p.waitForTimeout(300);
  });
  await step('review-and-exports', async () => {
    await appTab(H, 'More').click();
    await p.getByRole('link', { name: /Fairness review/ }).click();
    await p.waitForTimeout(500);
    scraped.review = await grab('fairness-review');
    await shot(H, 'fairness-review', true);
    await sweep('review');
    await appTab(H, 'More').click();
    await p.getByRole('link', { name: /History and corrections/ }).click();
    await p.getByRole('heading', { name: 'History and corrections' }).waitFor();
    await p.waitForTimeout(300);
    scraped.history = await grab('history-final');
    await shot(H, 'history-final-timeline', true);
    fs.mkdirSync(path.join(OUT, 'exports-v2'), { recursive: true });
    scraped.exports = {};
    for (const label of ['Events CSV', 'Matches CSV', 'Players CSV', 'Pilot metrics JSON', 'V2 rating check JSON (no ratings)']) {
      const dl = p.waitForEvent('download', { timeout: 8000 }).catch(() => null);
      await p.getByRole('button', { name: label, exact: true }).click();
      const d = await dl;
      const t = await toast(H, 1500);
      if (d) { const f = path.join(OUT, 'exports-v2', d.suggestedFilename()); await d.saveAs(f); scraped.exports[label] = path.basename(f); }
      else scraped.exports[label] = `no download (${t?.text})`;
    }
  });
  await step('player-view-after-close', async () => {
    await appTab(H, 'More').click();
    await p.getByRole('link', { name: /Player view/ }).click();
    await p.waitForTimeout(600);
    await grab('player-view-after-close');
    await shot(H, 'player-view-after-close', true);
    for (const tb of await p.getByRole('tab').all()) { const n = (await tb.innerText()).trim(); await tb.click(); await p.waitForTimeout(200); await grab(`player-view-tab-${n}`); await shot(H, `player-view-after-close-${n.toLowerCase().replace(/\W+/g, '-')}`, true); }
    const who = p.locator('button.linklike').first();
    if (await who.count()) { await who.click(); await p.waitForTimeout(200); await grab('player-view-player-page'); await shot(H, 'player-view-player-page', true); }
    const tv = p.getByRole('link', { name: 'Open TV screen' });
    if (await tv.count()) { await tv.click(); await p.waitForTimeout(600); await grab('tv-after-close'); await shot(H, 'tv-screen-after-close-phone', true); await p.getByRole('link', { name: 'Leave TV screen' }).click(); }
    await p.getByRole('link', { name: 'Back to organizer screens' }).click();
  });
  await step('dark-mode', async () => {
    await appTab(H, 'More').click();
    await p.getByRole('button', { name: 'Dark mode' }).click();
    await shot(H, 'dark-more', true);
    await appTab(H, 'Standings').click();
    await p.waitForTimeout(300);
    await shot(H, 'dark-standings', true);
    await appTab(H, 'Home').click();
    await p.waitForTimeout(300);
    await shot(H, 'dark-home', true);
    await appTab(H, 'More').click();
    await p.getByRole('button', { name: 'Light mode' }).click();
  });
  await step('your-data', async () => {
    await appTab(H, 'More').click();
    await p.getByRole('link', { name: /Your data/ }).click();
    await p.waitForTimeout(400);
    await grab('your-data');
    await shot(H, 'your-data-page', true);
  });
  const finalState = await stored(H);
  fs.writeFileSync(path.join(OUT, 'exports-v2', 'stored-state-before-delete.json'), JSON.stringify(finalState));
  scraped.publications = (finalState.publications ?? []).map((x) => ({ version: x.version, status: x.status, at: hm(x.at), supersedes: x.supersedes, champions: x.champions, rows: x.rows.map((r) => `${r.rank} ${r.name} ${r.points}`) }));
  scraped.texts = texts;
  fs.writeFileSync(path.join(OUT, 'scraped-v2.json'), JSON.stringify(scraped, null, 1));
  R.save();

  // ------------------------------------------------------------ delete-session safeguards (last: it removes the data)
  await step('delete-session', async () => {
    await appTab(H, 'Home').click();
    // a trial session with nothing played: deletable without a reason
    await p.getByRole('button', { name: 'Add a session date' }).click();
    await p.locator('#session-label').fill('Trial');
    await p.locator('#session-date').fill('2026-12-14');
    await p.getByRole('button', { name: 'Add session' }).click();
    await toast(H);
    await p.getByRole('button', { name: 'Delete a session' }).click();
    const sel = p.locator('#delete-session');
    tests.deleteOptions = await sel.locator('option').allInnerTexts();
    await sel.selectOption(await sel.locator('option', { hasText: 'Trial' }).getAttribute('value'));
    const del = p.getByRole('button', { name: 'Delete session', exact: true });
    tests.deleteTrial = { enabledWithoutReason: !(await del.isDisabled()) };
    await del.click();
    await p.getByRole('button', { name: /Yes, delete Trial for good/ }).click();
    tests.deleteTrial.toast = await toast(H, 3000);
    // the played session: reason required, two taps, cancel keeps it
    await p.getByRole('button', { name: 'Delete a session' }).click();
    await sel.selectOption(await sel.locator('option', { hasText: 'Audit Monday' }).getAttribute('value'));
    tests.deletePlayed = { disabledWithoutReason: await del.isDisabled() };
    await p.locator('#delete-reason').fill('ab');
    tests.deletePlayed.disabledWithTwoLetters = await del.isDisabled();
    await p.locator('#delete-reason').fill('audit: end of test, remove the session');
    await del.click();
    await shot(H, 'delete-played-session-confirm', true);
    await p.getByRole('button', { name: 'Cancel' }).click();
    tests.deletePlayed.sessionsAfterCancel = (await stored(H)).sessions.length;
    await p.getByRole('button', { name: 'Delete a session' }).click();
    await sel.selectOption(await sel.locator('option', { hasText: 'Audit Monday' }).getAttribute('value'));
    await p.locator('#delete-reason').fill('audit: end of test, remove the session');
    startCount(H, 'delete-session');
    await tap(H, del);
    await tap(H, p.getByRole('button', { name: /Yes, delete Audit Monday for good/ }));
    endCount(H);
    tests.deletePlayed.toast = await toast(H, 3000);
    await p.waitForTimeout(500);
    await shot(H, 'home-after-delete', true);
    tests.deletePlayed.home = await bodyText(H);
    const st = await stored(H);
    tests.deletePlayed.stored = { sessions: st.sessions.length, eventKeys: Object.keys(st.events).length, deletions: st.deletions, publications: (st.publications ?? []).length, forecasts: st.forecasts.length, scoringFrozenAt: st.seasons[0].scoringFrozenAt };
    await appTab(H, 'Standings').click();
    await p.waitForTimeout(300);
    tests.deletePlayed.standings = await bodyText(H);
    await shot(H, 'standings-after-delete', true);
    await appTab(H, 'More').click();
    await p.getByRole('link', { name: /History and corrections/ }).click();
    await p.waitForTimeout(400);
    tests.deletePlayed.history = (await bodyText(H)).slice(0, 1500);
    await shot(H, 'history-after-delete', true);
  });
  sessionReached = 'deleted';

} catch (e) {
  if (String(e).includes('STOP')) console.log('stopped at', STOP_AT);
  else {
    console.log('ABORT', e);
    await shot(H, 'ABORT', true).catch(() => {});
    R.note('ABORT', { error: String(e).slice(0, 800) });
  }
}
R.save();
fs.writeFileSync(path.join(OUT, 'tests-v2.json'), JSON.stringify({ tests, small, errors: H.errors, consoleErrors: H.consoleErrors, external: H.external, taps: H.taps, sessionReached }, null, 1));
console.log('page errors', H.errors, 'console errors', H.consoleErrors.slice(0, 5), 'external requests', H.external);
await H.browser.close();
srv.close();
