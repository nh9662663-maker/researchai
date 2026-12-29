(() => {
  'use strict';

  // Server-side proxy for AI summaries. Set to '' to use local summaries only.
  const API_URL = '/.netlify/functions/summarize';
  const API_TIMEOUT_MS = 8000;
  const API_DELAY_MS = 400;
  const SUMMARY_SIZE = 3;

  const $q = document.querySelector('#q');
  const $results = document.querySelector('#results');
  const $fallback = document.querySelector('#summary-fallback');
  const $nav = document.querySelector('nav');
  const $modes = document.querySelector('#mode-toggle');
  const $summary = document.querySelector('#ai-summary');
  const $prev = document.querySelector('#prev');
  const $next = document.querySelector('#next');

  let docs = [];
  let source = 'all';
  let mode = 'keyword';
  let ticket = 0;
  let timer;
  let request;

  // Lowercases and strips Vietnamese accents.
  const norm = (s) =>
    String(s ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd');

  const toTerms = (query) => norm(query).split(/\s+/).filter(Boolean);

  const el = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text) node.textContent = text;
    return node;
  };

  const safeUrl = (url) => {
    if (!url) return null;
    try {
      const u = new URL(url, location.href);
      return ['http:', 'https:', 'file:'].includes(u.protocol) ? u.href : null;
    } catch {
      return null;
    }
  };

  // A link opening in a new tab, or plain text if the URL is unusable.
  const sourceLink = (url, text) => {
    const href = safeUrl(url);
    const node = el(href ? 'a' : 'span', 'source-link', text);
    if (href) {
      node.href = href;
      node.target = '_blank';
      node.rel = 'noopener noreferrer';
    }
    return node;
  };

  const index = (list) =>
    list.map((doc) => ({
      doc,
      title: norm(doc.title),
      keywords: norm([].concat(doc.keywords ?? []).join(' ')),
      summary: norm(doc.summary),
      category: norm(doc.category),
    }));

  // Every term must match. Title weighs 3, keywords 2, summary and category 1.
  function search(terms) {
    if (!terms.length) return docs.map((d) => d.doc);

    return docs
      .map((d) => {
        let score = 0;
        for (const t of terms) {
          const s =
            (d.title.includes(t) ? 3 : 0) +
            (d.keywords.includes(t) ? 2 : 0) +
            (d.summary.includes(t) ? 1 : 0) +
            (d.category.includes(t) ? 1 : 0);
          if (!s) return null;
          score += s;
        }
        return { doc: d.doc, score };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .map((r) => r.doc);
  }

  // Wraps matches in <mark>, ignoring case and accents.
  function highlight(node, text, terms) {
    const str = String(text).normalize('NFC');
    let flat = '';
    const from = [];
    const to = [];
    let pos = 0;
    for (const ch of str) {
      for (const c of norm(ch)) {
        flat += c;
        from.push(pos);
        to.push(pos + ch.length);
      }
      pos += ch.length;
    }
    const ranges = [];
    for (const t of terms) {
      for (let i = flat.indexOf(t); i !== -1; i = flat.indexOf(t, i + t.length)) {
        ranges.push([from[i], to[i + t.length - 1]]);
      }
    }
    let last = 0;
    for (const [start, end] of ranges.sort((x, y) => x[0] - y[0])) {
      if (end <= last) continue;
      const s = Math.max(start, last);
      node.append(str.slice(last, s), el('mark', '', str.slice(s, end)));
      last = end;
    }
    node.append(str.slice(last));
    return node;
  }

  function renderItem(doc, terms) {
    const item = el('li', 'result');
    item.dataset.id = doc.id ?? '';
    item.append(highlight(el('h3', 'result-title'), doc.title ?? 'Untitled', terms));
    if (doc.category) item.append(el('span', 'result-category', doc.category));
    item.append(
      highlight(el('p', 'result-summary'), doc.summary || 'No summary available.', doc.summary ? terms : [])
    );
    if (safeUrl(doc.url)) item.append(sourceLink(doc.url, 'View source'));
    return item;
  }

  function showMessage(text) {
    $fallback.querySelector('p').textContent = text;
    $fallback.hidden = !text;
  }

  function updateArrows() {
    const max = $results.scrollWidth - $results.clientWidth;
    $prev.hidden = $next.hidden = max <= 1;
    $prev.disabled = $results.scrollLeft <= 1;
    $next.disabled = $results.scrollLeft >= max - 1;
  }

  const slide = (dir) =>
    $results.scrollBy({
      left: dir * $results.clientWidth * 0.85,
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    });
  
  function render() {
    const query = $q.value.trim();
    const terms = toTerms(query);
    const matches = search(terms).filter(
      (d) => source === 'all' || norm(d.category) === source
    );
    $results.replaceChildren(...matches.map((d) => renderItem(d, terms)));
    $results.scrollLeft = 0;
    updateArrows();

    let message = '';
    if (!matches.length) {
      message = query
        ? `No results found for "${query}". Try another keyword or filter.`
        : 'No documents available.';
    }
    showMessage(message);
    summarize(query, matches, terms);
  }

  // One cited sentence per top document, copied from its summary.
  function extract(sources, terms) {
    return sources.map((doc, i) => {
      const parts = String(doc.summary || doc.title || '').split(/(?<=[.!?])\s+/);
      const hits = (p) => terms.filter((t) => norm(p).includes(t)).length;
      return { text: parts.sort((a, b) => hits(b) - hits(a))[0], cite: i + 1 };
    });
  }

  function showSummary(sentences, sources, terms, status) {
    const list = el('ol', 'citations');
    sources.forEach((doc) => {
      const li = el('li');
      li.append(sourceLink(doc.url, doc.title || 'Untitled'));
      list.append(li);
    });
    const body = el('p');
    sentences.forEach((s) => {
      highlight(body, s.text, terms);
      body.append(el('sup', 'cite', `[${s.cite}]`), ' ');
    });
    $summary.replaceChildren(el('h2', '', 'Summary'), el('p', 'summary-status', status), body, list);
    $summary.hidden = false;
  }

  async function askApi(query, sources, signal) {
    const res = await fetch(API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query,
        sources: sources.map((d, i) => ({ n: i + 1, title: d.title, summary: d.summary })),
      }),
      signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { sentences } = await res.json();
    const valid =
      Array.isArray(sentences) &&
      sentences.length &&
      sentences.every(
        (s) => s && typeof s.text === 'string' && Number.isInteger(s.cite) && s.cite >= 1 && s.cite <= sources.length
      );
    if (!valid) throw new Error('Invalid summary response');
    return sentences;
  }

  function summarize(query, matches, terms) {
    const current = ++ticket;
    clearTimeout(timer);
    request?.abort();
    $summary.hidden = true;
    $summary.replaceChildren();
    if (mode !== 'ai' || !query || !matches.length) return;

    const sources = matches.slice(0, SUMMARY_SIZE);
    const local = (why) =>
      showSummary(
        extract(sources, terms),
        sources,
        terms,
        `${why} Sentences are copied from the top ${sources.length} of ${matches.length} matching document(s), not written by AI.`
      );

    if (!API_URL) return local('Local extractive summary.');
    if (!navigator.onLine) return local('Offline, using local summary.');

    local('Waiting for AI summary...');
    timer = setTimeout(async () => {
      request = new AbortController();
      const limit = setTimeout(() => request.abort(), API_TIMEOUT_MS);
      try {
        const sentences = await askApi(query, sources, request.signal);
        if (current === ticket) {
          showSummary(sentences, sources, terms, 'AI-generated. Verify against the cited sources.');
        }
      } catch (err) {
        if (current === ticket) {
          console.warn('Summary API:', err);
          local('AI unavailable, using local summary.');
        }
      } finally {
        clearTimeout(limit);
      }
    }, API_DELAY_MS);
  }

  // One filter button per category found in the data.
  function addFilters(data) {
    const names = new Map(
      data.filter((d) => d.category).map((d) => [norm(d.category), d.category])
    );
    for (const [value, label] of names) {
      const btn = el('button', 'source-btn', label);
      btn.type = 'button';
      btn.dataset.source = value;
      btn.setAttribute('aria-pressed', 'false');
      $nav.append(btn);
    }
  }

  // Single-choice button group.
  function onSelect(group, selector, pick) {
    group.addEventListener('click', (e) => {
      const btn = e.target.closest(selector);
      if (!btn) return;
      pick(btn.dataset);
      group.querySelectorAll(selector).forEach((b) =>
        b.setAttribute('aria-pressed', String(b === btn))
      );
      render();
    });
  }

  async function load() {
    const res = await fetch('./docs.json');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data)) throw new Error('Data must be an array');
    return data.filter((d) => d && typeof d === 'object');
  }

  load()
    .then((data) => {
      docs = index(data);
      addFilters(data);
      $q.addEventListener('input', render);
      onSelect($modes, '.mode-btn', (set) => { mode = set.mode; });
      onSelect($nav, '.source-btn', (set) => { source = set.source; });
      $prev.addEventListener('click', () => slide(-1));
      $next.addEventListener('click', () => slide(1));
      $results.addEventListener('scroll', updateArrows, { passive: true });
      window.addEventListener('resize', updateArrows);
      document.querySelector('#ask-ai').addEventListener('click', () => {
        $modes.querySelector('[data-mode="ai"]').click();
        $q.focus();
      });
      render();
    })
    .catch((err) => {
      console.error(err);
      $fallback.classList.add('is-error');
      showMessage('Failed to load document data.');
    });
})();
