<script lang="ts">
  import type { ContainerApp } from '$lib/container/state';
  import type { MeshStatus } from '$lib/container/mesh-status';
  import Section from '$lib/components/ui/Section.svelte';
  import StatTile from '$lib/components/ui/StatTile.svelte';
  import ArtifactRow from '$lib/components/ui/ArtifactRow.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import Field from '$lib/components/ui/Field.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import { crossAppEnabled } from '$lib/container/cross-app-config';

  type Flow = {
    provider: ContainerApp;
    intent: string;
    consumers: ContainerApp[];
  };

  interface Props {
    flows: Flow[];
    nearbyStatus: MeshStatus;
    nearbyJoinCodeInput: string;
    nearbyError: string;
    onRevoke: (consumerId: string, intent: string) => void;
    onCreateNearby: () => void;
    onJoinNearby: () => void;
    onLeaveNearby: () => void;
    onNearbyJoinCodeChange: (value: string) => void;
  }

  const {
    flows,
    nearbyStatus,
    nearbyJoinCodeInput,
    nearbyError,
    onRevoke,
    onCreateNearby,
    onJoinNearby,
    onLeaveNearby,
    onNearbyJoinCodeChange,
  }: Props = $props();
  const grantCount = $derived(flows.reduce((sum, flow) => sum + flow.consumers.length, 0));
</script>

{#if crossAppEnabled()}
<Section eyebrow="Access" index="01">
  {#snippet children()}
    <p class="section-title">Local signals apps can share with each other. Nothing subscribes until you allow it.</p>

    <div class="stat-grid">
      <StatTile label="Signals" value={String(flows.length)} accent="sage" />
      <StatTile label="Grants" value={String(grantCount)} accent="marigold" />
    </div>
  {/snippet}
</Section>
{/if}

<Section eyebrow="Nearby" index={crossAppEnabled() ? '02' : '01'}>
  {#snippet children()}
    <div class="nearby-card sg-glass sg-glass-1">
      <div class="nearby-copy">
        <p class="nearby-title">Nearby devices</p>
        {#if nearbyStatus.state === 'connected'}
          <p class="nearby-body">
            Session active. Join code <code class="code">{nearbyStatus.joinCode}</code> · {nearbyStatus.peerCount} device{nearbyStatus.peerCount === 1 ? '' : 's'} connected.
          </p>
        {:else if nearbyStatus.state === 'connecting'}
          <p class="nearby-body">Connecting to nearby devices…</p>
        {:else}
          <p class="nearby-body">Occasionally share with another device or someone on the same network.</p>
        {/if}
      </div>
      {#if nearbyStatus.state === 'connected'}
        <Button variant="danger" size="sm" onclick={onLeaveNearby}>Leave</Button>
      {:else}
        <div class="nearby-actions">
          <Button variant="primary" size="sm" onclick={onCreateNearby}>Start</Button>
          <Field label="Join code">
            {#snippet children()}
              <Input
                id="nearby-join-code"
                name="nearby-join-code"
                placeholder="Code"
                value={nearbyJoinCodeInput}
                oninput={(event: Event) => onNearbyJoinCodeChange((event.currentTarget as HTMLInputElement).value)}
                spellcheck={false}
                autocapitalize="characters"
                maxlength={32}
                style="width: 130px;"
              />
            {/snippet}
          </Field>
          <Button variant="secondary" size="sm" onclick={onJoinNearby}>Join</Button>
        </div>
      {/if}
      {#if nearbyError}
        <p class="nearby-error">{nearbyError}</p>
      {/if}
    </div>
  {/snippet}
</Section>

{#if crossAppEnabled()}
<Section eyebrow="Intent flows" index="03">
  {#snippet children()}
    {#if flows.length === 0}
      <EmptyState
	        title="No app intents yet."
	        body="Installed apps have not declared shared intents yet."
      />
    {:else}
      <div class="flow-list">
        {#each flows as flow (flow.provider.id + ':' + flow.intent)}
          <div class="flow-row sg-glass sg-glass-1">
            <div class="flow-meta">
              <ArtifactRow
                name={flow.provider.name}
                kind="neutral"
                placard={flow.intent}
              />
            </div>
            {#if flow.consumers.length === 0}
              <p class="flow-empty">No subscribers yet.</p>
            {:else}
              <div class="flow-consumers">
                {#each flow.consumers as consumer (consumer.id)}
                  <div class="consumer-row">
                    <span class="consumer-name">{consumer.name}</span>
                    <Button
                      variant="danger"
                      size="sm"
                      onclick={() => onRevoke(consumer.id, flow.intent)}
                      aria-label={`Revoke ${consumer.name}'s access to ${flow.intent}`}
                    >Revoke</Button>
                  </div>
                {/each}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  {/snippet}
</Section>
{/if}

<style>
  .section-title {
    margin: 0 0 var(--space-md);
    color: var(--text-secondary);
    line-height: 1.55;
  }

  .stat-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-sm);
  }

  .nearby-card {
    padding: var(--space-md);
    border-radius: var(--lumen-r-lg);
    display: grid;
    gap: var(--space-md);
    align-items: center;
  }

  .nearby-copy {
    display: grid;
    gap: 0.35rem;
  }

  .nearby-title {
    margin: 0;
    font-family: var(--lumen-serif);
    font-size: var(--text-subhead);
    color: var(--lumen-cream);
    font-weight: 300;
    letter-spacing: -0.015em;
  }

  .nearby-body {
    margin: 0;
    color: var(--lumen-tan);
    font-size: var(--text-small);
    line-height: 1.5;
  }

  .code {
    font-family: var(--lumen-mono);
    color: var(--lumen-cream);
  }

  .nearby-actions {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    flex-wrap: wrap;
  }

  .nearby-error {
    margin: 0;
    color: var(--lumen-rust);
    font-size: var(--text-small);
  }

  .flow-list {
    display: grid;
    gap: var(--space-md);
  }

  .flow-row {
    padding: var(--space-md);
    border-radius: var(--lumen-r-md);
    display: grid;
    gap: 0.6rem;
  }

  .flow-meta {
    min-width: 0;
  }

  .flow-empty {
    margin: 0;
    color: var(--lumen-faint);
    font-size: var(--text-small);
    padding-left: calc(44px + var(--space-md));
  }

  .flow-consumers {
    display: grid;
    gap: var(--space-xs);
    padding-left: calc(44px + var(--space-md));
  }

  .consumer-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: var(--space-sm);
    padding: var(--space-xs) var(--space-sm);
    border: 1px solid var(--lumen-rule);
    border-radius: var(--lumen-r-sm);
  }

  .consumer-name {
    font-size: var(--text-small);
    color: var(--lumen-tan);
  }

  @media (max-width: 640px) {
    .nearby-actions {
      display: grid;
    }

    .consumer-row {
      flex-direction: column;
      align-items: flex-start;
    }
  }
</style>
