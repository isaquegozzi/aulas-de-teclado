"use client";

import { useCallback, useEffect, useState } from "react";
import StudentModal from "@/components/student-modal";
import StudentDetail from "@/components/student-detail";

type Student = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  level: string;
  lessonValue: number;
  color: string | null;
  active: boolean;
  notes: string | null;
  _count?: { lessons: number; makeUpCredits: number; payments?: number };
};

type StatusFilter = "all" | "active" | "inactive";
type Feedback = { type: "error" | "success"; text: string } | null;

const levelLabel: Record<string, string> = {
  INICIANTE: "Iniciante",
  INTERMEDIARIO: "Intermediário",
  AVANCADO: "Avançado",
};

const levelConfig: Record<string, { color: string; bg: string }> = {
  INICIANTE: { color: "#059669", bg: "#ecfdf5" },
  INTERMEDIARIO: { color: "#d97706", bg: "#fffbeb" },
  AVANCADO: { color: "#dc2626", bg: "#fef2f2" },
};

function hasLinkedRecords(student: Student): boolean {
  const counts = student._count;
  if (!counts) return false;
  return (
    (counts.lessons ?? 0) > 0 ||
    (counts.makeUpCredits ?? 0) > 0 ||
    (counts.payments ?? 0) > 0
  );
}

export default function StudentsClient() {
  const [students, setStudents] = useState<Student[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/students");
    if (!res.ok) {
      setFeedback({
        type: "error",
        text: "Não foi possível carregar a lista de alunos.",
      });
      return;
    }
    const data = await res.json();
    if (Array.isArray(data)) {
      setStudents(data);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = students.filter((s) => {
    const matchesSearch = s.name.toLowerCase().includes(search.toLowerCase());
    const matchesStatus =
      statusFilter === "all"
        ? true
        : statusFilter === "active"
          ? s.active
          : !s.active;
    return matchesSearch && matchesStatus;
  });

  async function updateActive(student: Student, active: boolean) {
    setFeedback(null);
    const res = await fetch(`/api/students/${student.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setFeedback({
        type: "error",
        text: data.error || "Não foi possível atualizar o status do aluno.",
      });
      return;
    }
    setFeedback({
      type: "success",
      text: active
        ? `${student.name} foi reativado.`
        : `${student.name} foi arquivado (inativo) mantendo o histórico.`,
    });
    void load();
  }

  async function handleDelete(student: Student) {
    setFeedback(null);

    if (hasLinkedRecords(student)) {
      if (student.active) {
        if (
          confirm(
            `${student.name} possui aulas, reposições ou pagamentos registrados e não pode ser excluído definitivamente.\n\nDeseja arquivá-lo (marcar como inativo) para preservar o histórico?`
          )
        ) {
          await updateActive(student, false);
        }
      } else {
        setFeedback({
          type: "error",
          text: `${student.name} possui histórico vinculado e já está arquivado (inativo). Não é possível excluí-lo definitivamente.`,
        });
      }
      return;
    }

    if (
      !confirm(
        `Excluir ${student.name} permanentemente? Esta ação não pode ser desfeita.`
      )
    ) {
      return;
    }

    const res = await fetch(`/api/students/${student.id}`, {
      method: "DELETE",
    });

    if (res.status === 409) {
      const data = await res.json().catch(() => ({}));
      if (
        student.active &&
        confirm(
          `${data.error || "Este aluno possui histórico vinculado."}\n\nDeseja arquivá-lo (marcar como inativo) em vez de excluir?`
        )
      ) {
        await updateActive(student, false);
        return;
      }
      setFeedback({
        type: "error",
        text:
          data.error ||
          "Não é possível excluir um aluno com histórico vinculado.",
      });
      return;
    }

    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setFeedback({
        type: "error",
        text: data.error || "Não foi possível excluir o aluno.",
      });
      return;
    }

    setFeedback({
      type: "success",
      text: `${student.name} foi excluído.`,
    });
    void load();
  }

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Alunos</h1>
          <p className="mt-1 text-sm text-gray-500">
            {students.filter((s) => s.active).length} ativos · {students.length}{" "}
            cadastrados
          </p>
        </div>

        {feedback && (
          <div
            role={feedback.type === "error" ? "alert" : "status"}
            className="flex items-center justify-between gap-3 rounded-lg px-4 py-3 text-sm"
            style={
              feedback.type === "error"
                ? { backgroundColor: "#fef2f2", color: "#dc2626" }
                : { backgroundColor: "#ecfdf5", color: "#059669" }
            }
          >
            <span>{feedback.text}</span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              aria-label="Fechar aviso"
              className="rounded p-0.5 opacity-70 hover:opacity-100"
            >
              ✕
            </button>
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <div className="relative w-full sm:flex-1">
            <svg
              className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              type="search"
              aria-label="Buscar aluno"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar aluno..."
              className="stripe-input pl-9"
            />
          </div>
          <select
            aria-label="Filtrar por status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            className="stripe-input w-full sm:w-[150px]"
          >
            <option value="all">Todos</option>
            <option value="active">Ativos</option>
            <option value="inactive">Inativos</option>
          </select>
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setModalOpen(true);
            }}
            className="stripe-btn-primary sm:shrink-0"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 4v16m8-8H4"
              />
            </svg>
            Novo aluno
          </button>
        </div>
      </div>

      <div className="card hidden overflow-hidden md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50/50">
              <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                Aluno
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                Nível
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                Contato
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                Valor aula
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                Aulas
              </th>
              <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                Status
              </th>
              <th className="px-6 py-3 text-right text-xs font-medium uppercase tracking-wider text-gray-500">
                Ações
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {filtered.map((s) => {
              const lc = levelConfig[s.level] || levelConfig.INICIANTE;
              const linked = hasLinkedRecords(s);
              return (
                <tr
                  key={s.id}
                  className="transition-colors hover:bg-gray-50/50"
                >
                  <td className="whitespace-nowrap px-6 py-4">
                    <button
                      type="button"
                      className="flex items-center gap-3 text-left"
                      onClick={() => {
                        setDetailId(s.id);
                        setDetailOpen(true);
                      }}
                    >
                      <div
                        className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold text-white"
                        style={{ backgroundColor: s.color || "#635bff" }}
                      >
                        {s.name.slice(0, 2).toUpperCase()}
                      </div>
                      <span className="font-medium text-[#635bff] hover:underline">
                        {s.name}
                      </span>
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-6 py-4">
                    <span
                      className="badge"
                      style={{ backgroundColor: lc.bg, color: lc.color }}
                    >
                      {levelLabel[s.level] || s.level}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-6 py-4 text-gray-500">
                    {s.phone || "—"}
                    {s.email && (
                      <span className="block text-xs text-gray-400">
                        {s.email}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-6 py-4 text-gray-900">
                    {s.lessonValue
                      ? new Intl.NumberFormat("pt-BR", {
                          style: "currency",
                          currency: "BRL",
                        }).format(s.lessonValue)
                      : "—"}
                  </td>
                  <td className="whitespace-nowrap px-6 py-4 text-gray-500">
                    {s._count?.lessons || 0}
                  </td>
                  <td className="whitespace-nowrap px-6 py-4">
                    <span
                      className="badge"
                      style={{
                        backgroundColor: s.active ? "#ecfdf5" : "#f3f4f6",
                        color: s.active ? "#059669" : "#6b7280",
                      }}
                    >
                      {s.active ? "Ativo" : "Inativo"}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-6 py-4">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(s);
                          setModalOpen(true);
                        }}
                        className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-[#635bff]"
                        title="Editar"
                        aria-label={`Editar ${s.name}`}
                      >
                        <svg
                          className="h-4 w-4"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2}
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                          />
                        </svg>
                      </button>
                      {!s.active ? (
                        <button
                          type="button"
                          onClick={() => void updateActive(s, true)}
                          className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-emerald-50 hover:text-emerald-600"
                          title="Reativar aluno"
                          aria-label={`Reativar ${s.name}`}
                        >
                          <svg
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                            />
                          </svg>
                        </button>
                      ) : linked ? (
                        <button
                          type="button"
                          onClick={() => void handleDelete(s)}
                          className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-amber-50 hover:text-amber-600"
                          title="Arquivar aluno (possui histórico)"
                          aria-label={`Arquivar ${s.name}`}
                        >
                          <svg
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4"
                            />
                          </svg>
                        </button>
                      ) : null}
                      {!linked && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(s)}
                          className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-500"
                          title="Excluir"
                          aria-label={`Excluir ${s.name}`}
                        >
                          <svg
                            className="h-4 w-4"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth={2}
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                            />
                          </svg>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="px-6 py-12 text-center text-gray-400"
                >
                  Nenhum aluno encontrado
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="space-y-3 md:hidden">
        {filtered.map((s) => {
          const lc = levelConfig[s.level] || levelConfig.INICIANTE;
          const linked = hasLinkedRecords(s);
          return (
            <div key={s.id} className="card p-4">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  className="flex min-w-0 items-center gap-3 text-left"
                  onClick={() => {
                    setDetailId(s.id);
                    setDetailOpen(true);
                  }}
                >
                  <div
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white"
                    style={{ backgroundColor: s.color || "#635bff" }}
                  >
                    {s.name.slice(0, 2).toUpperCase()}
                  </div>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-[#635bff]">
                      {s.name}
                    </span>
                    <span className="block text-xs text-gray-500">
                      {s.phone || "sem telefone"}
                    </span>
                  </span>
                </button>
                <div className="flex shrink-0 gap-1">
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(s);
                      setModalOpen(true);
                    }}
                    className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-gray-100 hover:text-[#635bff]"
                    title="Editar"
                    aria-label={`Editar ${s.name}`}
                  >
                    <svg
                      className="h-4 w-4"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                      />
                    </svg>
                  </button>
                  {!s.active ? (
                    <button
                      type="button"
                      onClick={() => void updateActive(s, true)}
                      className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-emerald-50 hover:text-emerald-600"
                      title="Reativar aluno"
                      aria-label={`Reativar ${s.name}`}
                    >
                      <svg
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
                        />
                      </svg>
                    </button>
                  ) : linked ? (
                    <button
                      type="button"
                      onClick={() => void handleDelete(s)}
                      className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-amber-50 hover:text-amber-600"
                      title="Arquivar aluno (possui histórico)"
                      aria-label={`Arquivar ${s.name}`}
                    >
                      <svg
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4"
                        />
                      </svg>
                    </button>
                  ) : null}
                  {!linked && (
                    <button
                      type="button"
                      onClick={() => void handleDelete(s)}
                      className="rounded-md p-1.5 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-500"
                      title="Excluir"
                      aria-label={`Excluir ${s.name}`}
                    >
                      <svg
                        className="h-4 w-4"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                        strokeWidth={2}
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                        />
                      </svg>
                    </button>
                  )}
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span
                  className="badge"
                  style={{ backgroundColor: lc.bg, color: lc.color }}
                >
                  {levelLabel[s.level] || s.level}
                </span>
                <span
                  className="badge"
                  style={{
                    backgroundColor: s.active ? "#ecfdf5" : "#f3f4f6",
                    color: s.active ? "#059669" : "#6b7280",
                  }}
                >
                  {s.active ? "Ativo" : "Inativo"}
                </span>
                <span className="ml-auto text-gray-500">
                  {s._count?.lessons || 0} aulas
                </span>
              </div>
            </div>
          );
        })}
        {filtered.length === 0 && (
          <p className="card px-4 py-12 text-center text-sm text-gray-400">
            Nenhum aluno encontrado
          </p>
        )}
      </div>

      {modalOpen && (
        <StudentModal
          student={editing}
          onClose={() => {
            setModalOpen(false);
            setEditing(null);
          }}
          onSaved={() => {
            setModalOpen(false);
            setEditing(null);
            void load();
          }}
        />
      )}

      {detailOpen && detailId && (
        <StudentDetail
          key={detailId}
          studentId={detailId}
          onClose={() => {
            setDetailOpen(false);
            setDetailId(null);
          }}
          onChanged={() => void load()}
        />
      )}
    </div>
  );
}
