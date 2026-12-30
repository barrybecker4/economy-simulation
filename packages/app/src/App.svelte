<script lang="ts">
  import { onMount } from 'svelte';
  import { listSliders, type Slider } from '../../core/src/config/registry.js';
  import Chart from './chart/Chart.svelte';
  import { moneyUnit, type DollarBasis } from './chart/money-display.js';
  import { chartViews, type ChartView } from './chart/view.js';
  import {
    advanceComparePinFromShown,
    comparisonBaselineResult,
    canPinBaseline,
    canPromoteBaseline,
    clearBaseline,
    comparisonBundle,
    comparisonDiffs,
    editCategory,
    editRegime,
    editSlider,
    editWorld,
    IDLE_STATUS,
    isPinned,
    noteFailure,
    notePosted,
    noteResult,
    openComparisonSession,
    pinBaseline,
    prepareRun,
    promoteBaseline,
    replaceSide,
    resetDiffToBaseline,
    resetToDefaults,
    setSeed,
    setSeeds,
    setTicks,
    settingsDifferFromShown,
  } from './session/compare.js';
  import { monthCensus } from './session/census.js';
  import { monthFlows } from './session/flows.js';
  import { presentLessonCharts } from './session/lesson-views.js';
  import {
    applyLessonLever,
    deficitLessonSide,
    lessonById,
    lessonRunMatchesBaseline,
    matchingLessonChoice,
    readDeficitAssumptions,
    type Lesson,
    type LessonLeverContext,
  } from './session/lessons.js';
  import { predictionOutcome } from './session/prediction.js';
  import { matchingCategories, matchingWorld } from './session/presets.js';
  import { defaultPage, pageSearch, parsePageState } from './session/query.js';
  import { activityLabel, readyLabel, runRequest } from './session/run.js';
  import { lessonSnapshot } from './session/snapshot.js';
  import {
    changedSliders,
    parameterSliders,
    resolvedSliders,
    presentedSliderValue,
  } from './session/sliders.js';
  import { nextStep, runIsPrimary } from './session/guide.js';
  import Compare from './ui/Compare.svelte';
  import Controls from './ui/Controls.svelte';
  import Guide from './ui/Guide.svelte';
  import Ledger from './ui/Ledger.svelte';
  import LessonPanel from './ui/LessonPanel.svelte';
  import LessonsMenu from './ui/LessonsMenu.svelte';
  import Month from './ui/Month.svelte';
  import Parameters from './ui/Parameters.svelte';
  import Snapshot from './ui/Snapshot.svelte';
  import { tickBudget } from './worker/budget.js';
  import {
    formatWorkerError,
    percentComplete,
    type RunSuccess,
    type WorkerMessage,
  } from './worker/protocol.js';

  const FIRST_CHART_GROUP = 'Welfare';
  const SOURCE_REPO_URL = 'https://github.com/barrybecker4/economy-simulation/';
  const sliders = listSliders();
  const parameters = parameterSliders(sliders);
  const initial = parsePageState(location.search, defaultPage());
  const activeLesson: Lesson | null = initial.lesson === null ? null : lessonById(initial.lesson);

  let session = $state(openComparisonSession(initial));
  let status = $state(IDLE_STATUS);
  let busy = $state(false);
  let progressCompleted = $state(0);
  let progressTotal = $state(0);
  let monthIndex = $state(0);
  let showHistory = $state(false);
  let dollarBasis = $state<DollarBasis>(activeLesson === null ? 'nominal' : 'real');
  let guessId = $state<string | null>(null);
  /** After refreshing the deficit baseline, run this scenario choice again. */
  let deficitScenarioAfterBaseline = $state<string | null>(null);
  let resultsEl: HTMLElement | undefined = $state();
  let openChartGroups = $state<Record<string, boolean>>(
    activeLesson === null ? { [FIRST_CHART_GROUP]: true } : { Lesson: true },
  );
  /** Shared chart origin so history lines and axis labels use the same calendar. */
  const chartOrigin = new Date();

  const result = $derived(session.result);
  const bundle = $derived(comparisonBundle(session));
  const progressPercent = $derived(percentComplete(progressCompleted, progressTotal));
  const changed = $derived(changedSliders(sliders, session.regime, session.overrides));
  const dollarBasisDisabled = $derived(
    moneyUnit(session.regime) === 'satoshis' &&
      (bundle.baseline === null || moneyUnit(bundle.baseline.regime) === 'satoshis'),
  );
  const rawViews = $derived(
    bundle.variant === null
      ? []
      : chartViews(
          bundle.variant.result,
          bundle.variant.regime,
          bundle.baseline === null
            ? null
            : {
                result: bundle.baseline.result,
                regime: bundle.baseline.regime,
                transitionLength: bundle.baseline.transitionLength,
              },
          bundle.variant.transitionLength,
          {
            showHistory: activeLesson === null && showHistory,
            origin: chartOrigin,
            dollarBasis,
          },
        ),
  );
  const views = $derived(
    activeLesson === null ? rawViews : presentLessonCharts(rawViews, activeLesson),
  );
  const outcomeViews = $derived(views.filter((view) => view.group !== 'This month'));
  const monthViews = $derived(
    activeLesson === null ? views.filter((view) => view.group === 'This month') : [],
  );
  const outcomeGroups = $derived(groupedChartViews(outcomeViews));
  const categories = $derived(matchingCategories(session.overrides));
  const world = $derived(matchingWorld(session.regime, session.overrides));
  const lessonChoice = $derived(
    activeLesson === null
      ? null
      : matchingLessonChoice(activeLesson, session.regime, session.overrides),
  );
  const flows = $derived(
    activeLesson !== null || bundle.variant === null
      ? null
      : monthFlows(bundle.variant.result, bundle.variant.regime, monthIndex, dollarBasis),
  );
  const baselineFlows = $derived(
    activeLesson !== null || bundle.baseline === null
      ? null
      : monthFlows(bundle.baseline.result, bundle.baseline.regime, monthIndex, dollarBasis),
  );
  const census = $derived(
    activeLesson !== null || bundle.variant === null
      ? null
      : monthCensus(
          bundle.variant.result,
          monthIndex,
          bundle.variant,
          bundle.variant.regime,
          dollarBasis,
        ),
  );
  const baselineCensus = $derived(
    activeLesson !== null || bundle.baseline === null
      ? null
      : monthCensus(
          bundle.baseline.result,
          monthIndex,
          bundle.baseline,
          bundle.baseline.regime,
          dollarBasis,
        ),
  );
  const visibleChartGroups = $derived(
    flows && census
      ? [...outcomeGroups.map((block) => block.group), 'This month']
      : outcomeGroups.map((block) => block.group),
  );
  const allChartsOpen = $derived(
    visibleChartGroups.length > 0 && visibleChartGroups.every((group) => isChartGroupOpen(group)),
  );
  const diffs = $derived(comparisonDiffs(session, sliders));
  const canPin = $derived(canPinBaseline(session));
  const canPromote = $derived(canPromoteBaseline(session));
  const pinned = $derived(isPinned(session));
  const lessonNeedsGuess = $derived(
    activeLesson !== null &&
      pinned &&
      settingsDifferFromShown(session) &&
      guessId === null,
  );
  const lessonAwaitingScenario = $derived(
    activeLesson !== null &&
      activeLesson.control.kind !== 'none' &&
      pinned &&
      result !== null &&
      session.pin !== null &&
      session.pin.result === result,
  );
  const snapshot = $derived(
    activeLesson === null || result === null ? null : lessonSnapshot(result, activeLesson),
  );
  const feedback = $derived(lessonFeedback());
  const hint = $derived(lessonHint());
  const primaryRun = $derived(activeLesson === null ? runIsPrimary(session) : true);

  const worker = new Worker(new URL('./worker/worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = onWorkerMessage;
  worker.onerror = (event) => {
    fail(presentable(event.message));
  };
  worker.onmessageerror = () => {
    fail('could not read the worker reply.');
  };

  onMount(() => {
    if (activeLesson !== null && session.result === null) {
      run();
    }
  });

  function onWorkerMessage(event: MessageEvent<WorkerMessage>): void {
    const message = event.data;
    if (message.kind === 'progress') {
      progressCompleted = message.completed;
      progressTotal = message.total;
      return;
    }
    if (message.kind === 'error') {
      fail(message.message);
      return;
    }
    showResult(message);
  }

  function showResult(message: RunSuccess): void {
    busy = false;
    session = noteResult(session, message);
    monthIndex = Math.max(0, message.ticks.length - 1);
    if (
      activeLesson !== null &&
      session.pin === null &&
      canPinBaseline(session) &&
      lessonRunMatchesBaseline(activeLesson, session.shownRegime, session.shownOverrides)
    ) {
      applyUpdate(pinBaseline(session, sliders));
    }
    if (deficitScenarioAfterBaseline !== null && activeLesson?.id === 'deficit') {
      const choice = deficitScenarioAfterBaseline;
      deficitScenarioAfterBaseline = null;
      applyUpdate(pinBaseline(session, sliders));
      const assumptions = readDeficitAssumptions(session.overrides);
      session = replaceSide(session, applyLessonLever(activeLesson, choice, assumptions));
      run();
      return;
    }
    status = readyLabel();
    syncUrl();
    queueMicrotask(() => {
      if (resultsEl === undefined) {
        return;
      }
      resultsEl.scrollTop = 0;
      resultsEl.scrollIntoView({ block: 'nearest' });
    });
  }

  function syncUrl(): void {
    const search = pageSearch({
      seed: session.seed,
      ticks: session.ticks,
      seeds: session.seeds,
      regime: session.regime,
      overrides: session.overrides,
      lesson: activeLesson?.id ?? null,
    });
    history.replaceState(null, '', `?${search}`);
  }

  function fail(message: string): void {
    busy = false;
    session = noteFailure(session);
    status = `The run failed: ${message}`;
    console.error('[sim]', message);
  }

  function presentable(message: string): string {
    const trimmed = message.trim();
    if (trimmed.length === 0) {
      return 'worker error';
    }
    return trimmed;
  }

  function applyUpdate(update: { session: typeof session; status?: string }): void {
    session = update.session;
    if (update.status !== undefined) {
      status = update.status;
    }
  }

  function run(): void {
    if (busy || lessonNeedsGuess) {
      return;
    }
    const prepared = prepareRun(session, sliders);
    if (prepared.blocked) {
      return;
    }
    session = prepared.session;
    let request;
    try {
      request = runRequest(
        session.seed,
        session.ticks,
        session.seeds,
        resolvedSliders(sliders, session.regime, session.overrides),
      );
    } catch (err) {
      fail(formatWorkerError(err));
      return;
    }
    session = notePosted(session);
    progressCompleted = 0;
    progressTotal = tickBudget(request);
    busy = true;
    status = activityLabel(session.seeds);
    worker.postMessage(request);
  }

  function onKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || (!event.metaKey && !event.ctrlKey)) {
      return;
    }
    event.preventDefault();
    run();
  }

  function deficitAssumptions(): LessonLeverContext | undefined {
    if (activeLesson?.id !== 'deficit') {
      return undefined;
    }
    return readDeficitAssumptions(session.overrides);
  }

  function onDeficitAssumption(kind: 'demand' | 'prices', on: boolean): void {
    if (activeLesson?.id !== 'deficit' || busy) {
      return;
    }
    const current = readDeficitAssumptions(session.overrides);
    const assumptions: LessonLeverContext = {
      addsDemand: kind === 'demand' ? on : current.addsDemand,
      pricesFollowDemand: kind === 'prices' ? on : current.pricesFollowDemand,
    };
    const choice =
      matchingLessonChoice(activeLesson, session.regime, session.overrides) ??
      activeLesson.control.baselineId;
    const scenarioActive = choice !== activeLesson.control.baselineId;
    const baselineSide = deficitLessonSide('balanced', assumptions.addsDemand, assumptions.pricesFollowDemand);
    if (session.pin !== null) {
      session = {
        ...session,
        pin: {
          ...session.pin,
          regime: baselineSide.regime,
          overrides: { ...baselineSide.overrides },
        },
      };
      deficitScenarioAfterBaseline = scenarioActive ? choice : null;
      session = replaceSide(session, baselineSide);
      run();
      return;
    }
    session = replaceSide(session, applyLessonLever(activeLesson, choice, assumptions));
    run();
  }

  function onLessonChoice(id: string): void {
    if (activeLesson === null || guessId === null) {
      return;
    }
    const side = applyLessonLever(activeLesson, id, deficitAssumptions());
    session = replaceSide(session, side);
    syncUrl();
    if (id === activeLesson.control.baselineId) {
      if (
        session.pin !== null &&
        lessonRunMatchesBaseline(activeLesson, session.pin.regime, session.pin.overrides)
      ) {
        session = {
          ...session,
          comparePin: session.pin,
          result: session.pin.result,
          shownSeed: session.pin.seed,
          shownTicks: session.pin.ticks,
          shownSeeds: 1,
          shownRegime: session.pin.regime,
          shownOverrides: { ...session.pin.overrides },
        };
        return;
      }
      session = { ...session, pin: null, comparePin: null };
      run();
      return;
    }
    if (
      activeLesson.control.kind === 'category' &&
      session.pin !== null &&
      session.result !== null &&
      !lessonRunMatchesBaseline(activeLesson, session.shownRegime, session.shownOverrides)
    ) {
      session = advanceComparePinFromShown(session);
    }
    run();
  }

  function onLessonGuess(id: string): void {
    guessId = id;
  }

  function lessonFeedback(): ReturnType<typeof predictionOutcome> | null {
    if (activeLesson === null || result === null || guessId === null) {
      return null;
    }
    if (activeLesson.control.kind === 'none') {
      return predictionOutcome(activeLesson, guessId, null, result);
    }
    if (session.pin === null) {
      return null;
    }
    const comparisonBaseline = comparisonBaselineResult(session);
    if (comparisonBaseline === null || comparisonBaseline === result) {
      if (busy) {
        return { matched: null, message: 'Running your scenario…' };
      }
      if (!settingsDifferFromShown(session)) {
        return {
          matched: null,
          message: 'Try a change below the guess. It runs as soon as you pick one.',
        };
      }
      return { matched: null, message: 'Running your scenario…' };
    }
    return predictionOutcome(activeLesson, guessId, comparisonBaseline, result);
  }

  function lessonHint(): string {
    if (activeLesson === null) {
      return nextStep(session);
    }
    if (!pinned) {
      return 'The baseline is running. Charts appear when it finishes.';
    }
    if (activeLesson.control.kind === 'none') {
      return guessId === null
        ? 'Pick a guess, then read the snapshot and charts.'
        : 'Read the snapshot and charts to see if your guess matched.';
    }
    if (guessId === null) {
      return 'Read the charts, then pick a guess. After that you can try a change.';
    }
    if (lessonAwaitingScenario && !settingsDifferFromShown(session)) {
      return 'Try a change. The scenario runs automatically.';
    }
    if (busy || lessonAwaitingScenario) {
      return 'Running your scenario…';
    }
    return 'Try another change, or go back to the baseline.';
  }

  function commitPin(): void {
    applyUpdate(pinBaseline(session, sliders));
  }

  function commitClear(): void {
    applyUpdate(clearBaseline(session));
  }

  function commitPromote(): void {
    applyUpdate(promoteBaseline(session, sliders));
  }

  function commitReset(): void {
    applyUpdate(resetToDefaults());
    monthIndex = 0;
    guessId = null;
    history.replaceState(null, '', `?${pageSearch(defaultPage())}`);
  }

  function resetDiff(id: string): void {
    session = resetDiffToBaseline(session, id);
  }

  function applyCategoryChoice(categoryId: string, optionId: string): void {
    session = editCategory(session, categoryId, optionId);
  }

  function applyWorldChoice(worldId: string): void {
    session = editWorld(session, worldId);
  }

  function onRegime(value: string): void {
    session = editRegime(session, value);
  }

  function onSlider(slider: Slider, raw: string): void {
    session = editSlider(session, slider, raw);
  }

  function valueOf(slider: Slider): number | string {
    return presentedSliderValue(slider, session.regime, session.overrides);
  }

  function isChartGroupOpen(group: string): boolean {
    return openChartGroups[group] === true;
  }

  function onChartGroupToggle(group: string, event: Event): void {
    const next = (event.currentTarget as HTMLDetailsElement).open;
    if (openChartGroups[group] === next) {
      return;
    }
    openChartGroups = { ...openChartGroups, [group]: next };
  }

  function setAllChartGroups(open: boolean): void {
    const next: Record<string, boolean> = { ...openChartGroups };
    for (const group of visibleChartGroups) {
      next[group] = open;
    }
    openChartGroups = next;
  }

  function groupedChartViews(list: readonly ChartView[]): { group: string; charts: ChartView[] }[] {
    const groups: { group: string; charts: ChartView[] }[] = [];
    for (const chart of list) {
      const last = groups[groups.length - 1];
      if (last !== undefined && last.group === chart.group) {
        last.charts.push(chart);
      } else {
        groups.push({ group: chart.group, charts: [chart] });
      }
    }
    return groups;
  }
</script>

<svelte:window onkeydown={onKeydown} />

<main aria-busy={busy}>
  <header class="bar">
    <div class="title-row">
      <h1>{activeLesson === null ? 'Economy simulation' : 'Money Systems Lab'}</h1>
      {#if activeLesson === null}
        <Guide />
        <LessonsMenu />
      {/if}
      <a class="source-link" href={SOURCE_REPO_URL} target="_blank" rel="noopener noreferrer">
        Source code
      </a>
    </div>
    <Controls
      bind:seed={() => session.seed, (seed) => (session = setSeed(session, seed))}
      bind:ticks={() => session.ticks, (ticks) => (session = setTicks(session, ticks))}
      bind:seeds={() => session.seeds, (seeds) => (session = setSeeds(session, seeds))}
      bind:showHistory
      bind:dollarBasis
      {dollarBasisDisabled}
      {busy}
      runPrimary={primaryRun}
      runDisabled={lessonNeedsGuess}
      classroom={activeLesson !== null}
      {pinned}
      {canPin}
      {canPromote}
      onRun={run}
      onPin={commitPin}
      onClear={commitClear}
      onPromote={commitPromote}
      onReset={commitReset}
    />
    <p class="status">{status}</p>
    {#if busy}
      <div class="progress">
        <progress max={progressTotal} value={progressCompleted} aria-label="Simulation progress"></progress>
        <span>{progressPercent}%</span>
      </div>
    {/if}
    <p class="next" aria-live="polite">{hint}</p>
  </header>

  <div class="workspace">
    <aside class="editor">
      {#if activeLesson !== null}
        <LessonPanel
          lesson={activeLesson}
          choiceId={lessonChoice}
          {guessId}
          {busy}
          deficitAssumptions={activeLesson.id === 'deficit'
            ? readDeficitAssumptions(session.overrides)
            : null}
          onChoice={onLessonChoice}
          onGuess={onLessonGuess}
          onDeficitAssumption={onDeficitAssumption}
        />
      {:else}
        <Parameters
          {parameters}
          regime={session.regime}
          {world}
          {categories}
          {pinned}
          value={valueOf}
          onWorld={applyWorldChoice}
          onRegime={onRegime}
          onCategory={applyCategoryChoice}
          onSlider={onSlider}
        />
        <Ledger sliders={changed} value={valueOf} />
      {/if}
    </aside>

    <section class="results" bind:this={resultsEl} aria-label="Results">
      {#if pinned && activeLesson === null}
        <Compare {diffs} onReset={resetDiff} />
      {/if}

      {#if result}
        {#if snapshot}
          <Snapshot card={snapshot} {feedback} />
        {/if}
        {#if activeLesson === null}
          <div class="chart-tools">
            <button type="button" onclick={() => setAllChartGroups(!allChartsOpen)}>
              {allChartsOpen ? 'Collapse all' : 'Expand all'}
            </button>
          </div>
        {/if}
        {#each outcomeGroups as block (block.group)}
          <details
            class="chart-group"
            open={isChartGroupOpen(block.group)}
            ontoggle={(event) => onChartGroupToggle(block.group, event)}
          >
            <summary>{block.group}</summary>
            {#if isChartGroupOpen(block.group)}
              {#each block.charts as chart (chart.key)}
                {#if chart.note}
                  <p class="hint">{chart.note}</p>
                {/if}
                <Chart
                  chartKey={chart.key}
                  title={chart.title}
                  unit={chart.unit}
                  description={chart.description}
                  ticks={chart.ticks}
                  lines={chart.lines}
                  marks={chart.marks}
                  origin={chartOrigin}
                  caption={chart.caption ?? ''}
                  logToggle={chart.logToggle === true && activeLesson === null}
                  yMinFraction={chart.yMinFraction ?? 0}
                />
              {/each}
            {/if}
          </details>
        {/each}

        {#if flows && census}
          <details
            class="chart-group"
            open={isChartGroupOpen('This month')}
            ontoggle={(event) => onChartGroupToggle('This month', event)}
          >
            <summary>This month</summary>
            {#if isChartGroupOpen('This month')}
              {#each monthViews as chart (chart.key)}
                {#if chart.note}
                  <p class="hint">{chart.note}</p>
                {/if}
                <Chart
                  chartKey={chart.key}
                  title={chart.title}
                  unit={chart.unit}
                  description={chart.description}
                  ticks={chart.ticks}
                  lines={chart.lines}
                  marks={chart.marks}
                  origin={chartOrigin}
                  caption={chart.caption ?? ''}
                  logToggle={chart.logToggle === true}
                />
              {/each}
              <Month
                bind:monthIndex
                ticks={result.ticks}
                {flows}
                {baselineFlows}
                {census}
                {baselineCensus}
              />
            {/if}
          </details>
        {/if}
      {:else}
        <p class="empty">
          {activeLesson === null
            ? 'Press Run to see charts of prices, jobs, and welfare.'
            : 'The baseline run is starting…'}
        </p>
      {/if}
    </section>
  </div>
</main>

<style>
  :global(html),
  :global(body),
  :global(#app) {
    height: 100%;
  }
  :global(body) {
    background: #f7f4ef;
    color: #1c1917;
    margin: 0;
    overflow: hidden;
  }
  :global(#app) {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  main {
    display: flex;
    flex: 1;
    flex-direction: column;
    font-family: Georgia, serif;
    margin: 0 auto;
    max-width: 1400px;
    min-height: 0;
    overflow: hidden;
    padding: 0 1rem 1rem;
    width: 100%;
  }
  .bar {
    background: #f7f4ef;
    border-bottom: 1px solid #d6d3d1;
    flex-shrink: 0;
    padding: 1rem 0 0.85rem;
    position: sticky;
    top: 0;
    z-index: 10;
  }
  .title-row {
    align-items: baseline;
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem 1.25rem;
    margin: 0 0 0.75rem;
  }
  h1 {
    font-size: 1.75rem;
    font-weight: 600;
    margin: 0;
  }
  .source-link {
    color: inherit;
    font-size: 1rem;
    text-decoration: none;
  }
  .source-link:hover,
  .source-link:focus-visible {
    text-decoration: underline;
  }
  .status {
    margin: 0.55rem 0 0;
  }
  .next {
    color: #44403c;
    font-size: 0.95rem;
    line-height: 1.45;
    margin: 0.45rem 0 0;
  }
  .progress {
    align-items: center;
    display: grid;
    gap: 0.75rem;
    grid-template-columns: 1fr auto;
    margin: 0.35rem 0 0;
  }
  .progress progress {
    accent-color: #1c1917;
    height: 0.75rem;
    width: 100%;
  }
  .progress span {
    font-variant-numeric: tabular-nums;
    min-width: 3.5ch;
    text-align: right;
  }
  .workspace {
    display: grid;
    flex: 1;
    gap: 1.5rem;
    grid-template-columns: minmax(17rem, 24rem) minmax(0, 1fr);
    min-height: 0;
    padding-top: 1rem;
  }
  .editor,
  .results {
    min-height: 0;
    overflow: auto;
  }
  .results {
    scroll-margin-top: 1rem;
  }
  .empty {
    color: #57534e;
    margin: 0.25rem 0 0;
  }
  .chart-tools {
    background: #f7f4ef;
    display: flex;
    justify-content: flex-end;
    margin: 0 0 0.35rem;
    padding: 0.15rem 0 0.35rem;
    position: sticky;
    top: 0;
    z-index: 5;
  }
  .chart-tools button {
    background: transparent;
    border: 1px solid #a8a29e;
    color: inherit;
    font: inherit;
    padding: 0.4rem 0.8rem;
  }
  .chart-group {
    border-bottom: 1px solid #ddd;
    margin: 0 0 0.35rem;
    padding: 0 0 0.35rem;
  }
  .chart-group summary {
    cursor: pointer;
    font-size: 1.2rem;
    font-weight: 600;
    list-style: none;
    padding: 0.55rem 0;
  }
  .chart-group summary::-webkit-details-marker {
    display: none;
  }
  .chart-group summary::before {
    color: #78716c;
    content: '▸';
    display: inline-block;
    font-family: ui-sans-serif, system-ui, sans-serif;
    font-size: 0.85rem;
    margin-right: 0.4rem;
    width: 0.9rem;
  }
  .chart-group[open] summary::before {
    content: '▾';
  }
  .hint {
    color: #57534e;
    font-size: 0.95rem;
    line-height: 1.45;
    margin: 0 0 0.4rem;
  }
  @media (max-width: 899px) {
    :global(html),
    :global(body),
    :global(#app) {
      height: auto;
    }
    :global(body) {
      overflow: auto;
    }
    main {
      flex: none;
      min-height: 100vh;
      overflow: visible;
    }
    .workspace {
      display: block;
      overflow: visible;
    }
    .editor,
    .results {
      overflow: visible;
    }
    .results {
      margin-top: 1.5rem;
      scroll-margin-top: 6rem;
    }
  }
</style>
