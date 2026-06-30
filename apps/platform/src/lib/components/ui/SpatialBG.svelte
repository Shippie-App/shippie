<script lang="ts">
  import type { Snippet } from 'svelte';

  type Register = 'primary' | 'functional' | 'data';

  interface Props {
    /** Lumen register. primary = full warm lamp (.lumen-canvas).
     *  functional/data = flat admin surface (.lumen-canvas .lumen-canvas--flat).
     *  When set, overrides deprecated vignette/flat props. */
    register?: Register;
    /** @deprecated Use register="primary" instead. */
    vignette?: boolean;
    /** @deprecated Use register="functional" or register="data" instead. */
    flat?: boolean;
    class?: string;
    children?: Snippet;
  }

  let { register, vignette = true, flat = false, class: className = '', children }: Props = $props();

  // Resolve effective register: explicit prop wins; flat=true → functional alias.
  const effectiveRegister = $derived<Register | undefined>(
    register ?? (flat ? 'functional' : undefined)
  );

  const classes = $derived(() => {
    const parts: string[] = ['spatial-bg'];

    if (effectiveRegister === 'primary') {
      parts.push('lumen-canvas');
    } else if (effectiveRegister === 'functional' || effectiveRegister === 'data') {
      parts.push('lumen-canvas', 'lumen-canvas--flat');
    } else {
      // Legacy path: no register prop, flat=false — honour vignette as before.
      if (vignette) parts.push('sg-spatial-bg');
    }

    if (className) parts.push(className);
    return parts.join(' ');
  });
</script>

<div class={classes()}>
  {@render children?.()}
</div>

<style>
  .spatial-bg {
    width: 100%;
    min-width: 0;
    max-width: 100%;
    min-height: 100%;
    overflow-x: clip;
    background: var(--sg-canvas);
  }
</style>
