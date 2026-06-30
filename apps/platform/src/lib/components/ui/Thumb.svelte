<script lang="ts">
  interface Props {
    kind?: 'sunset' | 'hills' | 'silentlake' | 'dune' | 'botanic' | 'plum' | 'mono' | 'paper';
    label?: string;
  }

  let { kind = 'sunset', label = '' }: Props = $props();
</script>

<div class="thumb thumb-{kind}" aria-label={label || undefined}></div>

<style>
  .thumb {
    position: relative;
    overflow: hidden;
    min-height: 100%;
    border-radius: var(--sg-r-md);
    border: 1px solid rgba(237, 228, 211, 0.08);
  }
  .thumb-sunset {
    background:
      radial-gradient(60% 80% at 50% 88%, #E8603C 0%, #B8431F 22%, transparent 55%),
      linear-gradient(180deg, #2B1C2E 0%, #3E2A24 45%, #6B3B22 72%, #1A1410 100%);
  }
  .thumb-hills {
    background:
      linear-gradient(180deg, #3A4D35, #2A3826 50%, #161D14),
      radial-gradient(50% 40% at 70% 30%, rgba(168, 196, 145, 0.3), transparent 60%);
  }
  .thumb-silentlake {
    background:
      linear-gradient(180deg, #1E2A33, #24333B 40%, #11181C),
      radial-gradient(40% 30% at 50% 24%, rgba(237, 228, 211, 0.18), transparent 65%);
  }
  .thumb-dune {
    background:
      linear-gradient(180deg, #4A3520, #6B4A28 50%, #2A1D11),
      radial-gradient(50% 50% at 30% 30%, rgba(232, 197, 71, 0.25), transparent 60%);
  }
  .thumb-botanic {
    background:
      linear-gradient(160deg, #2F3D2A, #1C2618),
      radial-gradient(40% 50% at 65% 40%, rgba(168, 196, 145, 0.35), transparent 60%);
  }
  .thumb-plum {
    background:
      linear-gradient(180deg, #2E2030, #45283F 55%, #160F18),
      radial-gradient(45% 40% at 50% 78%, rgba(232, 96, 60, 0.35), transparent 60%);
  }
  .thumb-mono {
    background: linear-gradient(165deg, #2A2520, #14120F);
  }
  .thumb-paper {
    background: linear-gradient(165deg, #ECE3D2, #D8C9AE);
    border-color: rgba(44, 31, 20, 0.12);
  }
</style>
