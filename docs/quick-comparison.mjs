const PAGE_SIZE = 6;
import { genieFrames, MOTION } from './panel-motion.mjs';
const SITE = new URL('./', import.meta.url);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const CHART_PATH = /^(?:(?:es|gc)\/)?charts\/(?:[a-z0-9._-]+\/)*[a-z0-9._-]+\.(?:png|jpe?g|webp)$/i;
const PREVIEW_NAME = /^\d{4}-\d{2}-\d{2}-[0-9a-f]{12}\.webp$/;

export function comparisonCandidates(days, { date, year, choices, results }, allOutcomes = true) {
  const selected = results.filter(({ session }) => choices[session.id]);
  if (!selected.length) return { matches: [], outcome: null, hasSelection: false };
  const next = results[results.indexOf(selected.at(-1)) + 1];
  const best = next?.bins.reduce((current, bin) =>
    Number.isFinite(bin.p) && (!current || bin.p > current.p) ? bin : current, null);
  const outcome = best ? { session: next.session.name, label: best.label } : null;
  const required = selected.map(({ session }) => [session.id, choices[session.id]]);
  if (best && !allOutcomes) required.push([next.session.id, best.id]);
  const matches = days.filter(day =>
    day.date < date && (!year || String(day.year) === String(year)) &&
    required.every(([id, value]) => day.phaseComplete?.[id] && day.phaseTags?.includes(id + ':' + value)) &&
    (!next || day.phaseComplete?.[next.session.id] &&
      next.bins.some(bin => day.phaseTags?.includes(next.session.id + ':' + bin.id))))
    .sort((a, b) => b.date.localeCompare(a.date));
  return { matches, next, outcome, hasSelection: true };
}

const pathsTitle = 'Compare similar days';
const avrTitle = 'Compare days by AVR';
const percent = value => (100 * value).toFixed(1) + '%';

function pathsView(days, selection, topOnly) {
  if (!days || !selection) return { matches: [], empty: 'Loading Session paths history…' };
  const { matches, next, outcome, hasSelection } = comparisonCandidates(days, selection, !topOnly);
  const scope = outcome ? outcome.session + ' · ' + outcome.label : '';
  const context = outcome && topOnly
    ? scope + ' on ' + matches.length.toLocaleString() + ' of ' + next.n.toLocaleString() + ' matching days. '
    : next ? 'All ' + next.session.name + ' outcomes. ' : '';
  const empty = !hasSelection ? 'Select a Session paths outcome to find similar days.'
    : !matches.length ? 'No historical days match the selected Session paths outcomes.' : '';
  return {
    scope, context, empty,
    matches: matches.map(day => ({
      day,
      label: next?.bins.find(bin => day.phaseTags.includes(next.session.id + ':' + bin.id))?.label,
    })),
  };
}

function avrView(market, { date, start, end, printed, band, matches }) {
  const distance = day => Math.abs(day.printed - printed);
  return {
    context: `${market} · ${start}–${end} NY · ${date} · ${percent(printed)} AVR printed · ${band} band. Closest AVR first. `,
    matches: [...matches].sort((a, b) => distance(a) - distance(b) || b.date.localeCompare(a.date))
      .map(day => ({ day, label: `${percent(day.printed)} → ${percent(day.final)} AVR` })),
  };
}

function comparisonButton(label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'quiet quick-comparison-toggle';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'quick-comparison-results');
  const arrow = document.createElement('span');
  arrow.setAttribute('aria-hidden', 'true');
  arrow.textContent = '↗';
  button.append(label + ' ', arrow);
  return button;
}

function dayScreenshots(archive) {
  const images = new Map();
  for (const image of archive) {
    const previous = images.get(image.date);
    if (!previous || previous.view !== 'overview' && image.view === 'overview') images.set(image.date, image);
  }
  return images;
}

async function fetchPreviewArchive(market) {
  if (!['CL', 'NQ', 'ES', 'GC'].includes(market)) throw Error('Unsupported market');
  const folder = new URL(`charts/previews/v1/${market}/`, SITE);
  const options = { credentials: 'omit' };
  if (typeof AbortSignal.timeout === 'function') options.signal = AbortSignal.timeout(8000);
  const response = await fetch(new URL('index.json', folder), options);
  if (!response.ok) throw Error('Preview archive unavailable');
  const data = await response.json();
  if (data.version !== 1 || data.market !== market || !Array.isArray(data.images) || data.images.length > 5000) throw Error('Invalid preview archive');
  const images = new Map();
  for (const item of data.images) {
    const { date, src, contract, preview } = item || {};
    if (!DATE.test(date) || typeof src !== 'string' || !CHART_PATH.test(src) ||
        src.split('/').some(part => part === '.' || part === '..')) continue;
    images.set(date, {
      contract,
      url: new URL(src, SITE).href,
      preview: PREVIEW_NAME.test(preview) ? new URL(preview, folder).href : null,
    });
  }
  if (data.images.length && !images.size) throw Error('Preview archive has no valid images');
  return images;
}

function makeCard({ day, image, label }, index, lazy) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'quick-comparison-card';
  card.dataset.chartIndex = index;
  card.setAttribute('aria-label', ['Enlarge chart for ' + day.date, label].filter(Boolean).join(' · '));
  const chart = document.createElement('img');
  chart.alt = 'Session chart for ' + day.date;
  chart.loading = lazy ? 'lazy' : 'eager';
  chart.decoding = 'async';
  if (image.preview) chart.addEventListener('error', () => { chart.src = image.url; }, { once: true });
  chart.src = image.preview || image.url;
  const caption = document.createElement('span');
  caption.className = 'quick-comparison-caption';
  const date = document.createElement('time');
  date.dateTime = day.date;
  date.textContent = day.date;
  const contract = document.createElement('span');
  contract.textContent = image.contract || day.contract || '';
  caption.append(date);
  if (label) {
    const annotation = document.createElement('span');
    annotation.textContent = label;
    caption.append(annotation);
  }
  caption.append(contract);
  card.append(chart, caption);
  return card;
}



export function mountQuickComparison(after, { market, loadArchive, getDays }) {
  const section = document.createElement('section');
  section.className = 'quick-comparison';
  const toggle = comparisonButton(pathsTitle);
  section.append(toggle);
  after.after(section);

  const panel = document.createElement('dialog');
  panel.id = 'quick-comparison-results';
  panel.className = 'quick-comparison-results';
  panel.setAttribute('aria-labelledby', 'quick-comparison-title');
  panel.innerHTML = `
    <header class="quick-comparison-toolbar">
      <div class="quick-comparison-summary">
        <h2 id="quick-comparison-title"></h2>
        <p class="quick-comparison-coverage" role="status"></p>
        <label class="quick-comparison-scope" hidden><input type="checkbox" class="quick-comparison-top-only"> <span></span></label>
      </div>
      <div class="quick-comparison-navigation" hidden>
        <button type="button" class="quiet quick-comparison-back" hidden>Back to grid</button>
        <button type="button" class="quiet quick-comparison-previous" aria-label="Previous six matched charts">←</button>
        <span class="quick-comparison-position" aria-live="polite"></span>
        <button type="button" class="quiet quick-comparison-next" aria-label="Next six matched charts">→</button>
      </div>
      <button type="button" class="quiet quick-comparison-close" aria-label="Close comparison" autofocus>×</button>
    </header>
    <div class="quick-comparison-grid" role="group" aria-label="Matched day charts" hidden></div>
    <figure class="quick-comparison-detail" hidden>
      <img class="quick-comparison-detail-image" alt="">
      <figcaption class="quick-comparison-caption">
        <span class="quick-comparison-detail-label"></span>
        <a class="quiet quick-comparison-original" target="_blank" rel="noopener noreferrer">Open original ↗</a>
      </figcaption>
    </figure>`;
  document.body.append(panel);
  const title = panel.querySelector('#quick-comparison-title');
  const coverage = panel.querySelector('.quick-comparison-coverage');
  const scope = panel.querySelector('.quick-comparison-scope');
  const topOnly = scope.querySelector('input');
  const scopeLabel = scope.querySelector('span');
  const controls = panel.querySelector('.quick-comparison-navigation');
  const position = panel.querySelector('.quick-comparison-position');
  const previous = panel.querySelector('.quick-comparison-previous');
  const next = panel.querySelector('.quick-comparison-next');
  const back = panel.querySelector('.quick-comparison-back');
  const close = panel.querySelector('.quick-comparison-close');
  const grid = panel.querySelector('.quick-comparison-grid');
  const detail = panel.querySelector('.quick-comparison-detail');
  const detailImage = panel.querySelector('.quick-comparison-detail-image');
  const detailLabel = panel.querySelector('.quick-comparison-detail-label');
  const original = panel.querySelector('.quick-comparison-original');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const narrow = matchMedia('(max-width: 700px)');
  let selection;
  let avr;
  let trigger;
  const images = new Map();
  let previewsLoading;
  let previewsSettled = false;
  let originalsLoading;
  let originalsSettled = false;
  let animation;
  let frames;
  let closing = false;
  let scheduled = false;
  let signature;
  let charts = [];
  let page = 0;
  let current = null;

  function updateNavigation() {
    const first = page * PAGE_SIZE;
    const single = current !== null;
    controls.hidden = charts.length <= PAGE_SIZE && !single;
    back.hidden = !single;
    previous.setAttribute('aria-label', single ? 'Previous matched day' : 'Previous six matched charts');
    next.setAttribute('aria-label', single ? 'Next matched day' : 'Next six matched charts');
    previous.disabled = single ? current === 0 : page === 0;
    next.disabled = single ? current === charts.length - 1 : first + PAGE_SIZE >= charts.length;
    position.textContent = single ? (current + 1) + ' / ' + charts.length :
      (first + 1) + '–' + Math.min(first + PAGE_SIZE, charts.length) + ' / ' + charts.length;
  }

  function showGrid(focusIndex = null) {
    current = null;
    detail.hidden = true;
    grid.hidden = !charts.length;
    const first = page * PAGE_SIZE;
    grid.replaceChildren(...charts.slice(first, first + PAGE_SIZE).map((item, offset) =>
      makeCard(item, first + offset, narrow.matches && offset > 1)));
    grid.scrollTop = 0;
    updateNavigation();
    if (focusIndex !== null) grid.children[focusIndex - first]?.focus();
  }

  function showDetail(index) {
    const { day, image, label } = charts[index];
    const entering = current === null;
    current = index;
    page = Math.floor(index / PAGE_SIZE);
    grid.hidden = true;
    detail.hidden = false;
    detailImage.src = image.url;
    detailImage.alt = 'Full TradingView chart for ' + day.date;
    detailLabel.textContent = [day.date, label, image.contract || day.contract].filter(Boolean).join(' · ');
    original.href = image.url;
    updateNavigation();
    if (entering) back.focus();
  }

  function navigate(delta) {
    if (current !== null) {
      const index = current + delta;
      if (index >= 0 && index < charts.length) showDetail(index);
      return;
    }
    const target = page + delta;
    if (target < 0 || target * PAGE_SIZE >= charts.length) return;
    page = target;
    showGrid();
  }

  function render() {
    if (!panel.open || closing) return;
    const { matches, scope: filter, context = '', empty } = avr ?? pathsView(getDays(), selection, topOnly.checked);
    scope.hidden = !filter;
    if (filter) scopeLabel.textContent = 'Show only ' + filter;
    const result = matches.flatMap(match => {
      const image = images.get(match.day.date);
      return image ? [{ ...match, image }] : [];
    });
    const checking = result.length < matches.length && !originalsSettled;
    if (checking && previewsSettled) prepareOriginals();
    const coverageText = result.length.toLocaleString() + ' of ' + matches.length.toLocaleString() + ' matched days have screenshots.';
    const message = empty || context +
      (checking ? result.length ? coverageText + ' Checking for more…' : 'Loading archived screenshots…' : coverageText);
    if (coverage.textContent !== message) coverage.textContent = message;
    const key = result.map(({ day, image, label }) => [day.date, image.preview || image.url, label].join('|')).join('\n');
    if (key === signature) return;
    const selectedDate = charts[current]?.day.date;
    signature = key;
    charts = result;
    const selectedIndex = selectedDate ? charts.findIndex(item => item.day.date === selectedDate) : -1;
    if (selectedIndex >= 0) showDetail(selectedIndex);
    else {
      page = 0;
      showGrid();
    }
  }

  function refresh() {
    if (!panel.open || closing || scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; render(); });
  }
  topOnly.addEventListener('change', refresh);

  function motionEnabled() {
    return !reduced.matches && !document.body.classList.contains('motion-paused');
  }

  function prepareArchive() {
    previewsLoading ??= fetchPreviewArchive(market)
      .then(previews => { for (const [date, image] of previews) images.set(date, image); })
      .catch(() => { /* Fall back to the main chart archive when needed. */ })
      .finally(() => { previewsSettled = true; refresh(); });
  }

  function prepareOriginals() {
    originalsLoading ??= Promise.resolve().then(loadArchive)
      .then(archive => {
        for (const [date, image] of dayScreenshots(archive())) if (!images.has(date)) images.set(date, image);
      })
      .catch(() => { /* Keep any available previews. */ })
      .finally(() => { originalsSettled = true; refresh(); });
  }

  function openComparison(button, view) {
    if (panel.open || closing) return;
    trigger = button;
    avr = view;
    if (avr) signature = undefined;
    title.textContent = avr ? avrTitle : pathsTitle;
    topOnly.checked = false;
    const anchor = button.getBoundingClientRect();
    panel.showModal();
    button.setAttribute('aria-expanded', 'true');
    prepareArchive();
    render();
    const bounds = panel.getBoundingClientRect();
    panel.style.transformOrigin = `${anchor.left + anchor.width / 2 - bounds.left}px ${anchor.top + anchor.height / 2 - bounds.top}px`;
    frames = genieFrames(anchor, bounds);
    if (motionEnabled()) animation = panel.animate(frames, MOTION);
  }

  function closeComparison() {
    if (closing) return;
    closing = true;
    if (!motionEnabled()) { panel.close(); return; }
    if (animation?.playState === 'running') animation.reverse();
    else animation = panel.animate(frames, { ...MOTION, direction: 'reverse' });
    animation.onfinish = () => panel.close();
  }

  function bindButton(button, getView = () => null) {
    button.addEventListener('pointerdown', prepareArchive, { passive: true });
    button.addEventListener('click', () => openComparison(button, getView()));
  }
  bindButton(toggle);
  close.addEventListener('click', closeComparison);
  panel.addEventListener('close', () => {
    closing = false;
    animation = null;
    trigger.setAttribute('aria-expanded', 'false');
    if (current !== null) showGrid();
    const restoreFocus = trigger.getClientRects().length ? trigger : toggle;
    restoreFocus.focus({ preventScroll: true });
    trigger = null;
    avr = null;
  });
  panel.addEventListener('cancel', event => {
    event.preventDefault();
    if (current !== null && !closing) showGrid(current);
    else closeComparison();
  });
  panel.addEventListener('keydown', event => {
    if (closing || !['ArrowLeft', 'ArrowRight'].includes(event.key) || event.altKey || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    navigate(event.key === 'ArrowRight' ? 1 : -1);
  });
  grid.addEventListener('click', event => {
    const card = event.target.closest('[data-chart-index]');
    if (card && !closing) showDetail(Number(card.dataset.chartIndex));
  });
  back.addEventListener('click', () => { if (!closing) showGrid(current); });
  previous.addEventListener('click', () => { if (!closing) navigate(-1); });
  next.addEventListener('click', () => { if (!closing) navigate(1); });

  return {
    addAvrButton(before, cohort) {
      const button = comparisonButton(avrTitle);
      before.before(button);
      bindButton(button, () => avrView(market, cohort));
    },
    setSelection(value) {
      selection = value;
      refresh();
    },
  };
}
