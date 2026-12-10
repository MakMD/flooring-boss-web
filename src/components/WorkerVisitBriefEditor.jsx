import { useEffect, useRef, useState } from "react";
import { supabase } from "../supabaseClient";
import { fileName } from "../utils/filePresentation.js";
import { storageReference } from "../utils/storageReference.js";
import { suggestedGeneralInstructions } from "../utils/scanTranslation.js";
import { stripWorkPrices } from "../utils/workerInstructions.js";
import { visitBriefUnavailable, workerVisitPlanBucket } from "../utils/workerVisitBrief.js";
import common from "../styles/common.module.css";
import styles from "./WorkerVisitBrief.module.css";

const empty = { instructions: "", plan_paths: [], revision: 0 };

function planFromAttachment(addressId, file, sourceBucket) {
  try {
    const source = storageReference(file, sourceBucket, new URL(supabase.supabaseUrl).origin);
    if (source.bucket !== sourceBucket) return null;
    const objectName = source.path.split("/").at(-1);
    if (!/^floor-plan-[a-f0-9-]{36}__[A-Za-z0-9_-]+\.(pdf|jpe?g|png|gif|webp|bmp|avif)$/i.test(objectName)) return null;
    return { file, sourcePath: source.path, targetPath: addressId + "/" + objectName };
  } catch {
    return null;
  }
}

async function copyPrivatePlan(plan, sourceBucket) {
  const source = await supabase.storage.from(sourceBucket).download(plan.sourcePath);
  if (source.error || !source.data) throw new Error("Не вдалося відкрити оригінал плану.");
  const bucket = supabase.storage.from(workerVisitPlanBucket);
  const { error } = await bucket.upload(plan.targetPath, source.data, { upsert: false });
  if (error) {
    // Retry after a lost response or after the manager republishes an existing copy.
    const { data } = await bucket.createSignedUrl(plan.targetPath, 30);
    if (!data?.signedUrl) throw new Error("Не вдалося зберегти приватну копію плану.");
  }
}

export default function WorkerVisitBriefEditor({ addressId, files, sourceBucket, aiNotes, scopedGeneral, defaultOpen = false }) {
  const [current, setCurrent] = useState(null);
  const [instructions, setInstructions] = useState("");
  const [selected, setSelected] = useState([]);
  const [reload, setReload] = useState(0);
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const suggested = scopedGeneral ? stripWorkPrices(aiNotes) : suggestedGeneralInstructions(aiNotes);
  const candidates = new Map(files.map(file => planFromAttachment(addressId, file, sourceBucket))
    .filter(Boolean).map(plan => [plan.targetPath, plan]));
  const availablePaths = [...new Set([...candidates.keys(), ...(current?.plan_paths ?? [])])];

  useEffect(() => {
    const controller = new AbortController();
    supabase.from("worker_visit_briefs").select("instructions, plan_paths, revision").eq("address_id", addressId)
      .abortSignal(controller.signal).maybeSingle().then(({ data, error }) => {
        if (controller.signal.aborted) return;
        if (error) {
          setCurrent(null);
          setStatus(visitBriefUnavailable(error) ? "Публікація матеріалів стане доступною після оновлення бази."
            : "Не вдалося завантажити матеріали виїзду.");
          return;
        }
        const brief = data || empty;
        setCurrent(brief);
        setInstructions(brief.instructions ?? "");
        setSelected(brief.plan_paths);
        setStatus("");
      });
    return () => controller.abort();
  }, [addressId, reload]);

  const save = async (event) => {
    event.preventDefault();
    if (!current || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setStatus("");
    try {
      for (const path of selected) {
        if (current.plan_paths.includes(path)) continue;
        const plan = candidates.get(path);
        if (!plan) throw new Error("План прибрано з адреси. Зніміть його зі списку.");
        await copyPrivatePlan(plan, sourceBucket);
      }

      const { data, error } = await supabase.rpc("save_worker_visit_brief", {
        target_address: addressId,
        expected_revision: current.revision,
        brief_instructions: instructions,
        paths: selected,
      });
      if (error?.code === "PT409") throw new Error("Матеріали змінили в іншій вкладці. Звірте їх перед повторною публікацією.");
      if (error || !data) throw new Error("Не вдалося опублікувати матеріали виїзду.");
      setCurrent(data);
      setInstructions(data.instructions ?? "");
      setSelected(data.plan_paths);
      setStatus("Матеріали для працівників збережено.");
    } catch (error) {
      setStatus(error.message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const changed = current && (
    instructions.trim() !== (current.instructions ?? "") ||
    selected.length !== current.plan_paths.length ||
    selected.some(path => !current.plan_paths.includes(path))
  );

  return (
    <details className={styles.editor} open={defaultOpen || undefined}>
      <summary>Доступ для працівників</summary>
      {!current ? <p role="status">{status || "Завантаження матеріалів…"}</p> : (
        <form onSubmit={save} className={styles.form}>
          <p>Позначте плани та збережіть — вони з’являться в кабінетах призначених працівників.</p>
          <label>Перевірені інструкції до виїзду
            <textarea value={instructions} rows={4} disabled={saving}
              onChange={event => setInstructions(event.target.value)} />
          </label>
          {suggested && !instructions.trim() && (
            <button type="button" className={common.buttonSecondary} disabled={saving}
              onClick={() => setInstructions(suggested)}>Підставити загальні інструкції зі скану</button>
          )}
          {availablePaths.length > 0 && <fieldset disabled={saving} className={styles.plans}>
            <legend>Плани, доступні призначеним працівникам</legend>
            {availablePaths.map(path => (
              <label key={path}><input type="checkbox" checked={selected.includes(path)}
                onChange={event => {
                  if (event.target.checked) setSelected(previous => [...previous, path]);
                  else setSelected(previous => previous.filter(item => item !== path));
                }} /><span>{fileName(path)}</span></label>
            ))}
          </fieldset>}
          <button type="submit" className={common.buttonPrimary} disabled={saving || !changed}>
            {saving ? "Збереження…" : "Зберегти для працівників"}
          </button>
          {status && <p role="status">{status}</p>}
        </form>
      )}
      {status && status !== "Матеріали для працівників збережено." && (
        <button type="button" className={common.buttonSecondary} disabled={saving}
          onClick={() => setReload(value => value + 1)}>Оновити версію</button>
      )}
    </details>
  );
}
