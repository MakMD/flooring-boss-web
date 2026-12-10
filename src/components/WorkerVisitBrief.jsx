import { useEffect, useState } from "react";
import { FaFileAlt } from "react-icons/fa";
import { supabase } from "../supabaseClient";
import { fileName } from "../utils/filePresentation.js";
import { visitBriefUnavailable, workerVisitPlanBucket } from "../utils/workerVisitBrief.js";
import { stripWorkPrices } from "../utils/workerInstructions.js";
import { StorageLink } from "./StorageMedia";
import styles from "./WorkerVisitBrief.module.css";

export default function WorkerVisitBrief({ workId, day }) {
  const [brief, setBrief] = useState(null);
  const [loadError, setLoadError] = useState(false);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    supabase.rpc("get_worker_visit_brief", { target_work: workId, target_day: day })
      .abortSignal(controller.signal).then(({ data, error }) => {
        if (controller.signal.aborted) return;
        setBrief(error ? null : data);
        setLoadError(Boolean(error && !visitBriefUnavailable(error)));
      });
    return () => controller.abort();
  }, [workId, day, reload]);

  if (loadError) return <div className={styles.brief} role="alert">
    Не вдалося завантажити матеріали виїзду.{" "}
    <button type="button" onClick={() => setReload(value => value + 1)}>Повторити</button>
  </div>;

  const plans = brief?.plan_paths ?? [];
  const instructions = stripWorkPrices(brief?.instructions);
  if (!instructions && plans.length === 0) return null;
  return (
    <section className={styles.brief} aria-label="Матеріали виїзду">
      <h3>Матеріали виїзду</h3>
      {instructions && <details>
        <summary>Інструкції проєкту</summary>
        <p className={styles.instructions}>{instructions}</p>
      </details>}
      {plans.length > 0 && <ul className={styles.planLinks}>
        {plans.map(path => (
          <li key={path}>
            <StorageLink href={path} bucket={workerVisitPlanBucket} expiresIn={300}
              className={styles.planLink} target="_blank" rel="noopener noreferrer">
              <FaFileAlt aria-hidden="true" /> <span>План будинку · {fileName(path)}</span>
            </StorageLink>
          </li>
        ))}
      </ul>}
    </section>
  );
}
