<script lang="ts">
  import { db } from "../db/db";
  import { createExercise, emptyDraft, updateExercise, type ExerciseDraft } from "../db/exercises";
  import ExerciseForm from "../components/ExerciseForm.svelte";
  import { navigate, router } from "../lib/router.svelte";

  let { id }: { id?: string } = $props();

  // svelte-ignore state_referenced_locally
  const editing = id !== undefined;
  let initial = $state<ExerciseDraft>();
  let missing = $state(false);
  let autoCrop = $state(false);

  // Initial data is read once; the form owns its own copy afterwards.
  void (async () => {
    if (editing) {
      const e = await db.exercises.get(id!);
      if (!e) { missing = true; return; }
      initial = e;
      return;
    }
    const q = router.query;
    const draft = emptyDraft();
    const cat = q.get("cat");
    if (cat) draft.categoryIds = [cat];
    const source = q.get("source"), page = q.get("page");
    if (source) draft.sourceId = source;
    if (page) { draft.pageRefs = [{ pageId: page }]; autoCrop = q.get("crop") === "1"; }
    initial = draft;
  })();

  async function save(d: ExerciseDraft) {
    if (editing) {
      await updateExercise(db, id!, d);
      navigate(`/uebungen/${id}`);
    } else {
      const ex = await createExercise(db, d);
      navigate(`/uebungen/${ex.id}`);
    }
  }

  const back = () => navigate(editing ? `/uebungen/${id}` : "/uebungen");
</script>

<p><a href={editing ? `#/uebungen/${id}` : "#/uebungen"}>‹ {editing ? "Zurück zur Übung" : "Übungen"}</a></p>
<h1>{editing ? "Übung bearbeiten" : "Neue Übung"}</h1>

{#if missing}
  <p class="muted">Diese Übung gibt es nicht mehr.</p>
{:else if initial}
  <ExerciseForm {initial} autoCropFirst={autoCrop} submitLabel={editing ? "Speichern" : "Übung anlegen"} onsubmit={save} oncancel={back} />
{:else}
  <p class="muted">Lade …</p>
{/if}
