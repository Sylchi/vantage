// Non-reactive bridge that lets components outside <SvelteFlow> call viewport APIs.
// FlowBridge.svelte fills this in once it is mounted inside the flow context.
export const flowBridge = {
  screenToFlowPosition: null,
  getCenter: null,
  fitView: null,
  centerOnNode: null,
  zoomIn: null,
  zoomOut: null,
};
