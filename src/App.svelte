<script lang="ts">
  import { onMount } from "svelte";
  import { app, initApp, applyUpdate } from "./lib/app.svelte";
  import { router, section, segments } from "./lib/router.svelte";
  import Start from "./routes/Start.svelte";
  import Uebungen from "./routes/Uebungen.svelte";
  import Quellen from "./routes/Quellen.svelte";
  import Verlauf from "./routes/Verlauf.svelte";
  import Einstellungen from "./routes/Einstellungen.svelte";
  import Programm from "./routes/Programm.svelte";
  import Probespiele from "./routes/Probespiele.svelte";
  import Ueben from "./routes/Ueben.svelte";
  import Simulation from "./routes/Simulation.svelte";
  import OhneInstrument from "./routes/OhneInstrument.svelte";

  const nav = [
    { path: "/", key: "", label: "Start", icon: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10" },
    { path: "/uebungen", key: "uebungen", label: "Übungen", icon: "M9 18V5l11-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zm11-2a3 3 0 11-6 0 3 3 0 016 0z" },
    { path: "/quellen", key: "quellen", label: "Quellen", icon: "M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zM4 19a2 2 0 012-2h13" },
    { path: "/probespiele", key: "probespiele", label: "Probespiele", icon: "M5 21V4M5 4h11l-2 4 2 4H5" },
    { path: "/verlauf", key: "verlauf", label: "Verlauf", icon: "M12 7v5l3 2M21 12a9 9 0 11-3-6.7M21 4v5h-5" },
    { path: "/einstellungen", key: "einstellungen", label: "Einstellungen", icon: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12l2 1-2 3-2-.5a7 7 0 01-2 1.2L14 19h-4l-1-2.3a7 7 0 01-2-1.2L5 16l-2-3 2-1a7 7 0 010-2L3 9l2-3 2 .5a7 7 0 012-1.2L10 3h4l1 2.3a7 7 0 012 1.2L19 6l2 3-2 1a7 7 0 010 2z" },
  ];

  // the simulation belongs to "Probespiele" in the navigation
  const current = $derived(section(router.path));
  const navKey = $derived(current === "simulation" || current === "ohne-instrument" ? "probespiele" : current);

  onMount(() => {
    void initApp();
  });
</script>

<div class="shell">
  <nav class="nav" aria-label="Hauptnavigation">
    <div class="brand">Übe-Hub</div>
    {#each nav as item (item.path)}
      <a href={`#${item.path}`} class:active={navKey === item.key} aria-current={navKey === item.key ? "page" : undefined}>
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={item.icon} /></svg>
        <span>{item.label}</span>
      </a>
    {/each}
  </nav>

  <main>
    {#if app.updateReady}
      <div class="notice" role="status">
        Neue Version verfügbar.
        <button class="primary" onclick={applyUpdate}>Jetzt aktualisieren</button>
      </div>
    {/if}

    {#if !app.ready}
      <p class="muted">Lade …</p>
    {:else if app.error}
      <div class="notice" role="alert">Die lokale Datenbank konnte nicht geöffnet werden: {app.error}</div>
    {:else if current === ""}
      <Start />
    {:else if current === "uebungen"}
      <Uebungen />
    {:else if current === "quellen"}
      <Quellen />
    {:else if current === "verlauf"}
      <Verlauf />
    {:else if current === "probespiele"}
      <Probespiele />
    {:else if current === "ohne-instrument"}
      <OhneInstrument />
    {:else if current === "simulation"}
      {#key segments(router.path)[1]}<Simulation id={segments(router.path)[1] ?? ""} />{/key}
    {:else if current === "ueben"}
      <Ueben />
    {:else if current === "programm"}
      <Programm />
    {:else if current === "einstellungen"}
      <Einstellungen />
    {:else}
      <h1>Seite nicht gefunden</h1>
      <p><a href="#/">Zur Startseite</a></p>
    {/if}
  </main>
</div>

<style>
  .shell {
    display: grid;
    grid-template-columns: 1fr;
    grid-template-rows: 1fr auto;
    height: 100%;
  }

  main {
    grid-row: 1;
    overflow-y: auto;
    padding: calc(1.2rem + var(--sai-top)) calc(1.2rem + var(--sai-right)) 1.5rem calc(1.2rem + var(--sai-left));
    max-width: 1100px;
    width: 100%;
    margin: 0 auto;
  }

  /* iPhone / narrow: bottom tab bar */
  .nav {
    grid-row: 2;
    display: flex;
    justify-content: space-around;
    background: var(--surface);
    border-top: 1px solid var(--border);
    padding: .3rem var(--sai-right) calc(.3rem + var(--sai-bottom)) var(--sai-left);
  }
  .brand { display: none; }
  .nav a {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    flex: 1;
    min-height: 52px;
    min-width: var(--tap);
    color: var(--text-muted);
    text-decoration: none;
    font-size: .68rem;
    border-radius: 10px;
  }
  .nav a.active { color: var(--accent); font-weight: 600; }

  /* iPad (portrait and landscape): sidebar */
  @media (min-width: 700px) {
    .shell { grid-template-columns: 230px 1fr; grid-template-rows: 1fr; }
    .nav {
      grid-row: 1;
      flex-direction: column;
      justify-content: flex-start;
      gap: .3rem;
      border-top: none;
      border-right: 1px solid var(--border);
      padding: calc(1rem + var(--sai-top)) .8rem 1rem calc(.8rem + var(--sai-left));
    }
    .brand { display: block; font-size: 1.25rem; font-weight: 700; padding: .3rem .8rem 1rem; color: var(--accent); }
    .nav a { flex: none; flex-direction: row; justify-content: flex-start; gap: .8rem; padding: 0 .8rem; font-size: 1rem; min-height: 48px; }
    .nav a.active { background: var(--surface-2); }
    main { grid-column: 2; }
  }
</style>
