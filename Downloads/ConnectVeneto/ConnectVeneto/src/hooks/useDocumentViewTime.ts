"use client";

import { useEffect, useRef } from "react";
import { addDocumentToCollection } from "@/lib/firestore-service";
import {
  DOCUMENT_VIEW_TIME_EVENT,
  type DocumentViewEndReason,
} from "@/lib/document-audit";

export { DOCUMENT_VIEW_TIME_EVENT };

/** De quanto em quanto tempo o relógio confere se o material está em foco. */
const TICK_MS = 5_000;

/**
 * Trecho máximo antes de gravar um parcial e começar outro. Serve para dois fins:
 * o registro sobrevive a um navegador fechado à força, e uma reunião longa aparece
 * como uma sequência de trechos com horários, não como um bloco só.
 */
const MAX_SEGMENT_MS = 10 * 60_000;

/** Abrir e fechar na hora não vira registro. */
const MIN_SECONDS = 1;

export type DocumentView = {
  /** Mesmo id gravado em `details.viewId` no evento de abertura. */
  viewId: string;
  documentId: string;
  documentName: string;
  contentType: string;
  source: string;
  segment?: string;
  userId: string | null;
  userName: string;
  /** E-mail de quem abriu — é por ele que a auditoria cruza com a agenda da pessoa. */
  userEmail?: string;
  /** Espaço (aba) de onde o material foi aberto; repetido nos trechos para que um
   *  trecho órfão (abertura fora do período consultado) não perca o espaço. */
  workspaceId?: string;
  workspaceLabel?: string;
};

/** Id que liga a abertura do material aos registros de tempo dela. */
export const newDocumentViewId = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/**
 * Mede a permanência de um material aberto no visualizador do Connect e grava em
 * `audit_logs`.
 *
 * São duas medidas, de propósito:
 * - `openSeconds`: relógio de parede com o material aberto no trecho.
 * - `durationSeconds`: quanto desse tempo a janela esteve **em foco** — a tela que a
 *   pessoa estava de fato olhando. É a medida de uso efetivo pedida pela auditoria.
 *
 * O foco é lido com `document.hasFocus()` a cada tique, e não pelos eventos de
 * mouse/teclado: um sistema HTML roda num iframe de origem opaca e os eventos de
 * dentro dele nunca chegam aqui — mas `hasFocus()` continua verdadeiro enquanto o
 * iframe está em foco, então mexer no simulador conta como uso.
 *
 * Um trecho termina ao fechar o material, ao esconder a aba (troca de aba, minimizar,
 * fechar o navegador) ou ao passar de `MAX_SEGMENT_MS`; voltando, a contagem segue
 * num trecho novo com o mesmo `viewId`. O tempo de uma abertura é a soma dos trechos
 * com aquele `viewId`.
 */
export function useDocumentViewTime(view: DocumentView | null): void {
  const viewRef = useRef<DocumentView | null>(null);
  const focusMsRef = useRef(0);
  const segmentStartRef = useRef<number | null>(null);
  const lastTickRef = useRef(Date.now());
  const inFocusRef = useRef(false);

  /** Conta o tempo só com a aba visível e a janela (ou o iframe dela) em foco. */
  const isInFocus = (): boolean =>
    typeof document !== "undefined" &&
    document.visibilityState === "visible" &&
    (typeof document.hasFocus === "function" ? document.hasFocus() : true);

  /** Fecha o intervalo aberto desde o último tique e reavalia o foco. */
  const accumulate = () => {
    const now = Date.now();
    if (viewRef.current && inFocusRef.current) {
      // Teto: um timer atrasado (máquina suspensa) não vira horas de leitura.
      focusMsRef.current += Math.min(now - lastTickRef.current, TICK_MS * 2);
    }
    lastTickRef.current = now;
    inFocusRef.current = isInFocus();
  };

  const startSegment = () => {
    const now = Date.now();
    segmentStartRef.current = now;
    focusMsRef.current = 0;
    lastTickRef.current = now;
    inFocusRef.current = isInFocus();
  };

  const flush = (reason: DocumentViewEndReason) => {
    accumulate();
    const current = viewRef.current;
    const startedAtMs = segmentStartRef.current;
    const endedAtMs = Date.now();
    const durationSeconds = Math.round(focusMsRef.current / 1000);
    const openSeconds = startedAtMs ? Math.round((endedAtMs - startedAtMs) / 1000) : 0;

    focusMsRef.current = 0;
    segmentStartRef.current = null;
    if (!current || !startedAtMs || openSeconds < MIN_SECONDS) return;

    void addDocumentToCollection("audit_logs", {
      eventType: DOCUMENT_VIEW_TIME_EVENT,
      userId: current.userId,
      userName: current.userName,
      timestamp: new Date(endedAtMs).toISOString(),
      details: {
        viewId: current.viewId,
        documentId: current.documentId,
        documentName: current.documentName,
        contentId: current.documentId,
        contentTitle: current.documentName,
        contentType: current.contentType,
        source: current.source,
        segment: current.segment,
        workspaceId: current.workspaceId ?? null,
        workspaceLabel: current.workspaceLabel ?? null,
        userEmail: current.userEmail ?? null,
        startedAt: new Date(startedAtMs).toISOString(),
        endedAt: new Date(endedAtMs).toISOString(),
        durationSeconds,
        openSeconds,
        endReason: reason,
      },
    }).catch((error) => console.error("[documentViewTime] falha ao gravar tempo:", error));
  };

  const tick = () => {
    accumulate();
    const startedAtMs = segmentStartRef.current;
    if (viewRef.current && startedAtMs && Date.now() - startedAtMs >= MAX_SEGMENT_MS) {
      flush("partial");
      startSegment();
    }
  };

  const viewId = view?.viewId ?? null;

  // Abriu, trocou ou fechou o material.
  useEffect(() => {
    if (!view) return;
    viewRef.current = view;
    startSegment();
    return () => {
      flush("closed");
      viewRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a abertura é identificada pelo viewId.
  }, [viewId]);

  useEffect(() => {
    if (!viewId) return;

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flush("hidden");
      } else if (viewRef.current && !segmentStartRef.current) {
        startSegment();
      }
    };

    const onPageHide = () => flush("hidden");
    /** Ganhar ou perder o foco marca a virada na hora, sem esperar o tique. */
    const onFocusChange = () => accumulate();

    const interval = window.setInterval(tick, TICK_MS);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("focus", onFocusChange);
    window.addEventListener("blur", onFocusChange);

    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("focus", onFocusChange);
      window.removeEventListener("blur", onFocusChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- os handlers só leem refs.
  }, [viewId]);
}
