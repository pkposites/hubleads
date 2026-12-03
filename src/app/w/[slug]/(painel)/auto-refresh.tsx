"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition } from "react";

const POLL_MS = 15_000;
const FULL_REFRESH_MS = 60_000;
const PROBE_TIMEOUT_MS = 5_000;

function canRefresh() {
  const active = document.activeElement;
  const editing = active && (
    ["INPUT", "SELECT", "TEXTAREA"].includes(active.tagName) ||
    (active instanceof HTMLElement && active.isContentEditable)
  );
  return !editing && document.visibilityState === "visible" &&
    !document.querySelector('dialog[open], [role="dialog"][aria-modal="true"]');
}

/** Checks the queue on every open view without reloading unchanged rows. */
export function AutoRefresh({ slug, waiting, due, latest }: {
  slug: string;
  waiting: number;
  due: number;
  latest: string | null;
}) {
  const router = useRouter();
  const [refreshPending, startRefresh] = useTransition();
  const lastFullRefresh = useRef(0);

  useEffect(() => {
    if (!lastFullRefresh.current) lastFullRefresh.current = Date.now();
    if (refreshPending) return;

    let request: AbortController | undefined;
    let closed = false;
    function refreshIfIdle() {
      if (closed || !canRefresh()) return;
      lastFullRefresh.current = Date.now();
      startRefresh(() => router.refresh());
    }

    const timer = window.setInterval(async () => {
      if (request || !canRefresh()) return;
      // Remote edits and settings can change without moving a queue counter.
      if (Date.now() - lastFullRefresh.current >= FULL_REFRESH_MS) {
        refreshIfIdle();
        return;
      }
      const controller = new AbortController();
      request = controller;
      const timeout = window.setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
      try {
        const response = await fetch(`/api/workspaces/${encodeURIComponent(slug)}/freshness`, {
          cache: "no-store",
          credentials: "same-origin",
          signal: controller.signal,
        });
        if (!response.ok) {
          refreshIfIdle();
          return;
        }
        const next = await response.json();
        if (next.waiting !== waiting || next.due !== due || next.latest !== latest) refreshIfIdle();
      } catch {
        // If the probe is temporarily unavailable, preserve the old full refresh.
        refreshIfIdle();
      } finally {
        window.clearTimeout(timeout);
        request = undefined;
      }
    }, POLL_MS);
    return () => {
      closed = true;
      window.clearInterval(timer);
      request?.abort();
    };
  }, [router, slug, waiting, due, latest, refreshPending, startRefresh]);

  return null;
}
