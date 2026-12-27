<script>
  import { sunPosition } from '../solar.js';

  let { sunrise = null, sunset = null, riseLabel = '', setLabel = '', dayLengthSec = null, isDay = null } = $props();

  let now = $state(Date.now());
  $effect(() => {
    const t = setInterval(() => (now = Date.now()), 30000);
    return () => clearInterval(t);
  });

  const pos = $derived(sunPosition(sunrise, sunset, now));
  const hasArc = $derived(pos.fraction !== null);
  const up = $derived(hasArc ? pos.up : !!isDay);
  const phase = $derived(pos.phase);
  // Sun travels along a half-ellipse from the left horizon to the right horizon.
  const sunX = $derived(160 - 142 * Math.cos(Math.PI * phase));
  const sunY = $derived(98 - 82 * Math.sin(Math.PI * phase));

  const remaining = $derived.by(() => {
    if (!hasArc) return '';
    const rise = Date.parse(sunrise);
    const set = Date.parse(sunset);
    if (!Number.isFinite(rise) || !Number.isFinite(set)) return '';
    const mins = Math.abs(Math.round(((pos.up ? set - now : rise - now) / 1000 / 60)));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${h}h ${String(m).padStart(2, '0')}m`;
  });
</script>

<div class="sunarc" aria-label="Sun path across the day">
  <svg viewBox="0 0 320 128" role="img" aria-hidden="true">
    <defs>
      <linearGradient id="sunarc-stroke" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#fb923c" />
        <stop offset="50%" stop-color="#fbbf24" />
        <stop offset="100%" stop-color="#fb7185" />
      </linearGradient>
      <radialGradient id="sunarc-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#fbbf24" stop-opacity="0.55" />
        <stop offset="100%" stop-color="#fbbf24" stop-opacity="0" />
      </radialGradient>
    </defs>

    <!-- base track -->
    <path d="M 18 98 A 142 82 0 0 1 302 98" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="2" stroke-dasharray="2 6" stroke-linecap="round" />
    <line x1="4" y1="98" x2="316" y2="98" stroke="rgba(148,163,184,0.25)" stroke-width="1" />

    {#if hasArc}
      <!-- travelled part of the day -->
      <path
        d="M 18 98 A 142 82 0 0 1 302 98"
        fill="none"
        stroke="url(#sunarc-stroke)"
        stroke-width="2.6"
        stroke-linecap="round"
        pathLength="100"
        stroke-dasharray={`${Math.max(0.001, phase * 100)} 100`}
      />
      {#if pos.up}
        <circle cx={sunX} cy={sunY} r="20" fill="url(#sunarc-glow)" />
        <circle cx={sunX} cy={sunY} r="6.5" fill="#fbbf24" stroke="#fff7ed" stroke-width="1.5" />
      {:else}
        <circle cx={phase <= 0 ? 18 : 302} cy="98" r="4.5" fill="#94a3b8" />
      {/if}
    {:else if isDay !== null}
      <circle cx="160" cy="42" r="16" fill="url(#sunarc-glow)" opacity={isDay ? 1 : 0.3} />
      <circle cx="160" cy="42" r="6.5" fill={isDay ? '#fbbf24' : '#94a3b8'} stroke="#fff7ed" stroke-opacity={isDay ? 1 : 0.3} stroke-width="1.5" />
    {/if}

    <text x="18" y="118" text-anchor="middle" class="sunarc-label">{riseLabel || '—'}</text>
    <text x="302" y="118" text-anchor="middle" class="sunarc-label">{setLabel || '—'}</text>
  </svg>
  <div class="sunarc-caption">
    {#if hasArc}
      <span class="sunarc-state" class:up={pos.up}>
        {pos.up ? `☀ ${remaining} of daylight left` : phase <= 0 ? `☾ Night — sunrise in ${remaining}` : '☾ Sun has set'}
      </span>
      {#if dayLengthSec}
        <span class="sunarc-daylen">daylight {Math.floor(dayLengthSec / 3600)}h {Math.round((dayLengthSec % 3600) / 60)}m</span>
      {/if}
    {:else}
      <span class="sunarc-state">{isDay === false ? '☾ Night' : '☀ Daytime'}</span>
    {/if}
  </div>
</div>
