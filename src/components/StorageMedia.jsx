import { useEffect, useState, useRef } from "react";
import { resolveStorageUrl } from "../utils/storageUrl";

function useStorageUrl(source, bucket, expiresIn = 3600) {
  const [state, setState] = useState({});
  const retried = useRef(false);
  useEffect(() => { retried.current = false; }, [source, bucket]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let timer;
    let refreshAt = 0;
    let pending = false;
    const refresh = async () => {
      if (pending || !active) return;
      pending = true;
      clearTimeout(timer);
      const started = Date.now();
      try {
        const url = await resolveStorageUrl(source, bucket, expiresIn);
        if (!active) return;
        setState({ source, bucket, url });
        if (url === source) return;
        refreshAt = started + (expiresIn - Math.min(600, expiresIn / 5)) * 1000;
        timer = setTimeout(refresh, Math.max(1000, refreshAt - Date.now()));
      } catch {
        // No repeated signing of missing keys. Manual retry still works.
        refreshAt = 0;
        if (active) setState({ source, bucket, error: true });
      } finally {
        pending = false;
      }
    };
    const resume = () => {
      if (!document.hidden && refreshAt && Date.now() >= refreshAt) refresh();
    };
    refresh();
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      active = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [source, bucket, expiresIn, attempt]);

  const retry = () => { setState({}); setAttempt(n => n + 1); };
  const fail = () => {
    if (!retried.current && state.url !== source) {
      retried.current = true;
      retry();
    } else setState({ source, bucket, error: true });
  };
  const loaded = () => { retried.current = false; };
  const current = state.source === source && state.bucket === bucket ? state : {};
  return { ...current, retry, fail, loaded };
}

export function StorageImage({ src, bucket, alt, ...props }) {
  const { url, error, retry, fail, loaded } = useStorageUrl(src, bucket);
  if (error) return <button type="button" onClick={retry}>Файл недоступний — повторити</button>;
  if (!url) return <span role="status">Loading image…</span>;
  return <img {...props} referrerPolicy="no-referrer" src={url} alt={alt} onError={fail} onLoad={e => { loaded(); props.onLoad?.(e); }} />;
}

export function StorageLink({ href, bucket, children, expiresIn, ...props }) {
  const { url, error, retry } = useStorageUrl(href, bucket, expiresIn);
  if (error) return <button type="button" onClick={retry}>Файл недоступний — повторити</button>;
  if (!url) return <span role="status">Loading file…</span>;
  return <a {...props} referrerPolicy="no-referrer" rel={props.target === "_blank" ? "noopener noreferrer" : props.rel} href={url}>{typeof children === "function" ? children(url) : children}</a>;
}
