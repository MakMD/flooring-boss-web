import { useEffect, useState } from "react";
import { assignmentWindow } from "../utils/activeAssignments.js";

export function useAlbertaDay() {
  const [day, setDay] = useState(() => assignmentWindow().today);
  useEffect(() => {
    const update = () => setDay(assignmentWindow().today);
    const timer = window.setInterval(update, 30_000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);
  return day;
}
