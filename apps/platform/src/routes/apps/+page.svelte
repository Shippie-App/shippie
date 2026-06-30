<script lang="ts">
  import AppsHome from '../dock/+page.svelte';
  import type { PageData } from './$types';
  import type { PageData as AppsHomeData } from '../dock/$types';

  interface Props {
    data: PageData;
  }

  let { data }: Props = $props();
  const appsHomeData = $derived(data as unknown as AppsHomeData);
</script>

<AppsHome data={appsHomeData} />
