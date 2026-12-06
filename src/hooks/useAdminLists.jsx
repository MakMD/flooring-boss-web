import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { supabase } from "../supabaseClient";
import { withWorkTypeArchive } from "../utils/workTypeArchive.js";

const emptyLists = {
  builders: [],
  stores: [],
  workTypeTemplates: [],
  materials: [],
  products: [],
};

function readList(name) {
  if (name === "workTypeTemplates") {
    return withWorkTypeArchive(supabase, (supported) => {
      const query = supabase.from("work_type_templates").select("id, name");
      return (supported ? query.eq("is_archived", false) : query).order("name");
    });
  }
  return supabase.from(name).select("id, name").order("name");
}

export function useAdminLists(...names) {
  const requestKey = names.join(",");
  const [result, setResult] = useState(null);

  useEffect(() => {
    let active = true;
    async function load() {
      const requested = requestKey ? requestKey.split(",") : [];
      const results = await Promise.allSettled(requested.map(async (name) => {
        const { data, error } = await readList(name);
        if (error) throw error;
        return [name, data ?? []];
      }));
      if (!active) return;
      const lists = {};
      let failed = false;
      for (const entry of results) {
        if (entry.status === "fulfilled") {
          const [name, rows] = entry.value;
          lists[name] = rows;
        } else {
          failed = true;
          console.error(entry.reason);
        }
      }
      if (failed) toast.error("Could not load reference lists.");
      setResult({ requestKey, lists });
    }

    load();
    return () => { active = false; };
  }, [requestKey]);

  const ready = result?.requestKey === requestKey;
  return { ...emptyLists, ...(ready ? result.lists : {}), loading: !ready };
}
