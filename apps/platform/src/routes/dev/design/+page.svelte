<!--
  /dev/design — Lumen Design System Reference Route
  Source of truth and QA surface for every Lumen primitive.
  Admin-gated by /dev layout. SSR disabled (see +page.ts).

  Sections:
    01 · Type ramp
    02 · Color & State
    03 · Material — Glass levels + Thumb kinds
    04 · Actions — Button variants + IconBtn
    05 · Chips & StatusDot
    06 · Object — ArtifactRow + ArtifactCard
    07 · Forms — Field + Input + Textarea + Select + Toggle
    08 · Structure — PageHeader + Section + Disclosure + Segmented + EmptyState
    09 · Data — StatTile + Sparkline
    10 · Navigation — FloatingDock (active states)

  Three register mini-compositions:
    Register A · Primary   — Dock-like artifact scene    (blend1 mirror)
    Register B · Functional — Settings form              (blend2 mirror)
    Register C · Data       — Admin stat grid            (blend3 mirror)
-->
<script lang="ts">
  import SpatialBG from '$lib/components/ui/SpatialBG.svelte';
  import PageHeader from '$lib/components/ui/PageHeader.svelte';
  import Section from '$lib/components/ui/Section.svelte';
  import Glass from '$lib/components/ui/Glass.svelte';
  import Thumb from '$lib/components/ui/Thumb.svelte';
  import Button from '$lib/components/ui/Button.svelte';
  import IconBtn from '$lib/components/ui/IconBtn.svelte';
  import SIcon from '$lib/components/ui/SIcon.svelte';
  import Chip from '$lib/components/ui/Chip.svelte';
  import StatusDot from '$lib/components/ui/StatusDot.svelte';
  import ArtifactRow from '$lib/components/ui/ArtifactRow.svelte';
  import ArtifactCard from '$lib/components/ui/ArtifactCard.svelte';
  import Field from '$lib/components/ui/Field.svelte';
  import Input from '$lib/components/ui/Input.svelte';
  import Textarea from '$lib/components/ui/Textarea.svelte';
  import Select from '$lib/components/ui/Select.svelte';
  import Toggle from '$lib/components/ui/Toggle.svelte';
  import Segmented from '$lib/components/ui/Segmented.svelte';
  import Disclosure from '$lib/components/ui/Disclosure.svelte';
  import EmptyState from '$lib/components/ui/EmptyState.svelte';
  import StatTile from '$lib/components/ui/StatTile.svelte';
  import Sparkline from '$lib/components/ui/Sparkline.svelte';
  import FloatingDock from '$lib/components/ui/FloatingDock.svelte';

  // --- Interactive state for demos ---
  let segTab = $state('overview');
  let segFilter = $state('all');
  let toggleA = $state(true);
  let toggleB = $state(false);
  let formInput = $state('');
  let formSelect = $state('sage');
  let formTextarea = $state('');

  const segTabOptions = [
    { value: 'overview', label: 'Overview' },
    { value: 'analytics', label: 'Analytics' },
    { value: 'settings', label: 'Settings' },
  ];

  const segFilterOptions = [
    { value: 'all', label: 'All' },
    { value: 'live', label: 'Live' },
    { value: 'sealed', label: 'Sealed' },
  ];

  // Sparkline datasets
  const sparkA = [12, 18, 14, 22, 19, 27, 24, 31, 28, 36];
  const sparkB = [44, 40, 38, 42, 45, 39, 36, 41, 43, 47];
  const sparkC = [5, 8, 6, 12, 9, 7, 11, 14, 10, 13];
</script>

<SpatialBG register="primary">
  <div class="design-page">

    <!-- ═══════════════════════════════════════════════════════════
         MASTHEAD
    ═══════════════════════════════════════════════════════════ -->
    <div class="masthead">
      <PageHeader
        eyebrow="Lumen"
        crumb="Design System"
        title="Reference"
        accent="Route"
        rule
      >
        {#snippet actions()}
          <Chip kind="live" pulse>Phase A</Chip>
        {/snippet}
      </PageHeader>
      <p class="masthead-sub">
        Every primitive · three registers · source of truth + QA surface.
        Admin-only — gated by <code>/dev</code> layout.
      </p>
    </div>

    <!-- ═══════════════════════════════════════════════════════════
         01 · TYPE RAMP
    ═══════════════════════════════════════════════════════════ -->
    <Section index="01" eyebrow="Type Ramp">
      <div class="type-grid">
        <div class="type-row">
          <span class="type-label">display</span>
          <span class="type-display">The sealed archive</span>
        </div>
        <div class="type-row">
          <span class="type-label">headline</span>
          <span class="type-headline">Warm lamplit material</span>
        </div>
        <div class="type-row">
          <span class="type-label">subhead</span>
          <span class="type-subhead">Crafted at the source</span>
        </div>
        <div class="type-row">
          <span class="type-label">body</span>
          <span class="type-body">Shippie is a platform for digital artefacts — sealed, shared, and owned.</span>
        </div>
        <div class="type-row">
          <span class="type-label">small</span>
          <span class="type-small">An artefact proves its origin without exposing its contents.</span>
        </div>
        <div class="type-row">
          <span class="type-label">caption · mono</span>
          <span class="type-caption">SEALED · 2 HR AGO · 128 KB</span>
        </div>
        <div class="type-row">
          <span class="type-label">lede</span>
          <span class="type-lede">Drop. Seal. Share.</span>
        </div>
        <div class="type-row">
          <span class="type-label">serif accent (italic)</span>
          <span class="type-serif-accent">The <em>art</em> of zero-knowledge sharing</span>
        </div>
      </div>
    </Section>

    <!-- ═══════════════════════════════════════════════════════════
         02 · COLOR & STATE
    ═══════════════════════════════════════════════════════════ -->
    <Section index="02" eyebrow="Color & State">
      <div class="color-grid">
        <!-- Base palette swatches -->
        <div class="swatch-group">
          <span class="swatch-heading">Base</span>
          <div class="swatches">
            <div class="swatch" style:background="var(--lumen-canvas)"><span>canvas</span></div>
            <div class="swatch" style:background="var(--lumen-cream)"><span class="dark">cream</span></div>
            <div class="swatch" style:background="var(--lumen-tan)"><span>tan</span></div>
            <div class="swatch" style:background="var(--lumen-faint)"><span>faint</span></div>
            <div class="swatch" style:background="var(--lumen-rule)" style:border="1px solid rgba(255,255,255,.1)"><span>rule</span></div>
          </div>
        </div>
        <!-- Accent swatches -->
        <div class="swatch-group">
          <span class="swatch-heading">Accent</span>
          <div class="swatches">
            <div class="swatch swatch--sunset"><span>sunset</span></div>
            <div class="swatch swatch--sage"><span>sage</span></div>
            <div class="swatch swatch--marigold"><span>marigold</span></div>
            <div class="swatch swatch--rust"><span>rust</span></div>
          </div>
        </div>
        <!-- State chips row -->
        <div class="swatch-group">
          <span class="swatch-heading">State chips</span>
          <div class="chips-row">
            <Chip kind="live" pulse>Live</Chip>
            <Chip kind="sealed">Sealed</Chip>
            <Chip kind="shareable">Shareable</Chip>
            <Chip kind="expiring">Expiring</Chip>
            <Chip kind="expired">Expired</Chip>
            <Chip kind="danger">Danger</Chip>
            <Chip kind="neutral">Neutral</Chip>
          </div>
        </div>
      </div>
    </Section>

    <!-- ═══════════════════════════════════════════════════════════
         03 · MATERIAL — Glass + Thumb
    ═══════════════════════════════════════════════════════════ -->
    <Section index="03" eyebrow="Material">
      <div class="material-grid">
        <!-- Glass levels -->
        <div class="glass-row">
          <Glass level={0} radius="lg">
            <div class="glass-demo">
              <span class="glass-label">Glass 0</span>
              <span class="glass-sub">Lightest film</span>
            </div>
          </Glass>
          <Glass level={1} radius="lg">
            <div class="glass-demo">
              <span class="glass-label">Glass 1</span>
              <span class="glass-sub">Default surface</span>
            </div>
          </Glass>
          <Glass level={2} radius="lg">
            <div class="glass-demo">
              <span class="glass-label">Glass 2</span>
              <span class="glass-sub">Deep panel</span>
            </div>
          </Glass>
          <Glass level={1} glow radius="lg">
            <div class="glass-demo">
              <span class="glass-label">Glass 1 + glow</span>
              <span class="glass-sub">Accent shadow</span>
            </div>
          </Glass>
        </div>
        <!-- Thumb kinds -->
        <div class="thumb-label-row">
          <span class="swatch-heading">Thumb kinds</span>
        </div>
        <div class="thumb-row">
          {#each ['sunset', 'hills', 'silentlake', 'dune', 'botanic', 'plum', 'mono', 'paper'] as kind}
            <div class="thumb-item">
              <div class="thumb-wrap">
                <Thumb kind={kind as any} label={kind} />
              </div>
              <span class="thumb-name">{kind}</span>
            </div>
          {/each}
        </div>
      </div>
    </Section>

    <!-- ═══════════════════════════════════════════════════════════
         04 · ACTIONS — Button + IconBtn
    ═══════════════════════════════════════════════════════════ -->
    <Section index="04" eyebrow="Actions">
      <div class="actions-grid">
        <!-- Button sizes -->
        <div class="btn-group">
          <span class="swatch-heading">Primary</span>
          <div class="btn-row">
            <Button variant="primary" size="sm">Small</Button>
            <Button variant="primary" size="md">Medium</Button>
            <Button variant="primary" size="lg">Large</Button>
            <Button variant="primary" size="md" disabled>Disabled</Button>
          </div>
        </div>
        <div class="btn-group">
          <span class="swatch-heading">Secondary</span>
          <div class="btn-row">
            <Button variant="secondary" size="sm">Small</Button>
            <Button variant="secondary" size="md">Medium</Button>
            <Button variant="secondary" size="lg">Large</Button>
          </div>
        </div>
        <div class="btn-group">
          <span class="swatch-heading">Ghost</span>
          <div class="btn-row">
            <Button variant="ghost" size="sm">Small</Button>
            <Button variant="ghost" size="md">Medium</Button>
            <Button variant="ghost" size="lg">Large</Button>
          </div>
        </div>
        <div class="btn-group">
          <span class="swatch-heading">Danger</span>
          <div class="btn-row">
            <Button variant="danger" size="md">Delete drop</Button>
          </div>
        </div>
        <!-- IconBtn tones -->
        <div class="btn-group">
          <span class="swatch-heading">IconBtn tones</span>
          <div class="btn-row">
            <IconBtn label="Copy link" tone="glass">
              <SIcon name="copy" size={18} />
            </IconBtn>
            <IconBtn label="Share" tone="sunset">
              <SIcon name="share" size={18} />
            </IconBtn>
            <IconBtn label="Delete" tone="danger">
              <SIcon name="trash" size={18} />
            </IconBtn>
          </div>
        </div>
      </div>
    </Section>

    <!-- ═══════════════════════════════════════════════════════════
         05 · CHIPS & STATUS DOT
    ═══════════════════════════════════════════════════════════ -->
    <Section index="05" eyebrow="Chips & StatusDot">
      <div class="statusdot-grid">
        <!-- All StatusDot states -->
        <div class="swatch-group">
          <span class="swatch-heading">StatusDot states</span>
          <div class="dots-row">
            {#each ['live', 'sealed', 'shareable', 'expiring', 'expired', 'running', 'neutral'] as state}
              <div class="dot-item">
                <StatusDot state={state as any} label={state} />
                <span class="dot-label">{state}</span>
              </div>
            {/each}
          </div>
        </div>
        <!-- Pulsing dots -->
        <div class="swatch-group">
          <span class="swatch-heading">StatusDot + pulse (forced)</span>
          <div class="dots-row">
            <div class="dot-item">
              <StatusDot state="live" pulse label="live pulsing" />
              <span class="dot-label">live auto</span>
            </div>
            <div class="dot-item">
              <StatusDot state="running" pulse label="running pulsing" />
              <span class="dot-label">running auto</span>
            </div>
            <div class="dot-item">
              <StatusDot state="sealed" pulse label="sealed forced" />
              <span class="dot-label">sealed forced</span>
            </div>
          </div>
        </div>
        <!-- Size variants -->
        <div class="swatch-group">
          <span class="swatch-heading">StatusDot sizes</span>
          <div class="dots-row dots-row--align">
            {#each [6, 8, 12, 16] as sz}
              <div class="dot-item">
                <StatusDot state="live" size={sz} label="live {sz}px" />
                <span class="dot-label">{sz}px</span>
              </div>
            {/each}
          </div>
        </div>
      </div>
    </Section>

    <!-- ═══════════════════════════════════════════════════════════
         06 · OBJECT — ArtifactRow + ArtifactCard
    ═══════════════════════════════════════════════════════════ -->
    <Section index="06" eyebrow="Object — ArtifactRow + ArtifactCard">
      <!-- Rows -->
      <div class="artifact-rows-block">
        <span class="swatch-heading">ArtifactRow states</span>
        <div class="rows-list">
          <ArtifactRow
            name="Midnight Archive"
            kind="live"
            thumb="sunset"
            meta="2 hr ago · 128 KB"
            placard="DROP"
          >
            {#snippet actions()}
              <IconBtn label="Open" tone="glass"><SIcon name="open" size={16} /></IconBtn>
            {/snippet}
          </ArtifactRow>
          <ArtifactRow
            name="Quarterly Report Q2"
            kind="sealed"
            thumb="silentlake"
            meta="3 days ago · 2.4 MB"
            placard="DROP"
          />
          <ArtifactRow
            name="Brand Guidelines v3"
            kind="shareable"
            thumb="dune"
            meta="1 week ago · 18 MB"
            placard="DROP"
          >
            {#snippet actions()}
              <IconBtn label="Share" tone="glass"><SIcon name="share" size={16} /></IconBtn>
              <IconBtn label="Delete" tone="danger"><SIcon name="trash" size={16} /></IconBtn>
            {/snippet}
          </ArtifactRow>
          <ArtifactRow
            name="Summer '24 Photos"
            kind="expiring"
            thumb="botanic"
            meta="expires 2 hr"
            placard="DROP"
          />
          <ArtifactRow
            name="Old Proposal Draft"
            kind="expired"
            thumb="mono"
            meta="expired 6 days ago"
          />
          <ArtifactRow
            name="Design Tokens v2"
            kind="neutral"
            thumb="plum"
            meta="no expiry"
          />
        </div>
      </div>

      <!-- Cards -->
      <div class="artifact-cards-block">
        <span class="swatch-heading">ArtifactCard states</span>
        <div class="cards-grid">
          <ArtifactCard
            name="Midnight Archive"
            kind="live"
            thumb="sunset"
            placard="DROP"
            meta="2 hr ago"
          />
          <ArtifactCard
            name="Brand Guidelines"
            kind="shareable"
            thumb="dune"
            placard="DROP"
            meta="1 week"
          />
          <ArtifactCard
            name="Q2 Report"
            kind="sealed"
            thumb="silentlake"
            placard="DROP"
            meta="3 days"
          />
          <ArtifactCard
            name="Archived Drop"
            kind="expired"
            thumb="mono"
            placard="DROP"
            meta="expired"
          />
        </div>
      </div>
    </Section>

    <!-- ═══════════════════════════════════════════════════════════
         07 · FORMS — Field + Input + Textarea + Select + Toggle
    ═══════════════════════════════════════════════════════════ -->
    <Section index="07" eyebrow="Forms">
      <div class="forms-grid">
        <Glass level={1} radius="lg">
          <div class="form-panel">
            <!-- Input -->
            <Field label="Drop title" hint="Used as the download filename">
              <Input bind:value={formInput} placeholder="e.g. Brand Guidelines v3" />
            </Field>

            <!-- Textarea -->
            <Field label="Description" hint="Optional · visible to recipient">
              <Textarea bind:value={formTextarea} placeholder="What's inside this drop…" rows={3} />
            </Field>

            <!-- Select -->
            <Field label="Accent color" hint="Shown on the sealed viewer">
              <Select bind:value={formSelect}>
                <option value="sage">Sage — calm, nature</option>
                <option value="sunset">Sunset — energetic</option>
                <option value="marigold">Marigold — warm</option>
                <option value="rust">Rust — urgent</option>
              </Select>
            </Field>

            <!-- Toggles -->
            <div class="toggle-row">
              <Field label="Visibility">
                <Toggle bind:checked={toggleA} label="Password-protect this drop" />
              </Field>
              <Field label="Expiry">
                <Toggle bind:checked={toggleB} label="Auto-expire after 48 hours" />
              </Field>
            </div>

            <div class="form-actions">
              <Button variant="secondary" size="md">Cancel</Button>
              <Button variant="primary" size="md">Seal Drop →</Button>
            </div>
          </div>
        </Glass>

        <!-- Input states showcase -->
        <div class="input-states">
          <span class="swatch-heading">Input states</span>
          <div class="input-states-list">
            <Input placeholder="Default state" />
            <Input value="Filled state" />
            <Input placeholder="Disabled state" disabled />
          </div>
        </div>
      </div>
    </Section>

    <!-- ═══════════════════════════════════════════════════════════
         08 · STRUCTURE — PageHeader + Section + Disclosure + Segmented + EmptyState
    ═══════════════════════════════════════════════════════════ -->
    <Section index="08" eyebrow="Structure">
      <div class="structure-grid">

        <!-- PageHeader variants -->
        <div class="structure-item">
          <span class="swatch-heading">PageHeader — with eyebrow + accent + actions</span>
          <Glass level={1} radius="lg">
            <div class="demo-pad">
              <PageHeader
                eyebrow="Drops"
                crumb="Recent"
                title="Your drops"
                accent="this week"
                rule
              >
                {#snippet actions()}
                  <Button variant="primary" size="sm">New drop</Button>
                {/snippet}
              </PageHeader>
            </div>
          </Glass>
        </div>

        <div class="structure-item">
          <span class="swatch-heading">PageHeader — minimal (title only, no rule)</span>
          <Glass level={1} radius="lg">
            <div class="demo-pad">
              <PageHeader title="Settings" rule={false} />
            </div>
          </Glass>
        </div>

        <!-- Segmented controls -->
        <div class="structure-item">
          <span class="swatch-heading">Segmented — md (3 tabs)</span>
          <Segmented options={segTabOptions} value={segTab} onChange={(v) => (segTab = v)} />
        </div>

        <div class="structure-item">
          <span class="swatch-heading">Segmented — sm (filter strip)</span>
          <Segmented options={segFilterOptions} value={segFilter} onChange={(v) => (segFilter = v)} size="sm" />
        </div>

        <!-- Disclosures -->
        <div class="structure-item">
          <span class="swatch-heading">Disclosure (interactive — click to expand)</span>
          <div class="disclosures-list">
            <Disclosure summary="Advanced options">
              <p class="disclosure-body-text">
                These settings affect how the drop is served to recipients.
                Default values are safe for most use cases.
              </p>
            </Disclosure>
            <Disclosure summary="Security & encryption" open>
              <p class="disclosure-body-text">
                Every drop is encrypted client-side before upload.
                The server stores only ciphertext — Shippie holds no keys.
              </p>
            </Disclosure>
            <Disclosure summary="Expiry settings">
              <p class="disclosure-body-text">
                Set a time-based expiry. After expiry, the R2 object and D1 row
                are purged automatically by the nightly cron.
              </p>
            </Disclosure>
          </div>
        </div>

        <!-- EmptyState -->
        <div class="structure-item">
          <span class="swatch-heading">EmptyState — with icon + actions</span>
          <Glass level={1} radius="lg">
            <EmptyState
              title="No drops yet."
              body="Create your first sealed drop and share it with a #key link."
            >
              {#snippet icon()}
                <SIcon name="drops" size={28} label="Drops" />
              {/snippet}
              {#snippet actions()}
                <Button variant="primary" size="md">Create drop →</Button>
                <Button variant="ghost" size="md">Learn more</Button>
              {/snippet}
            </EmptyState>
          </Glass>
        </div>

        <div class="structure-item">
          <span class="swatch-heading">EmptyState — minimal</span>
          <Glass level={1} radius="lg">
            <EmptyState title="Nothing here yet." body="Results will appear once activity is recorded." />
          </Glass>
        </div>

      </div>
    </Section>

    <!-- ═══════════════════════════════════════════════════════════
         09 · DATA — StatTile + Sparkline
    ═══════════════════════════════════════════════════════════ -->
    <Section index="09" eyebrow="Data">
      <div class="data-grid">
        <StatTile label="Total drops" value="1,284" delta="+18 this week" deltaUp accent="sage" values={sparkA} />
        <StatTile label="Sealed views" value="9,420" unit="views" delta="+3.2%" deltaUp accent="sunset" values={sparkB} />
        <StatTile label="Expires today" value="7" delta="-2 vs yesterday" deltaUp={false} accent="marigold" values={sparkC} />
        <StatTile label="Data stored" value="3.6" unit="GB" accent="cream" />
        <StatTile label="Errors (24h)" value="0" delta="All healthy" deltaUp accent="sage" />
        <StatTile label="Avg decrypt" value="42" unit="ms" delta="-5ms" deltaUp accent="sage" values={[48, 45, 50, 44, 42, 46, 41, 43, 42, 42]} />
      </div>

      <!-- Standalone Sparkline showcase -->
      <div class="sparkline-showcase">
        <span class="swatch-heading">Standalone Sparkline — color variants</span>
        <div class="sparklines-row">
          <div class="sparkline-item">
            <span class="dot-label">sage</span>
            <Sparkline values={sparkA} color="var(--lumen-sage)" width={120} height={32} />
          </div>
          <div class="sparkline-item">
            <span class="dot-label">sunset</span>
            <Sparkline values={sparkB} color="var(--lumen-sunset)" width={120} height={32} />
          </div>
          <div class="sparkline-item">
            <span class="dot-label">marigold</span>
            <Sparkline values={sparkC} color="var(--lumen-marigold)" width={120} height={32} />
          </div>
          <div class="sparkline-item">
            <span class="dot-label">rust</span>
            <Sparkline values={[9,7,11,8,13,10,14,11,9,12]} color="var(--lumen-rust)" width={120} height={32} />
          </div>
        </div>
      </div>
    </Section>

    <!-- ═══════════════════════════════════════════════════════════
         10 · NAVIGATION — FloatingDock
    ═══════════════════════════════════════════════════════════ -->
    <Section index="10" eyebrow="Navigation — FloatingDock">
      <div class="dock-grid">
        {#each ['dock', 'apps', 'drops', 'you'] as activeItem}
          <div class="dock-item-demo">
            <span class="swatch-heading">active="{activeItem}"</span>
            <FloatingDock active={activeItem as any} />
          </div>
        {/each}
      </div>
    </Section>

    <!-- ═══════════════════════════════════════════════════════════
         REGISTER A · PRIMARY — Dock-like artifact scene (blend1 mirror)
    ═══════════════════════════════════════════════════════════ -->
    <div class="register-divider">
      <span class="register-tag">Register A · Primary</span>
    </div>

    <SpatialBG register="primary">
      <div class="register-scene register-primary">
        <PageHeader
          eyebrow="Drops"
          title="Your drops"
          accent="sealed"
          rule
        >
          {#snippet actions()}
            <IconBtn label="New drop" tone="glass">
              <SIcon name="plus" size={18} />
            </IconBtn>
          {/snippet}
        </PageHeader>

        <div class="register-primary-layout">
          <!-- Left: artifact cards (blend1 framed-work gallery) -->
          <div class="register-cards">
            <ArtifactCard name="Brand Kit v4" kind="live" thumb="sunset" placard="DROP" meta="2h ago" />
            <ArtifactCard name="Product Roadmap" kind="sealed" thumb="silentlake" placard="DROP" meta="3d" />
            <ArtifactCard name="Summer Campaign" kind="shareable" thumb="dune" placard="DROP" meta="1w" />
          </div>

          <!-- Right: recent list -->
          <div class="register-list">
            <Section eyebrow="Recent" index="">
              <div class="rows-list">
                <ArtifactRow name="Brand Kit v4" kind="live" thumb="sunset" meta="2 hr ago" placard="DROP">
                  {#snippet actions()}
                    <IconBtn label="Open" tone="glass"><SIcon name="open" size={15} /></IconBtn>
                  {/snippet}
                </ArtifactRow>
                <ArtifactRow name="Product Roadmap" kind="sealed" thumb="silentlake" meta="3 days" placard="DROP" />
                <ArtifactRow name="Summer Campaign" kind="shareable" thumb="dune" meta="1 week" placard="DROP" />
              </div>
            </Section>

            <div class="register-dock-wrap">
              <FloatingDock active="ship" />
            </div>
          </div>
        </div>
      </div>
    </SpatialBG>

    <!-- ═══════════════════════════════════════════════════════════
         REGISTER B · FUNCTIONAL — Settings form (blend2 mirror)
    ═══════════════════════════════════════════════════════════ -->
    <div class="register-divider">
      <span class="register-tag">Register B · Functional</span>
    </div>

    <SpatialBG register="functional">
      <div class="register-scene register-functional">
        <PageHeader
          eyebrow="Settings"
          title="Drop configuration"
          accent="defaults"
          rule
        />

        <div class="register-functional-layout">
          <Glass level={1} radius="lg">
            <div class="form-panel">
              <Section eyebrow="Identity">
                <div class="form-fields">
                  <Field label="Display name" hint="Shown to recipients in the sealed viewer">
                    <Input placeholder="Your name or organisation" />
                  </Field>
                  <Field label="Default expiry">
                    <Select value="48h">
                      <option value="24h">24 hours</option>
                      <option value="48h">48 hours</option>
                      <option value="7d">7 days</option>
                      <option value="never">Never</option>
                    </Select>
                  </Field>
                </div>
              </Section>

              <Section eyebrow="Privacy">
                <div class="form-fields">
                  <Toggle label="Enable password protection by default" checked />
                  <Toggle label="Notify me when a drop is opened" />
                  <Toggle label="Auto-delete after first view" />
                </div>
              </Section>

              <Section eyebrow="Notifications">
                <div class="form-fields">
                  <Field label="Notification email" hint="Leave blank to use account email">
                    <Input placeholder="hello@example.com" type="email" />
                  </Field>
                  <Field label="Notes" hint="Internal reference — not shown to recipients">
                    <Textarea placeholder="e.g. Client deliverable, sprint 4" rows={3} />
                  </Field>
                </div>
              </Section>

              <div class="form-actions">
                <Button variant="secondary" size="md">Reset defaults</Button>
                <Button variant="primary" size="md">Save settings →</Button>
              </div>
            </div>
          </Glass>

          <!-- Segmented tab row (blend2 has a filter/tab pattern) -->
          <div class="register-functional-sidebar">
            <span class="swatch-heading">Filter</span>
            <Segmented
              options={segFilterOptions}
              value={segFilter}
              onChange={(v) => (segFilter = v)}
              size="sm"
            />

            <div class="sidebar-disclosures">
              <Disclosure summary="About encryption">
                <p class="disclosure-body-text">
                  All drops use AES-GCM 256-bit encryption.
                  Your key never leaves your browser.
                </p>
              </Disclosure>
              <Disclosure summary="Storage limits">
                <p class="disclosure-body-text">
                  Free tier: 1 GB total · 50 MB per drop.
                  Pro tier: unlimited storage.
                </p>
              </Disclosure>
            </div>
          </div>
        </div>
      </div>
    </SpatialBG>

    <!-- ═══════════════════════════════════════════════════════════
         REGISTER C · DATA — Admin stat grid (blend3 mirror)
    ═══════════════════════════════════════════════════════════ -->
    <div class="register-divider">
      <span class="register-tag">Register C · Data</span>
    </div>

    <SpatialBG register="data">
      <div class="register-scene register-data">
        <PageHeader
          eyebrow="Admin"
          crumb="Platform"
          title="Analytics overview"
          rule
        >
          {#snippet actions()}
            <Chip kind="live" pulse>Live</Chip>
            <Button variant="secondary" size="sm">Export</Button>
          {/snippet}
        </PageHeader>

        <!-- Stat tiles grid (blend3 tiles) -->
        <div class="data-grid data-grid--admin">
          <StatTile label="Total drops" value="1,284" delta="+18 this week" deltaUp accent="sage" values={sparkA} />
          <StatTile label="Active users" value="312" delta="+24 (7d)" deltaUp accent="sunset" values={sparkB} />
          <StatTile label="Sealed views" value="9,420" unit="views" delta="+3.2%" deltaUp accent="sage" values={[20,24,22,28,26,31,29,34,32,36]} />
          <StatTile label="Storage used" value="3.6" unit="GB" delta="+0.4 GB" deltaUp={false} accent="marigold" />
          <StatTile label="Expires today" value="7" delta="-2 vs yesterday" deltaUp={false} accent="marigold" values={sparkC} />
          <StatTile label="Errors (24h)" value="0" delta="All systems nominal" deltaUp accent="sage" />
        </div>

        <!-- Segmented filter + rows in admin context -->
        <Section index="" eyebrow="Recent drops">
          {#snippet action()}
            <Segmented
              options={segFilterOptions}
              value={segFilter}
              onChange={(v) => (segFilter = v)}
              size="sm"
            />
          {/snippet}
          <div class="rows-list rows-list--admin">
            <ArtifactRow name="Brand Kit v4" kind="live" thumb="sunset" meta="2 hr ago · 4.2 MB" placard="DROP" />
            <ArtifactRow name="Product Roadmap Q3" kind="sealed" thumb="silentlake" meta="3 days · 2.1 MB" placard="DROP" />
            <ArtifactRow name="Summer Campaign Assets" kind="shareable" thumb="dune" meta="1 week · 18 MB" placard="DROP" />
          </div>
        </Section>
      </div>
    </SpatialBG>

  </div>
</SpatialBG>

<style>
  /* ─── Page shell ─────────────────────────────────────────── */
  .design-page {
    max-width: 1100px;
    margin: 0 auto;
    padding: var(--space-2xl) var(--space-xl);
    display: flex;
    flex-direction: column;
    gap: var(--space-3xl);
  }

  /* ─── Masthead ───────────────────────────────────────────── */
  .masthead {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  .masthead-sub {
    font-family: var(--lumen-ui);
    font-size: var(--text-small);
    color: var(--lumen-faint);
    margin: 0;
  }

  .masthead-sub code {
    font-family: var(--lumen-mono);
    font-size: 0.85em;
    background: rgba(237, 228, 211, 0.06);
    padding: 0.1em 0.35em;
    border-radius: var(--lumen-r-sm);
  }

  /* ─── Type ramp ──────────────────────────────────────────── */
  .type-grid {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  .type-row {
    display: grid;
    grid-template-columns: 140px 1fr;
    align-items: baseline;
    gap: var(--space-md);
    padding: var(--space-xs) 0;
    border-bottom: 1px solid var(--lumen-rule);
  }

  .type-label {
    font-family: var(--lumen-mono);
    font-size: 9px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--lumen-faint);
  }

  .type-display { font-family: var(--lumen-serif); font-size: var(--text-display, 3rem); font-weight: 300; color: var(--lumen-cream); letter-spacing: -0.03em; line-height: 1; }
  .type-headline { font-family: var(--lumen-serif); font-size: var(--text-headline, 2.125rem); font-weight: 300; color: var(--lumen-cream); letter-spacing: -0.025em; line-height: 1.1; }
  .type-subhead { font-family: var(--lumen-serif); font-size: var(--text-subhead, 1.375rem); font-weight: 400; color: var(--lumen-cream); letter-spacing: -0.012em; }
  .type-body { font-family: var(--lumen-ui); font-size: var(--text-body); color: var(--lumen-cream); line-height: 1.6; }
  .type-small { font-family: var(--lumen-ui); font-size: var(--text-small); color: var(--lumen-tan); line-height: 1.55; }
  .type-caption { font-family: var(--lumen-mono); font-size: var(--text-caption); color: var(--lumen-faint); letter-spacing: 0.1em; text-transform: uppercase; }
  .type-lede { font-family: var(--lumen-ui); font-size: var(--text-lede, 1.125rem); font-weight: 600; color: var(--lumen-cream); }
  .type-serif-accent { font-family: var(--lumen-serif); font-size: var(--text-subhead, 1.375rem); color: var(--lumen-cream); font-weight: 300; }
  .type-serif-accent em { font-style: italic; color: var(--lumen-sunset); }

  /* ─── Color & State ──────────────────────────────────────── */
  .color-grid {
    display: flex;
    flex-direction: column;
    gap: var(--space-lg);
  }

  .swatch-group { display: flex; flex-direction: column; gap: var(--space-sm); }

  .swatch-heading {
    font-family: var(--lumen-mono);
    font-size: 9px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    color: var(--lumen-faint);
  }

  .swatches {
    display: flex;
    gap: var(--space-sm);
    flex-wrap: wrap;
  }

  .swatch {
    width: 80px;
    height: 48px;
    border-radius: var(--lumen-r-md);
    display: flex;
    align-items: flex-end;
    padding: 6px;
  }
  .swatch span {
    font-family: var(--lumen-mono);
    font-size: 8px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: rgba(237, 228, 211, 0.7);
  }
  .swatch span.dark { color: rgba(20, 17, 13, 0.7); }

  .swatch--sunset { background: var(--lumen-sunset); }
  .swatch--sage { background: var(--lumen-sage); }
  .swatch--marigold { background: var(--lumen-marigold); }
  .swatch--rust { background: var(--lumen-rust); }

  .chips-row {
    display: flex;
    gap: var(--space-sm);
    flex-wrap: wrap;
    align-items: center;
  }

  /* ─── Material ───────────────────────────────────────────── */
  .material-grid {
    display: flex;
    flex-direction: column;
    gap: var(--space-lg);
  }

  .glass-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
    gap: var(--space-md);
  }

  .glass-demo {
    padding: var(--space-lg);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .glass-label {
    font-family: var(--lumen-mono);
    font-size: 10px;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    color: var(--lumen-cream);
  }

  .glass-sub {
    font-family: var(--lumen-ui);
    font-size: var(--text-small);
    color: var(--lumen-faint);
  }

  .thumb-label-row { margin-top: var(--space-md); }

  .thumb-row {
    display: flex;
    gap: var(--space-md);
    flex-wrap: wrap;
  }

  .thumb-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }

  .thumb-wrap {
    width: 64px;
    height: 64px;
    border-radius: var(--lumen-r-md);
    overflow: hidden;
  }

  .thumb-name {
    font-family: var(--lumen-mono);
    font-size: 8px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--lumen-faint);
  }

  /* ─── Actions ────────────────────────────────────────────── */
  .actions-grid {
    display: flex;
    flex-direction: column;
    gap: var(--space-lg);
  }

  .btn-group {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  .btn-row {
    display: flex;
    gap: var(--space-sm);
    flex-wrap: wrap;
    align-items: center;
  }

  /* ─── StatusDot ──────────────────────────────────────────── */
  .statusdot-grid {
    display: flex;
    flex-direction: column;
    gap: var(--space-lg);
  }

  .dots-row {
    display: flex;
    gap: var(--space-lg);
    flex-wrap: wrap;
  }

  .dots-row--align {
    align-items: center;
  }

  .dot-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }

  .dot-label {
    font-family: var(--lumen-mono);
    font-size: 8px;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--lumen-faint);
  }

  /* ─── Artifact rows/cards ────────────────────────────────── */
  .artifact-rows-block {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    margin-bottom: var(--space-2xl);
  }

  .rows-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .rows-list--admin {
    background: rgba(237, 228, 211, 0.015);
    border-radius: var(--lumen-r-lg);
    padding: var(--space-xs);
  }

  .artifact-cards-block {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  .cards-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: var(--space-md);
  }

  /* ─── Forms ──────────────────────────────────────────────── */
  .forms-grid {
    display: grid;
    grid-template-columns: 1fr 320px;
    gap: var(--space-xl);
    align-items: start;
  }

  @media (max-width: 640px) {
    .forms-grid {
      grid-template-columns: 1fr;
    }
  }

  .form-panel {
    padding: var(--space-xl);
    display: flex;
    flex-direction: column;
    gap: var(--space-lg);
  }

  .toggle-row {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
  }

  .form-actions {
    display: flex;
    gap: var(--space-sm);
    justify-content: flex-end;
    padding-top: var(--space-sm);
    border-top: 1px solid var(--lumen-rule);
  }

  .input-states {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  .input-states-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  /* ─── Structure ──────────────────────────────────────────── */
  .structure-grid {
    display: flex;
    flex-direction: column;
    gap: var(--space-2xl);
  }

  .structure-item {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
  }

  .demo-pad {
    padding: var(--space-lg);
  }

  .disclosures-list {
    display: flex;
    flex-direction: column;
  }

  .disclosure-body-text {
    font-family: var(--lumen-ui);
    font-size: var(--text-small);
    color: var(--lumen-tan);
    line-height: 1.6;
    margin: 0;
  }

  /* ─── Data ───────────────────────────────────────────────── */
  .data-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
    gap: var(--space-md);
  }

  .data-grid--admin {
    margin-bottom: var(--space-2xl);
  }

  .sparkline-showcase {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    margin-top: var(--space-xl);
  }

  .sparklines-row {
    display: flex;
    gap: var(--space-xl);
    flex-wrap: wrap;
    align-items: flex-end;
  }

  .sparkline-item {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  /* ─── FloatingDock grid ──────────────────────────────────── */
  .dock-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: var(--space-xl);
  }

  .dock-item-demo {
    display: flex;
    flex-direction: column;
    gap: var(--space-sm);
    align-items: flex-start;
  }

  /* ─── Register dividers ──────────────────────────────────── */
  .register-divider {
    display: flex;
    align-items: center;
    gap: var(--space-md);
    margin-top: var(--space-xl);
  }

  .register-divider::before {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--lumen-rule);
  }

  .register-divider::after {
    content: '';
    flex: 1;
    height: 1px;
    background: var(--lumen-rule);
  }

  .register-tag {
    font-family: var(--lumen-mono);
    font-size: 9px;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--lumen-sunset);
    white-space: nowrap;
    padding: 3px 10px;
    border: 1px solid rgba(232, 96, 60, 0.28);
    border-radius: var(--lumen-r-pill);
    background: rgba(232, 96, 60, 0.07);
  }

  /* ─── Register scenes ────────────────────────────────────── */
  .register-scene {
    padding: var(--space-xl);
    border-radius: var(--lumen-r-xl);
    border: 1px solid var(--lumen-rule);
  }

  /* Register A: Primary — two-column: cards left, list+dock right */
  .register-primary-layout {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: var(--space-xl);
    margin-top: var(--space-xl);
  }

  @media (max-width: 640px) {
    .register-primary-layout {
      grid-template-columns: 1fr;
    }
  }

  .register-cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
    gap: var(--space-md);
    align-content: start;
  }

  .register-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-xl);
  }

  .register-dock-wrap {
    display: flex;
    justify-content: center;
    padding-top: var(--space-lg);
  }

  /* Register B: Functional — two-column: form left, sidebar right */
  .register-functional-layout {
    display: grid;
    grid-template-columns: 1fr 280px;
    gap: var(--space-xl);
    margin-top: var(--space-xl);
    align-items: start;
  }

  @media (max-width: 640px) {
    .register-functional-layout {
      grid-template-columns: 1fr;
    }
  }

  .register-functional-sidebar {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
  }

  .sidebar-disclosures {
    margin-top: var(--space-md);
    display: flex;
    flex-direction: column;
  }

  .form-fields {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
  }

  /* Register C: Data — full-width stat grid */
  .register-data .data-grid {
    margin-top: var(--space-xl);
  }
</style>
