(() => {
  'use strict';

  // ---------- CONFIG ----------
  const DEFAULT_PLAYERS = ['עמית', 'בלו', 'לילו', 'אוזי', 'שילה', 'לוטן'];
  const STORAGE_KEY = 'maicly-mundial-v3';
  const TEAM_SIZE = 3;
  const MIN_PLAYERS = TEAM_SIZE * 2; // 6

  const $ = (sel, scope = document) => scope.querySelector(sel);
  const $$ = (sel, scope = document) => Array.from(scope.querySelectorAll(sel));

  let state = {
    players: [...DEFAULT_PLAYERS],
    matches: [],
  };

  let confettiShown = false;

  // ---------- STORAGE ----------
  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      /* quota / disabled — silently ignore */
    }
  }

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.players) && parsed.players.length > 0) {
        state.players = parsed.players.filter(p => typeof p === 'string' && p.trim());
      }
      if (Array.isArray(parsed.matches)) {
        state.matches = parsed.matches.map(m => ({
          id: String(m.id || ''),
          num: Number(m.num) || 0,
          teamA: Array.isArray(m.teamA) ? m.teamA.slice() : [],
          teamB: Array.isArray(m.teamB) ? m.teamB.slice() : [],
          bench: Array.isArray(m.bench) ? m.bench.slice() : [],
          scoreA: m.scoreA == null ? null : Number(m.scoreA),
          scoreB: m.scoreB == null ? null : Number(m.scoreB),
        }));
      }
    } catch (_) {
      /* corrupt storage — fall back to defaults */
    }
  }

  // ---------- SCHEDULER ----------
  // All k-combinations of arr (lexicographic).
  function combinations(arr, k) {
    const out = [];
    const n = arr.length;
    if (k > n || k < 0) return out;
    const idx = Array.from({ length: k }, (_, i) => i);
    while (true) {
      out.push(idx.map(i => arr[i]));
      let i = k - 1;
      while (i >= 0 && idx[i] === n - k + i) i--;
      if (i < 0) break;
      idx[i]++;
      for (let j = i + 1; j < k; j++) idx[j] = idx[j - 1] + 1;
    }
    return out;
  }

  // All unique partitions of 6 items into two unordered teams of 3.
  // Returns 10 splits. The first item is fixed to teamA to avoid (A,B)=(B,A) dupes.
  function partitionsOfSix(six) {
    if (six.length !== 6) return [];
    const fixed = six[0];
    const rest = six.slice(1);
    const pairs = combinations(rest, 2);
    return pairs.map(pair => {
      const teamA = [fixed, pair[0], pair[1]];
      const teamB = rest.filter(p => !pair.includes(p));
      return { teamA, teamB };
    });
  }

  // Build the full match list from current players.
  function generateMatches() {
    const players = state.players.slice();
    if (players.length < MIN_PLAYERS) {
      state.matches = [];
      save();
      return;
    }

    let matches;

    if (players.length === MIN_PLAYERS) {
      // Perfect case: 10 unique 3v3 splits, every player plays in all 10.
      matches = partitionsOfSix(players).map((p, i) => ({
        id: `m${i + 1}`,
        num: i + 1,
        teamA: p.teamA,
        teamB: p.teamB,
        bench: [],
        scoreA: null,
        scoreB: null,
      }));
    } else {
      // More than 6: still 10 abstract splits, but rotate who sits out each match.
      const benchSize = players.length - MIN_PLAYERS;
      const abstract = partitionsOfSix(['p0', 'p1', 'p2', 'p3', 'p4', 'p5']);
      matches = [];
      let benchOffset = 0;
      abstract.forEach((split, i) => {
        const benchIdx = new Set();
        for (let j = 0; j < benchSize; j++) {
          benchIdx.add((benchOffset + j) % players.length);
        }
        benchOffset = (benchOffset + benchSize) % players.length;
        const bench = players.filter((_, idx) => benchIdx.has(idx));
        const active = players.filter((_, idx) => !benchIdx.has(idx));
        const teamA = split.teamA.map(t => active[parseInt(t.slice(1), 10)]);
        const teamB = split.teamB.map(t => active[parseInt(t.slice(1), 10)]);
        matches.push({
          id: `m${i + 1}`,
          num: i + 1,
          teamA, teamB, bench,
          scoreA: null,
          scoreB: null,
        });
      });
    }

    state.matches = matches;
    confettiShown = false;
    save();
  }

  // ---------- STANDINGS ----------
  function emptyStat(name) {
    return { name, played: 0, wins: 0, draws: 0, losses: 0, gf: 0, ga: 0, points: 0 };
  }

  function computeStandings() {
    const stats = {};
    state.players.forEach(p => { stats[p] = emptyStat(p); });

    state.matches.forEach(m => {
      if (m.scoreA == null || m.scoreB == null) return;
      const aWin = m.scoreA > m.scoreB;
      const bWin = m.scoreB > m.scoreA;

      m.teamA.forEach(p => addResult(stats[p], m.scoreA, m.scoreB, aWin, bWin));
      m.teamB.forEach(p => addResult(stats[p], m.scoreB, m.scoreA, bWin, aWin));
    });

    function addResult(s, gf, ga, won, lost) {
      if (!s) return;
      s.played++;
      s.gf += gf;
      s.ga += ga;
      if (won) { s.wins++; s.points += 3; }
      else if (lost) { s.losses++; }
      else { s.draws++; s.points++; }
    }

    return Object.values(stats).sort((x, y) => {
      const gdX = x.gf - x.ga;
      const gdY = y.gf - y.ga;
      return y.wins - x.wins
        || gdY - gdX
        || y.gf - x.gf
        || y.played - x.played
        || x.name.localeCompare(y.name, 'he');
    });
  }

  // ---------- HELPERS ----------
  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function hasAnyScores() {
    return state.matches.some(m => m.scoreA != null || m.scoreB != null);
  }

  function confirmIfDirty(msg) {
    return hasAnyScores() ? confirm(msg) : true;
  }

  // ---------- PLAYER ACTIONS ----------
  function removePlayer(name) {
    if (!confirmIfDirty('הסרת שחקן תאפס את לוח המשחקים הקיים. להמשיך?')) return;
    state.players = state.players.filter(p => p !== name);
    generateMatches();
    renderAll();
  }

  function addPlayer(raw) {
    const name = (raw || '').trim();
    if (!name) return false;
    if (state.players.some(p => p.toLowerCase() === name.toLowerCase())) {
      flashHint('השחקן כבר רשום');
      return false;
    }
    if (!confirmIfDirty('הוספת שחקן תרענן את לוח המשחקים — תוצאות קיימות יימחקו. להמשיך?')) return false;
    state.players.push(name);
    generateMatches();
    renderAll();
    return true;
  }

  let flashTimer = null;
  function flashHint(text) {
    const hint = $('#player-count-hint');
    if (!hint) return;
    const original = hint.innerHTML;
    hint.innerHTML = `⚠️ ${escapeHtml(text)}`;
    hint.style.color = '#ffab91';
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      hint.style.color = '';
      renderPlayerHint();
    }, 1800);
  }

  // ---------- RENDERING ----------
  function renderPlayers() {
    const ul = $('#player-list');
    if (!ul) return;
    ul.innerHTML = state.players.map((p, i) => `
      <li>
        <span class="player-num">${i + 1}</span>
        <span class="player-name">${escapeHtml(p)}</span>
        <button class="remove-btn" data-name="${escapeHtml(p)}" aria-label="הסר את ${escapeHtml(p)}" type="button">×</button>
      </li>
    `).join('');

    $$('.remove-btn', ul).forEach(btn => {
      btn.addEventListener('click', () => removePlayer(btn.dataset.name));
    });

    renderPlayerHint();
  }

  function renderPlayerHint() {
    const hint = $('#player-count-hint');
    if (!hint) return;
    const n = state.players.length;
    if (n < MIN_PLAYERS) {
      hint.innerHTML = `⚠️ צריך לפחות <b>${MIN_PLAYERS} שחקנים</b> למצב 3v3 (כרגע: <b>${n}</b>).`;
    } else if (n === MIN_PLAYERS) {
      hint.innerHTML = `✅ <b>${n} שחקנים</b> · <b>10 משחקים</b> · כולם משחקים עם כולם.`;
    } else {
      const extras = n - MIN_PLAYERS;
      hint.innerHTML = `✅ <b>${n} שחקנים</b> · <b>10 משחקים</b> · ${extras === 1 ? 'שחקן אחד יושב על הספסל' : `${extras} שחקנים יושבים על הספסל`} בכל משחק (מתחלפים).`;
    }
  }

  function renderMatches() {
    const container = $('#match-groups');
    const empty = $('#no-matches');
    if (!container || !empty) return;

    if (state.matches.length === 0) {
      container.innerHTML = '';
      container.style.display = 'none';
      empty.style.display = 'block';
      updateProgress();
      return;
    }

    empty.style.display = 'none';
    container.style.display = 'grid';

    container.innerHTML = state.matches.map((m, idx) => renderMatchCard(m, idx)).join('');

    $$('.score-input', container).forEach(input => {
      input.addEventListener('input', onScoreInput);
      input.addEventListener('focus', () => input.select());
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          focusNextInput(input);
        }
      });
    });

    updateProgress();
  }

  function renderMatchCard(m, idx) {
    const complete = m.scoreA != null && m.scoreB != null;
    const draw = complete && m.scoreA === m.scoreB;
    const aWin = complete && m.scoreA > m.scoreB;
    const bWin = complete && m.scoreB > m.scoreA;

    const teamHtml = (team, label, isWinner) => `
      <div class="team ${isWinner ? 'is-winner' : ''}">
        <div class="team-label">${label}</div>
        <ul class="team-players">
          ${team.map(p => `<li>${escapeHtml(p)}</li>`).join('')}
        </ul>
      </div>
    `;

    const status = !complete ? 'הזינו תוצאה'
      : draw ? '⚖️ תיקו'
      : aWin ? '🏆 קבוצה א\' מנצחת'
      : '🏆 קבוצה ב\' מנצחת';

    const bench = m.bench && m.bench.length
      ? `<div class="bench-row">🪑 ספסל: ${m.bench.map(escapeHtml).join(' · ')}</div>`
      : '';

    return `
      <div class="match-card ${complete ? 'is-complete' : ''} ${draw ? 'is-draw' : ''}" data-idx="${idx}">
        <div class="match-num">משחק ${m.num}</div>
        <div class="team-row">
          ${teamHtml(m.teamA, "קבוצה א'", aWin)}
          <div class="score-block">
            <input type="number" class="score-input" data-idx="${idx}" data-side="a"
                   min="0" max="99" inputmode="numeric" value="${m.scoreA ?? ''}"
                   aria-label="שערי קבוצה א' במשחק ${m.num}" />
            <span class="dash" aria-hidden="true">—</span>
            <input type="number" class="score-input" data-idx="${idx}" data-side="b"
                   min="0" max="99" inputmode="numeric" value="${m.scoreB ?? ''}"
                   aria-label="שערי קבוצה ב' במשחק ${m.num}" />
          </div>
          ${teamHtml(m.teamB, "קבוצה ב'", bWin)}
        </div>
        ${bench}
        <div class="match-status">${status}</div>
      </div>
    `;
  }

  function focusNextInput(currentInput) {
    const inputs = $$('.score-input');
    const i = inputs.indexOf(currentInput);
    if (i >= 0 && i < inputs.length - 1) inputs[i + 1].focus();
    else currentInput.blur();
  }

  function onScoreInput(e) {
    const input = e.target;
    const idx = parseInt(input.dataset.idx, 10);
    const side = input.dataset.side;
    const raw = input.value;

    let val;
    if (raw === '') {
      val = null;
    } else {
      let n = parseInt(raw, 10);
      if (isNaN(n) || n < 0) n = 0;
      if (n > 99) n = 99;
      val = n;
    }

    const m = state.matches[idx];
    if (!m) return;
    if (side === 'a') m.scoreA = val;
    else m.scoreB = val;
    save();

    updateMatchCardVisuals(idx);
    renderStandings();
    updateProgress();
  }

  function updateMatchCardVisuals(idx) {
    const card = document.querySelector(`.match-card[data-idx="${idx}"]`);
    if (!card) return;
    const m = state.matches[idx];
    const complete = m.scoreA != null && m.scoreB != null;
    const draw = complete && m.scoreA === m.scoreB;
    const aWin = complete && m.scoreA > m.scoreB;
    const bWin = complete && m.scoreB > m.scoreA;

    card.classList.toggle('is-complete', complete);
    card.classList.toggle('is-draw', draw);
    const teams = $$('.team', card);
    if (teams[0]) teams[0].classList.toggle('is-winner', aWin);
    if (teams[1]) teams[1].classList.toggle('is-winner', bWin);

    const status = $('.match-status', card);
    if (status) {
      if (!complete) status.textContent = 'הזינו תוצאה';
      else if (draw) status.textContent = '⚖️ תיקו';
      else if (aWin) status.textContent = '🏆 קבוצה א\' מנצחת';
      else status.textContent = '🏆 קבוצה ב\' מנצחת';
    }
  }

  function updateProgress() {
    const badge = $('#matches-progress');
    if (!badge) return;
    const total = state.matches.length;
    const done = state.matches.filter(m => m.scoreA != null && m.scoreB != null).length;
    if (total === 0) {
      badge.hidden = true;
      badge.textContent = '';
    } else {
      badge.hidden = false;
      badge.textContent = `${done}/${total}`;
    }
  }

  function renderStandings() {
    const tbody = $('#standings-body');
    if (!tbody) return;
    const standings = computeStandings();

    if (standings.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" style="padding:1.5rem;color:var(--text-muted);">אין שחקנים רשומים</td></tr>';
      hideBanner();
      return;
    }

    tbody.innerHTML = standings.map((s, i) => {
      const gd = s.gf - s.ga;
      const gdClass = gd > 0 ? 'positive' : gd < 0 ? 'negative' : '';
      const gdStr = gd > 0 ? `+${gd}` : `${gd}`;
      const rank = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : (i + 1);
      const isLeader = i === 0 && s.played > 0 && s.wins > 0;
      return `
        <tr class="${isLeader ? 'is-leader' : ''}">
          <td class="rank-cell">${rank}</td>
          <td class="player-name-cell">${escapeHtml(s.name)}</td>
          <td>${s.played}</td>
          <td class="wins-cell">${s.wins}</td>
          <td>${s.draws}</td>
          <td>${s.losses}</td>
          <td>${s.gf}:${s.ga}</td>
          <td class="gd-cell ${gdClass}">${gdStr}</td>
          <td><b>${s.points}</b></td>
        </tr>
      `;
    }).join('');

    refreshWinnerBanner(standings);
  }

  function refreshWinnerBanner(standings) {
    const banner = $('#winner-banner');
    if (!banner) return;
    const total = state.matches.length;
    const done = state.matches.filter(m => m.scoreA != null && m.scoreB != null).length;

    if (total === 0 || done < total) {
      hideBanner();
      return;
    }

    const winner = standings[0];
    if (!winner || winner.played === 0) {
      hideBanner();
      return;
    }
    const topWins = winner.wins;
    const tied = standings.filter(s => s.wins === topWins && s.played > 0);

    if (tied.length > 1) {
      banner.innerHTML = `
        <span class="trophy">🏆</span>
        <div class="winner-name">${escapeHtml(winner.name)} זוכה במונדיאל המייקלי!</div>
        <div class="winner-sub">🍦 המגנום עליו · ${winner.wins} ניצחונות · הוכרע בהפרש שערים</div>
      `;
    } else {
      banner.innerHTML = `
        <span class="trophy">🏆</span>
        <div class="winner-name">${escapeHtml(winner.name)} זוכה במונדיאל המייקלי!</div>
        <div class="winner-sub">🍦 המגנום עליו · ${winner.wins} ניצחונות</div>
      `;
    }
    banner.hidden = false;
    maybeConfetti();
  }

  function hideBanner() {
    const banner = $('#winner-banner');
    if (banner) {
      banner.hidden = true;
      banner.innerHTML = '';
    }
  }

  function maybeConfetti() {
    if (confettiShown) return;
    confettiShown = true;
    const layer = document.createElement('div');
    layer.className = 'confetti';
    const symbols = ['🎉', '⚽', '🏆', '🥇', '🍦', '✨', '🎊'];
    for (let i = 0; i < 50; i++) {
      const span = document.createElement('span');
      span.textContent = symbols[i % symbols.length];
      span.style.left = `${Math.random() * 100}%`;
      span.style.animationDuration = `${3 + Math.random() * 3}s`;
      span.style.animationDelay = `${Math.random() * 0.6}s`;
      layer.appendChild(span);
    }
    document.body.appendChild(layer);
    setTimeout(() => layer.remove(), 7500);
  }

  function renderAll() {
    renderPlayers();
    renderMatches();
    renderStandings();
  }

  // ---------- TABS ----------
  function setupTabs() {
    $$('.tab').forEach(tab => {
      tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    });
  }

  function switchTab(name) {
    $$('.tab').forEach(t => {
      const active = t.dataset.tab === name;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    $$('.tab-content').forEach(c => {
      c.classList.toggle('is-active', c.id === `tab-${name}`);
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---------- INIT ----------
  function init() {
    load();

    // Auto-generate the schedule so the 6 defaults can just walk in and play.
    if (state.matches.length === 0 && state.players.length >= MIN_PLAYERS) {
      generateMatches();
    }

    setupTabs();

    // Add player form
    const form = $('#add-player-form');
    const input = $('#new-player-name');
    if (form && input) {
      form.addEventListener('submit', e => {
        e.preventDefault();
        if (addPlayer(input.value)) {
          input.value = '';
          input.focus();
        }
      });
    }

    // Regenerate matches button
    const genBtn = $('#generate-matches-btn');
    if (genBtn) {
      genBtn.addEventListener('click', () => {
        if (state.players.length < MIN_PLAYERS) {
          alert(`צריך לפחות ${MIN_PLAYERS} שחקנים למצב 3v3`);
          return;
        }
        if (hasAnyScores() && !confirm('יש כבר תוצאות במשחקים — רענון לוח המשחקים יאפס אותן. להמשיך?')) {
          return;
        }
        generateMatches();
        renderAll();
        switchTab('schedule');
      });
    }

    // Reset everything
    const resetBtn = $('#reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        if (!confirm('לאפס את המונדיאל? תחזרו לשישיה הקבועה והתוצאות יימחקו.')) return;
        state = { players: [...DEFAULT_PLAYERS], matches: [] };
        generateMatches();
        save();
        renderAll();
        switchTab('players');
      });
    }

    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
