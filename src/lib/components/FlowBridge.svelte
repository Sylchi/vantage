<script>
  import { onMount } from 'svelte';
  import { useSvelteFlow } from '@xyflow/svelte';
  import { app } from '../app.svelte.js';
  import { flowBridge } from '../bridge.js';

  // Mounted inside <SvelteFlow> so the viewport helpers are available.
  const flow = useSvelteFlow();

  onMount(() => {
    flowBridge.screenToFlowPosition = (pos) => flow.screenToFlowPosition(pos);
    flowBridge.fitView = (opts = {}) => flow.fitView({ padding: 0.16, duration: 260, maxZoom: 1, ...opts });
    flowBridge.zoomIn = () => flow.zoomIn({ duration: 160 });
    flowBridge.zoomOut = () => flow.zoomOut({ duration: 160 });
    flowBridge.centerOnNode = (id) => {
      const n = flow.getNode(id);
      if (n) flow.setCenter((n.position?.x ?? 0) + 136, (n.position?.y ?? 0) + 84, { zoom: 1, duration: 320 });
    };
    flowBridge.getCenter = () => {
      const el = document.querySelector('.canvas-wrap');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return flow.screenToFlowPosition({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
    };
  });

  // Re-fit the canvas whenever a new graph is adopted (boot, connect, reload).
  $effect(() => {
    const epoch = app.graphEpoch;
    if (!epoch) return;
    const t = setTimeout(() => {
      try {
        flow.fitView({ padding: 0.16, maxZoom: 1 });
      } catch {
        /* flow not measured yet */
      }
    }, 90);
    return () => clearTimeout(t);
  });
</script>
