"use client";

import { useState } from "react";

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
};

type Props = {
  student: Student | null;
  onClose: () => void;
  onSaved: () => void;
};

const COLORS = [
  "#635bff",
  "#4f46e5",
  "#7c3aed",
  "#2563eb",
  "#0891b2",
  "#059669",
  "#d97706",
  "#dc2626",
  "#e11d48",
  "#9333ea",
];

type StudentFormState = {
  name: string;
  phone: string;
  email: string;
  level: string;
  lessonValue: string;
  color: string;
  active: boolean;
  notes: string;
};

const emptyForm: StudentFormState = {
  name: "",
  phone: "",
  email: "",
  level: "INICIANTE",
  lessonValue: "",
  color: "#635bff",
  active: true,
  notes: "",
};

export default function StudentModal({ student, onClose, onSaved }: Props) {
  const [form, setForm] = useState<StudentFormState>(
    student
      ? {
          name: student.name,
          phone: student.phone || "",
          email: student.email || "",
          level: student.level,
          lessonValue: String(student.lessonValue),
          color: student.color || "#635bff",
          active: student.active,
          notes: student.notes || "",
        }
      : emptyForm
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function setField<K extends keyof StudentFormState>(
    key: K,
    value: StudentFormState[K]
  ) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload = {
        name: form.name,
        phone: form.phone,
        email: form.email,
        level: form.level,
        lessonValue: Number(form.lessonValue) || 0,
        color: form.color,
        active: form.active,
        notes: form.notes,
      };
      const res = await fetch(
        student ? `/api/students/${student.id}` : "/api/students",
        {
          method: student ? "PUT" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }
      );
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "Erro ao salvar");
        return;
      }
      onSaved();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="student-modal-title"
        className="w-full max-w-md rounded-t-xl bg-white shadow-2xl sm:rounded-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-gray-200 px-6 py-4">
          <h2
            id="student-modal-title"
            className="text-base font-semibold text-gray-900"
          >
            {student ? "Editar aluno" : "Novo aluno"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar modal"
            className="rounded-md p-1 text-gray-400 hover:bg-gray-100"
          >
            <svg
              className="h-5 w-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <form
          id="student-modal-form"
          onSubmit={handleSubmit}
          className="max-h-[70vh] overflow-y-auto p-6"
        >
          <div className="space-y-4">
            <div>
              <label htmlFor="student-name" className="stripe-label">
                Nome <span aria-hidden="true">*</span>
              </label>
              <input
                id="student-name"
                name="name"
                type="text"
                autoComplete="name"
                value={form.name}
                onChange={(e) => setField("name", e.target.value)}
                required
                placeholder="Nome completo"
                className="stripe-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="student-phone" className="stripe-label">
                  Telefone
                </label>
                <input
                  id="student-phone"
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  value={form.phone}
                  onChange={(e) => setField("phone", e.target.value)}
                  placeholder="(00) 00000-0000"
                  className="stripe-input"
                />
              </div>
              <div>
                <label htmlFor="student-email" className="stripe-label">
                  Email
                </label>
                <input
                  id="student-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  value={form.email}
                  onChange={(e) => setField("email", e.target.value)}
                  className="stripe-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="student-level" className="stripe-label">
                  Nível
                </label>
                <select
                  id="student-level"
                  name="level"
                  value={form.level}
                  onChange={(e) => setField("level", e.target.value)}
                  className="stripe-input"
                >
                  <option value="INICIANTE">Iniciante</option>
                  <option value="INTERMEDIARIO">Intermediário</option>
                  <option value="AVANCADO">Avançado</option>
                </select>
              </div>
              <div>
                <label htmlFor="student-lesson-value" className="stripe-label">
                  Valor da aula (R$)
                </label>
                <input
                  id="student-lesson-value"
                  name="lessonValue"
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.lessonValue}
                  onChange={(e) => setField("lessonValue", e.target.value)}
                  className="stripe-input"
                />
              </div>
            </div>

            <div>
              <span className="stripe-label">Cor</span>
              <div className="flex flex-wrap gap-2">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Selecionar cor ${c}`}
                    aria-pressed={form.color === c}
                    onClick={() => setField("color", c)}
                    className={`h-7 w-7 rounded-full transition-transform ${
                      form.color === c ? "scale-110 ring-2 ring-offset-2" : ""
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            {student && (
              <div className="rounded-lg border border-gray-200 bg-gray-50/70 p-3">
                <div className="flex items-start gap-2.5">
                  <input
                    id="student-active"
                    name="active"
                    type="checkbox"
                    checked={form.active}
                    onChange={(e) => setField("active", e.target.checked)}
                    aria-describedby="student-active-hint"
                    className="mt-0.5 h-4 w-4 rounded border-gray-300 accent-[#635bff]"
                  />
                  <div>
                    <label
                      htmlFor="student-active"
                      className="text-sm font-medium text-gray-900"
                    >
                      Aluno ativo ({form.active ? "Ativo" : "Inativo"})
                    </label>
                    <p
                      id="student-active-hint"
                      className="text-xs text-gray-500"
                    >
                      Desmarque para arquivar o aluno mantendo o histórico de
                      aulas e pagamentos.
                    </p>
                  </div>
                </div>
              </div>
            )}

            <div>
              <label htmlFor="student-notes" className="stripe-label">
                Observações
              </label>
              <textarea
                id="student-notes"
                name="notes"
                value={form.notes}
                onChange={(e) => setField("notes", e.target.value)}
                rows={2}
                placeholder="Preferências, horários..."
                className="stripe-input resize-none"
              />
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="mt-4 rounded-lg px-3 py-2 text-sm text-red-600"
              style={{ backgroundColor: "#fef2f2" }}
            >
              {error}
            </p>
          )}
        </form>

        <div className="flex justify-end gap-2 border-t border-gray-200 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="stripe-btn-secondary"
          >
            Cancelar
          </button>
          <button
            type="submit"
            form="student-modal-form"
            disabled={saving}
            className="stripe-btn-primary disabled:opacity-50"
          >
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </div>
      </div>
    </div>
  );
}
