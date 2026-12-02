<script lang="ts">
  import { router, segments } from "../lib/router.svelte";
  import Kategorien from "./Kategorien.svelte";
  import UebungDetail from "./UebungDetail.svelte";
  import UebungenListe from "./UebungenListe.svelte";
  import UebungForm from "./UebungForm.svelte";

  const parts = $derived(segments(router.path));
</script>

{#if parts[1] === "kategorien"}
  <Kategorien />
{:else if parts[1] === "neu"}
  <UebungForm />
{:else if parts[1] && parts[2] === "bearbeiten"}
  {#key parts[1]}<UebungForm id={parts[1]} />{/key}
{:else if parts[1]}
  {#key parts[1]}<UebungDetail id={parts[1]} />{/key}
{:else}
  <UebungenListe />
{/if}
