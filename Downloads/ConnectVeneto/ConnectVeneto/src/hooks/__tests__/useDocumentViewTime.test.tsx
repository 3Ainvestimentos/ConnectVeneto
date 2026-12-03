import { act, renderHook } from "@testing-library/react";
import { addDocumentToCollection } from "@/lib/firestore-service";
import { useDocumentViewTime, type DocumentView } from "@/hooks/useDocumentViewTime";

jest.mock("@/lib/firestore-service", () => ({
  addDocumentToCollection: jest.fn(() => Promise.resolve({ id: "x" })),
}));

const addMock = addDocumentToCollection as jest.Mock;

const view: DocumentView = {
  viewId: "view-1",
  documentId: "doc-1",
  documentName: "Simuladores Distress Test",
  contentType: "html",
  source: "biblioteca_comercial",
  segment: "commercial",
  userId: "VCS5",
  userName: "Victor Santos",
  userEmail: "victor.santos@venetomfo.com.br",
};

let visibility: DocumentVisibilityState = "visible";
let hasFocus = true;

const setVisibility = (state: DocumentVisibilityState) => {
  visibility = state;
  document.dispatchEvent(new Event("visibilitychange"));
};

const setFocus = (focused: boolean) => {
  hasFocus = focused;
  window.dispatchEvent(new Event(focused ? "focus" : "blur"));
};

beforeAll(() => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  document.hasFocus = () => hasFocus;
});

beforeEach(() => {
  jest.useFakeTimers();
  addMock.mockClear();
  visibility = "visible";
  hasFocus = true;
});

afterEach(() => jest.useRealTimers());

const detailsOf = () => addMock.mock.calls.map(([, data]) => data.details);
const focusSeconds = () => detailsOf().map((d) => d.durationSeconds);
const openSeconds = () => detailsOf().map((d) => d.openSeconds);

test("grava tempo em foco, tempo aberto e os horários do trecho ao fechar", () => {
  const { rerender } = renderHook(({ v }) => useDocumentViewTime(v), {
    initialProps: { v: view as DocumentView | null },
  });

  act(() => jest.advanceTimersByTime(60_000));
  expect(addMock).not.toHaveBeenCalled();

  rerender({ v: null });

  expect(addMock).toHaveBeenCalledTimes(1);
  const [collection, data] = addMock.mock.calls[0];
  expect(collection).toBe("audit_logs");
  expect(data.eventType).toBe("document_view_time");
  expect(data.details).toMatchObject({
    viewId: "view-1",
    documentId: "doc-1",
    userEmail: "victor.santos@venetomfo.com.br",
    endReason: "closed",
    durationSeconds: 60,
    openSeconds: 60,
  });
  expect(Date.parse(data.details.startedAt)).toBeLessThan(Date.parse(data.details.endedAt));
});

test("não conta o tempo com a aba escondida e continua ao voltar", () => {
  const { rerender } = renderHook(({ v }) => useDocumentViewTime(v), {
    initialProps: { v: view as DocumentView | null },
  });

  act(() => jest.advanceTimersByTime(30_000));
  act(() => setVisibility("hidden"));
  act(() => jest.advanceTimersByTime(5 * 60_000));
  act(() => setVisibility("visible"));
  act(() => jest.advanceTimersByTime(20_000));
  rerender({ v: null });

  expect(focusSeconds()).toEqual([30, 20]);
  expect(detailsOf().map((d) => d.endReason)).toEqual(["hidden", "closed"]);
});

test("janela aberta mas sem foco conta como tempo aberto, não como tempo em foco", () => {
  const { rerender } = renderHook(({ v }) => useDocumentViewTime(v), {
    initialProps: { v: view as DocumentView | null },
  });

  act(() => jest.advanceTimersByTime(20_000));
  act(() => setFocus(false));
  act(() => jest.advanceTimersByTime(60_000));
  act(() => setFocus(true));
  act(() => jest.advanceTimersByTime(10_000));
  rerender({ v: null });

  expect(focusSeconds()).toEqual([30]);
  expect(openSeconds()).toEqual([90]);
});

test("sessão longa vira trechos parciais, para o registro não se perder", () => {
  const { rerender } = renderHook(({ v }) => useDocumentViewTime(v), {
    initialProps: { v: view as DocumentView | null },
  });

  act(() => jest.advanceTimersByTime(25 * 60_000));
  rerender({ v: null });

  const reasons = detailsOf().map((d) => d.endReason);
  expect(reasons.filter((reason) => reason === "partial")).toHaveLength(2);
  expect(reasons[reasons.length - 1]).toBe("closed");
  expect(focusSeconds().reduce((total, seconds) => total + seconds, 0)).toBe(25 * 60);
});

test("abrir e fechar na hora não grava nada", () => {
  const { rerender } = renderHook(({ v }) => useDocumentViewTime(v), {
    initialProps: { v: view as DocumentView | null },
  });
  rerender({ v: null });
  expect(addMock).not.toHaveBeenCalled();
});
