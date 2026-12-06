"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  VAPID_PUBLIC_KEY,
  urlBase64ToUint8Array,
} from "@/lib/push-client-const";

declare global {
  interface Window {
    PushManager: typeof PushManager;
  }
}

export type ScopedPushSubRecord = {
  endpoint: string;
  student: { id: string } | null;
};

export function normalizePushScope(studentId?: string | null): string | null {
  if (typeof studentId !== "string") return null;
  const trimmed = studentId.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function isSubscriptionMatchingScope(
  subs: ScopedPushSubRecord[],
  endpoint: string,
  studentId?: string | null
): boolean {
  const targetStudentId = normalizePushScope(studentId);
  return subs.some(
    (s) => s.endpoint === endpoint && (s.student?.id ?? null) === targetStudentId
  );
}

export async function resolveScopedPushEnabled(
  endpoint: string | null | undefined,
  studentId?: string | null,
  fetchImpl: typeof fetch = fetch
): Promise<boolean> {
  if (!endpoint) return false;
  try {
    const res = await fetchImpl("/api/push/subs");
    if (!res.ok) return false;
    const data: unknown = await res.json();
    if (!Array.isArray(data)) return false;
    return isSubscriptionMatchingScope(
      data as ScopedPushSubRecord[],
      endpoint,
      studentId
    );
  } catch {
    return false;
  }
}

export function usePushSubscription(studentId?: string) {
  const scopedStudentId = normalizePushScope(studentId);
  const activeScopeRef = useRef<string | null>(scopedStudentId);
  const [enabled, setEnabled] = useState(false);
  const [supported, setSupported] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const syncState = useCallback(async () => {
    const targetScope = scopedStudentId;
    if (
      typeof navigator === "undefined" ||
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      setSupported(false);
      setEnabled(false);
      return;
    }

    setSupported(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      const isEnabled = await resolveScopedPushEnabled(
        sub?.endpoint,
        targetScope
      );
      if (activeScopeRef.current === targetScope) {
        setEnabled(isEnabled);
      }
    } catch {
      if (activeScopeRef.current === targetScope) {
        setEnabled(false);
      }
    }
  }, [scopedStudentId]);

  useEffect(() => {
    activeScopeRef.current = scopedStudentId;
    setEnabled(false);
    setError(null);

    if (
      typeof navigator === "undefined" ||
      typeof window === "undefined" ||
      !("serviceWorker" in navigator) ||
      !("PushManager" in window)
    ) {
      setSupported(false);
      return;
    }
    setSupported(true);

    let cancelled = false;
    void (async () => {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (cancelled) return;
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        if (cancelled) return;
        const isEnabled = await resolveScopedPushEnabled(
          sub?.endpoint,
          scopedStudentId
        );
        if (!cancelled && activeScopeRef.current === scopedStudentId) {
          setEnabled(isEnabled);
        }
      } catch {
        if (!cancelled && activeScopeRef.current === scopedStudentId) {
          setEnabled(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [scopedStudentId]);

  async function enable() {
    const targetScope = scopedStudentId;
    setError(null);
    try {
      if (!VAPID_PUBLIC_KEY) {
        setError(
          "Notificações push não configuradas (NEXT_PUBLIC_VAPID_PUBLIC_KEY ausente)."
        );
        return false;
      }

      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setError("Permissão de notificação negada.");
        return false;
      }
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(
            VAPID_PUBLIC_KEY
          ) as BufferSource,
        });
      }

      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subscription: sub.toJSON(),
          studentId: targetScope,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || "Falha ao salvar inscrição");
      }
      if (activeScopeRef.current === targetScope) {
        setEnabled(true);
      }
      return true;
    } catch (e) {
      if (activeScopeRef.current === targetScope) {
        setError(e instanceof Error ? e.message : "Erro ao ativar notificações");
      }
      return false;
    }
  }

  async function disable() {
    const targetScope = scopedStudentId;
    setError(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      const endpoint = sub?.endpoint;

      const belongsToScope = await resolveScopedPushEnabled(
        endpoint,
        targetScope
      );

      if (endpoint && belongsToScope) {
        const res = await fetch("/api/push/unsubscribe", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint, studentId: targetScope }),
        });
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          throw new Error(
            data.error || "Falha ao remover inscrição de notificação"
          );
        }

        if (sub) {
          await sub.unsubscribe();
        }
      }

      if (activeScopeRef.current === targetScope) {
        setEnabled(false);
      }
      return true;
    } catch (e) {
      if (activeScopeRef.current === targetScope) {
        setError(
          e instanceof Error ? e.message : "Erro ao desativar notificações"
        );
      }
      return false;
    }
  }

  return { supported, enabled, enable, disable, error, refresh: syncState };
}
